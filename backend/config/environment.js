// Validates required secrets and optional integrations before the server starts.
const path = require('node:path');

function validateEnvironment() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET must be set to at least 32 characters.');
  }
  const smsProvider = String(process.env.SMS_PROVIDER || 'textbee').trim().toLowerCase();
  if (!['textbee', 'twilio'].includes(smsProvider)) {
    throw new Error('SMS_PROVIDER must be textbee or twilio.');
  }
  if (smsProvider === 'textbee' && process.env.NODE_ENV === 'production'
    && !process.env.TEXTBEE_API_KEY) {
    throw new Error('TEXTBEE_API_KEY must be configured in production for phone verification.');
  }
  if (smsProvider === 'twilio') {
    const twilioSettings = [
      process.env.TWILIO_ACCOUNT_SID,
      process.env.TWILIO_AUTH_TOKEN,
      process.env.TWILIO_VERIFY_SERVICE_SID,
    ];
    if (twilioSettings.some(Boolean) && twilioSettings.some((value) => !value)) {
      throw new Error('Configure all Twilio Verify settings together.');
    }
    if (process.env.NODE_ENV === 'production' && twilioSettings.some((value) => !value)) {
      throw new Error('Configure all Twilio Verify settings before deploying; phone verification is required to complete profile setup.');
    }
  }
  const identityKey = process.env.IDENTITY_DOCUMENT_ENCRYPTION_KEY;
  if (process.env.NODE_ENV === 'production' && !identityKey) {
    throw new Error('IDENTITY_DOCUMENT_ENCRYPTION_KEY must be configured in production and kept unchanged across restarts.');
  }
  if (identityKey) {
    const key = /^[A-Za-z0-9+/]{43}=$/.test(identityKey)
      ? Buffer.from(identityKey, 'base64')
      : Buffer.alloc(0);
    if (key.length !== 32 || key.toString('base64') !== identityKey) {
      throw new Error('IDENTITY_DOCUMENT_ENCRYPTION_KEY must be base64 encoding of exactly 32 random bytes.');
    }
  }
  if (process.env.NODE_ENV === 'production'
    && (typeof process.env.TRUST_PROXY !== 'string' || !process.env.TRUST_PROXY.trim())) {
    throw new Error('TRUST_PROXY must be explicitly set to the actual proxy chain, or 0 when directly exposed.');
  }
  if (Boolean(process.env.HTTPS_KEY_PATH) !== Boolean(process.env.HTTPS_CERT_PATH)) {
    throw new Error('HTTPS_KEY_PATH and HTTPS_CERT_PATH must be configured together.');
  }
  if (process.env.WEBRTC_TURN_URL && !process.env.WEBRTC_TURN_SHARED_SECRET) {
    throw new Error('WEBRTC_TURN_SHARED_SECRET is required when WEBRTC_TURN_URL is configured.');
  }
  if (process.env.WEBRTC_TURN_SHARED_SECRET && !process.env.WEBRTC_TURN_URL) {
    throw new Error('WEBRTC_TURN_URL is required when WEBRTC_TURN_SHARED_SECRET is configured.');
  }
  if (process.env.WEBRTC_TURN_URL && !/^turns?:[^\s/][^\s]*$/i.test(process.env.WEBRTC_TURN_URL)) {
    throw new Error('WEBRTC_TURN_URL must use the turn: or turns: scheme.');
  }
  if (process.env.NODE_ENV === 'production'
    && (!process.env.UPLOAD_DIRECTORY || !path.isAbsolute(process.env.UPLOAD_DIRECTORY))) {
    throw new Error('UPLOAD_DIRECTORY must be an absolute path to a persistent production storage mount.');
  }
  const locationProvider = process.env.LOCATION_GEOCODER_BASE_URL;
  if (process.env.NODE_ENV === 'production' && !locationProvider) {
    throw new Error('LOCATION_GEOCODER_BASE_URL must be configured for production location detection.');
  }
  for (const [name, value] of [['LOCATION_GEOCODER_BASE_URL', locationProvider]]) {
    if (!value) continue;
    let url;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`${name} must be a valid absolute URL.`);
    }
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error(`${name} must use HTTP or HTTPS.`);
    }
    if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
      throw new Error(`${name} must use HTTPS in production.`);
    }
  }
}

module.exports = { validateEnvironment };
