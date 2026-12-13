const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  PHONE_OTP_EXPIRY_MS,
  PHONE_RESEND_COOLDOWN_SECONDS,
  checkPhoneVerification,
  createPhoneOtpChallenge,
  getSmsProvider,
  isPhoneVerificationConfigured,
  phoneResendSeconds,
  phoneOtpNumberMatches,
  startPhoneVerification,
  verifyPhoneOtpChallenge,
} = require('../services/identity_verification_service');

function useMockEnvironment(t, values, fetchMock) {
  const keys = Object.keys(values);
  const originalEnvironment = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = global.fetch;
  Object.entries(values).forEach(([key, value]) => { process.env[key] = value; });
  global.fetch = fetchMock;
  t.after(() => {
    keys.forEach((key) => {
      if (originalEnvironment[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnvironment[key];
    });
    global.fetch = originalFetch;
  });
}

function useMockProvider(t, fetchMock) {
  useMockEnvironment(t, {
    SMS_PROVIDER: 'twilio',
    TWILIO_ACCOUNT_SID: 'ACtest',
    TWILIO_AUTH_TOKEN: 'test-auth-token',
    TWILIO_VERIFY_SERVICE_SID: 'VAtest',
  }, fetchMock);
}

test('mocked Twilio Verify sends and checks E.164 numbers through SMS', async (t) => {
  const requests = [];
  useMockProvider(t, async (url, options) => {
    requests.push({ url, options });
    const payload = url.endsWith('/Verifications')
      ? { status: 'pending' }
      : { status: 'approved' };
    return new Response(JSON.stringify(payload), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  const start = await startPhoneVerification('+2348031234567');
  const check = await checkPhoneVerification('+2348031234567', '123456');

  assert.equal(start.ok, true);
  assert.equal(start.payload.status, 'pending');
  assert.equal(check.ok, true);
  assert.equal(check.payload.status, 'approved');
  assert.equal(requests.length, 2);
  requests.forEach(({ url, options }) => {
    assert.match(url, /^https:\/\/verify\.twilio\.com\/v2\/Services\/VAtest\//);
    assert.equal(options.method, 'POST');
    assert.equal(new URLSearchParams(options.body).get('To'), '+2348031234567');
  });
  assert.equal(new URLSearchParams(requests[0].options.body).get('Channel'), 'sms');
  assert.equal(new URLSearchParams(requests[1].options.body).get('Code'), '123456');
  assert.match(requests[0].url, /\/Verifications$/);
  assert.match(requests[1].url, /\/VerificationCheck$/);
});

test('TextBee sends one SMS and stores OTP challenges as keyed hashes', async (t) => {
  const requests = [];
  useMockEnvironment(t, {
    SMS_PROVIDER: 'textbee',
    TEXTBEE_API_KEY: 'test-textbee-key',
    TEXTBEE_DEVICE_ID: 'test-device',
    JWT_SECRET: 'test-secret-with-more-than-thirty-two-characters',
  }, async (url, options) => {
    requests.push({ url, options });
    return new Response(JSON.stringify({
      data: { success: true, smsBatchId: 'batch-test' },
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  const now = Date.now();
  const challenge = createPhoneOtpChallenge('user-test', '+2348031234567', now);
  const result = await startPhoneVerification('+2348031234567', challenge.code);

  assert.equal(getSmsProvider(), 'textbee');
  assert.equal(isPhoneVerificationConfigured(), true);
  assert.equal(PHONE_OTP_EXPIRY_MS, 5 * 60 * 1000);
  assert.equal(challenge.expiresAt.getTime(), now + 5 * 60 * 1000);
  assert.equal(result.ok, true);
  assert.equal(result.payload.status, 'pending');
  assert.match(challenge.code, /^\d{6}$/);
  assert.equal(phoneOtpNumberMatches('+2348031234567', challenge.phoneNumberHash), true);
  assert.equal(verifyPhoneOtpChallenge('user-test', '+2348031234567', challenge.code, challenge), true);
  assert.equal(verifyPhoneOtpChallenge(
    'user-test',
    '+2348031234567',
    challenge.code,
    challenge,
    challenge.expiresAt.getTime() - 1,
  ), true);
  assert.equal(verifyPhoneOtpChallenge(
    'user-test',
    '+2348031234567',
    challenge.code,
    challenge,
    challenge.expiresAt.getTime(),
  ), false);
  assert.equal(verifyPhoneOtpChallenge('user-test', '+2348031234567', '000000', challenge), false);
  assert.equal(verifyPhoneOtpChallenge('other-user', '+2348031234567', challenge.code, challenge), false);
  assert.equal(verifyPhoneOtpChallenge('user-test', '+14155550123', challenge.code, challenge), false);
  assert.equal(verifyPhoneOtpChallenge('user-test', '+2348031234567', challenge.code, {
    ...challenge,
    expiresAt: new Date(0),
  }), false);
  assert.equal(verifyPhoneOtpChallenge('user-test', '+2348031234567', challenge.code, {
    ...challenge,
    attemptsRemaining: 0,
  }), false);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.textbee.dev/api/v1/gateway/send-sms');
  assert.equal(requests[0].options.headers['x-api-key'], 'test-textbee-key');
  assert.equal(requests[0].options.headers.Authorization, undefined);
  assert.ok(requests[0].options.headers['Idempotency-Key']);
  const body = JSON.parse(requests[0].options.body);
  assert.deepEqual(body.recipients, ['+2348031234567']);
  assert.equal(body.deviceId, 'test-device');
  assert.match(body.message, new RegExp(challenge.code));
  assert.match(body.message, /expires in 5 minutes/);
  assert.deepEqual(await checkPhoneVerification('+2348031234567', challenge.code), {
    ok: false,
    status: 503,
  });
  assert.equal(requests.length, 1);
});

test('mocked provider throttling and network failures stay unsuccessful', async (t) => {
  useMockProvider(t, async () => new Response('{}', { status: 429 }));
  const throttled = await startPhoneVerification('+2348031234567');
  assert.deepEqual(throttled, { ok: false, status: 429 });

  global.fetch = async () => {
    throw new TypeError('network failure');
  };
  const unavailable = await startPhoneVerification('+2348031234567');
  assert.deepEqual(unavailable, { ok: false, status: 0 });
});

test('TextBee provider failure does not fall back to Twilio', async (t) => {
  const requests = [];
  useMockEnvironment(t, {
    SMS_PROVIDER: 'textbee',
    TEXTBEE_API_KEY: 'test-textbee-key',
    TWILIO_ACCOUNT_SID: 'ACtest',
    TWILIO_AUTH_TOKEN: 'test-auth-token',
    TWILIO_VERIFY_SERVICE_SID: 'VAtest',
  }, async (url) => {
    requests.push(url);
    return new Response('{}', { status: 401 });
  });

  const result = await startPhoneVerification('+2348031234567', '123456');
  assert.deepEqual(result, { ok: false, status: 401 });
  assert.equal(requests.length, 1);
  assert.equal(requests[0], 'https://api.textbee.dev/api/v1/gateway/send-sms');
});

test('TextBee stays unavailable without a server-side API key', async (t) => {
  let requests = 0;
  useMockEnvironment(t, {
    SMS_PROVIDER: 'textbee',
    TEXTBEE_API_KEY: '',
    TWILIO_ACCOUNT_SID: '',
    TWILIO_AUTH_TOKEN: '',
    TWILIO_VERIFY_SERVICE_SID: '',
  }, async () => {
    requests += 1;
    return new Response('{}', { status: 200 });
  });

  assert.equal(isPhoneVerificationConfigured(), false);
  assert.deepEqual(await startPhoneVerification('+2348031234567', '123456'), {
    ok: false,
    status: 503,
  });
  assert.equal(requests, 0);
});

test('phone resend cooldown is calculated in seconds', () => {
  const now = Date.now();
  assert.equal(PHONE_RESEND_COOLDOWN_SECONDS, 30);
  assert.equal(phoneResendSeconds(new Date(now - 5000), now), 25);
  assert.equal(phoneResendSeconds(new Date(now - 30000), now), 0);
  assert.equal(phoneResendSeconds(null, now), 0);
});
