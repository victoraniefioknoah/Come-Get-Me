const test = require('node:test');
const assert = require('node:assert/strict');
const Profile = require('../models/profile');
const {
  locationFields,
  resolveProfileCoordinates,
} = require('./geonames_location_service');

test('resolves a saved country and postal code to its GeoNames postal centre', () => {
  const location = resolveProfileCoordinates({
    country: 'US',
    region: 'New York',
    city: 'New York',
    postalCode: '10001',
  });
  assert.ok(location);
  assert.equal(location.source, 'postal');
  assert.equal(location.approximate, true);
  assert.ok(location.latitude > 40 && location.latitude < 41);
  assert.ok(location.longitude < -73 && location.longitude > -75);
});

test('resolves cities worldwide, including all requested regions', () => {
  const profiles = [
    { country: 'GB', city: 'London', region: 'England' },
    { country: 'NG', city: 'Lagos', region: 'Lagos State' },
    { country: 'US', city: 'New York', region: 'New York' },
    { country: 'CA', city: 'Toronto', region: 'Ontario' },
    { country: 'IN', city: 'Mumbai', region: 'Maharashtra' },
    { country: 'GH', city: 'Accra', region: 'Greater Accra' },
    { country: 'JP', city: 'Tokyo', region: 'Tokyo' },
    { country: 'ES', city: 'Madrid', region: 'Madrid' },
    { country: 'AU', city: 'Sydney', region: 'New South Wales' },
    { country: 'KE', city: 'Nairobi', region: 'Nairobi' },
  ];
  const locations = profiles.map(resolveProfileCoordinates);
  assert.ok(locations.every((location) => location && location.source === 'city'));
  assert.equal(new Set(locations.map(({ latitude, longitude }) => `${latitude},${longitude}`)).size, 10);
  assert.ok(locations.every((location) => location.approximate));
});

test('resolves postal-area coordinates for worldwide postal formats', () => {
  const profiles = [
    { country: 'US', city: 'New York', postalCode: '10001' },
    { country: 'GB', city: 'London', postalCode: 'EC1A 1BB' },
    { country: 'CA', city: 'Toronto', postalCode: 'M5V 2T6' },
    { country: 'IN', city: 'Mumbai', postalCode: '400001' },
    { country: 'AU', city: 'Sydney', postalCode: '2000' },
    { country: 'KE', city: 'Nairobi', postalCode: '00100' },
    { country: 'JP', city: 'Tokyo', postalCode: '100-0001' },
    { country: 'ES', city: 'Madrid', postalCode: '28001' },
  ];
  const locations = profiles.map(resolveProfileCoordinates);
  assert.ok(locations.every((location) => location && location.source === 'postal'));
  assert.ok(locations.every((location) => location.approximate));
});

test('does not create coordinates for an unmatched saved location', () => {
  assert.equal(resolveProfileCoordinates({
    country: 'GB',
    city: 'No Such City',
    region: 'No Such Region',
  }), null);
});

test('matches city, region, and country without choosing a mismatched region', () => {
  const location = resolveProfileCoordinates({
    country: 'United States',
    city: 'Los Angeles',
    region: 'California',
  });
  assert.ok(location);
  assert.equal(location.source, 'city');
  assert.ok(location.latitude > 33 && location.latitude < 35);
  const mismatchedCity = resolveProfileCoordinates({
    country: 'US',
    city: 'Phoenix',
    region: 'California',
  });
  assert.equal(mismatchedCity.source, 'region');
  assert.ok(mismatchedCity.latitude > 32 && mismatchedCity.latitude < 43);
  assert.ok(mismatchedCity.longitude < -114 && mismatchedCity.longitude > -125);
});

test('uses saved IP coordinates before less-specific city or region matches', () => {
  const location = resolveProfileCoordinates({
    country: 'US',
    city: 'New York',
    region: '',
    ipLocationLatitude: 37.7749,
    ipLocationLongitude: -122.4194,
  });
  assert.deepEqual(location, {
    latitude: 37.7749,
    longitude: -122.4194,
    source: 'ip',
    approximate: true,
  });
});

test('persists resolved city and coordinates in the profile model', async () => {
  const mongoose = require('mongoose');
  const coordinates = resolveProfileCoordinates({
    country: 'US',
    city: 'New York',
    region: 'New York',
    postalCode: '10001',
  });
  const fields = locationFields(coordinates);
  const profile = new Profile({
    userId: new mongoose.Types.ObjectId(),
    country: 'US',
    city: 'New York',
    region: 'New York',
    postalCode: '10001',
    ...fields,
  });
  await profile.validate();
  assert.equal(profile.city, 'New York');
  assert.deepEqual(profile.location.toObject(), {
    type: 'Point',
    coordinates: [coordinates.longitude, coordinates.latitude],
  });
  assert.equal(profile.locationSource, 'postal');
  assert.ok(Profile.schema.indexes().some(([keys]) => keys.location === '2dsphere'));
});
