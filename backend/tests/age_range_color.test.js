const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');

test('profile age-range track uses the shared brand accent', async () => {
  const css = await readFile(
    path.join(__dirname, '..', '..', 'frontend', 'assets', 'css', 'dashboard.css'),
    'utf8',
  );
  const activeTrack = css.match(/\.age-range-track\s*>\s*span\s*\{[^}]*\}/);

  assert.ok(activeTrack);
  assert.match(activeTrack[0], /background:\s*var\(--rose-dark\)/);
  assert.match(css, /\.profile-form input\[type="range"\] \{[^}]*accent-color:\s*var\(--rose-dark\)/);
  assert.match(css, /\.profile-photo-crop input\[type="range"\] \{[^}]*accent-color:\s*var\(--rose-dark\)/);
});

test('preference slider tracks use the brand accent in light and dark themes', async () => {
  const css = await readFile(
    path.join(__dirname, '..', '..', 'frontend', 'assets', 'css', 'sections.css'),
    'utf8',
  );
  const ageTrack = css.match(/\.preferences-range-track\s*>\s*span\s*\{[^}]*\}/);
  const distanceTrack = css.match(/\.preferences-distance-slider::-webkit-slider-runnable-track\s*\{[^}]*\}/);

  assert.ok(ageTrack);
  assert.ok(distanceTrack);
  assert.match(ageTrack[0], /background:\s*var\(--rose-dark\)/);
  assert.match(distanceTrack[0], /background:\s*var\(--rose-dark\)/);
  assert.match(css, /\.preferences-distance-slider \{[^}]*accent-color:\s*var\(--rose-dark\)/);
});
