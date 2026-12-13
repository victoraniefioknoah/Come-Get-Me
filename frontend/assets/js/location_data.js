// Shares one browser-native ISO country list and lookup helpers across profile flows.
(() => {
  const displayNames = new Intl.DisplayNames(['en'], { type: 'region' });
  const excludedCodes = new Set(['EU', 'EZ', 'UN', 'XA', 'XB', 'ZZ']);
  const placeDbCountries = typeof window !== 'undefined' && Array.isArray(window.CGM_PLACEDB_COUNTRIES)
    ? window.CGM_PLACEDB_COUNTRIES
    : [];
  const countries = placeDbCountries
    .filter((country) => country && /^[A-Z]{2}$/.test(country.code) && country.name)
    .map(({ code, name }) => ({ code, name }));

  if (!countries.length) {
    for (let first = 65; first <= 90; first += 1) {
      for (let second = 65; second <= 90; second += 1) {
        const code = String.fromCharCode(first, second);
        if (excludedCodes.has(code)) continue;
        const name = displayNames.of(code);
        if (name && name !== code) countries.push({ code, name });
      }
    }
  }

  countries.sort((first, second) => first.name.localeCompare(second.name, 'en'));
  const countryList = Object.freeze(countries.map((country) => Object.freeze(country)));

  function normalize(value) {
    return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .trim().toLocaleLowerCase('en');
  }

  function displayRegionName(value) {
    return typeof value === 'string' ? value.trim().replace(/\s+region$/i, '') : '';
  }

  function normalizeCallingCode(value) {
    const digits = typeof value === 'string' ? value.trim().replace(/^\+/, '') : '';
    return /^[1-9]\d{0,2}$/.test(digits) ? `+${digits}` : '';
  }

  function countryCodeFromLocationData(data, availableCountries) {
    const explicitCode = typeof data.country_code === 'string' && data.country_code.trim()
      ? data.country_code.trim()
      : typeof data.countryCode === 'string' && data.countryCode.trim()
        ? data.countryCode.trim()
        : '';
    if (explicitCode) return explicitCode.toUpperCase();

    const country = typeof (data.countryName || data.country) === 'string'
      ? (data.countryName || data.country).trim()
      : '';
    if (/^[a-z]{2}$/i.test(country)) return country.toUpperCase();
    const matchingCountry = availableCountries.find((entry) => normalize(entry.name) === normalize(country));
    return matchingCountry ? matchingCountry.code : '';
  }

  function normalizeIpLocation(data, availableCountries = countryList) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    if (data.success === false || data.error === true) return null;
    const countryCode = countryCodeFromLocationData(data, availableCountries);
    const coverageStatus = typeof data.status === 'string' ? data.status : '';
    const source = typeof data.source === 'string' ? data.source : '';
    if (!/^[A-Z]{2}$/.test(countryCode)
      || !availableCountries.some((country) => country.code === countryCode)) {
      return ['no_coverage', 'ip_unavailable', 'lookup_unavailable'].includes(coverageStatus)
        ? { coverageStatus, source }
        : null;
    }

    return {
      countryCode,
      region: typeof data.region === 'string' ? data.region.trim().slice(0, 100) : '',
      regionCode: typeof (data.regionCode || data.region_code) === 'string'
        ? (data.regionCode || data.region_code).trim().slice(0, 20)
        : '',
      city: typeof data.city === 'string' ? data.city.trim().slice(0, 100) : '',
      postalCode: typeof (data.postalCode || data.postal) === 'string'
        ? (data.postalCode || data.postal).trim().slice(0, 20)
        : '',
      countryCallingCode: normalizeCallingCode(
        data.callingCode || data.countryCallingCode || data.country_calling_code || data.calling_code,
      ),
      coverageStatus: coverageStatus || 'matched',
      source: source || 'ipapi.co',
    };
  }

  function findCountryOption(options, countryCode, availableCountries = countryList) {
    if (!options || typeof options.length !== 'number'
      || !/^[A-Z]{2}$/.test(String(countryCode || '').toUpperCase())) return null;
    const code = String(countryCode).toUpperCase();
    const country = availableCountries.find((entry) => entry.code === code);
    if (!country) return null;
    const countryName = normalize(country.name);
    return Array.from(options).find((option) => (
      String(option.value || '').trim().toUpperCase() === code
      || String(option.dataset && option.dataset.countryCode || '').trim().toUpperCase() === code
      || normalize(option.dataset && option.dataset.countryName) === countryName
      || normalize(option.textContent) === countryName
    )) || null;
  }

  async function requestIpLocation(
    fetcher,
    signal,
    availableCountries = countryList,
    timeoutMs = 8000,
  ) {
    if (typeof fetcher !== 'function') {
      return {
        coverageStatus: 'lookup_unavailable',
        source: 'ipapi.co',
        message: 'We could not suggest a location right now. You can enter it yourself or try again.',
      };
    }
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', abortFromCaller, { once: true });
    }
    const requestTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 8000;
    const timeout = setTimeout(() => controller.abort(), requestTimeout);
    try {
      if (controller.signal.aborted) return null;
      // Avoid reusing a cached result after the visitor changes networks or VPNs.
      const response = await fetcher('/api/locations/ip', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response || !response.ok) {
        const status = response && Number.isInteger(response.status) ? response.status : 0;
        const message = status === 429
          ? 'Location suggestions are temporarily limited. Please try again later or enter it yourself.'
          : 'We could not suggest a location. You can enter it yourself or try again.';
        return { coverageStatus: 'lookup_unavailable', source: 'ipapi.co', message };
      }
      const data = await response.json();
      if (data && data.error === true) {
        const reason = typeof data.reason === 'string' ? data.reason : '';
        const rateLimited = /rate.?limit/i.test(reason);
        return {
          coverageStatus: 'lookup_unavailable',
          source: 'ipapi.co',
          message: rateLimited
            ? 'Location suggestions are temporarily limited. Please try again later or enter it yourself.'
            : 'We could not suggest a location. You can enter it yourself or try again.',
        };
      }
      const location = normalizeIpLocation(data, availableCountries);
      if (!location) {
        return {
          coverageStatus: 'lookup_unavailable',
          source: 'ipapi.co',
          message: 'We could not suggest a location. You can enter it yourself or try again.',
        };
      }
      return location;
    } catch (error) {
      if (controller.signal.aborted || (error && error.name === 'AbortError')) return null;
      return {
        coverageStatus: 'lookup_unavailable',
        source: 'ipapi.co',
        message: error instanceof SyntaxError
          ? 'We could not suggest a location. You can enter it yourself or try again.'
          : 'We could not suggest a location. You can enter it yourself or try again.',
      };
    } finally {
      clearTimeout(timeout);
      if (signal) signal.removeEventListener('abort', abortFromCaller);
    }
  }

  function findExactOption(options, value) {
    if (!Array.isArray(options) || !value) return '';
    return options.find((option) => normalize(option) === normalize(value)) || '';
  }

  function regionSuggestion(location, regions) {
    return findExactOption(regions, location.region)
      || findExactOption(regions, location.regionCode)
      || location.region
      || location.regionCode
      || '';
  }

  function findRegionOption(options, regionName, regionCode) {
    if (!Array.isArray(options)) return null;
    const code = String(regionCode || '').trim().toUpperCase();
    if (code) {
      return options.find((option) => {
        const optionCode = String(option.code || '').trim().toUpperCase();
        return optionCode === code || optionCode.endsWith(`-${code}`);
      }) || null;
    }

    const name = normalize(regionName);
    if (!name) return null;
    const matchingName = options.find((option) => normalize(option.name) === name);
    if (matchingName) return matchingName;
    const withoutAdministrativeSuffix = (value) => (
      normalize(value).replace(/\s+(?:region|province|state|county|territory)$/, '')
    );
    const regionNameWithoutSuffix = withoutAdministrativeSuffix(regionName);
    if (regionNameWithoutSuffix) {
      const matchingAliases = options.filter((option) => (
        withoutAdministrativeSuffix(option.name) === regionNameWithoutSuffix
      ));
      if (matchingAliases.length === 1) return matchingAliases[0];
    }
    return null;
  }

  function composePhoneNumber(callingCode, localNumber) {
    const prefix = normalizeCallingCode(callingCode);
    const localDigits = String(localNumber || '').replace(/\D/g, '');
    if (!prefix || !localDigits || prefix.length - 1 + localDigits.length > 15) return '';
    return `${prefix}${localDigits}`;
  }

  function isValidInternationalNumber(phoneNumber) {
    return typeof phoneNumber === 'string' && /^\+[1-9]\d{7,14}$/.test(phoneNumber);
  }

  function updateCallingCode(callingCodeInput, callingCode) {
    const normalizedCode = normalizeCallingCode(callingCode);
    if (!callingCodeInput || !normalizedCode) return false;
    callingCodeInput.value = normalizedCode;
    return true;
  }

  function createIpAutofillPlan({
    location,
    regions,
    current = {},
    manuallyEdited = {},
    autoSuggested = {},
    availableCountries = countryList,
  }) {
    if (!location || !availableCountries.some((country) => country.code === location.countryCode)) return null;

    const currentCountryCode = current.countryCode || '';
    const currentCountryValue = current.countryValue || '';
    const canSetCountry = !manuallyEdited.country
      && ((!currentCountryCode && !currentCountryValue) || autoSuggested.country);
    const countryMatches = currentCountryCode === location.countryCode;
    if (!countryMatches && !canSetCountry) {
      return { countryCode: '', region: '', city: '', postalCode: '', callingCode: '' };
    }

    const regionOptions = Array.isArray(regions) ? regions : null;
    const matchedRegion = findExactOption(regionOptions, location.region)
      || findExactOption(regionOptions, location.regionCode);

    return {
      countryCode: canSetCountry && !countryMatches ? location.countryCode : '',
      region: !manuallyEdited.region && (!current.region || autoSuggested.region)
        ? matchedRegion || location.region || location.regionCode || ''
        : '',
      city: !manuallyEdited.city && (!current.city || autoSuggested.city) ? location.city || '' : '',
      postalCode: !manuallyEdited.postalCode && (!current.postalCode || autoSuggested.postalCode)
        ? location.postalCode || ''
        : '',
      callingCode: location.countryCallingCode || '',
    };
  }

  const detectedLocationStorageKey = 'cgmDetectedIpLocation';

  function readCachedIpLocation() {
    if (typeof sessionStorage === 'undefined') return null;
    try {
      const raw = sessionStorage.getItem(detectedLocationStorageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.countryCode ? parsed : null;
    } catch {
      return null;
    }
  }

  function cacheIpLocation(location) {
    if (typeof sessionStorage === 'undefined' || !location || !location.countryCode) return;
    try {
      sessionStorage.setItem(detectedLocationStorageKey, JSON.stringify(location));
    } catch {
      // Ignore storage failures in private or restricted browsing contexts.
    }
  }

  async function prefetchIpLocation({ force = false } = {}) {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
    if (!force) {
      const cached = readCachedIpLocation();
      if (cached) return cached;
      if (window.__cgmIpPrefetchPromise) return window.__cgmIpPrefetchPromise;
    }
    const promise = requestIpLocation((url, options) => fetch(url, options), null, countryList)
      .then((result) => {
        if (result && result.countryCode && (!result.coverageStatus || result.coverageStatus === 'matched')) {
          cacheIpLocation(result);
        }
        return result;
      })
      .catch(() => null)
      .finally(() => {
        if (window.__cgmIpPrefetchPromise === promise) delete window.__cgmIpPrefetchPromise;
      });
    window.__cgmIpPrefetchPromise = promise;
    return promise;
  }

  const locationData = {
    countries: countryList,
    normalize,
    displayRegionName,
    normalizeCallingCode,
    normalizeIpLocation,
    findCountryOption,
    findRegionOption,
    requestIpLocation,
    readCachedIpLocation,
    cacheIpLocation,
    prefetchIpLocation,
    regionSuggestion,
    composePhoneNumber,
    isValidInternationalNumber,
    updateCallingCode,
    createIpAutofillPlan,
  };
  if (typeof window !== 'undefined') {
    window.CGM_LOCATION_COUNTRIES = countryList;
    window.CGM_LOCATION_DATA = locationData;
    if (typeof document !== 'undefined' && document.body?.hasAttribute('data-ip-preload')) {
      prefetchIpLocation();
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = locationData;
})();
