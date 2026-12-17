// Handles phone-verification codes, provider delivery, and attempt limits.
const crypto = require('node:crypto');

const PHONE_RESEND_COOLDOWN_SECONDS = 30;
const PHONE_OTP_EXPIRY_MS = 5 * 60 * 1000;
const PHONE_OTP_MAX_ATTEMPTS = 5;

function getSmsProvider() {
  const provider = String(process.env.SMS_PROVIDER || 'textbee').trim().toLowerCase();
  return provider === 'textbee' || provider === 'twilio' ? provider : null;
}

function isTwilioConfigured() {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID
    && process.env.TWILIO_AUTH_TOKEN
    && process.env.TWILIO_VERIFY_SERVICE_SID,
  );
}

function isTextBeeConfigured() {
  return Boolean(process.env.TEXTBEE_API_KEY);
}

function isPhoneVerificationConfigured() {
  const provider = getSmsProvider();
  if (provider === 'textbee') return isTextBeeConfigured();
  if (provider === 'twilio') return isTwilioConfigured();
  return false;
}

function phoneResendSeconds(lastSentAt, now = Date.now()) {
  if (!lastSentAt) return 0;
  const sentAt = new Date(lastSentAt).getTime();
  if (!Number.isFinite(sentAt)) return 0;
  return Math.max(0, Math.ceil(
    (sentAt + PHONE_RESEND_COOLDOWN_SECONDS * 1000 - now) / 1000,
  ));
}

function createPhoneOtpChallenge(userId, phoneNumber, now = Date.now()) {
  const code = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
  const phoneNumberHash = hashChallengeValue('phone', phoneNumber);
  return {
    code,
    phoneNumberHash,
    codeHash: hashChallengeValue('code', `${userId}:${phoneNumberHash}:${code}`),
    expiresAt: new Date(now + PHONE_OTP_EXPIRY_MS),
    attemptsRemaining: PHONE_OTP_MAX_ATTEMPTS,
  };
}

function verifyPhoneOtpChallenge(userId, phoneNumber, code, challenge, now = Date.now()) {
  if (!challenge || !/^\d{6}$/.test(String(code || ''))) return false;
  if (!challenge.expiresAt || new Date(challenge.expiresAt).getTime() <= now) return false;
  if (!Number.isInteger(challenge.attemptsRemaining) || challenge.attemptsRemaining <= 0) return false;

  const phoneNumberHash = hashChallengeValue('phone', phoneNumber);
  if (!timingSafeHashEqual(phoneNumberHash, challenge.phoneNumberHash)) return false;
  const codeHash = hashChallengeValue('code', `${userId}:${phoneNumberHash}:${code}`);
  return timingSafeHashEqual(codeHash, challenge.codeHash);
}

function phoneOtpNumberMatches(phoneNumber, phoneNumberHash) {
  return timingSafeHashEqual(hashChallengeValue('phone', phoneNumber), phoneNumberHash);
}

function hashChallengeValue(purpose, value) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is required for phone verification.');
  return crypto.createHmac('sha256', secret)
    .update(`${purpose}:${value}`)
    .digest('hex');
}

function timingSafeHashEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string'
    || !/^[a-f\d]{64}$/i.test(left) || !/^[a-f\d]{64}$/i.test(right)) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

async function requestTwilio(resource, parameters) {
  const credentials = Buffer.from(
    `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`,
  ).toString('base64');
  let response;
  try {
    response = await fetch(
      `https://verify.twilio.com/v2/Services/${encodeURIComponent(process.env.TWILIO_VERIFY_SERVICE_SID)}/${resource}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(parameters),
        signal: AbortSignal.timeout(10000),
      },
    );
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError' || error instanceof TypeError) {
      return { ok: false, status: 0 };
    }
    throw error;
  }
  if (!response.ok) return { ok: false, status: response.status };
  try {
    return { ok: true, status: response.status, payload: await response.json() };
  } catch {
    return { ok: false, status: response.status };
  }
}

async function requestTextBee(phoneNumber, code) {
  const message = `Your Come & Get Me verification code is ${code}. It expires in 5 minutes. Do not share it.`;
  const body = {
    recipients: [phoneNumber],
    message,
  };
  if (process.env.TEXTBEE_DEVICE_ID) body.deviceId = process.env.TEXTBEE_DEVICE_ID;

  let response;
  try {
    response = await fetch('https://api.textbee.dev/api/v1/gateway/send-sms', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
        'x-api-key': process.env.TEXTBEE_API_KEY,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError' || error instanceof TypeError) {
      return { ok: false, status: 0 };
    }
    throw error;
  }
  if (!response.ok) return { ok: false, status: response.status };
  try {
    const payload = await response.json();
    return payload && payload.data && payload.data.success === true
      ? { ok: true, status: response.status, payload: { status: 'pending' } }
      : { ok: false, status: response.status };
  } catch {
    return { ok: false, status: response.status };
  }
}

async function startPhoneVerification(phoneNumber, code) {
  const provider = getSmsProvider();
  if (provider === 'textbee') {
    if (!isTextBeeConfigured()) return { ok: false, status: 503 };
    return code ? requestTextBee(phoneNumber, code) : { ok: false, status: 400 };
  }
  if (provider === 'twilio' && isTwilioConfigured()) {
    return requestTwilio('Verifications', { To: phoneNumber, Channel: 'sms' });
  }
  return { ok: false, status: 503 };
}

async function checkPhoneVerification(phoneNumber, code) {
  if (getSmsProvider() !== 'twilio' || !isTwilioConfigured()) {
    return { ok: false, status: 503 };
  }
  return requestTwilio('VerificationCheck', { To: phoneNumber, Code: code });
}

module.exports = {
  PHONE_OTP_EXPIRY_MS,
  PHONE_OTP_MAX_ATTEMPTS,
  PHONE_RESEND_COOLDOWN_SECONDS,
  checkPhoneVerification,
  createPhoneOtpChallenge,
  getSmsProvider,
  isPhoneVerificationConfigured,
  isTextBeeConfigured,
  isTwilioConfigured,
  phoneResendSeconds,
  phoneOtpNumberMatches,
  startPhoneVerification,
  verifyPhoneOtpChallenge,
};
