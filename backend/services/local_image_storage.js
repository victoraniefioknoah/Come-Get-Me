// Validates image signatures and stores member and post images under private upload paths.
const { randomUUID } = require('node:crypto');
const { mkdir, unlink, writeFile } = require('node:fs/promises');
const path = require('node:path');

const uploadDirectory = process.env.UPLOAD_DIRECTORY
  ? path.resolve(process.env.UPLOAD_DIRECTORY)
  : path.resolve(__dirname, '..', '..', 'uploads');
const postImageDirectory = path.join(uploadDirectory, 'posts');
const profileImageDirectory = path.join(uploadDirectory, 'profiles');
const allowedTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

function getImageFormat(file) {
  const extension = file && allowedTypes.get(file.mimetype);
  const buffer = file && file.buffer;
  // Require a file signature that matches the declared type before storage.
  const validSignature = buffer && (
    (extension === 'jpg' && buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
    || (extension === 'png'
      && buffer.length >= 8
      && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    || (extension === 'webp'
      && buffer.length >= 12
      && buffer.toString('ascii', 0, 4) === 'RIFF'
      && buffer.toString('ascii', 8, 12) === 'WEBP')
  );
  if (!validSignature) {
    const error = new Error('Upload a valid JPG, PNG, or WebP image.');
    error.statusCode = 400;
    throw error;
  }
  return extension;
}

async function storePostImage(file) {
  const extension = getImageFormat(file);
  await mkdir(postImageDirectory, { recursive: true });
  const fileName = `${randomUUID()}.${extension}`;
  await writeFile(path.join(postImageDirectory, fileName), file.buffer, { flag: 'wx', mode: 0o640 });
  return fileName;
}

function resolvePostImagePath(fileName) {
  if (typeof fileName !== 'string' || !/^[a-f\d-]{36}\.(?:jpg|png|webp)$/i.test(fileName)) {
    const error = new Error('That post image is not available.');
    error.statusCode = 404;
    throw error;
  }
  return path.join(postImageDirectory, fileName);
}

async function removePostImage(fileName) {
  if (!fileName) return;
  try {
    await unlink(resolvePostImagePath(fileName));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function storeProfileImage(file) {
  const extension = getImageFormat(file);
  await mkdir(profileImageDirectory, { recursive: true });
  const fileName = `${randomUUID()}.${extension}`;
  await writeFile(path.join(profileImageDirectory, fileName), file.buffer, { flag: 'wx', mode: 0o640 });
  return fileName;
}

function resolveProfileImagePath(fileName) {
  if (typeof fileName !== 'string' || !/^[a-f\d-]{36}\.(?:jpg|png|webp)$/i.test(fileName)) {
    const error = new Error('That profile photo is not available.');
    error.statusCode = 404;
    throw error;
  }
  return path.join(profileImageDirectory, fileName);
}

async function removeProfileImage(fileName) {
  if (!fileName) return;
  try {
    await unlink(resolveProfileImagePath(fileName));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

module.exports = {
  getImageFormat,
  removePostImage,
  removeProfileImage,
  resolvePostImagePath,
  resolveProfileImagePath,
  storePostImage,
  storeProfileImage,
};
