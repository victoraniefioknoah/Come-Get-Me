// Applies stricter public limits to the non-account location helpers.
const express = require('express');
const rateLimit = require('express-rate-limit');
const {
  getCountries,
  getCitySuggestions,
  getIpLocation,
  getRegions,
  reverseLocation,
} = require('../controllers/location_controller');

const router = express.Router();
const searchLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Location suggestions are temporarily limited. Please try again shortly.' },
});
const reverseLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 4,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Location lookup is temporarily limited. Please try again shortly.' },
});
const ipLookupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Location suggestions are temporarily limited. Please try again shortly.' },
});
router.get('/ip', ipLookupLimiter, getIpLocation);
router.get('/regions', searchLimiter, getRegions);
router.get('/countries', searchLimiter, getCountries);
router.get('/cities', searchLimiter, getCitySuggestions);
router.post('/reverse', reverseLimiter, reverseLocation);

module.exports = router;
