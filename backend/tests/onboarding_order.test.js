const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const Profile = require('../models/profile');
const { canAddProfilePhotos, getProfilePhotoLimit } = require('../utils/profile_photo_limits');
const websiteCopyCore = require('../../frontend/assets/js/website_copy_core');
const { getWebsiteCopySources } = require('../controllers/admin_management_controller');

test('Add a photo opens the in-place photo manager without navigating away from the profile', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, profileScript, profileOverviewScript] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'profile.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'profile_overview.js'), 'utf8'),
  ]);

  assert.match(appPage, /<button class="profile-edit-all" type="button" data-profile-add-photo hidden>Add a photo<\/button>/);
  assert.match(appPage, /data-photo-manager-input hidden/);
  assert.doesNotMatch(appPage, /href="\/pages\/edit_profile\.html\?focus=photos"/);
  assert.match(profileOverviewScript, /dataset\.photoManagerOpen = 'true'/);
  assert.match(profileOverviewScript, /fetch\('\/api\/profiles\/me\/photos'/);
  assert.match(profileScript, /requestedFocus === 'photos'[\s\S]*?verificationState\.phoneEnabled && !verificationState\.phoneVerified[\s\S]*?phoneNumberStepIndex[\s\S]*?firstPhotoStepIndex/);
});

test('phone verification and photo onboarding come before identity verification', async () => {
  const pagePath = path.join(__dirname, '..', '..', 'frontend', 'pages', 'edit_profile.html');
  const profileScriptPath = path.join(__dirname, '..', '..', 'frontend', 'assets', 'js', 'profile.js');
  const identityWizardPath = path.join(__dirname, '..', '..', 'frontend', 'assets', 'js', 'identity_wizard.mjs');
  const phoneScriptPath = path.join(__dirname, '..', '..', 'frontend', 'assets', 'js', 'phone_verification.js');
  const codeInputScriptPath = path.join(__dirname, '..', '..', 'frontend', 'assets', 'js', 'six_digit_code.js');
  const dashboardCssPath = path.join(__dirname, '..', '..', 'frontend', 'assets', 'css', 'dashboard.css');
  const profileRoutesPath = path.join(__dirname, '..', 'routes', 'profile_routes.js');
  const [page, profileScript, identityWizardScript, phoneScript, codeInputScript, dashboardCss, profileRoutes] = await Promise.all([
    readFile(pagePath, 'utf8'),
    readFile(profileScriptPath, 'utf8'),
    readFile(identityWizardPath, 'utf8'),
    readFile(phoneScriptPath, 'utf8'),
    readFile(codeInputScriptPath, 'utf8'),
    readFile(dashboardCssPath, 'utf8'),
    readFile(profileRoutesPath, 'utf8'),
  ]);
  const numberStep = page.indexOf('<legend class="onboarding-question">Verify your account</legend>');
  const codeStep = page.indexOf('<legend class="onboarding-question">Verify your phone number</legend>');
  const photoStep = page.indexOf('<legend class="onboarding-question">Let’s add some photos</legend>');
  const photoEditStep = page.indexOf('<legend class="onboarding-question">Edit your photos</legend>');
  const photoOrderStep = page.indexOf('<legend class="onboarding-question">Let’s finalize your photos</legend>');
  const partnerStep = page.indexOf('<legend class="onboarding-question">Your ideal partner</legend>');
  const identityStep = page.indexOf('<legend class="onboarding-question">Identity verification</legend>');
  const reviewStep = page.indexOf('<legend class="onboarding-question">Review your profile</legend>');
  const promiseStep = page.indexOf('<legend class="onboarding-question">Our community promise</legend>');

  assert.ok(partnerStep >= 0 && numberStep > partnerStep && codeStep > numberStep);
  assert.ok(photoStep > codeStep && photoEditStep > photoStep && photoOrderStep > photoEditStep);
  assert.ok(identityStep > photoOrderStep && reviewStep > identityStep && promiseStep > reviewStep);
  assert.match(page.slice(numberStep, codeStep), /data-phone-send/);
  assert.match(page, /We need your phone number to keep your account safe/);
  assert.match(page, /Add your mobile number and we’ll text you a verification code/);
  assert.match(page, /Use a mobile number that can receive text messages/);
  assert.match(page, /<a href="\/pages\/privacy.html">Learn more<\/a>/);
  assert.match(page, /data-phone-send>Send code<\/button>/);
  const phoneCodeStep = page.slice(codeStep, photoStep);
  assert.match(phoneCodeStep, /data-phone-code-fields/);
  assert.equal((phoneCodeStep.match(/data-phone-code-digit(?=[\s>])/g) || []).length, 6);
  assert.match(phoneCodeStep, /autocomplete="one-time-code"/);
  assert.doesNotMatch(phoneCodeStep, /<p[^>]*>.*(?:text|verification code).*/i);
  assert.match(phoneScript, /CGMSixDigitCode\.mount/);
  assert.match(codeInputScript, /input\.addEventListener\('paste'/);
  assert.match(codeInputScript, /event\.key === 'ArrowLeft'/);
  assert.match(profileScript, /querySelector\('\[data-phone-code-digit\]'\)/);
  assert.doesNotMatch(page, /<label for="phoneVerificationCallingCode">/);
  assert.match(page, /id="phoneVerificationCallingCode" type="hidden" data-phone-calling-code/);
  assert.match(profileScript, /phone-verification:code-sent/);
  assert.match(profileScript, /phone-verification:verified/);
  assert.match(profileScript, /Enter the SMS code we sent to verify your number\./);
  assert.doesNotMatch(profileScript, /You’ll continue your profile setup after verification/);
  assert.match(profileScript, /const partnerPreferencesStepIndex = 7/);
  assert.match(profileScript, /const phoneNumberStepIndex = 8/);
  assert.match(profileScript, /const phoneCodeStepIndex = 9/);
  assert.match(profileScript, /const firstPhotoStepIndex = 10/);
  assert.match(profileScript, /const identityStepIndex = 13/);
  assert.match(profileScript, /const communityPromiseStepIndex = 15/);
  assert.match(profileScript, /Your identity is protected\. A quick video selfie and ID help confirm you're the real person behind your profile\./);
  assert.doesNotMatch(profileScript, /Complete each step in order\. Your camera will turn on only after you choose Start\./);
  assert.match(page, /<h2>Let’s keep it real<\/h2>/);
  assert.match(page, /For more authentic connections, users in your region are required to complete a biometric Face Check using a short video selfie and an identity document\./);
  assert.match(page, /This helps prevent fraud, detect duplicate accounts, and enforce our terms\./);
  assert.match(page, /If your profile photos match your Face Check and identity document, you’ll receive a <strong>Photo Verified<\/strong> badge\./);
  assert.match(page, /Your profile won’t be visible to others until you complete this step\./);
  assert.match(page, /<a href="\/pages\/privacy\.html">Learn more<\/a>/);
  assert.match(page, /data-verification-continue>Complete now<\/button>/);
  assert.match(page, /<h2>Verify your profile<\/h2>/);
  assert.match(page, /data-face-placeholder/);
  assert.match(page, /data-face-verification-status role="status" aria-live="polite">Look straight ahead<\/p>/);
  assert.doesNotMatch(page, /data-face-start/);
  assert.match(page, /data-face-arrow="right"/);
  assert.match(page, /data-face-arrow="left"/);
  assert.match(page, /data-face-arrow="up"/);
  assert.match(page, /data-face-arrow="down"/);
  assert.doesNotMatch(page, /continuous face-verification video|encrypted for authorized identity review|defeat every spoof/);
  assert.match(identityWizardScript, /classList\.toggle\('identity-face-active', panelName === 'face'\)/);
  assert.match(identityWizardScript, /const POSE_HOLD_FRAME_COUNT = 15/);
  assert.match(identityWizardScript, /const DEFAULT_FACE_PROMPT = 'Look straight ahead'/);
  assert.match(identityWizardScript, /if \(shouldStartFaceCheck && state\.faceEnabled\) void startFaceCheck\(\)/);
  assert.ok(identityWizardScript.indexOf('const stream = await navigator.mediaDevices.getUserMedia')
    < identityWizardScript.indexOf("request('/api/profiles/me/identity-challenge'"));
  assert.match(identityWizardScript, /\['right', 'Move right', 'right'\]/);
  assert.doesNotMatch(identityWizardScript, /faceStartButton|challengeStartedAt|face check took too long|not detected yet|Adjust your position or retry the check/);
  assert.match(identityWizardScript, /\['straight', 'Look straight ahead', null\]/);
  assert.match(identityWizardScript, /\['left', 'Move left', 'left'\]/);
  assert.match(identityWizardScript, /\['up', 'Look up', 'up'\]/);
  assert.match(identityWizardScript, /\['down', 'Look down', 'down'\]/);
  assert.match(await readFile(path.join(__dirname, '..', '..', 'frontend', 'pages', 'privacy.html'), 'utf8'), /Camera access begins when you choose Complete now\./);
  assert.match(identityWizardScript, /context\.drawImage\(video, 0, 0, canvas\.width, canvas\.height\)/);
  assert.match(identityWizardScript, /aspectRatio: \{ ideal: 9 \/ 16 \}/);
  assert.match(dashboardCss, /\.identity-face-frame[^}]*overflow: hidden;[^}]*border-radius: 50%/);
  assert.match(dashboardCss, /\.identity-face-frame video,.identity-face-frame img[^}]*height: 160%;[^}]*object-fit: cover;[^}]*object-position: top center/);
  assert.match(page, /data-identity-verification-consent> I agree to submit the full verification video, which may include my upper body and nearby surroundings/);
  assert.match(profileScript, /if \(index >= identityStepIndex && !hasProfilePhoto\(\)\) index = firstPhotoStepIndex/);
  assert.match(profileScript, /onContinue: \(\) => moveForward\(\)/);
  assert.match(profileScript, /buildStepPayload\(partnerPreferencesStepIndex\)/);
  assert.match(profileScript, /advanceAfterPhone\(firstPhotoStepIndex, firstPhotoStepIndex \+ profileProgressOffset\)/);
  assert.match(phoneScript, /phone-verification:code-sent/);
  assert.match(phoneScript, /phone-verification:verified/);
  assert.doesNotMatch(phoneScript, /requestIpLocation/);
  assert.match(phoneScript, /syncFromProfileCountry/);
  assert.match(phoneScript, /phoneDetailsEdited/);
  assert.match(phoneScript, /new library\.AsYouType\(countryCode\)/);
  assert.match(phoneScript, /parsed\.isValid\(\)/);
  assert.match(phoneScript, /!phoneVerificationEnabled/);
  assert.match(page, /libphonenumber-max\.js/);
  assert.match(phoneScript, /Phone verification is not available right now/);
  assert.doesNotMatch(page.slice(numberStep, photoStep), /data-phone-skip/);
  assert.match(page, /aria-valuemax="16"/);
  assert.match(page, /data-onboarding-next>Next <span aria-hidden="true">↗<\/span>/);
  assert.equal((page.match(/<fieldset[^>]*data-onboarding-step/g) || []).length, 16);
  assert.equal(Profile.schema.path('onboardingStep').options.max, 18);
  assert.doesNotMatch(page, /data-(?:onboarding-next|verification-continue|face-continue|document-continue|document-next|identity-continue)[^>]*>Continue\b/);
  assert.match(profileScript, /const hidePhotoNavigation = !adminPhotoNavigation && !showPhotoNavigationToMembers/);
  assert.match(profileScript, /currentStep === firstPhotoStepIndex && hidePhotoNavigation/);
  assert.match(profileScript, /if \(currentStep === firstPhotoStepIndex\) setStep\(firstPhotoStepIndex \+ 1\)/);
  assert.match(profileScript, /account\.role === 'admin'/);
  assert.match(profileScript, /currentStep === firstPhotoStepIndex \+ 1 && hidePhotoNavigation/);
  assert.match(profileRoutes, /select\('name email emailVerified role \+membershipPlan twoFactorEnabled \+phoneNumber \+phoneVerifiedAt'\)/);
  assert.match(profileScript, /up to \$\{getPhotoLimit\(\)\}/);
  assert.match(dashboardCss, /\.onboarding-actions\[hidden\]\s*\{\s*display:\s*none;/);
  assert.match(page, /data-open-photo-picker>Add your photos<\/button>/);
  assert.equal(getProfilePhotoLimit({ membershipPlan: 'free' }), 3);
  assert.equal(getProfilePhotoLimit({ membershipPlan: 'premium' }), 5);
  assert.equal(canAddProfilePhotos({ membershipPlan: 'free' }, 2, 1), true);
  assert.equal(canAddProfilePhotos({ membershipPlan: 'free' }, 2, 2), false);
  assert.equal(canAddProfilePhotos({ membershipPlan: 'premium' }, 4, 1), true);
  assert.equal(canAddProfilePhotos({ membershipPlan: 'premium' }, 4, 2), false);
});

test('photo navigation is visible to members by default and only admins can hide it', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [profileScript, adminPage, adminScript, app, controller] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'profile.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'admin', 'index.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'admin_dashboard.js'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'app.js'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'controllers', 'admin_management_controller.js'), 'utf8'),
  ]);
  const PlatformSetting = require('../models/platform_setting');
  assert.equal(PlatformSetting.schema.path('showPhotoNavigationToMembers').defaultValue, true);
  assert.match(profileScript, /let showPhotoNavigationToMembers = true/);
  assert.match(profileScript, /adminPhotoNavigation = account && account\.role === 'admin'/);
  assert.match(profileScript, /fetch\('\/api\/platform\/settings'/);
  assert.match(profileScript, /showPhotoNavigationToMembers = settingsResult\.settings\.showPhotoNavigationToMembers !== false/);
  assert.match(adminPage, /name="showPhotoNavigationToMembers"/);
  assert.match(adminScript, /showPhotoNavigationToMembers: form\.elements\.showPhotoNavigationToMembers\.checked/);
  assert.match(app, /showPhotoNavigationToMembers: settings \? settings\.showPhotoNavigationToMembers !== false : true/);
  assert.match(controller, /'showPhotoNavigationToMembers'/);
  assert.match(controller, /showPhotoNavigationToMembers: settings\.showPhotoNavigationToMembers/);
});

test('public website copy covers static pages, shared footer, and frontend messages', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [home, page, appealPage, adminPage, adminScript, adminRoutes, controller, model, applyScript, footerScript] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'index.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'pages', 'edit_profile.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'pages', 'appeal.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'admin', 'index.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'admin_dashboard.js'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'routes', 'admin_routes.js'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'controllers', 'admin_management_controller.js'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'models', 'platform_setting.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'website_copy_apply.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'global_footer.js'), 'utf8'),
  ]);
  const entries = new Map();
  websiteCopyCore.collectScriptCopy(
    entries,
    'showMessage(`Please review ${count} answers before you continue.`);\ncaption.textContent = \'Main photo\';\nstatus.textContent = \'Ready\';\nbutton.addEventListener(\'click\', noop);',
    'profile.js',
  );
  assert.ok(entries.has('Please review ${count} answers before you continue.'));
  assert.ok(entries.has('Main photo'));
  assert.ok(entries.has('Ready'));
  assert.equal(entries.has('click'), false);
  assert.equal(websiteCopyCore.resolveText(
    'Please review 3 answers before you continue.',
    { 'Please review ${count} answers before you continue.': 'Check ${count} answers before continuing.' },
  ), 'Check 3 answers before continuing.');
  const copyCore = await readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'website_copy_core.js'), 'utf8');
  assert.match(copyCore, /setWebsiteCopyValidity/);
  assert.match(copyCore, /\['alert', 'confirm', 'prompt'\]/);
  assert.match(home, /global_footer\.js/);
  assert.match(footerScript, /website_copy_apply\.js/);
  assert.match(appealPage, /website_copy_apply\.js/);
  assert.match(applyScript, /\/api\/website-copy/);
  assert.match(applyScript, /document\.documentElement/);
  assert.match(adminPage, /data-admin-section="websiteCopy"/);
  assert.match(adminPage, /data-website-copy-form/);
  assert.match(adminScript, /\/api\/admin\/website-copy\/sources/);
  assert.match(adminScript, /collectDomCopy\(sourceDocument\.documentElement, url\)/);
  assert.match(adminScript, /collectScriptCopy\(entries, source, url\)/);
  assert.match(adminRoutes, /router\.use\(requireAuth, requireAdmin\)/);
  assert.match(adminRoutes, /router\.put\('\/website-copy'/);
  assert.match(controller, /website-copy\.updated/);
  assert.match(model, /onboardingCopy:/);
  const catalog = await new Promise((resolve, reject) => {
    getWebsiteCopySources({}, {
      set() { return this; },
      json(value) { resolve(value); },
    }, reject);
  });
  assert.ok(catalog.pages.some((entry) => entry.url === '/'));
  assert.ok(catalog.pages.some((entry) => entry.url === '/pages/privacy.html'));
  assert.ok(catalog.pages.some((entry) => entry.url === '/pages/app.html'));
  assert.ok(catalog.pages.some((entry) => entry.url === '/assets/components/site-footer.html'));
  assert.ok(catalog.scripts.some((entry) => entry.url === '/assets/js/profile.js'));
  assert.ok(catalog.serverMessages.some((entry) => entry.contexts.some((context) => context.startsWith('Server message'))));
  catalog.pages
    .filter((entry) => entry.url === '/' || entry.url.startsWith('/pages/'))
    .forEach((entry) => {
      assert.match(entry.source, /(?:global_footer|website_copy_apply)\.js/, `${entry.url} must load website text overrides`);
    });
});
