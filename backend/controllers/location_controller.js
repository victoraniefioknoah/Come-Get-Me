// Exposes public, rate-limited geographic suggestions and consent-based location lookups.
const { asyncHandler } = require('../utils/helpers');
const {
  LocationLookupError,
  listCountries,
  listRegions,
  reverseGeocode,
  searchCities,
} = require('../services/location_service');
const {
  IpLocationLookupError,
  isPublicIp,
  lookupIpLocation,
} = require('../services/ip_location_service');

const ipLocationCache = new Map();
const ipLocationCacheTtlMs = 24 * 60 * 60 * 1000;
const ipLocationCacheLimit = 1000;

function countryCodeFromQuery(value) {
  return typeof value === 'string' && /^[A-Z]{2}$/i.test(value.trim())
    ? value.trim().toUpperCase()
    : '';
}

const getCountries = asyncHandler(async (req, res) => {
  res.json({ items: listCountries() });
});

function ipLookupTargetForRequest(req, environment = process.env.NODE_ENV) {
  if (environment !== 'production') return null;
  return isPublicIp(req.ip) ? req.ip : null;
}

const getIpLocation = asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const clientIp = ipLookupTargetForRequest(req);
  if (clientIp === null) {
    return res.json({ status: 'ip_unavailable' });
  }
  const cached = ipLocationCache.get(clientIp);
  if (cached && cached.expiresAt > Date.now()) return res.json(cached.location);
  if (cached) {
    clearTimeout(cached.timeout);
    ipLocationCache.delete(clientIp);
  }
  try {
    const location = await lookupIpLocation(clientIp);
    const cacheEntry = { location, expiresAt: Date.now() + ipLocationCacheTtlMs, timeout: null };
    cacheEntry.timeout = setTimeout(() => {
      if (ipLocationCache.get(clientIp) === cacheEntry) ipLocationCache.delete(clientIp);
    }, ipLocationCacheTtlMs);
    if (typeof cacheEntry.timeout.unref === 'function') cacheEntry.timeout.unref();
    ipLocationCache.set(clientIp, cacheEntry);
    while (ipLocationCache.size > ipLocationCacheLimit) {
      const oldestIp = ipLocationCache.keys().next().value;
      clearTimeout(ipLocationCache.get(oldestIp).timeout);
      ipLocationCache.delete(oldestIp);
    }
    return res.json(location);
  } catch (error) {
    if (!(error instanceof IpLocationLookupError)) throw error;
    const rateLimited = error.statusCode === 429;
    return res.status(rateLimited ? 429 : 503).json({
      error: rateLimited
        ? 'Location suggestions are temporarily limited. Please try again later or enter it yourself.'
        : 'We could not suggest a location right now. Please try again or enter it yourself.',
    });
  }
});

const getRegions = asyncHandler(async (req, res) => {
  const countryCode = countryCodeFromQuery(req.query.country);
  if (!countryCode) return res.status(400).json({ error: 'Choose a valid country first.' });
  const result = listRegions(countryCode);
  res.json({
    items: result.items,
    options: result.options,
    available: result.items.length > 0,
    callingCode: result.callingCode || '',
  });
});

const getCitySuggestions = asyncHandler(async (req, res) => {
  const countryCode = countryCodeFromQuery(req.query.country);
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const region = typeof req.query.region === 'string' ? req.query.region.trim() : '';
  if (!countryCode || query.length > 80 || region.length > 100) {
    return res.status(400).json({ error: 'Enter a valid country and city search.' });
  }
  const result = searchCities(countryCode, region, query);
  res.json({
    items: result.items,
    available: result.countryKnown,
    requiresRegion: result.requiresRegion,
  });
});

const reverseLocation = asyncHandler(async (req, res) => {
  const { consent, latitude, longitude } = req.body || {};
  if (consent !== true
    || typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return res.status(400).json({ error: 'A valid device location is required.' });
  }
  try {
    const location = await reverseGeocode(latitude, longitude);
    res.json(location);
  } catch (error) {
    if (!(error instanceof LocationLookupError)) throw error;
    res.status(503).json({ error: 'We could not look up your device location right now.' });
  }
});

module.exports = {
  getCountries,
  getCitySuggestions,
  getIpLocation,
  ipLookupTargetForRequest,
  getRegions,
  reverseLocation,
};
