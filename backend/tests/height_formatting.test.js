const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');

test('displays stored centimeter heights in feet and inches', async () => {
  const { formatHeightImperial } = await import('../../frontend/assets/js/profile_formatters.mjs');
  const profileScript = await readFile(
    path.join(__dirname, '..', '..', 'frontend', 'assets', 'js', 'profile.js'),
    'utf8',
  );

  assert.equal(formatHeightImperial(170), `5'7"`);
  assert.equal(formatHeightImperial(162), `5'4"`);
  assert.equal(formatHeightImperial(183), `6'0"`);
  assert.equal(formatHeightImperial(null), '');
  assert.match(profileScript, /formatHeightImperial\(height\.value\)/);
  assert.match(profileScript, /formatHeightImperial\(values\.heightCm\)/);
});
