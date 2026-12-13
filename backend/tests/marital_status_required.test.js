const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');

test('required match details cannot be declined or skipped during onboarding', async () => {
  const root = path.join(__dirname, '..', '..');
  const [profilePage, profileScript, profileController] = await Promise.all([
    readFile(path.join(root, 'frontend', 'pages', 'edit_profile.html'), 'utf8'),
    readFile(path.join(root, 'frontend', 'assets', 'js', 'profile.js'), 'utf8'),
    readFile(path.join(root, 'backend', 'controllers', 'profile_controller.js'), 'utf8'),
  ]);
  for (const [field, label, placeholder] of [
    ['relationshipStatus', 'Marital status', 'Choose your marital status'],
    ['eyeColor', 'Eye color', 'Choose your eye color'],
    ['hairColor', 'Hair color', 'Choose your hair color'],
    ['bodyType', 'Body type', 'Choose your body type'],
  ]) {
    const selectStart = profilePage.indexOf(`<select id="${field}"`);
    const selectEnd = profilePage.indexOf('</select>', selectStart);
    assert.ok(selectStart >= 0 && selectEnd >= 0, `${field} select is present`);
    const select = profilePage.slice(selectStart, selectEnd + '</select>'.length);

    assert.match(select, /\srequired>/);
    assert.ok(select.includes(placeholder));
    assert.doesNotMatch(select, /Prefer not to say/);
    assert.ok(profilePage.includes(`${label} <span class="label-hint">Required</span>`));
  }
  assert.doesNotMatch(profileScript, /data-onboarding-skip|Skip for now|optionalSteps/);
  assert.match(profileScript, /select\[data-choice-pills\]\[required\]/);
  assert.match(profileScript, /missingChoice/);
  assert.match(profileController, /requestedStep >= requiredStep/);
  assert.match(profileController, /\['relationshipGoals', 'at least one relationship goal', 4, 1\]/);
  assert.match(profileController, /\['interests', 'at least three interests', 8, 3\]/);
  for (const field of ['relationshipStatus', 'eyeColor', 'hairColor', 'bodyType']) {
    assert.match(profileController, new RegExp(`'${field}'`));
    assert.match(profileController, new RegExp(`profile\\.${field}\\.trim\\(\\)\\.length > 0`));
  }
});
