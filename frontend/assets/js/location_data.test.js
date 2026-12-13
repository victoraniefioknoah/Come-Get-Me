const assert = require('node:assert/strict');
const test = require('node:test');
const locationData = require('./location_data');

const countries = [
  { code: 'CA', name: 'Canada' },
  { code: 'GH', name: 'Ghana' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'US', name: 'United States' },
];

test('requests and normalizes the same-origin IP location response', async () => {
  const requests = [];
  const result = await locationData.requestIpLocation(async (url, options) => {
    requests.push({ url, options });
    return {
      ok: true,
      json: async () => ({
        country_code: 'US',
        region: 'New York',
        region_code: 'NY',
        city: 'New York',
        postal: '10001',
        country_calling_code: '+1',
      }),
    };
  }, null, countries);

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/locations/ip');
  assert.equal(requests[0].options.credentials, 'same-origin');
  assert.equal(requests[0].options.cache, 'no-store');
  assert.equal(result.countryCode, 'US');
  assert.equal(result.region, 'New York');
  assert.equal(result.regionCode, 'NY');
  assert.equal(result.city, 'New York');
  assert.equal(result.postalCode, '10001');
  assert.equal(result.countryCallingCode, '+1');
  assert.equal(result.source, 'ipapi.co');
});

test('reports location endpoint rate limits without hiding the error', async () => {
  const result = await locationData.requestIpLocation(async () => ({
    ok: false,
    status: 429,
  }), null, countries);

  assert.equal(result.coverageStatus, 'lookup_unavailable');
  assert.equal(result.source, 'ipapi.co');
  assert.match(result.message, /temporarily limited/i);
});

test('each retry performs a fresh no-store request to the same-origin endpoint', async () => {
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url, options });
    return {
      ok: true,
      json: async () => ({ country: 'US', region: '', city: '' }),
    };
  };
  await locationData.requestIpLocation(fetcher, null, countries);
  await locationData.requestIpLocation(fetcher, null, countries);

  assert.equal(requests.length, 2);
  assert.ok(requests.every(({ url }) => url === '/api/locations/ip'));
  assert.ok(requests.every(({ options }) => options.cache === 'no-store'));
});

test('matches region names to suffix-qualified options only within the country option list', () => {
  const ghanaRegions = [
    { name: 'Ashanti Region', code: 'GH-AH' },
    { name: 'Greater Accra Region', code: 'GH-AA' },
  ];

  assert.equal(
    locationData.findRegionOption(ghanaRegions, 'Ashanti', '').name,
    'Ashanti Region',
  );
  assert.equal(locationData.findRegionOption(ghanaRegions, 'Central', ''), null);
  assert.equal(locationData.findRegionOption(ghanaRegions, 'Ashanti', 'GH-XX'), null);
  assert.equal(
    locationData.findRegionOption(ghanaRegions, 'Unknown', 'AH').name,
    'Ashanti Region',
  );
  assert.equal(locationData.findRegionOption([
    { name: 'Central Region', code: 'GH-CR' },
    { name: 'Central Province', code: 'GH-CP' },
  ], 'Central', ''), null);
});

test('removes only the redundant trailing Region suffix from region labels', () => {
  assert.equal(locationData.displayRegionName('Ashanti Region'), 'Ashanti');
  assert.equal(locationData.displayRegionName('Greater Accra Region'), 'Greater Accra');
  assert.equal(locationData.displayRegionName('Ontario'), 'Ontario');
  assert.equal(locationData.displayRegionName('Region'), 'Region');
});

test('matches an ISO country code to the real country selector option value', () => {
  const options = [
    { value: '', textContent: 'Choose your country', dataset: {} },
    { value: 'GH', textContent: 'Ghana', dataset: { countryCode: 'GH', countryName: 'Ghana' } },
    { value: 'United States', textContent: 'United States', dataset: {} },
  ];

  assert.equal(locationData.findCountryOption(options, 'GH', countries), options[1]);
  assert.equal(locationData.findCountryOption(options, 'US', countries), options[2]);
});

test('prefills a matching country and leaves an unmatched region as editable text', () => {
  const plan = locationData.createIpAutofillPlan({
    location: {
      countryCode: 'US',
      region: 'District of Columbia',
      regionCode: 'DC',
      city: 'Washington',
      postalCode: '20001',
      countryCallingCode: '+1',
    },
    regions: ['New York', 'California'],
    current: { countryCode: '', countryValue: '', region: '', city: '', postalCode: '' },
    manuallyEdited: { country: false, region: false, city: false, postalCode: false },
    availableCountries: countries,
  });
  assert.equal(plan.countryCode, 'US');
  assert.equal(plan.region, 'District of Columbia');
  assert.equal(plan.city, 'Washington');
  assert.equal(plan.postalCode, '20001');
  assert.equal(plan.callingCode, '+1');
});

test('refreshes tracked automatic location values when the detected country changes', () => {
  const plan = locationData.createIpAutofillPlan({
    location: {
      countryCode: 'US',
      region: 'California',
      city: 'San Francisco',
      postalCode: '94103',
      countryCallingCode: '+1',
    },
    regions: ['California'],
    current: {
      countryCode: 'GH',
      countryValue: 'GH',
      region: 'Ashanti',
      city: 'Kumasi',
      postalCode: '00233',
    },
    manuallyEdited: { country: false, region: false, city: false, postalCode: false },
    autoSuggested: { country: true, region: true, city: true, postalCode: true },
    availableCountries: countries,
  });

  assert.equal(plan.countryCode, 'US');
  assert.equal(plan.region, 'California');
  assert.equal(plan.city, 'San Francisco');
  assert.equal(plan.postalCode, '94103');
});

test('does not replace a manually selected country or its state and city after a late lookup', () => {
  const plan = locationData.createIpAutofillPlan({
    location: {
      countryCode: 'CA',
      region: 'Ontario',
      city: 'Toronto',
      postalCode: 'M5V',
      countryCallingCode: '+1',
    },
    regions: ['Ontario'],
    current: {
      countryCode: 'GB',
      countryValue: 'GB',
      region: 'England',
      city: 'London',
      postalCode: 'SW1A',
    },
    manuallyEdited: { country: true, region: true, city: true, postalCode: true },
    availableCountries: countries,
  });

  assert.deepEqual(plan, {
    countryCode: '',
    region: '',
    city: '',
    postalCode: '',
    callingCode: '',
  });
});

test('prefills untouched fields without replacing a region edited before lookup resolves', () => {
  const plan = locationData.createIpAutofillPlan({
    location: {
      countryCode: 'CA',
      region: 'Ontario',
      city: 'Toronto',
      postalCode: 'M5V',
      countryCallingCode: '+1',
    },
    regions: ['Ontario', 'Quebec'],
    current: { countryCode: '', countryValue: '', region: 'My region', city: '', postalCode: '' },
    manuallyEdited: { country: false, region: true, city: false, postalCode: false },
    availableCountries: countries,
  });

  assert.equal(plan.countryCode, 'CA');
  assert.equal(plan.region, '');
  assert.equal(plan.city, 'Toronto');
  assert.equal(plan.postalCode, 'M5V');
  assert.equal(plan.callingCode, '+1');
});

test('updates the calling-code prefix without changing the entered local phone digits', () => {
  const callingCodeInput = { value: '+1' };
  const localNumberInput = { value: '415 555 0134' };

  assert.equal(locationData.updateCallingCode(callingCodeInput, '+44'), true);
  assert.equal(callingCodeInput.value, '+44');
  assert.equal(localNumberInput.value, '415 555 0134');
});
