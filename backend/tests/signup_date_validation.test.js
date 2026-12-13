const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');

test('birth-date selects use the signup wizard error instead of generic select errors', async () => {
  const root = path.join(__dirname, '..', '..');
  const [selectScript, authScript] = await Promise.all([
    readFile(path.join(root, 'frontend', 'assets', 'js', 'custom_select.js'), 'utf8'),
    readFile(path.join(root, 'frontend', 'assets', 'js', 'auth.js'), 'utf8'),
  ]);

  assert.match(selectScript, /!select\.closest\('\[hidden\]'\)[\s\S]*?!select\.matches\('\[data-birth-date-part\]'\)/);
  assert.match(authScript, /Choose a valid day, month, and year\./);
});
