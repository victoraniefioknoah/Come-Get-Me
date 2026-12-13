// Converts missing routes and known request failures into consistent API responses.
function notFoundHandler(req, res, next) {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'We could not find what you were looking for.' });
  }
  next();
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error.code === 'LIMIT_FILE_SIZE') {
    const message = error.field === 'faceRecording'
      ? 'Face recordings must be 8 MB or smaller.'
      : error.field === 'media'
        ? 'Message attachments must be 12 MB or smaller.'
      : 'Uploaded images must be 5 MB or smaller.';
    return res.status(413).json({ error: message });
  }
  if (error.name === 'MulterError' || error.statusCode === 400) {
    const message = error.name === 'MulterError'
      ? 'We could not accept that file. Check its type and size, then try again.'
      : 'Please check the information you provided.';
    return res.status(400).json({ error: message });
  }
  if (error.statusCode === 404 || error.status === 404) {
    return res.status(404).json({ error: 'The requested content is not available.' });
  }
  if (error.code === 11000) {
    return res.status(409).json({ error: 'This record already exists.' });
  }
  if (error.name === 'ValidationError') {
    return res.status(400).json({ error: 'Please check the information you provided.' });
  }
  console.error(error);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

module.exports = { errorHandler, notFoundHandler };
