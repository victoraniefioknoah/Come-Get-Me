// Bounds image and face-recording uploads before signature checks and storage.
const multer = require('multer');
const MAX_IDENTITY_RECORDING_BYTES = 20 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 6, fields: 3, fieldSize: 5000, parts: 9 },
  fileFilter(req, file, callback) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      const error = new Error('Upload a JPG, PNG, or WebP image.');
      error.statusCode = 400;
      return callback(error);
    }
    callback(null, true);
  },
});

const identityUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IDENTITY_RECORDING_BYTES, files: 4, fields: 7, fieldSize: 4000, parts: 12 },
  fileFilter(req, file, callback) {
    const imageType = ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype);
    const recordingType = file.fieldname === 'faceRecording'
      && ['video/mp4', 'video/webm'].includes(file.mimetype);
    if (!imageType && !recordingType) {
      const error = new Error('Verification images must be JPG, PNG, or WebP, and face recordings must be MP4 or WebM.');
      error.statusCode = 400;
      return callback(error);
    }
    callback(null, true);
  },
});

const messageMediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 1, fields: 3, fieldSize: 1000, parts: 4 },
  fileFilter(req, file, callback) {
    const type = file.mimetype.split(';', 1)[0].toLowerCase();
    const allowed = [
      'image/jpeg', 'image/png', 'image/webp',
      'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/aac',
      'video/mp4', 'video/webm',
    ];
    if (!allowed.includes(type)) {
      const error = new Error('Attach a supported picture, audio recording, or MP4/WebM video.');
      error.statusCode = 400;
      return callback(error);
    }
    file.mimetype = type;
    callback(null, true);
  },
});

module.exports = { identityUpload, messageMediaUpload, upload };
