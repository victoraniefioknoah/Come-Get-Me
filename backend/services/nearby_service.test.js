const test = require('node:test');
const assert = require('node:assert/strict');
const {
  distanceKilometres,
  distanceMiles,
  readCoordinates,
  readGeoJsonCoordinates,
} = require('./nearby_service');

test('validates coordinates and rejects values outside geographic bounds', () => {
  assert.deepEqual(readCoordinates('40.7128', '-74.006'), {
    latitude: 40.7128,
    longitude: -74.006,
  });
  assert.equal(readCoordinates(91, 0), null);
  assert.equal(readCoordinates(0, -181), null);
  assert.equal(readCoordinates(undefined, 0), null);
});

test('reads GeoJSON coordinates in longitude-latitude order', () => {
  assert.deepEqual(readGeoJsonCoordinates({
    type: 'Point',
    coordinates: [-74.006, 40.7128],
  }), {
    latitude: 40.7128,
    longitude: -74.006,
  });
  assert.equal(readGeoJsonCoordinates({ type: 'Point', coordinates: [0, 91] }), null);
});

test('returns genuine rounded distances without substituting a minimum', () => {
  const newYork = { latitude: 40.7128, longitude: -74.006 };
  const losAngeles = { latitude: 34.0522, longitude: -118.2437 };
  assert.equal(distanceMiles(newYork, newYork), 0);
  assert.equal(distanceMiles(newYork, losAngeles), 2446);
  assert.equal(distanceKilometres(newYork, losAngeles), 3936);
});
