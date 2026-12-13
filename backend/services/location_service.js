// Provides country-scoped local suggestions and privacy-limited location lookups.
const { createHash } = require('node:crypto');
const path = require('node:path');
const Database = require('better-sqlite3');
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');

const locationDatabase = new Database(
  path.join(__dirname, '..', 'data', 'locations.sqlite'),
  { readonly: true, fileMustExist: true },
);
const cacheDurationMs = 30 * 60 * 1000;
const cacheLimit = 500;
const reverseRequestIntervalMs = 1000;
const reverseCache = new Map();
const cityCoordinateCache = new Map();
const countriesByCode = locationDatabase.prepare(
  'SELECT code, name, calling_code AS callingCode FROM countries WHERE code = ?',
);
const allCountries = locationDatabase.prepare(
  'SELECT code, name, calling_code AS callingCode FROM countries ORDER BY name_key',
);
const regionsByCountry = locationDatabase.prepare(
  `SELECT id, name, iso_code AS isoCode, unassigned
   FROM regions WHERE country_code = ? ORDER BY name_key`,
);
const regionsByName = locationDatabase.prepare(
  'SELECT id FROM regions WHERE country_code = ? AND name_key = ? AND unassigned = 0',
);
const regionCountByCountry = locationDatabase.prepare(
  'SELECT COUNT(*) AS count FROM regions WHERE country_code = ? AND unassigned = 0',
);
const locationMetadata = locationDatabase.prepare(
  'SELECT key, value FROM dataset_meta',
);
const cityPrefixSearch = locationDatabase.prepare(
  `SELECT MIN(name) AS name FROM settlements
   WHERE country_code = ? AND name_key >= ? AND name_key < ?
   GROUP BY name_key ORDER BY name_key LIMIT 20`,
);
let reverseQueue = Promise.resolve();
let queuedReverseRequests = 0;
let lastReverseRequestAt = 0;

class LocationLookupError extends Error {
  constructor() {
    super('The location lookup is unavailable.');
    this.name = 'LocationLookupError';
  }
}

function normalizeText(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .trim().toLocaleLowerCase('en');
}

function prefixUpperBound(prefix) {
  const characters = Array.from(prefix);
  for (let index = characters.length - 1; index >= 0; index -= 1) {
    const codePoint = characters[index].codePointAt(0);
    if (codePoint < 0x10ffff) {
      return `${characters.slice(0, index).join('')}${String.fromCodePoint(codePoint + 1)}`;
    }
  }
  return '';
}

function normalizeCountryCode(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function getCountry(countryCode) {
  const code = normalizeCountryCode(countryCode);
  return /^[A-Z]{2}$/.test(code) ? countriesByCode.get(code) || null : null;
}

function listCountries() {
  return allCountries.all();
}

function getDatasetMetadata() {
  return Object.fromEntries(locationMetadata.all().map(({ key, value }) => [key, value]));
}

function callingCodeFor(country) {
  return typeof country.callingCode === 'string' ? country.callingCode : '';
}

function getCountryCallingCode(countryCode) {
  const country = getCountry(countryCode);
  return country ? callingCodeFor(country) : '';
}

function isPhoneNumberForCountry(phoneNumber, countryCode) {
  const parsed = parsePhoneNumberFromString(String(phoneNumber || ''), normalizeCountryCode(countryCode));
  if (!parsed || !parsed.isValid() || parsed.number !== phoneNumber
    || parsed.country !== normalizeCountryCode(countryCode)) return false;
  const type = parsed.getType();
  return Boolean(
    !type || type === 'MOBILE' || type === 'FIXED_LINE_OR_MOBILE'
  );
}

function listRegions(countryCode) {
  const code = normalizeCountryCode(countryCode);
  const country = getCountry(code);
  if (!country) return { countryKnown: false, items: [] };
  const options = regionsByCountry.all(code)
    .filter((region) => !region.unassigned)
    .map(({ id, name, isoCode }) => ({ id, name, code: isoCode }));
  return {
    countryKnown: true,
    items: options.map(({ name }) => name),
    options,
    callingCode: callingCodeFor(country),
  };
}

function searchCities(countryCode, region, query) {
  const code = normalizeCountryCode(countryCode);
  const country = getCountry(code);
  if (!country) return { countryKnown: false, requiresRegion: false, items: [] };

  const hasRegions = regionCountByCountry.get(code).count > 0;
  if (hasRegions && !region) {
    return { countryKnown: true, requiresRegion: true, items: [] };
  }
  if (!hasRegions && region) {
    return { countryKnown: true, requiresRegion: false, items: [] };
  }

  const search = normalizeText(query);
  if (search.length < 2) {
    return { countryKnown: true, requiresRegion: false, items: [] };
  }

  let regionIds = [];
  if (hasRegions) {
    regionIds = regionsByName.all(code, normalizeText(region));
    if (!regionIds.length) return { countryKnown: true, requiresRegion: false, items: [] };
  }
  const upperBound = prefixUpperBound(search);
  if (!upperBound) return { countryKnown: true, requiresRegion: false, items: [] };
  let items;
  if (regionIds.length) {
    const placeholders = regionIds.map(() => '?').join(', ');
    const statement = locationDatabase.prepare(
      `SELECT MIN(name) AS name FROM settlements
       WHERE country_code = ? AND region_id IN (${placeholders})
       AND name_key >= ? AND name_key < ?
       GROUP BY name_key ORDER BY name_key LIMIT 20`,
    );
    items = statement.all(code, ...regionIds.map(({ id }) => id), search, upperBound)
      .map(({ name }) => name);
  } else {
    items = cityPrefixSearch.all(code, search, upperBound).map(({ name }) => name);
  }
  return { countryKnown: true, requiresRegion: false, items };
}

function cacheGet(cache, key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function cacheSet(cache, key, value) {
  if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expiresAt: Date.now() + cacheDurationMs });
}

function hashKey(value) {
  return createHash('sha256').update(value).digest('hex');
}

function getGeocoderBaseUrl() {
  const configured = process.env.LOCATION_GEOCODER_BASE_URL;
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') return '';
  return 'https://photon.komoot.io';
}

async function fetchJson(url, headers = {}) {
  let response;
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json', ...headers },
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    throw new LocationLookupError();
  }
  if (!response.ok) throw new LocationLookupError();
  try {
    return await response.json();
  } catch {
    throw new LocationLookupError();
  }
}

function boundedText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function mapReverseResult(data) {
  const properties = data && Array.isArray(data.features)
    ? data.features.find((feature) => feature && feature.properties)?.properties
    : null;
  if (!properties) throw new LocationLookupError();

  const countryCode = normalizeCountryCode(properties.countrycode);
  const country = boundedText(
    getCountry(countryCode)?.name || properties.country,
    100,
  );
  if (!/^[A-Z]{2}$/.test(countryCode) || !country) throw new LocationLookupError();

  const placeTypes = new Set(['city', 'town', 'village', 'municipality', 'hamlet']);
  const namedPlace = properties.osm_key === 'place' && placeTypes.has(properties.osm_value)
    ? properties.name
    : '';
  return {
    country,
    countryCode,
    region: boundedText(properties.state || properties.region || properties.province, 100),
    city: boundedText(
      properties.city || properties.town || properties.village || properties.municipality
        || properties.hamlet || properties.locality || namedPlace,
      100,
    ),
    postalCode: boundedText(properties.postcode, 20),
  };
}

function expectedCountryCode(countryName) {
  const normalized = normalizeCountryCode(countryName);
  if (/^[A-Z]{2}$/.test(normalized)) return normalized;
  const country = allCountries.all().find((entry) => (
    normalizeText(entry.name) === normalizeText(countryName)
  ));
  return country ? country.code : '';
}

function mapCityCoordinates(data, cityName, regionName, countryName) {
  const countryCode = expectedCountryCode(countryName);
  const normalizedCity = normalizeText(cityName);
  const features = data && Array.isArray(data.features) ? data.features : [];
  const matches = features.flatMap((feature) => {
    const properties = feature && feature.properties;
    const coordinates = feature && feature.geometry && feature.geometry.coordinates;
    if (!properties || !Array.isArray(coordinates) || coordinates.length < 2) return [];
    if (!/^[A-Z]{2}$/.test(normalizeCountryCode(properties.countrycode))
      || (countryCode && normalizeCountryCode(properties.countrycode) !== countryCode)) return [];
    const names = [properties.city, properties.name, properties.locality]
      .filter((name) => typeof name === 'string')
      .map(normalizeText);
    if (!names.includes(normalizedCity)) return [];
    const longitude = Number(coordinates[0]);
    const latitude = Number(coordinates[1]);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return [];
    const region = boundedText(properties.state || properties.region || properties.province, 100);
    return [{
      latitude,
      longitude,
      regionMatch: !regionName || normalizeText(region) === normalizeText(regionName),
      regionKnown: Boolean(region),
    }];
  });
  const regionMatches = matches.filter((match) => match.regionMatch);
  if (regionMatches.length) {
    const [{ latitude, longitude }] = regionMatches;
    return { latitude, longitude };
  }
  if (regionName) {
    const matchesWithoutRegion = matches.filter((match) => !match.regionKnown);
    if (matchesWithoutRegion.length === 1) {
      const [{ latitude, longitude }] = matchesWithoutRegion;
      return { latitude, longitude };
    }
    return null;
  }
  if (matches.length !== 1) return null;
  const [{ latitude, longitude }] = matches;
  return { latitude, longitude };
}

async function geocodeCityLocation(cityName, regionName, countryName) {
  const city = boundedText(cityName, 100);
  const region = boundedText(regionName, 100);
  const country = boundedText(countryName, 100);
  if (!city || !country) return null;
  const cacheKey = hashKey(`${normalizeText(city)}|${normalizeText(region)}|${normalizeText(country)}`);
  const cached = cacheGet(cityCoordinateCache, cacheKey);
  if (cached) return cached;

  const baseUrl = getGeocoderBaseUrl();
  if (!baseUrl) throw new LocationLookupError();
  let url;
  try {
    url = new URL('/api/', baseUrl);
  } catch {
    throw new LocationLookupError();
  }
  url.searchParams.set('q', [city, region, country].filter(Boolean).join(', '));
  url.searchParams.set('limit', '10');
  url.searchParams.set('lang', 'en');
  const coordinates = mapCityCoordinates(await fetchJson(url), city, region, country);
  if (coordinates) cacheSet(cityCoordinateCache, cacheKey, coordinates);
  return coordinates;
}

function distanceBetweenCoordinatesKm(first, second) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDifference = radians(second.latitude - first.latitude);
  const longitudeDifference = radians(second.longitude - first.longitude);
  const firstLatitude = radians(first.latitude);
  const secondLatitude = radians(second.latitude);
  const haversine = Math.min(1, Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(firstLatitude) * Math.cos(secondLatitude)
      * Math.sin(longitudeDifference / 2) ** 2);
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

async function reverseGeocode(latitude, longitude) {
  const roundedLatitude = Math.round(latitude * 1000) / 1000;
  const roundedLongitude = Math.round(longitude * 1000) / 1000;
  const cacheKey = hashKey(`${roundedLatitude.toFixed(3)},${roundedLongitude.toFixed(3)}`);
  const cached = cacheGet(reverseCache, cacheKey);
  if (cached) return cached;

  const baseUrl = getGeocoderBaseUrl();
  if (!baseUrl || queuedReverseRequests >= 8) throw new LocationLookupError();
  queuedReverseRequests += 1;

  const request = reverseQueue.then(async () => {
    const waitMs = Math.max(0, reverseRequestIntervalMs - (Date.now() - lastReverseRequestAt));
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
    lastReverseRequestAt = Date.now();

    let url;
    try {
      url = new URL('/reverse', baseUrl);
    } catch {
      throw new LocationLookupError();
    }
    url.searchParams.set('lat', String(roundedLatitude));
    url.searchParams.set('lon', String(roundedLongitude));
    url.searchParams.set('lang', 'en');

    const headers = {
      'User-Agent': process.env.LOCATION_GEOCODER_USER_AGENT || 'ComeGetMe/1.0',
    };
    if (process.env.LOCATION_GEOCODER_API_KEY) {
      headers.Authorization = `Bearer ${process.env.LOCATION_GEOCODER_API_KEY}`;
    }
    const result = mapReverseResult(await fetchJson(url, headers));
    cacheSet(reverseCache, cacheKey, result);
    return result;
  });
  reverseQueue = request.catch(() => {});
  try {
    return await request;
  } finally {
    queuedReverseRequests -= 1;
  }
}

module.exports = {
  LocationLookupError,
  getDatasetMetadata,
  getCountryCallingCode,
  geocodeCityLocation,
  isPhoneNumberForCountry,
  listCountries,
  listRegions,
  distanceBetweenCoordinatesKm,
  reverseGeocode,
  searchCities,
};
