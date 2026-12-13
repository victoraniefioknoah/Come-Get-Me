const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');

test('registration saves basics and profile onboarding does not repeat those questions', async () => {
  const root = path.join(__dirname, '..', '..');
  const [profileScript, profilePage, signupPage, authScript, authController] = await Promise.all([
    readFile(path.join(root, 'frontend', 'assets', 'js', 'profile.js'), 'utf8'),
    readFile(path.join(root, 'frontend', 'pages', 'edit_profile.html'), 'utf8'),
    readFile(path.join(root, 'frontend', 'pages', 'register.html'), 'utf8'),
    readFile(path.join(root, 'frontend', 'assets', 'js', 'auth.js'), 'utf8'),
    readFile(path.join(root, 'backend', 'controllers', 'auth_controller.js'), 'utf8'),
  ]);
  assert.match(authScript, /gender: authForm\.elements\.gender\.value/);
  assert.match(authScript, /name: authForm\.elements\.name\.value\.trim\(\)/);
  assert.doesNotMatch(authScript, /preferredName/);
  assert.doesNotMatch(authController, /preferredName/);
  assert.doesNotMatch(signupPage, /preferredName|Preferred name/i);
  assert.doesNotMatch(profilePage, /preferredName|Preferred name/i);
  assert.match(authScript, /genderShown: authForm\.elements\.genderShown\.checked/);
  assert.match(authScript, /ethnicity: authForm\.elements\.ethnicity\.value/);
  assert.match(authScript, /birthDate: authForm\.elements\.birthDate\.value/);
  assert.match(authScript, /country: selectedCountryName\(\)/);
  assert.match(authScript, /region: authForm\.elements\.region\.value\.trim\(\)/);
  assert.match(authScript, /city: authForm\.elements\.city\.value\.trim\(\)/);
  assert.match(authScript, /postalCode: authForm\.elements\.postalCode\.value\.trim\(\)/);
  for (const field of ['gender', 'ethnicity', 'birthDate', 'country', 'region', 'city', 'postalCode']) {
    assert.match(authController, new RegExp(`${field}:`));
  }

  assert.doesNotMatch(profileScript, /registrationBasicsSkipped/);
  assert.match(authScript, /profileResult\.profile\.onboardingComplete === false\s*\?\s*'\/pages\/edit_profile\.html'/);
  assert.match(profilePage, /<form class="profile-form" data-profile-form novalidate hidden>/);
  assert.match(profileScript, /profileForm\.hidden = false/);
  assert.match(profileScript, /profileValues\.secondLanguage/);
  assert.match(profilePage, /<legend class="onboarding-question">What are you looking for\?<\/legend>/);
  assert.doesNotMatch(profilePage, /<legend class="onboarding-question">A few basics<\/legend>/);
  assert.doesNotMatch(profilePage, /name="(?:birthDate|gender|genderShown|country|region|city|postalCode)"/);
  assert.match(profilePage, /<select id="ethnicity" name="ethnicity" data-choice-pills>/);
  assert.match(profilePage, /name="personalityTypes" value="Ambitious"/);
});

test('new profile questions stay on their intended stages and photos come before identity verification', async () => {
  const root = path.join(__dirname, '..', '..');
  const [profileScript, profilePage] = await Promise.all([
    readFile(path.join(root, 'frontend', 'assets', 'js', 'profile.js'), 'utf8'),
    readFile(path.join(root, 'frontend', 'pages', 'edit_profile.html'), 'utf8'),
  ]);
  const careerStart = profilePage.indexOf('<legend class="onboarding-question">Education and career</legend>');
  const partnerStart = profilePage.indexOf('<legend class="onboarding-question">Your ideal partner</legend>');
  const careerStep = profilePage.slice(careerStart, partnerStart);
  const partnerEnd = profilePage.indexOf('</fieldset>', partnerStart);
  const phoneStep = profilePage.indexOf('<legend class="onboarding-question">Verify your account</legend>');
  const codeStep = profilePage.indexOf('<legend class="onboarding-question">Verify your phone number</legend>');
  const identityStep = profilePage.indexOf('<legend class="onboarding-question">Identity verification</legend>');
  const photosStep = profilePage.indexOf('<legend class="onboarding-question">Let’s add some photos</legend>');
  const photoEditStep = profilePage.indexOf('<legend class="onboarding-question">Edit your photos</legend>');
  const photoOrderStep = profilePage.indexOf('<legend class="onboarding-question">Let’s finalize your photos</legend>');

  assert.doesNotMatch(profilePage, /name="countryOfOrigin"/);
  assert.match(careerStep, /name="languages"/);
  assert.match(careerStep, /data-language-choices/);
  assert.match(careerStep, /value="None" data-language-none/);
  assert.match(careerStep, /value="English"/);
  assert.match(careerStep, /data-language-more-options hidden/);
  assert.match(careerStep, /\+ More options/);
  assert.doesNotMatch(careerStep, /<input id="languages" name="languages"/);
  assert.doesNotMatch(careerStep, /name="secondLanguage"/);
  assert.ok(phoneStep > partnerEnd && codeStep > phoneStep && photosStep > codeStep);
  assert.ok(photoEditStep > photosStep && photoOrderStep > photoEditStep && identityStep > photoOrderStep);
  assert.match(profileScript, /const phoneNumberStepIndex = 8/);
  assert.match(profileScript, /const phoneCodeStepIndex = 9/);
  assert.match(profileScript, /const firstPhotoStepIndex = 10/);
  assert.match(profileScript, /const identityStepIndex = 13/);
});
