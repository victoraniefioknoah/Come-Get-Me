const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { validateCredentials } = require('../utils/validators');
const {
  normalizeGenderCategory,
  normalizeGenderPreference,
} = require('../services/matching_service');

test('gender identities and dating preferences share compatible categories', () => {
  assert.equal(normalizeGenderCategory('Man'), 'men');
  assert.equal(normalizeGenderCategory('Cis woman'), 'women');
  assert.equal(normalizeGenderCategory('Trans man'), 'men');
  assert.equal(normalizeGenderCategory('Non-binary'), 'nonbinary');
  assert.equal(normalizeGenderCategory('Another identity'), 'other');
  assert.equal(normalizeGenderPreference('Men'), 'men');
  assert.equal(normalizeGenderPreference('Women'), 'women');
  assert.equal(normalizeGenderPreference('Non-binary people'), 'nonbinary');
  assert.equal(normalizeGenderPreference('Everyone'), 'everyone');
});

test('registration requires a city for relevant local introductions', () => {
  const body = {
    name: 'Alex',
    email: 'alex@example.com',
    password: 'StrongPass1!',
    termsAccepted: true,
    gender: 'Man',
    birthDate: '1990-01-01',
    country: 'Canada',
    city: '',
  };
  const response = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
  let continued = false;

  validateCredentials('register')({ body }, response, () => { continued = true; });

  assert.equal(continued, false);
  assert.equal(response.statusCode, 400);
  assert.match(response.payload.error, /city or town/i);
});

test('onboarding collects meaningful matchmaking essentials without extra name fields', async () => {
  const root = path.join(__dirname, '..', '..');
  const [signupPage, profilePage, profileScript, discoverScript, profileController, discoverController, profileModel, matchController, feedController, validator] = await Promise.all([
    readFile(path.join(root, 'frontend', 'pages', 'register.html'), 'utf8'),
    readFile(path.join(root, 'frontend', 'pages', 'edit_profile.html'), 'utf8'),
    readFile(path.join(root, 'frontend', 'assets', 'js', 'profile.js'), 'utf8'),
    readFile(path.join(root, 'frontend', 'assets', 'js', 'discover.js'), 'utf8'),
    readFile(path.join(root, 'backend', 'controllers', 'profile_controller.js'), 'utf8'),
    readFile(path.join(root, 'backend', 'controllers', 'discover_controller.js'), 'utf8'),
    readFile(path.join(root, 'backend', 'models', 'profile.js'), 'utf8'),
    readFile(path.join(root, 'backend', 'controllers', 'match_controller.js'), 'utf8'),
    readFile(path.join(root, 'backend', 'controllers', 'feed_controller.js'), 'utf8'),
    readFile(path.join(root, 'backend', 'utils', 'validators.js'), 'utf8'),
  ]);
  assert.doesNotMatch(signupPage, /preferredName|Preferred name/i);
  assert.doesNotMatch(profilePage, /preferredName|Preferred name/i);
  assert.doesNotMatch(profileModel, /preferredName/);
  assert.doesNotMatch(profileController, /preferredName/);
  assert.match(profileController, /\['relationshipGoals', 'at least one relationship goal', 4, 1\]/);
  assert.match(profileController, /hasRequiredMatchmakingAnswers/);
  assert.match(profilePage, /name="relationshipGoals"/);
  assert.match(profilePage, /Non-binary people/);
  assert.match(profilePage, /Pick at least 3 things you enjoy/);
  assert.match(profilePage, /name="birthOrder"[^>]*required/);
  assert.match(profilePage, /name="siblingCount"[^>]*data-profile-range/);
  assert.match(profilePage, /What Matters Most to You in a Partner\?/);
  assert.match(profilePage, /name="partnerQualities" value="Kindness"/);
  assert.match(profilePage, /name="partnerQualitiesOther"/);
  assert.doesNotMatch(profilePage, /What personality do you appreciate\?|name="partnerPersonality"/i);
  for (const priority of [
    'Trust', 'Honesty', 'Good communication', 'Quality time', 'Affection', 'Loyalty',
    'Commitment', 'Shared values', 'Emotional support', 'Independence', 'Family', 'Mutual respect',
  ]) {
    assert.match(profilePage, new RegExp(`name="relationshipPriorities" value="${priority}"`));
  }
  assert.match(profileModel, /relationshipPriorities: stringList\(12, 40\)/);
  assert.doesNotMatch(profilePage, /Prefer not to say|Skip for now|data-onboarding-skip/i);
  assert.match(profileScript, /Choose at least three interests/);
  assert.match(profileScript, /Choose your number of siblings before continuing/);
  const savedInterestHelper = profileScript.match(
    /function addSavedCustomInterests[\s\S]*?(?=\n  function addInterestChoice)/,
  );
  assert.ok(savedInterestHelper);
  assert.doesNotMatch(savedInterestHelper[0], /values\.languages/);
  assert.match(profileScript, /const savedLanguages = Array\.isArray\(values\.languages\)/);
  assert.doesNotMatch(profileScript, /data-onboarding-skip|optionalSteps/);
  assert.doesNotMatch(profilePage, /data-save-status|Your progress saves automatically/);
  assert.match(profileScript, /function scheduleAutosave\(\)/);
  assert.match(profileScript, /function saveStep\(/);
  assert.match(profileController, /at least three interests/);
  assert.match(profileController, /\['siblingCount', 'your number of siblings', 7\]/);
  assert.match(profileController, /\['birthOrder', 'your birth order', 7\]/);
  assert.match(discoverController, /_normalizedRelationshipGoals/);
  assert.match(discoverController, /partnerAgeMin/);
  assert.match(discoverController, /profileFilter\.\$expr/);
  assert.match(discoverController, /genderPreferenceExpression/);
  assert.match(discoverController, /_normalizedPartnerQualities/);
  assert.match(discoverController, /setIntersection: \['\$_normalizedPartnerQualities', ownQualities\]/);
  assert.match(discoverController, /_normalizedRelationshipPriorities/);
  assert.match(discoverController, /setIntersection: \['\$_normalizedRelationshipPriorities', ownPriorities\]/);
  assert.match(profileController, /cleanedQualities\.length > 5/);
  assert.match(discoverScript, /mode=recommended/);
  assert.doesNotMatch(matchController, /preferredName/);
  assert.doesNotMatch(feedController, /preferredName/);
  assert.match(validator, /Enter your city or town to find nearby compatible members/);
  assert.match(signupPage, /Create Account/);
  assert.doesNotMatch(signupPage, /Prefer not to say/i);
  assert.doesNotMatch(profilePage, /Prefer not to say/i);
});
