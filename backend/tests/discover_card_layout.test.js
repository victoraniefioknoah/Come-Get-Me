const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');

test('Meet Me profile taps open the full profile screen without intercepting card actions', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [page, styles, discoverScript, profileOverview] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'discover.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'profile_overview.js'), 'utf8'),
  ]);
  const cardStart = page.indexOf('<article class="person-card"');
  const cardEnd = page.indexOf('</article>', cardStart);
  const actionsStart = page.indexOf('<div class="person-actions"', cardStart);

  assert.ok(cardStart >= 0 && cardEnd > cardStart);
  assert.ok(actionsStart > cardStart && actionsStart < cardEnd);
  assert.match(page.slice(cardStart, cardEnd), /data-person-profile-open/);
  assert.doesNotMatch(page.slice(cardStart, cardEnd), />View full profile<\/button>/);
  assert.doesNotMatch(page, /data-discover-profile-dialog/);
  assert.match(discoverScript, /personCard\.addEventListener\('click'/);
  assert.match(discoverScript, /event\.target\.closest\('\[data-action\]'\)/);
  assert.match(discoverScript, /url\.searchParams\.set\('profileId', person\.id\)/);
  assert.match(discoverScript, /window\.dispatchEvent\(new PopStateEvent\('popstate'\)\)/);
  assert.match(profileOverview, /\/api\/discover\/profiles\/\$\{encodeURIComponent\(profileId\)\}/);
  assert.match(profileOverview, /buildPresentation\(result\.profile, result\.user, false\)/);
  assert.match(styles, /\.app-shell \.person-card\s*\{[^}]*position: relative/);
  assert.match(styles, /\.app-shell \.person-actions\s*\{[^}]*position: absolute/);
  assert.match(styles, /\.app-shell \.person-photo-profile-open\s*\{[^}]*position: absolute/);
});
