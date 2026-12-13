const assert = require('node:assert/strict');
const { test } = require('node:test');
const { validateEnvironment } = require('../config/environment');

const environmentKeys = [
  'NODE_ENV',
  'JWT_SECRET',
  'SMS_PROVIDER',
  'TEXTBEE_API_KEY',
  'TEXTBEE_DEVICE_ID',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_VERIFY_SERVICE_SID',
  'IDENTITY_DOCUMENT_ENCRYPTION_KEY',
  'TRUST_PROXY',
  'UPLOAD_DIRECTORY',
  'LOCATION_GEOCODER_BASE_URL',
];

function configureProductionEnvironment(t) {
  const originalValues = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  t.after(() => {
    environmentKeys.forEach((key) => {
      if (originalValues[key] === undefined) delete process.env[key];
      else process.env[key] = originalValues[key];
    });
  });
  process.env.NODE_ENV = 'production';
  process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters';
  process.env.IDENTITY_DOCUMENT_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  process.env.TRUST_PROXY = '1';
  process.env.UPLOAD_DIRECTORY = 'test-uploads';
  process.env.LOCATION_GEOCODER_BASE_URL = 'https://geo.example.test';
}

test('production requires Twilio Verify for mandatory phone onboarding', (t) => {
  configureProductionEnvironment(t);
  process.env.SMS_PROVIDER = 'twilio';
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_VERIFY_SERVICE_SID;

  assert.throws(validateEnvironment, /Configure all Twilio Verify settings before deploying/);
});

test('production accepts a complete Twilio Verify configuration', (t) => {
  configureProductionEnvironment(t);
  process.env.SMS_PROVIDER = 'twilio';
  process.env.TWILIO_ACCOUNT_SID = 'ACtest';
  process.env.TWILIO_AUTH_TOKEN = 'test-token';
  process.env.TWILIO_VERIFY_SERVICE_SID = 'VAtest';

  assert.doesNotThrow(validateEnvironment);
});

test('production accepts TextBee without any Twilio credentials', (t) => {
  configureProductionEnvironment(t);
  process.env.SMS_PROVIDER = 'textbee';
  process.env.TEXTBEE_API_KEY = 'test-textbee-key';
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_VERIFY_SERVICE_SID;

  assert.doesNotThrow(validateEnvironment);
});

test('development starts with TextBee selected even before its API key is configured', (t) => {
  configureProductionEnvironment(t);
  process.env.NODE_ENV = 'development';
  process.env.SMS_PROVIDER = 'textbee';
  delete process.env.TEXTBEE_API_KEY;
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_VERIFY_SERVICE_SID;

  assert.doesNotThrow(validateEnvironment);
});
