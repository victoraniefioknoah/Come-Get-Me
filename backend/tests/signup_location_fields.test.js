const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');

test('signup location step does not show the phone country calling code', async () => {
  const registerPath = path.join(__dirname, '..', '..', 'frontend', 'pages', 'register.html');
  const privacyPath = path.join(__dirname, '..', '..', 'frontend', 'pages', 'privacy.html');
  const [register, privacy] = await Promise.all([
    readFile(registerPath, 'utf8'),
    readFile(privacyPath, 'utf8'),
  ]);
  const locationStepStart = register.indexOf('<legend>Where do you live?</legend>');
  const nextStepStart = register.indexOf('<legend>Choose a password</legend>', locationStepStart);
  const locationStep = register.slice(locationStepStart, nextStepStart);

  assert.ok(locationStepStart >= 0 && nextStepStart > locationStepStart);
  assert.match(locationStep, /name="country"/);
  assert.match(locationStep, /name="region"/);
  assert.match(locationStep, /name="city"/);
  assert.doesNotMatch(locationStep, /data-location-calling-code|Phone country calling code|locationCallingCode/);
  assert.match(privacy, /Phone verification uses the number you provide and saves it after verification succeeds/);
});
