const test = require('node:test');
const assert = require('node:assert/strict');
const { isUserOnline } = require('./realtime_service');

test('reports whether a user has an active realtime connection', () => {
  const io = {
    to() {},
    sockets: {
      adapter: {
        rooms: new Map([
          ['user:active-member', new Set(['socket-1'])],
          ['user:offline-member', new Set()],
        ]),
      },
    },
  };

  assert.equal(isUserOnline(io, 'active-member'), true);
  assert.equal(isUserOnline(io, 'offline-member'), false);
  assert.equal(isUserOnline(io, 'unknown-member'), false);
});
