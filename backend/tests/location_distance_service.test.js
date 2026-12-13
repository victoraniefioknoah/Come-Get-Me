const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  LocationLookupError,
  distanceBetweenCoordinatesKm,
  geocodeCityLocation,
} = require('../services/location_service');

function mockEnvironment(t, baseUrl, fetchMock) {
  const originalBaseUrl = process.env.LOCATION_GEOCODER_BASE_URL;
  const originalFetch = global.fetch;
  process.env.LOCATION_GEOCODER_BASE_URL = baseUrl;
  global.fetch = fetchMock;
  t.after(() => {
    if (originalBaseUrl === undefined) delete process.env.LOCATION_GEOCODER_BASE_URL;
    else process.env.LOCATION_GEOCODER_BASE_URL = originalBaseUrl;
    global.fetch = originalFetch;
  });
}

function feature(city, region, country, countryCode, longitude, latitude) {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [longitude, latitude] },
    properties: {
      city,
      name: city,
      state: region,
      country,
      countrycode: countryCode,
    },
  };
}

test('geocodes saved city locations server-side, matches their country and region, and caches successes', async (t) => {
  let requests = 0;
  mockEnvironment(t, 'https://geocoder.test', async (url, options) => {
    requests += 1;
    const requestUrl = new URL(url);
    assert.equal(requestUrl.pathname, '/api/');
    assert.equal(requestUrl.searchParams.get('q'), 'Seattle, Washington, United States');
    assert.equal(options.headers.Accept, 'application/json');
    return new Response(JSON.stringify({
      features: [
        feature('Seattle', 'Washington', 'United States', 'us', -122.3321, 47.6062),
        feature('Seattle', 'England', 'United Kingdom', 'gb', -1.5, 52),
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });

  const first = await geocodeCityLocation('Seattle', 'Washington', 'United States');
  const second = await geocodeCityLocation('Seattle', 'Washington', 'United States');

  assert.deepEqual(first, { latitude: 47.6062, longitude: -122.3321 });
  assert.deepEqual(second, first);
  assert.equal(requests, 1);
});

test('rejects invalid provider coordinates and computes city-centre distances in kilometers', async (t) => {
  mockEnvironment(t, 'https://geocoder.test', async () => new Response(JSON.stringify({
    features: [feature('Invalid City', 'Region', 'United States', 'us', 200, 95)],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

  assert.equal(await geocodeCityLocation('Invalid City', 'Region', 'United States'), null);
  const oneDegreeAtEquator = distanceBetweenCoordinatesKm(
    { latitude: 0, longitude: 0 },
    { latitude: 0, longitude: 1 },
  );
  assert.ok(oneDegreeAtEquator > 111 && oneDegreeAtEquator < 112);
  assert.equal(distanceBetweenCoordinatesKm(
    { latitude: 47.6062, longitude: -122.3321 },
    { latitude: 47.6062, longitude: -122.3321 },
  ), 0);
});

test('does not use a city result known to be in a different region', async (t) => {
  mockEnvironment(t, 'https://geocoder.test', async () => new Response(JSON.stringify({
    features: [feature('Springfield', 'Illinois', 'United States', 'us', -89.65, 39.78)],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

  assert.equal(await geocodeCityLocation('Springfield', 'Oregon', 'United States'), null);
});

test('reports geocoder outages instead of returning an unverified distance', async (t) => {
  mockEnvironment(t, 'https://geocoder.test', async () => new Response('{}', { status: 503 }));

  await assert.rejects(
    geocodeCityLocation('Unavailable City', 'Region', 'Country'),
    LocationLookupError,
  );
});
