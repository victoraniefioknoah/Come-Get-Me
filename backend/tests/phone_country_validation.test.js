const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');
const {
  AsYouType,
  parsePhoneNumberFromString,
  validatePhoneNumberLength,
} = require('libphonenumber-js/max');
const { isPhoneNumberForCountry } = require('../services/location_service');
const User = require('../models/user');

test('validates national numbering plans and the selected country', () => {
  assert.equal(isPhoneNumberForCountry('+233241234567', 'GH'), true);
  assert.equal(isPhoneNumberForCountry('+12025550123', 'US'), true);
  assert.equal(isPhoneNumberForCountry('+23312345', 'GH'), false);
  assert.equal(isPhoneNumberForCountry('+12025550123', 'CA'), false);
  assert.equal(isPhoneNumberForCountry('0241234567', 'GH'), false);
  const nigeriaNumber = parsePhoneNumberFromString('08031234567', 'NG');
  assert.equal(nigeriaNumber.number, '+2348031234567');
  assert.equal(nigeriaNumber.country, 'NG');
  assert.equal(nigeriaNumber.getType(), 'MOBILE');
  assert.equal(isPhoneNumberForCountry(nigeriaNumber.number, 'NG'), true);
  assert.equal(isPhoneNumberForCountry('+18005550123', 'US'), false);
  assert.equal(isPhoneNumberForCountry('+233302123456', 'GH'), false);
  assert.equal(validatePhoneNumberLength('123', 'NG'), 'TOO_SHORT');
  assert.equal(isPhoneNumberForCountry('+23412345', 'NG'), false);
});

test('formats national phone numbers using the selected country', () => {
  assert.equal(new AsYouType('GH').input('0241234567'), '024 123 4567');
  assert.equal(new AsYouType('NG').input('08031234567'), '0803 123 4567');
  assert.equal(new AsYouType('US').input('2025550123'), '(202) 555-0123');
  assert.equal(parsePhoneNumberFromString('+12025550123', 'US').number, '+12025550123');
});

test('phone numbers have a sparse unique database index', () => {
  const phoneIndex = User.schema.indexes().find(([fields, options]) => (
    fields.phoneNumber === 1 && options.unique && options.sparse
  ));
  assert.ok(phoneIndex);
  assert.equal(User.schema.path('phoneVerificationLastSentAt').options.select, false);
  assert.equal(User.schema.path('phoneVerificationProvider').options.select, false);
  assert.equal(User.schema.path('phoneVerificationNumberHash').options.select, false);
  assert.equal(User.schema.path('phoneVerificationCodeHash').options.select, false);
  assert.equal(User.schema.path('phoneVerificationExpiresAt').options.select, false);
  assert.equal(User.schema.path('phoneVerificationAttemptsRemaining').options.select, false);
});

test('serves the phone library and requires sign-in for profile onboarding', async (t) => {
  const app = require('../app');
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const get = (path) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({
        status: response.statusCode,
        location: response.headers.location,
        contentType: response.headers['content-type'],
        body,
      }));
    }).on('error', reject);
  });

  const [library, page] = await Promise.all([
    get('/vendor/libphonenumber-js/libphonenumber-max.js'),
    get('/pages/edit_profile.html'),
  ]);
  assert.equal(library.status, 200);
  assert.match(library.contentType, /javascript/);
  assert.match(library.body, /AsYouType/);
  assert.equal(page.status, 302);
  assert.equal(page.location, '/pages/login.html');
});
