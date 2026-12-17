// Looks up approximate network location server-to-server with provider fallbacks.
const { isIP } = require('node:net');
const { getCountryCallingCode, listCountries } = require('./location_service');

const providerBaseUrl = 'https://ipapi.co';
const requestTimeoutMs = 5000;

class IpLocationLookupError extends Error {
  constructor(statusCode = 503) {
    super('The IP location provider is unavailable or returned invalid data.');
    this.name = 'IpLocationLookupError';
    this.statusCode = statusCode;
  }
}

function isPublicIpv4(address) {
  const octets = address.split('.').map(Number);
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return false;
  }
  const [first, second, third] = octets;
  return !(
    first === 0
    || first === 10
    || first === 127
    || (first === 100 && second >= 64 && second <= 127)
    || (first === 169 && second === 254)
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 0 && (third === 0 || third === 2))
    || (first === 192 && second === 88 && third === 99)
    || (first === 192 && second === 168)
    || (first === 198 && (second === 18 || second === 19))
    || (first === 198 && second === 51 && third === 100)
    || (first === 203 && second === 0 && third === 113)
    || first >= 224
  );
}

function isPublicIp(value) {
  if (typeof value !== 'string') return false;
  const address = value.trim().toLowerCase();
  const version = isIP(address);
  if (version === 4) return isPublicIpv4(address);
  if (version !== 6) return false;
  if (address.startsWith('::ffff:')) {
    const mappedAddress = address.slice('::ffff:'.length);
    return isIP(mappedAddress) === 4 && isPublicIpv4(mappedAddress);
  }
  return /^[23]/.test(address)
    && !address.startsWith('2001:db8:')
    && !address.startsWith('2001:0:')
    && !address.startsWith('2001:10:')
    && !address.startsWith('2002:');
}

function providerUrls(clientIp) {
  if (!isPublicIp(clientIp)) throw new IpLocationLookupError();
  const address = clientIp.toLowerCase().startsWith('::ffff:')
    ? clientIp.slice('::ffff:'.length)
    : clientIp;
  return [
    `https://ipwho.is/${address}`,
    `${providerBaseUrl}/${address}/json`,
    `https://get.geojs.io/v1/ip/geo/${address}.json`,
  ];
}

function boundedText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function normalizeCallingCode(value) {
  const digits = typeof value === 'string' ? value.trim().replace(/^\+/, '') : '';
  return /^[1-9]\d{0,2}$/.test(digits) ? `+${digits}` : '';
}

function validCoordinate(value, minimum, maximum) {
  if (value === null || value === undefined || value === '') return null;
  const coordinate = Number(value);
  return Number.isFinite(coordinate) && coordinate >= minimum && coordinate <= maximum
    ? coordinate
    : null;
}

function normalizeProviderLocation(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || data.error === true || data.success === false || data.status === 'fail') {
    throw new IpLocationLookupError();
  }
  const countryCode = typeof (data.country_code || data.countryCode || data.country) === 'string'
    ? (data.country_code || data.countryCode || data.country).trim().toUpperCase()
    : '';
  const country = listCountries().find((entry) => entry.code === countryCode);
  if (!/^[A-Z]{2}$/.test(countryCode) || !country) throw new IpLocationLookupError();

  const regionValue = data.regionName || data.region;
  const regionCodeValue = data.region_code || (data.regionName ? data.region : '');
  const postalValue = data.postal || data.zip;
  const callingValue = data.country_calling_code
    || (data.calling && data.calling.code)
    || data.calling_code;
  const latitude = validCoordinate(data.latitude, -90, 90);
  const longitude = validCoordinate(data.longitude, -180, 180);

  return {
    country_code: countryCode,
    region: boundedText(regionValue, 100),
    region_code: boundedText(regionCodeValue, 20),
    city: boundedText(data.city, 100),
    postal: boundedText(postalValue, 20),
    country_calling_code: normalizeCallingCode(callingValue)
      || getCountryCallingCode(countryCode),
    latitude,
    longitude,
  };
}

async function lookupIpLocation(clientIp, fetcher = global.fetch) {
  const urls = providerUrls(clientIp);
  if (typeof fetcher !== 'function') throw new IpLocationLookupError();

  let sawRateLimit = false;
  for (const url of urls) {
    let response;
    try {
      response = await fetcher(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch {
      continue;
    }
    if (!response || !response.ok) {
      if (response && response.status === 429) sawRateLimit = true;
      continue;
    }

    let data;
    try {
      data = await response.json();
    } catch {
      continue;
    }
    if (data && data.error === true && /rate.?limit/i.test(String(data.reason || ''))) {
      sawRateLimit = true;
      continue;
    }
    try {
      return normalizeProviderLocation(data);
    } catch {
      continue;
    }
  }
  throw new IpLocationLookupError(sawRateLimit ? 429 : 503);
}

module.exports = {
  IpLocationLookupError,
  isPublicIp,
  lookupIpLocation,
  normalizeProviderLocation,
};
