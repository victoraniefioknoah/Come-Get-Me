// Validates and encrypts identity evidence before storing it in MongoDB.
const crypto = require('node:crypto');
const mongoose = require('mongoose');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_RECORDING_BYTES = 8 * 1024 * 1024;
const MIME_SIGNATURES = {
  'image/jpeg': (buffer) => buffer.length >= 3
    && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  'image/png': (buffer) => buffer.length >= 8
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (buffer) => buffer.length >= 12
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP',
};

function getIdentityEncryptionKey() {
  const encoded = process.env.IDENTITY_DOCUMENT_ENCRYPTION_KEY;
  if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) return null;
  const key = Buffer.from(encoded, 'base64');
  return key.length === 32 && key.toString('base64') === encoded ? key : null;
}

function isIdentityVaultConfigured() {
  return Boolean(getIdentityEncryptionKey());
}

async function ensureIdentityEvidenceIndexes() {
  const collection = mongoose.connection.collection('identityevidences');
  let indexes;
  try {
    indexes = await collection.indexes();
  } catch (error) {
    if (error.code !== 26) throw error;
    indexes = [];
  }
  const legacyUniqueIndex = indexes.find((index) => index.unique
    && index.key.userId === 1
    && Object.keys(index.key).length === 1
    && !index.partialFilterExpression);
  if (legacyUniqueIndex) await collection.dropIndex(legacyUniqueIndex.name);

  await collection.updateMany(
    { status: { $exists: false } },
    { $set: { status: 'pending' } },
  );
  await collection.createIndex(
    { userId: 1, status: 1 },
    {
      unique: true,
      partialFilterExpression: { status: 'pending' },
      name: 'one_pending_identity_submission_per_user',
    },
  );
}

function encryptIdentityImage(file, key, label, documentKey) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length > MAX_IMAGE_BYTES) {
    const error = new Error('Each verification image must be no larger than 5 MB.');
    error.statusCode = 400;
    throw error;
  }
  const signatureMatches = MIME_SIGNATURES[file.mimetype];
  if (!signatureMatches || !signatureMatches(file.buffer)) {
    const error = new Error('Upload a valid JPG, PNG, or WebP image for each verification photo.');
    error.statusCode = 400;
    throw error;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(file.buffer), cipher.final()]);
  return {
    key: documentKey,
    label,
    mimeType: file.mimetype,
    byteLength: file.buffer.length,
    iv,
    authTag: cipher.getAuthTag(),
    ciphertext,
  };
}

// Encrypts a validated video recording with the same authenticated vault format as images.
function encryptIdentityRecording(file, key) {
  const validSignature = file && Buffer.isBuffer(file.buffer)
    && ((file.mimetype === 'video/webm'
      && file.buffer.length >= 4
      && file.buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
      || (file.mimetype === 'video/mp4'
        && file.buffer.length >= 12
        && file.buffer.toString('ascii', 4, 8) === 'ftyp'));
  if (!validSignature || file.buffer.length > MAX_RECORDING_BYTES) {
    const error = new Error('Upload a valid WebM or MP4 face-verification recording no larger than 8 MB.');
    error.statusCode = 400;
    throw error;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(file.buffer), cipher.final()]);
  return {
    key: 'face_video',
    label: 'Continuous face-verification recording',
    mimeType: file.mimetype,
    byteLength: file.buffer.length,
    iv,
    authTag: cipher.getAuthTag(),
    ciphertext,
  };
}

function storedBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value && typeof value.value === 'function') {
    const rawValue = value.value(true);
    if (Buffer.isBuffer(rawValue)) return rawValue;
  }
  if (value && Buffer.isBuffer(value.buffer)) {
    return value.buffer.subarray(0, value.position || value.buffer.length);
  }
  throw new TypeError('Stored verification evidence contains invalid binary data.');
}

function decryptIdentityImage(document, key) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, storedBuffer(document.iv));
  decipher.setAuthTag(storedBuffer(document.authTag));
  return Buffer.concat([decipher.update(storedBuffer(document.ciphertext)), decipher.final()]);
}

function encryptIdentityText(text, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return { ocrIv: iv, ocrAuthTag: cipher.getAuthTag(), ocrCiphertext: ciphertext };
}

function decryptIdentityText(analysis, key) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, storedBuffer(analysis.ocrIv));
  decipher.setAuthTag(storedBuffer(analysis.ocrAuthTag));
  return Buffer.concat([
    decipher.update(storedBuffer(analysis.ocrCiphertext)),
    decipher.final(),
  ]).toString('utf8');
}

module.exports = {
  MAX_IMAGE_BYTES,
  decryptIdentityText,
  decryptIdentityImage,
  encryptIdentityRecording,
  ensureIdentityEvidenceIndexes,
  encryptIdentityText,
  encryptIdentityImage,
  getIdentityEncryptionKey,
  isIdentityVaultConfigured,
};
