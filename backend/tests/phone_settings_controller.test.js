const assert = require('node:assert/strict');
const { test } = require('node:test');
const User = require('../models/user');
const { createPhoneOtpChallenge } = require('../services/identity_verification_service');
const { checkPhoneVerificationCode } = require('../controllers/verification_controller');

const userId = {
  equals(other) {
    return String(other) === 'member-id';
  },
  toString() {
    return 'member-id';
  },
};

function installPhoneMocks(t, providerStatus) {
  const keys = [
    'JWT_SECRET',
    'SMS_PROVIDER',
    'TWILIO_ACCOUNT_SID',
    'TWILIO_AUTH_TOKEN',
    'TWILIO_VERIFY_SERVICE_SID',
  ];
  const originalEnvironment = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = global.fetch;
  const originalMethods = {
    findById: User.findById,
    findOne: User.findOne,
    updateOne: User.updateOne,
  };
  Object.assign(process.env, {
    JWT_SECRET: 'test-secret-with-more-than-thirty-two-characters',
    SMS_PROVIDER: 'twilio',
    TWILIO_ACCOUNT_SID: 'ACtest',
    TWILIO_AUTH_TOKEN: 'test-auth-token',
    TWILIO_VERIFY_SERVICE_SID: 'VAtest',
  });
  global.fetch = async () => new Response(JSON.stringify({ status: providerStatus }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

  const challenge = createPhoneOtpChallenge('member-id', '+12025550123');
  const user = {
    _id: userId,
    isActive: true,
    phoneNumber: '+12025550199',
    phoneVerifiedAt: new Date('2024-01-01T00:00:00.000Z'),
    phoneVerificationProvider: 'twilio',
    phoneVerificationNumberHash: challenge.phoneNumberHash,
    phoneVerificationLastSentAt: new Date(),
  };
  User.findById = () => ({ select: async () => user });
  User.findOne = () => ({ select: async () => null });
  const updates = [];
  User.updateOne = async (filter, update) => {
    updates.push({ filter, update });
    return { matchedCount: 1 };
  };

  t.after(() => {
    keys.forEach((key) => {
      if (originalEnvironment[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnvironment[key];
    });
    global.fetch = originalFetch;
    Object.assign(User, originalMethods);
  });
  return { user, updates };
}

async function submitReplacementCode() {
  const response = {
    statusCode: 200,
    body: null,
    headers: {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let handlerError;
  await checkPhoneVerificationCode({
    user: { id: 'member-id', _id: userId },
    body: {
      countryCode: 'US',
      phoneNumber: '+12025550123',
      code: '123456',
    },
  }, response, (error) => { handlerError = error; });
  if (handlerError) throw handlerError;
  return response;
}

test('a verified member keeps the old number when replacement verification fails', async (t) => {
  const { user, updates } = installPhoneMocks(t, 'pending');

  const response = await submitReplacementCode();

  assert.equal(response.statusCode, 400);
  assert.equal(user.phoneNumber, '+12025550199');
  assert.ok(user.phoneVerifiedAt);
  assert.equal(updates.length, 0);
});

test('a verified member replaces the old number only after the provider approves the code', async (t) => {
  const { user, updates } = installPhoneMocks(t, 'approved');

  const response = await submitReplacementCode();

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { verified: true });
  assert.equal(updates.length, 1);
  assert.equal(updates[0].update.$set.phoneNumber, '+12025550123');
  assert.ok(updates[0].update.$set.phoneVerifiedAt instanceof Date);
  assert.equal(user.phoneNumber, '+12025550199');
  assert.ok(user.phoneVerifiedAt);
});
