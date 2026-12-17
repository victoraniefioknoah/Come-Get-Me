const test = require('node:test');
const assert = require('node:assert/strict');
const { ipLookupTargetForRequest } = require('./location_controller');

test('does not send non-production client addresses to an IP location provider', () => {
  assert.equal(ipLookupTargetForRequest({ ip: '127.0.0.1' }, 'development'), null);
  assert.equal(ipLookupTargetForRequest({ ip: '::1' }, 'development'), null);
});

test('only accepts public request IPs for production IP location lookups', () => {
  assert.equal(ipLookupTargetForRequest({ ip: '127.0.0.1' }, 'production'), null);
  assert.equal(ipLookupTargetForRequest({ ip: '192.168.1.20' }, 'production'), null);
  assert.equal(ipLookupTargetForRequest({ ip: '8.8.8.8' }, 'production'), '8.8.8.8');
});
