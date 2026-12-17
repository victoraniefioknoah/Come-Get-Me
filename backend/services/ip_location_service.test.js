const test = require('node:test');
const assert = require('node:assert/strict');
const {
  lookupIpLocation,
  normalizeProviderLocation,
} = require('./ip_location_service');

test('normalizes valid provider coordinates and rejects out-of-range coordinates', () => {
  const location = normalizeProviderLocation({
    country_code: 'US',
    latitude: 40.7,
    longitude: -74,
  });
  assert.equal(location.latitude, 40.7);
  assert.equal(location.longitude, -74);

  const invalid = normalizeProviderLocation({
    country_code: 'US',
    latitude: 91,
    longitude: -181,
  });
  assert.equal(invalid.latitude, null);
  assert.equal(invalid.longitude, null);
});

test('uses the first free IP provider that returns valid data', async () => {
  const requestedUrls = [];
  const result = await lookupIpLocation('8.8.8.8', async (url) => {
    requestedUrls.push(url);
    return {
      ok: true,
      async json() {
        return {
          success: true,
          country_code: 'US',
          region: 'New York',
          city: 'New York',
          latitude: 40.7,
          longitude: -74,
        };
      },
    };
  });

  assert.match(requestedUrls[0], /^https:\/\/ipwho\.is\//);
  assert.equal(requestedUrls.length, 1);
  assert.equal(result.latitude, 40.7);
  assert.equal(result.longitude, -74);
});

test('falls through to the next free IP provider when the first lookup fails', async () => {
  const requestedUrls = [];
  const result = await lookupIpLocation('8.8.8.8', async (url) => {
    requestedUrls.push(url);
    if (requestedUrls.length === 1) throw new Error('Provider unavailable');
    return {
      ok: true,
      async json() {
        return {
          country_code: 'US',
          region: 'New York',
          city: 'New York',
          latitude: 40.7,
          longitude: -74,
        };
      },
    };
  });

  assert.match(requestedUrls[1], /^https:\/\/ipapi\.co\//);
  assert.equal(result.latitude, 40.7);
  assert.equal(result.longitude, -74);
});

test('never starts a provider lookup without a validated public IP', async () => {
  let fetchCount = 0;
  await assert.rejects(
    lookupIpLocation('', async () => {
      fetchCount += 1;
    }),
  );
  assert.equal(fetchCount, 0);
});
