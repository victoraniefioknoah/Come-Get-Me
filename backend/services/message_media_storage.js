// Stores conversation attachments outside MongoDB and validates bytes before writing.
const { randomUUID } = require('node:crypto');
const { mkdir, unlink, writeFile } = require('node:fs/promises');
const path = require('node:path');

const mediaDirectory = path.join(
  process.env.UPLOAD_DIRECTORY
    ? path.resolve(process.env.UPLOAD_DIRECTORY)
    : path.resolve(__dirname, '..', '..', 'uploads'),
  'messages',
);

function getMessageMediaType(file) {
  const mimeType = file && typeof file.mimetype === 'string'
    ? file.mimetype.split(';', 1)[0].toLowerCase()
    : '';
  const buffer = file && file.buffer;
  const validSignature = buffer && (
    (mimeType === 'image/jpeg'
      && buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
    || (mimeType === 'image/png'
      && buffer.length >= 8
      && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    || (mimeType === 'image/webp'
      && buffer.length >= 12
      && buffer.toString('ascii', 0, 4) === 'RIFF'
      && buffer.toString('ascii', 8, 12) === 'WEBP')
    || (mimeType === 'audio/webm'
      && buffer.length >= 4
      && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
    || (mimeType === 'audio/mp4'
      && buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp')
    || (mimeType === 'audio/ogg'
      && buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'OggS')
    || (mimeType === 'audio/aac'
      && buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xf6) === 0xf0)
    || (mimeType === 'video/webm'
      && buffer.length >= 4
      && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
    || (mimeType === 'video/mp4'
      && buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp')
  );
  if (!validSignature) {
    const error = new Error('The attachment content does not match a supported picture, audio, or video format.');
    error.statusCode = 400;
    throw error;
  }
  return mimeType;
}

async function storeMessageMedia(file) {
  const mimeType = getMessageMediaType(file);
  const extension = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'audio/webm': 'webm',
    'audio/mp4': 'm4a',
    'audio/ogg': 'ogg',
    'audio/aac': 'aac',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
  }[mimeType];
  await mkdir(mediaDirectory, { recursive: true });
  const fileName = `${randomUUID()}.${extension}`;
  await writeFile(path.join(mediaDirectory, fileName), file.buffer, { flag: 'wx', mode: 0o640 });
  return { fileName, mimeType };
}

function resolveMessageMediaPath(fileName) {
  if (typeof fileName !== 'string' || !/^[a-f\d-]{36}\.(?:jpg|png|webp|webm|m4a|ogg|aac|mp4)$/i.test(fileName)) {
    const error = new Error('That message attachment is not available.');
    error.statusCode = 404;
    throw error;
  }
  return path.join(mediaDirectory, fileName);
}

async function removeMessageMedia(fileName) {
  if (!fileName) return;
  try {
    await unlink(resolveMessageMediaPath(fileName));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

module.exports = {
  getMessageMediaType,
  removeMessageMedia,
  resolveMessageMediaPath,
  storeMessageMedia,
};
