// Resolves saved registration locations using only the local GeoNames coordinate database.
const path = require('node:path');
const Database = require('better-sqlite3');
const { listCountries } = require('./location_service');

const geonamesDatabase = new Database(
  path.join(__dirname, '..', 'data', 'geonames.sqlite'),
  { readonly: true, fileMustExist: true },
);
function coordinateExpression(table, column) {
  const columns = geonamesDatabase.pragma(`table_info(${table})`);
  return columns.some((entry) => entry.name === `${column}_e4`)
    ? `${table}.${column}_e4 / 10000.0`
    : `${table}.${column}`;
}

const countries = listCountries();
const countryCodes = new Set(countries.map((country) => country.code));
const countryNameKeys = new Map(countries.map((country) => [normalizeText(country.name), country.code]));
const postalMatches = geonamesDatabase.prepare(`
  SELECT postal_codes.country_code, postal_codes.postal_code_key,
    postal_codes.place_name_key, postal_codes.admin1_code,
    ${coordinateExpression('postal_codes', 'latitude')} AS latitude,
    ${coordinateExpression('postal_codes', 'longitude')} AS longitude,
    postal_codes.accuracy,
    admin1_regions.name_key AS region_name_key,
    admin1_regions.ascii_name_key AS region_ascii_name_key
  FROM postal_codes
  LEFT JOIN admin1_regions
    ON admin1_regions.country_code = postal_codes.country_code
    AND admin1_regions.region_code = postal_codes.admin1_code
  WHERE postal_codes.country_code = ? AND postal_codes.postal_code_key = ?
  ORDER BY postal_codes.accuracy DESC, postal_codes.place_name_key
  LIMIT 30
`);
const placeMatches = geonamesDatabase.prepare(`
  WITH matching_places AS (
    SELECT geoname_id, name_key, ascii_name_key, country_code, admin1_code,
      ${coordinateExpression('places', 'latitude')} AS latitude,
      ${coordinateExpression('places', 'longitude')} AS longitude,
      population
    FROM places
    WHERE country_code = ? AND name_key = ?
    UNION
    SELECT geoname_id, name_key, ascii_name_key, country_code, admin1_code,
      ${coordinateExpression('places', 'latitude')} AS latitude,
      ${coordinateExpression('places', 'longitude')} AS longitude,
      population
    FROM places
    WHERE country_code = ? AND ascii_name_key = ?
  )
  SELECT matching_places.*, admin1_regions.name_key AS region_name_key,
    admin1_regions.ascii_name_key AS region_ascii_name_key
  FROM matching_places
  LEFT JOIN admin1_regions
    ON admin1_regions.country_code = matching_places.country_code
    AND admin1_regions.region_code = matching_places.admin1_code
  ORDER BY matching_places.population DESC
  LIMIT 30
`);
const regionMatches = geonamesDatabase.prepare(`
  SELECT region_code,
    ${coordinateExpression('admin1_regions', 'latitude')} AS latitude,
    ${coordinateExpression('admin1_regions', 'longitude')} AS longitude
  FROM admin1_regions
  WHERE country_code = ?
    AND (name_key = ? OR ascii_name_key = ? OR UPPER(region_code) = ?)
    AND latitude IS NOT NULL AND longitude IS NOT NULL
  LIMIT 5
`);

function normalizeText(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .trim().toLocaleLowerCase('en');
}

function normalizeRegionName(value) {
  return normalizeText(value).replace(
    /\s+(?:state|province|territory|region|county|prefecture|district|governorate|department)$/i,
    '',
  );
}

function validCoordinates(latitudeValue, longitudeValue) {
  if ([latitudeValue, longitudeValue].some((value) => (
    value === null || value === undefined
    || (typeof value !== 'number' && typeof value !== 'string')
    || (typeof value === 'string' && !value.trim())
  ))) return null;
  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

function countryCodeFor(value) {
  const country = String(value || '').trim();
  if (/^[A-Za-z]{2}$/.test(country) && countryCodes.has(country.toUpperCase())) {
    return country.toUpperCase();
  }
  return countryNameKeys.get(normalizeText(country)) || '';
}

function coordinateResult(latitude, longitude, source) {
  const coordinates = validCoordinates(latitude, longitude);
  return coordinates ? { ...coordinates, source, approximate: true } : null;
}

function matchesRegion(record, regionName) {
  const regionKey = normalizeRegionName(regionName);
  if (!regionKey) return false;
  const regionCode = String(regionName).trim().toUpperCase();
  const regionCodeSuffix = regionCode.startsWith(`${record.country_code}-`)
    ? regionCode.slice(record.country_code.length + 1)
    : regionCode;
  return normalizeRegionName(record.region_name_key) === regionKey
    || normalizeRegionName(record.region_ascii_name_key) === regionKey
    || String(record.admin1_code || '').toUpperCase() === regionCodeSuffix;
}

function resolvePostalCoordinates(countryCode, postalCode, cityName, regionName) {
  const postalKey = String(postalCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!postalKey) return null;
  const keys = [postalKey];
  if (countryCode === 'US' && /^\d{9}$/.test(postalKey)) keys.push(postalKey.slice(0, 5));
  for (const key of keys) {
    let matches = postalMatches.all(countryCode, key);
    if (!matches.length) {
      for (let length = key.length - 1; length >= 2 && !matches.length; length -= 1) {
        matches = postalMatches.all(countryCode, key.slice(0, length));
      }
    }
    if (!matches.length) continue;
    const cityKey = normalizeText(cityName);
    const regionKey = normalizeText(regionName);
    const locationMatches = matches.filter((record) => (
      (!cityKey || record.place_name_key === cityKey)
      && (!regionKey || matchesRegion(record, regionName))
    ));
    const candidates = locationMatches.length ? locationMatches : matches;
    const highestAccuracy = candidates[0].accuracy;
    const bestCandidates = candidates.filter((record) => record.accuracy === highestAccuracy);
    const uniqueCoordinates = new Map(bestCandidates.map((record) => (
      [`${record.latitude},${record.longitude}`, record]
    )));
    if (uniqueCoordinates.size !== 1) continue;
    const [{ latitude, longitude }] = uniqueCoordinates.values();
    return coordinateResult(latitude, longitude, 'postal');
  }
  return null;
}

function resolveCityCoordinates(countryCode, cityName, regionName) {
  const cityKey = normalizeText(cityName);
  if (!cityKey) return null;
  const alias = countryCode === 'US' && cityKey === 'new york' ? 'new york city' : cityKey;
  const matches = placeMatches.all(countryCode, alias, countryCode, alias);
  if (!matches.length) return null;
  const regionKey = normalizeText(regionName);
  if (regionKey) {
    const regionMatchesForCity = matches.filter((record) => matchesRegion(record, regionName));
    if (!regionMatchesForCity.length) return null;
    const [{ latitude, longitude }] = regionMatchesForCity;
    return coordinateResult(latitude, longitude, 'city');
  }
  if (matches.length !== 1) return null;
  const [{ latitude, longitude }] = matches;
  return coordinateResult(latitude, longitude, 'city');
}

function resolveRegionCoordinates(countryCode, regionName) {
  const regionKey = normalizeRegionName(regionName);
  if (!regionKey) return null;
  const regionCode = String(regionName).trim().toUpperCase();
  const regionCodeSuffix = regionCode.startsWith(`${countryCode}-`)
    ? regionCode.slice(countryCode.length + 1)
    : regionCode;
  const matches = regionMatches.all(
    countryCode,
    regionKey,
    regionKey,
    regionCodeSuffix,
  );
  if (matches.length !== 1) return null;
  const [{ latitude, longitude }] = matches;
  return coordinateResult(latitude, longitude, 'region');
}

function resolveProfileCoordinates(profile) {
  if (!profile || typeof profile !== 'object') return null;
  const countryCode = countryCodeFor(profile.country);
  if (countryCode) {
    const postalCoordinates = resolvePostalCoordinates(
      countryCode,
      profile.postalCode,
      profile.city,
      profile.region,
    );
    if (postalCoordinates) return postalCoordinates;
  }

  const cityAndRegion = countryCode && profile.city && profile.region
    ? resolveCityCoordinates(countryCode, profile.city, profile.region)
    : null;
  if (cityAndRegion) return cityAndRegion;

  const ipCoordinates = validCoordinates(profile.ipLocationLatitude, profile.ipLocationLongitude);
  if (ipCoordinates) return { ...ipCoordinates, source: 'ip', approximate: true };

  const savedCity = countryCode && !profile.region
    ? resolveCityCoordinates(countryCode, profile.city, '')
    : null;
  if (savedCity) return savedCity;

  const savedCoordinates = validCoordinates(profile.locationLatitude, profile.locationLongitude);
  if (savedCoordinates) return { ...savedCoordinates, source: 'saved', approximate: true };

  return countryCode ? resolveRegionCoordinates(countryCode, profile.region) : null;
}

function toGeoJsonPoint(coordinates) {
  if (!coordinates || !['postal', 'city', 'region', 'ip', 'saved'].includes(coordinates.source)) {
    return null;
  }
  const valid = validCoordinates(coordinates.latitude, coordinates.longitude);
  if (!valid) return null;
  return {
    type: 'Point',
    coordinates: [valid.longitude, valid.latitude],
  };
}

function locationFields(coordinates) {
  const point = toGeoJsonPoint(coordinates);
  if (!point) return null;
  return {
    location: point,
    locationLatitude: point.coordinates[1],
    locationLongitude: point.coordinates[0],
    locationSource: coordinates.source,
  };
}

module.exports = {
  countryCodeFor,
  locationFields,
  resolveProfileCoordinates,
  toGeoJsonPoint,
};
