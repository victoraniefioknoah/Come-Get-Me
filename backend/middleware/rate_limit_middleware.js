// Keeps a broad API safety ceiling while allowing local development on loopback.
const rateLimit = require('express-rate-limit');

function shouldSkipLocalDevelopmentLimit(req, nodeEnv = process.env.NODE_ENV) {
  const address = String(req.ip || '').toLowerCase();
  const isLoopback = address === '127.0.0.1'
    || address === '::1'
    || address === '::ffff:127.0.0.1';
  return nodeEnv !== 'production' && isLoopback;
}

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: shouldSkipLocalDevelopmentLimit,
  message: { error: 'Too many requests. Please try again later.' },
});

module.exports = { apiLimiter, shouldSkipLocalDevelopmentLimit };
