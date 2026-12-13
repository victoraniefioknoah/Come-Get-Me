const assert = require('node:assert/strict');
const { readdir, readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

class ProfileOverviewElement {
  constructor(dataset = {}) {
    this.dataset = dataset;
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.classes = new Set();
    this.collapsedHeight = 0;
    this.expandedHeight = 0;
    this.classList = {
      add: (value) => this.classes.add(value),
      remove: (value) => this.classes.delete(value),
      contains: (value) => this.classes.has(value),
      toggle: (value, force) => {
        const shouldAdd = force === undefined ? !this.classes.has(value) : force;
        if (shouldAdd) this.classes.add(value);
        else this.classes.delete(value);
        return shouldAdd;
      },
    };
    this.hidden = false;
    this.textContent = '';
  }

  getBoundingClientRect() {
    return { height: this.classes.has('is-expanded') ? this.expandedHeight : this.collapsedHeight };
  }

  addEventListener(type, listener) {
    this.listeners[type] = listener;
  }

  append(...children) {
    this.children.push(...children);
  }

  replaceChildren(...children) {
    this.children = children;
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  focus() {}

  get renderedText() {
    return `${this.textContent}${this.children.map((child) => (
      typeof child === 'string' ? child : child.renderedText
    )).join('')}`;
  }
}

async function runProfileOverview(profile, user = { name: 'Jordan' }, profileStatus = 200, search = '?view=profile') {
  const section = new ProfileOverviewElement();
  const editContent = new ProfileOverviewElement();
  const editPanel = new ProfileOverviewElement();
  const previewPanel = new ProfileOverviewElement();
  const status = new ProfileOverviewElement();
  const publicStatus = new ProfileOverviewElement();
  const addPhotoLink = new ProfileOverviewElement();
  addPhotoLink.hidden = true;
  const homePreview = new ProfileOverviewElement();
  const logoutButton = new ProfileOverviewElement();
  const profileTabs = new ProfileOverviewElement();
  const profileTitle = new ProfileOverviewElement();
  const sectionHeading = new ProfileOverviewElement();
  const photoViewerCalls = [];
  const tabs = [
    new ProfileOverviewElement({ profileTab: 'edit' }),
    new ProfileOverviewElement({ profileTab: 'preview' }),
  ];
  previewPanel.hidden = true;
  section.querySelector = (selector) => ({
    '[data-profile-edit-content]': editContent,
    '[data-profile-edit-panel]': editPanel,
    '[data-profile-preview-panel]': previewPanel,
    '.profile-view-tabs': profileTabs,
    '#profile-view-title': profileTitle,
    '[data-profile-status]': status,
    '[data-public-profile-status]': publicStatus,
    '[data-profile-add-photo]': addPhotoLink,
    '[data-profile-home-preview]': homePreview,
    '[data-profile-logout]': logoutButton,
  })[selector];
  section.querySelectorAll = () => tabs;
  const document = {
    querySelector: (selector) => {
      if (selector === '[data-profile-section]') return section;
      if (selector === '[data-section-title]') return sectionHeading;
      return null;
    },
    createElement: () => new ProfileOverviewElement(),
    createElementNS: () => new ProfileOverviewElement(),
    createTextNode: (text) => text,
    addEventListener: () => {},
  };
  const location = {
    search,
    href: `http://localhost:3000/pages/app.html${search}`,
    replace: () => {},
    assign: () => {},
  };
  const history = {
    state: null,
    replaceState(state, title, nextUrl) {
      const url = new URL(nextUrl, location.href);
      location.href = url.href;
      location.search = url.search;
    },
  };
  const fetch = async (url) => {
    if (url.startsWith('/api/discover/profiles/')) {
      return {
        status: profileStatus,
        ok: profileStatus >= 200 && profileStatus < 300,
        json: async () => ({ profile, user }),
      };
    }
    if (url === '/api/profiles/me') {
      return {
        status: profileStatus,
        ok: profileStatus >= 200 && profileStatus < 300,
        json: async () => ({ profile }),
      };
    }
    return {
      status: 200,
      ok: true,
      json: async () => ({ user }),
    };
  };
  const script = await readFile(
    path.join(__dirname, '..', '..', 'frontend', 'assets', 'js', 'profile_overview.js'),
    'utf8',
  );
  vm.runInNewContext(script, {
    document,
    window: {
      location,
      history,
      CGMProfilePhotoViewer: {
        open: (...args) => photoViewerCalls.push(args),
      },
    },
    fetch,
    URL,
    URLSearchParams,
    requestAnimationFrame: (callback) => callback(),
  });
  await new Promise((resolve) => setImmediate(resolve));
  return {
    addPhotoLink,
    editContent,
    editPanel,
    homePreview,
    location,
    photoViewerCalls,
    previewPanel,
    profileTabs,
    profileTitle,
    publicStatus,
    sectionHeading,
    status,
    tabs,
  };
}

async function findHtmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return findHtmlFiles(entryPath);
    return entry.isFile() && entry.name.endsWith('.html') ? [entryPath] : [];
  }));
  return nested.flat();
}

test('switching app sections keeps the brand in a fixed header position', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const navigationScript = await readFile(
    path.join(projectRoot, 'frontend', 'assets', 'js', 'section_navigation.js'),
    'utf8',
  );

  assert.match(navigationScript, /appBrand\.hidden = false/);
  assert.match(navigationScript, /appHeaderContext\.hidden = \(accountPageView && !mobileHeaderMedia\.matches\)\s*\|\| \(!accountPageView && \(!mobileHeaderMedia\.matches \|\| section === 'meet_me'\)\)/);
  assert.match(navigationScript, /appHeaderTitle\.hidden = \(accountPageView && !mobileHeaderMedia\.matches\)\s*\|\| \(!accountPageView && \(!mobileHeaderMedia\.matches \|\| section === 'meet_me'\)\)/);
  assert.match(navigationScript, /accountPageView && !mobileHeaderMedia\.matches/);
  assert.match(navigationScript, /accountView \? 'account'/);
  assert.match(navigationScript, /section === 'meet_me'/);
  assert.match(navigationScript, /appBoostButton\.hidden = accountPageView && !\(profileView && mobileHeaderMedia\.matches\)/);
  assert.match(navigationScript, /appHeaderActions\.hidden = profileView && !mobileHeaderMedia\.matches/);
  assert.match(navigationScript, /notificationToggle\.hidden = profileView && mobileHeaderMedia\.matches/);
  assert.doesNotMatch(navigationScript, /appBrand\.hidden = profileView \|\| section !== 'meet_me'/);
});

test('Feed composer omits the member avatar above the text field', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, sectionStyles] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
  ]);
  const composer = appPage.match(/<form class="feed-composer"[\s\S]*?<\/form>/)?.[0] || '';

  assert.ok(composer);
  assert.doesNotMatch(composer, /data-feed-current-avatar|feed-composer-avatar/);
  assert.match(composer, /placeholder="Share a little moment\.\.\."/);
  assert.match(composer, /<button class="feed-primary-button" type="submit" disabled>Post<\/button>/);
  assert.match(composer, /<option value="all">◎ Everyone<\/option>/);
  assert.match(sectionStyles, /\.feed-compose-preview \{ margin-left: 0; \}/);
  assert.match(sectionStyles, /\.feed-composer \{ width: 100%; min-width: 0;/);
  assert.match(sectionStyles, /\.feed-composer-tools \.cgm-select \{ width: 92px; max-width: 92px; flex: 0 1 92px; \}/);
  assert.match(sectionStyles, /\.feed-composer-actions \.feed-primary-button \{ min-width: 52px; min-height: 42px;/);
});

test('Manage Account saves granular email choices and includes the account security actions', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, navigationScript, accountScript, authScript, adminAuthScript, sectionStyles, profileRoutes, profileController, profileModel] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'section_navigation.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'account_settings.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'auth.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'admin_auth.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'routes', 'profile_routes.js'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'controllers', 'profile_controller.js'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'models', 'profile.js'), 'utf8'),
  ]);

  assert.match(appPage, /data-account-view/);
  assert.match(appPage, /data-account-section/);
  assert.match(appPage, /account-dialog-actions account-dialog-actions--spread/);
  assert.match(appPage, /data-two-factor-code-label hidden/);
  assert.match(appPage, /account-dialog-actions account-dialog-actions--spread">[\s\S]*?data-two-factor-cancel[\s\S]*?data-two-factor-confirm/);
  for (const preference of ['emailMatchNotifications', 'emailMessageNotifications', 'emailActivityUpdates', 'emailMarketing']) {
    assert.match(appPage, new RegExp(`name="${preference}"`));
    assert.match(accountScript, new RegExp(`${preference}: contactForm\\.elements\\.${preference}\\.checked`));
    assert.match(profileModel, new RegExp(`${preference}: \\{ type: Boolean, default: undefined \\}`));
    assert.match(profileController, new RegExp(`'${preference}'`));
  }
  assert.match(appPage, /Manage push notifications in your device settings\./);
  assert.match(accountScript, /changes\.emailNotifications = changes\.emailMatchNotifications/);
  assert.match(profileRoutes, /\.select\('discoverable emailNotifications emailMatchNotifications emailMessageNotifications emailActivityUpdates emailMarketing inAppNotifications'\)/);
  assert.match(profileRoutes, /emailPreference\('emailMarketing', false\)/);
  assert.match(profileController, /Email preferences must be selected or cleared/);
  assert.match(navigationScript, /url\.searchParams\.set\('view', 'account'\)/);
  assert.match(accountScript, /\/api\/profiles\/me\/account\/two-factor\/start/);
  assert.match(accountScript, /action: twoFactorAction/);
  assert.match(accountScript, /\/api\/profiles\/me\/account\/two-factor\/verify/);
  assert.match(accountScript, /\/api\/profiles\/me\/account\/deactivate/);
  assert.match(accountScript, /method: 'DELETE'/);
  assert.match(authScript, /purpose: 'login'/);
  assert.match(adminAuthScript, /purpose: 'admin_login'/);
  assert.match(sectionStyles, /\.account-settings-dialog::backdrop/);
  assert.match(sectionStyles, /\.app-header\[data-active-section="meet_me"\]\[data-active-view="account"\] \.app-brand \{ display: none; \}/);
  assert.match(sectionStyles, /\.account-settings-dialog \[hidden\] \{ display: none !important; \}/);
  assert.match(sectionStyles, /\.account-dialog-actions--spread \{ justify-content: space-between; \}/);
  assert.match(sectionStyles, /\.account-settings-dialog label\[data-two-factor-code-label\][\s\S]*?flex-direction: column/);
  assert.match(sectionStyles, /html\[data-theme="dark"\] \.app-shell \.account-settings-dialog/);
});

test('Manage phone number has its own accessible screen and refreshes the account summary after verification', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, navigationScript, phoneSettingsScript, accountScript, sectionStyles] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'section_navigation.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'account_phone_settings.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'account_settings.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
  ]);
  const codeGroup = appPage.match(/class="phone-code-inputs"[\s\S]*?<\/div>/)?.[0] || '';

  assert.match(appPage, /data-phone-settings-view/);
  assert.match(appPage, /data-phone-settings-section aria-labelledby="phone-settings-title"/);
  assert.match(appPage, /id="phone-settings-title">Manage phone number/);
  assert.match(appPage, /used for account security and verification, not marketing messages/);
  assert.equal((codeGroup.match(/data-code-digit/g) || []).length, 6);
  assert.match(appPage, /account_phone_settings\.js[\s\S]*?section_navigation\.js/);
  assert.match(navigationScript, /url\.searchParams\.set\('view', 'phone'\)/);
  assert.match(navigationScript, /phoneSettingsView \? 'Back to Manage Account'/);
  assert.match(phoneSettingsScript, /phone-verification:allow-change/);
  assert.match(phoneSettingsScript, /phone-verification:verified/);
  assert.match(phoneSettingsScript, /phone-settings:updated/);
  assert.match(accountScript, /phone-settings:updated/);
  assert.match(sectionStyles, /\.phone-settings-section\[hidden\] \{ display: none; \}/);
  assert.match(sectionStyles, /html\[data-theme="dark"\] \.app-shell \.phone-settings-current/);
});

test('Preferences opens a dedicated screen, shares account view width, and saves location, age, and distance choices', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, navigationScript, preferencesScript, discoverScript, sectionStyles, profileController, profileModel] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'section_navigation.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'preferences.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'discover.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'controllers', 'profile_controller.js'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'models', 'profile.js'), 'utf8'),
  ]);

  assert.match(sectionStyles, /\.app-section \{ --account-view-width: 560px;/);
  for (const section of ['profile-overview', 'manage-account-section', 'phone-settings-section', 'preferences-section']) {
    assert.match(sectionStyles, new RegExp(`\\.${section} \\{[^}]*width: min\\(100%, var\\(--account-view-width\\)\\)`));
  }
  assert.match(appPage, /data-preferences-view/);
  assert.match(appPage, /data-preferences-section aria-labelledby="preferences-title"/);
  assert.match(appPage, /data-preferences-location-open/);
  assert.match(appPage, /data-preferences-age-min/);
  assert.match(appPage, /data-preferences-age-max/);
  assert.match(appPage, /data-preferences-distance/);
  assert.match(appPage, /data-preferences-save/);
  assert.match(appPage, /preferences\.js[\s\S]*?section_navigation\.js/);
  assert.match(navigationScript, /url\.searchParams\.set\('view', 'preferences'\)/);
  assert.match(navigationScript, /preferencesView \? 'Back to My Profile'/);
  assert.match(navigationScript, /const accountPageView = profileView \|\| accountView \|\| phoneSettingsView \|\| preferencesView/);
  assert.match(preferencesScript, /request\('\/api\/profiles\/me'\)/);
  for (const field of ['city', 'region', 'country', 'partnerAgeMin', 'partnerAgeMax', 'distanceKm']) {
    assert.match(preferencesScript, new RegExp(`${field}:`));
    assert.ok(profileController.includes(`'${field}'`));
    assert.match(profileModel, new RegExp(`${field}:`));
  }
  assert.match(discoverScript, /app:preferences-saved/);
});

test('profile tabs render saved public details while keeping private answers and exact birth date out', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, navigationScript, profileScript, profileOverviewScript, sectionStyles, editProfilePage, exploreScript, interestScript] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'section_navigation.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'profile.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'profile_overview.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'pages', 'edit_profile.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'explore.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'interest.js'), 'utf8'),
  ]);
  const profile = {
    birthDate: '1990-07-01T00:00:00.000Z',
    gender: 'Woman',
    genderShown: false,
    ethnicity: 'Black',
    religion: 'Christian - other',
    city: 'Toronto',
    region: 'Ontario',
    heightCm: 152,
    occupation: 'Web Development',
    educationLevel: 'High school',
    relationshipStatus: 'Single',
    relationshipGoals: ['For Dating'],
    interestedIn: ['Everyone'],
    headline: 'Loves live music',
    bio: 'I’m a Christian, and my faith plays a big role in how I live and treat others.',
    eyeColor: 'Brown',
    hairColor: 'Black',
    bodyType: 'Average',
    drugUse: 'No',
    personalityTypes: ['Ambitious', 'Adventurer'],
    interests: ['Dancing', 'Walking', 'Music', 'Swimming'],
    smoking: 'No',
    drinking: 'No',
    hasChildren: false,
    wantsChildren: 'Yes',
    birthOrder: 'Oldest',
    siblingCount: 1,
    preferredSmoking: 'No',
    dateOthersWithChildren: 'No',
    partnerAgeMin: 25,
    partnerAgeMax: 45,
    partnerQualities: ['Kindness'],
    relationshipPriorities: ['Communication'],
    partnerPersonality: ['Thoughtful'],
    pets: 'Dog',
    vehicleOwnership: 'Yes',
    secondLanguage: 'Spanish',
    longestRelationshipYears: 12,
    incomeBracket: 'Under $25,000',
    talkAbout: 'Travel and building a meaningful life. I enjoy experiencing new places and good food and meaningful conversations. I enjoy cooking and those deep talks that make time fly.',
    postalCode: 'private-postal-code',
    phoneNumber: 'private-phone-number',
    onboardingComplete: true,
    faceVerifiedAt: '2025-01-01T00:00:00.000Z',
    discoverable: true,
    photoUrls: ['/uploads/profile-one.jpg', '/uploads/profile-two.jpg'],
  };
  const result = await runProfileOverview(profile);
  const editText = result.editContent.renderedText;
  const previewText = result.previewPanel.renderedText;

  assert.match(appPage, /id="profile-view-title">Profile/);
  assert.match(appPage, /data-profile-tab="edit">Edit profile/);
  assert.match(appPage, /data-profile-tab="preview">View profile/);
  assert.match(appPage, /data-dialog-income hidden/);
  assert.match(appPage, /data-interest-profile-income hidden/);
  assert.match(editProfilePage, /Income <span class="label-hint">Optional · visible to Premium members<\/span>/);
  assert.match(exploreScript, /income\.hidden = !profile\.incomeBracket/);
  assert.match(interestScript, /income\.hidden = !person\.incomeBracket/);
  assert.match(appPage, /assets\/css\/sections\.css\?v=32/);
  assert.match(navigationScript, /publicProfileView \? 'Profile' : 'My Profile'/);
  assert.match(navigationScript, /url\.searchParams\.delete\('profileTab'\)/);
  assert.match(navigationScript, /appHeaderActions\.hidden = profileView/);
  assert.match(profileScript, /profileEditFocusSteps = \{[\s\S]*?basics: 1,[\s\S]*?goals: 0,[\s\S]*?bio: 5,[\s\S]*?partner: partnerPreferencesStepIndex/);
  assert.match(sectionStyles, /\.profile-preview-photos/);
  assert.match(sectionStyles, /\.profile-view-tabs \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.doesNotMatch(sectionStyles, /body\[data-active-view="profile"\] \.primary-navigation \[data-section="feed"\] \{ display: none; \}/);
  assert.match(editText, /BasicsAge36LocationToronto, Ontario/);
  assert.match(editText, /GenderWomanNot visible to other members/);
  assert.match(editText, /Bio/);
  assert.match(editText, /ReligionChristian - otherEthnicityBlack/);
  assert.match(editText, /About MeI’m a Christian, and my faith plays a big role in how I live and treat others\./);
  assert.doesNotMatch(editText, /Languages|Relationship priorities/);
  assert.match(sectionStyles, /\.profile-editor-about-copy/);
  const presentation = result.editContent.children[0];
  const hero = presentation.children[0];
  assert.equal(hero.className, 'profile-editor-hero');
  assert.equal(hero.children[1].children[0].textContent, 'Jordan');
  assert.equal(hero.children[2].children[0].textContent, profile.headline);
  const photoGallery = hero.children[0];
  assert.equal(photoGallery.className, 'profile-editor-photo-gallery');
  assert.equal(photoGallery.children.length, 2);
  const editPhotosButton = photoGallery.children[1].children.find((child) => (
    child.className === 'profile-editor-photo-action'
  ));
  assert.equal(editPhotosButton.type, 'button');
  assert.equal(editPhotosButton.dataset.photoManagerOpen, 'true');
  assert.equal(editPhotosButton.href, undefined);
  assert.equal(editPhotosButton.renderedText, 'Edit photos');
  assert.match(appPage, /data-profile-photo-manager/);
  assert.match(appPage, /type="file" accept="image\/jpeg,image\/png,image\/webp" multiple data-photo-manager-input/);
  assert.match(profileOverviewScript, /data-photo-manager-remove-pending/);
  assert.match(profileOverviewScript, /data-photo-manager-remove-saved/);
  assert.match(profileOverviewScript, /method: 'DELETE'/);
  assert.ok(presentation.children.indexOf(hero) < presentation.children.indexOf(
    presentation.children.find((child) => child.className.includes('profile-editor-verification')),
  ));
  const basicsGroup = presentation.children.find((child) => (
    child.className === 'profile-editor-group' && child.children[0].textContent === 'Basics'
  ));
  const ageRow = basicsGroup.children.slice(1).find((row) => row.children[1].children[0].textContent === 'Age');
  const locationRow = basicsGroup.children.slice(1).find((row) => row.children[1].children[0].textContent === 'Location');
  assert.equal(ageRow.href, undefined);
  assert.equal(locationRow.href, undefined);
  const bioGroup = presentation.children.find((child) => (
    child.className === 'profile-editor-group' && child.children[0].textContent === 'Bio'
  ));
  const religionRow = bioGroup.children.slice(1).find((row) => row.children[1].children[0].textContent === 'Religion');
  const ethnicityRow = bioGroup.children.slice(1).find((row) => row.children[1].children[0].textContent === 'Ethnicity');
  const aboutSection = presentation.children.find((child) => child.className === 'profile-editor-about');
  assert.equal(religionRow.href, '/pages/edit_profile.html?focus=career');
  assert.equal(ethnicityRow.href, '/pages/edit_profile.html?focus=career');
  assert.equal(aboutSection.children[0].children[1].href, '/pages/edit_profile.html?focus=bio');
  assert.equal(aboutSection.children[1].textContent, profile.bio);
  assert.match(editText, /LifestyleSmokingNoDrinkingNoDrugsNoAmbitionAmbitiousHas kidsNoWant kids\?Wants kids/);
  assert.match(editText, /More About MeSignCancerPetsDogPersonalityAdventurerCarYesSecond languageSpanishLongest relationshipOver 10 years/);
  assert.match(editText, /Extended ProfileBirth orderI'm the oldest of 2 kidsWould you date a smoker\?I wouldn't date a smokerWould you date someone who has kids\?I won't date someone with kidsIncomeUnder 25,000/);
  assert.match(editText, /InterestsDancingWalkingMusicSwimming/);
  assert.match(editText, /Conversation StartersTravel and building a meaningful life\./);
  assert.match(sectionStyles, /\.profile-editor-group--extended/);
  assert.match(sectionStyles, /\.profile-editor-chip-list/);
  assert.match(sectionStyles, /\.profile-overview\.is-public-profile \.profile-account-panel \{ display: none; \}/);
  assert.doesNotMatch(sectionStyles, /body\[data-active-view="profile"\] \.profile-account-panel \{ display: none; \}/);
  assert.equal(presentation.children.filter((child) => child.className === 'profile-editor-about').length, 1);
  assert.equal((editText.match(/I’m a Christian/g) || []).length, 1);
  assert.ok(editText.indexOf('About Me') < editText.indexOf('Lifestyle'));
  assert.ok(editText.indexOf('Lifestyle') < editText.indexOf('More About Me'));
  assert.ok(editText.indexOf('More About Me') < editText.indexOf('Extended Profile'));
  assert.ok(editText.indexOf('Extended Profile') < editText.indexOf('Interests'));
  assert.ok(editText.indexOf('Interests') < editText.indexOf('Conversation Starters'));
  assert.match(sectionStyles, /\.profile-editor-group--lifestyle/);
  assert.match(sectionStyles, /\.profile-editor-group--more/);
  assert.match(editText, /Toronto, Ontario/);
  assert.match(previewText, /Loves live music/);
  assert.match(previewText, /Dancing/);
  assert.match(previewText, /Travel and building a meaningful life/);
  assert.doesNotMatch(previewText, /Woman|1990|private-|Smoking|Drinking|Drugs/);
  const publicPresentation = result.previewPanel.children[0];
  assert.equal(publicPresentation.children[0].className, 'profile-preview-photos');
  assert.equal(publicPresentation.children[2].className, 'profile-preview-facts');
  assert.equal(publicPresentation.children[2].children.length, 3);
  assert.equal(publicPresentation.children[3].className, 'profile-preview-highlighted-details');
  assert.match(publicPresentation.children[3].renderedText, /Web DevelopmentHigh school/);
  assert.equal(publicPresentation.children[4].className, 'profile-preview-interest-section');
  assert.equal(publicPresentation.children[5].className, 'profile-preview-bio-section');
  assert.match(publicPresentation.children[5].renderedText, /Brown eyesBlack hairAverage bodyChristian - otherBlack/);
  assert.equal(publicPresentation.children[6].className, 'profile-preview-about-section');
  assert.match(publicPresentation.children[6].renderedText, /About Jordan/);
  assert.equal(publicPresentation.children[7].className, 'profile-preview-bio-divider');
  const bioParagraph = publicPresentation.children[6].children[1];
  const bioDivider = publicPresentation.children[7];
  bioParagraph.collapsedHeight = 60;
  bioParagraph.expandedHeight = 60;
  assert.equal(publicPresentation.children[8].className, 'profile-preview-lifestyle-section');
  assert.match(publicPresentation.children[8].renderedText, /Lifestyle.*I'm ambitious.*Don't have kids.*I want kids/);
  assert.equal(publicPresentation.children[9].className, 'profile-preview-more-section');
  assert.match(publicPresentation.children[9].renderedText, /Cancer.*Have a dog.*I'm an adventurer.*I own a car.*I speak Spanish/);
  assert.equal(publicPresentation.children[10].className, 'profile-preview-extended-section');
  assert.match(publicPresentation.children[10].renderedText, /I'm the oldest of 2 kidsI wouldn't date a smokerI won't date someone with kids/);
  assert.match(publicPresentation.children[10].renderedText, /Preferred age range: 25–45KindnessCommunicationThoughtful/);
  assert.equal(
    publicPresentation.children[10].children.find((child) => child.className === 'profile-preview-row')
      .attributes['aria-label'],
    'Income range: Under $25,000',
  );
  assert.equal(publicPresentation.children[11].className, 'profile-preview-conversation-section');
  assert.match(publicPresentation.children[11].renderedText, /Conversation StartersTravel and building a meaningful life\./);
  assert.doesNotMatch(previewText, /Looking for|Preferred age range25–45/);
  assert.match(sectionStyles, /\.profile-preview-more-chips \{ margin-top: 14px; justify-content: center; \}/);
  assert.match(sectionStyles, /\.profile-preview-sibling-illustration \{[^}]*justify-content: center/);
  assert.equal((previewText.match(/Travel and building a meaningful life/g) || []).length, 1);
  assert.equal((previewText.match(/I’m a Christian, and my faith/g) || []).length, 1);
  assert.match(previewText, /DancingWalkingMusicSwimming/);
  assert.doesNotMatch(editText, /Your profile details and photos are shown here/);
  assert.equal(result.addPhotoLink.textContent, 'Edit photos');
  assert.equal(result.addPhotoLink.hidden, false);
  assert.equal(result.previewPanel.hidden, true);
  result.tabs[1].listeners.click();
  assert.equal(result.editPanel.hidden, true);
  assert.equal(result.previewPanel.hidden, false);
  assert.equal(bioDivider.hidden, true);
  assert.equal(bioParagraph.classes.has('is-expanded'), true);
  assert.equal(bioParagraph.textContent, profile.bio);
  assert.equal(result.tabs[1].attributes['aria-selected'], 'true');
  assert.equal(result.location.search, '?view=profile&profileTab=preview');
});

test('long biographies remain unlimited and show a toggle only when the text overflows', async () => {
  const bio = 'This is a longer profile story that members can write in their own words. '.repeat(20);
  const formHtml = await readFile(
    path.join(__dirname, '..', '..', 'frontend', 'pages', 'edit_profile.html'),
    'utf8',
  );
  const result = await runProfileOverview({ bio });
  const presentation = result.previewPanel.children[0];
  const about = presentation.children.find((child) => child.className === 'profile-preview-about-section');
  const divider = presentation.children.find((child) => child.className === 'profile-preview-bio-divider');
  const paragraph = about.children[1];
  const toggle = divider.children[0];

  assert.ok(bio.length > 500);
  assert.match(formHtml, /<textarea id="bio" name="bio" rows="3"(?=[ >])/);
  assert.doesNotMatch(formHtml, /<textarea id="bio"[^>]*maxlength=/i);
  paragraph.collapsedHeight = 100;
  paragraph.expandedHeight = 220;
  result.tabs[1].listeners.click();

  assert.equal(divider.hidden, false);
  assert.equal(paragraph.classes.has('is-expanded'), false);
  toggle.listeners.click();
  assert.equal(paragraph.classes.has('is-expanded'), true);
  assert.equal(toggle.attributes['aria-expanded'], 'true');
  assert.equal(paragraph.textContent, bio.trim());
});

test('profile preview selection survives refresh and edit selection clears it', async () => {
  const result = await runProfileOverview(
    {},
    { name: 'Jordan' },
    200,
    '?view=profile&profileTab=preview',
  );

  assert.equal(result.previewPanel.hidden, false);
  assert.equal(result.editPanel.hidden, true);
  assert.equal(result.tabs[1].attributes['aria-selected'], 'true');

  result.tabs[0].listeners.click();
  assert.equal(result.previewPanel.hidden, true);
  assert.equal(result.editPanel.hidden, false);
  assert.equal(result.location.search, '?view=profile');
});

test('desktop profile-home shortcut opens the member preview', async () => {
  const result = await runProfileOverview({ bio: 'A little about me.' });

  result.homePreview.listeners.click();

  assert.equal(result.editPanel.hidden, true);
  assert.equal(result.previewPanel.hidden, false);
  assert.equal(new URL(result.location.href).searchParams.get('profileTab'), 'preview');
});

test('opening another member shows the complete profile presentation without edit controls', async () => {
  const result = await runProfileOverview(
    {
      birthDate: '1990-04-15',
      city: 'Toronto',
      region: 'Ontario',
      bio: 'Loves live music',
      talkAbout: 'Travel and building a meaningful life.',
      interests: ['Dancing', 'Walking', 'Music'],
      photoUrls: ['/api/profiles/member/photos/0'],
    },
    { name: 'Taylor' },
    200,
    '?section=meet_me&view=profile&profileId=member',
  );
  const presentation = result.previewPanel.children[1];

  assert.equal(result.editPanel.hidden, true);
  assert.equal(result.previewPanel.hidden, false);
  assert.equal(result.profileTabs.hidden, true);
  assert.equal(result.addPhotoLink.hidden, true);
  assert.equal(result.profileTitle.textContent, 'Taylor’s Profile');
  assert.equal(presentation.className, 'profile-presentation');
  assert.match(presentation.renderedText, /Toronto, Ontario/);
  assert.match(presentation.renderedText, /Loves live music/);
  assert.match(presentation.renderedText, /Conversation StartersTravel and building a meaningful life/);
  assert.equal(result.publicStatus.hidden, true);
});

test('profile preview opens the selected full-size photo in the photo viewer', async () => {
  const photoUrls = [
    '/api/profiles/member/photos/0',
    '/api/profiles/member/photos/1',
  ];
  const result = await runProfileOverview({ photoUrls });
  const photoGallery = result.previewPanel.children[0].children[0];
  const secondPhotoButton = photoGallery.children[1].children[0];

  secondPhotoButton.listeners.click();

  assert.deepEqual(result.photoViewerCalls, [[photoUrls, 1]]);
});

test('profile overview reports API failures without breaking access to the profile tabs', async () => {
  const result = await runProfileOverview(null, { name: 'Jordan' }, 503);
  assert.match(result.status.textContent, /could not load your profile/i);
  assert.equal(result.editPanel.hidden, false);
});

test('email verification uses shared six-box code entry across account and sign-in forms', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, loginPage, adminLoginPage, profilePage, accountScript, authScript, adminAuthScript, phoneScript, codeScript, codeStyles] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'pages', 'login.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'admin', 'login.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'pages', 'edit_profile.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'account_settings.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'auth.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'admin_auth.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'phone_verification.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'six_digit_code.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'six_digit_code.css'), 'utf8'),
  ]);
  const sixDigitMarkup = [appPage, loginPage, adminLoginPage]
    .map((page) => page.match(/class="six-digit-code"[\s\S]*?<\/div>/)?.[0] || '');

  assert.equal(sixDigitMarkup.length, 3);
  sixDigitMarkup.forEach((group) => {
    assert.equal((group.match(/data-code-digit/g) || []).length, 6);
    assert.match(group, /data-code-value/);
  });
  assert.match(appPage, /six_digit_code\.js[\s\S]*?account_settings\.js/);
  assert.match(loginPage, /six_digit_code\.js[\s\S]*?auth\.js/);
  assert.match(adminLoginPage, /six_digit_code\.js[\s\S]*?admin_auth\.js/);
  assert.match(profilePage, /six_digit_code\.js[\s\S]*?phone_verification\.js/);
  assert.match(accountScript, /twoFactorCode\.isComplete\(\)/);
  assert.match(authScript, /twoFactorCode\.isComplete\(\)/);
  assert.match(adminAuthScript, /twoFactorCode\.isComplete\(\)/);
  assert.match(phoneScript, /CGMSixDigitCode\.mount/);
  assert.match(codeScript, /clipboardData/);
  assert.match(codeScript, /ArrowLeft/);
  assert.match(codeStyles, /\.six-digit-code input\[data-code-digit\]/);
});

test('opening notifications navigates to the full notification screen', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, navigationScript, sectionStyles] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'section_navigation.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
  ]);

  assert.match(appPage, /data-notification-toggle[^>]*aria-controls="notification-section"/);
  assert.match(appPage, /data-notification-section/);
  assert.match(appPage, /data-notification-list/);
  assert.doesNotMatch(appPage, /data-notification-menu|notification-menu/);
  assert.match(navigationScript, /notificationToggle\.addEventListener\('click', \(\) => navigateToSection\('notifications'\)\)/);
  assert.match(navigationScript, /section !== 'notifications'/);
  assert.match(navigationScript, /\/api\/notifications\/\$\{encodeURIComponent\(notification\.id\)\}\/read/);
  assert.match(sectionStyles, /\.notification-section\[hidden\] \{ display: none; \}/);
});

test('appearance follows the device setting without exposing a member preference control', async () => {
  const frontendRoot = path.join(__dirname, '..', '..', 'frontend');
  const htmlFiles = (await findHtmlFiles(frontendRoot))
    .filter((filePath) => !filePath.includes(`${path.sep}assets${path.sep}components${path.sep}`));
  const [appearanceScript, appPage, mainCss] = await Promise.all([
    readFile(path.join(frontendRoot, 'assets', 'js', 'appearance.js'), 'utf8'),
    readFile(path.join(frontendRoot, 'pages', 'app.html'), 'utf8'),
    readFile(path.join(frontendRoot, 'assets', 'css', 'main.css'), 'utf8'),
  ]);

  for (const filePath of htmlFiles) {
    const page = await readFile(filePath, 'utf8');
    const scriptIndex = page.indexOf('<script src="/assets/js/appearance.js"></script>');
    const stylesheetIndex = page.indexOf('<link rel="stylesheet"');
    assert.ok(scriptIndex >= 0 && scriptIndex < stylesheetIndex, `${path.relative(frontendRoot, filePath)} must apply its theme before styles load`);
  }

  assert.doesNotMatch(appPage, /data-appearance-select|appearance-setting/);
  assert.doesNotMatch(appearanceScript, /localStorage|data-appearance-select/);
  assert.match(appearanceScript, /matchMedia\('\(prefers-color-scheme: dark\)'\)/);
  assert.match(appearanceScript, /darkPreference\.addEventListener\('change', applyPreference\)/);
  assert.match(mainCss, /--cream: #0B0F1A/);
  assert.match(mainCss, /--rose-dark: #7C3AED/);
});

test('appearance updates when the device appearance changes, ignoring stored overrides', async () => {
  const script = await readFile(
    path.join(__dirname, '..', '..', 'frontend', 'assets', 'js', 'appearance.js'),
    'utf8',
  );
  const browser = createAppearanceBrowser(script, false);

  assert.equal(browser.root.dataset.appearance, 'system');
  assert.equal(browser.root.dataset.theme, 'light');
  assert.equal(browser.themeColor.content, '#F3F5FA');

  browser.media.matches = true;
  browser.mediaListeners.change();
  assert.equal(browser.root.dataset.theme, 'dark');
  assert.equal(browser.themeColor.content, '#0B0F1A');
});

test('dark chat theme styles the match promo banner and its disabled action', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, sectionStyles, dashboardStyles] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'dashboard.css'), 'utf8'),
  ]);

  assert.match(appPage, /class="chat-promo"/);
  assert.match(appPage, /data-profile-view aria-label="Open my profile"/);
  assert.doesNotMatch(appPage, /account-menu|data-settings-toggle/);
  assert.match(appPage, /class="chat-promo-button"[^>]*aria-label="Boost, not available yet">[\s\S]*?<svg/);
  assert.match(sectionStyles, /\.chat-section \.chat-promo-button svg \{ width: 15px; height: 15px;/);
  assert.match(sectionStyles, /html\[data-theme="dark"\] \.app-shell \.chat-promo \{[\s\S]*?background: linear-gradient\(110deg, var\(--surface-elevated\), var\(--surface-panel\)\)/);
  assert.match(sectionStyles, /html\[data-theme="dark"\] \.app-shell \.chat-section \.chat-promo-button \{[\s\S]*?background: var\(--rose-dark\)/);
  assert.match(dashboardStyles, /html\[data-theme="dark"\] \.conversation-search \{[\s\S]*?background: var\(--surface-elevated\)/);
  assert.match(dashboardStyles, /html\[data-theme="dark"\] \.conversation-search input \{ background: transparent; \}/);
});

test('a selected mobile conversation fills the screen above the app navigation', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [sectionStyles, messageScript, dashboardStyles] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'messages.js'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'dashboard.css'), 'utf8'),
  ]);

  assert.match(messageScript, /function setChatConversationOpen\(open\)/);
  assert.match(messageScript, /document\.body\.classList\.toggle\('chat-conversation-open', open\)/);
  assert.match(messageScript, /content\.append\(bubble, meta\)/);
  assert.match(sectionStyles, /body\.app-shell\.chat-conversation-open \.app-header \{ display: contents; \}/);
  assert.match(sectionStyles, /body\.app-shell\.chat-conversation-open \.app-header > \.app-header-actions \{ display: none; \}/);
  assert.match(sectionStyles, /body\.app-shell\.chat-conversation-open \.chat-mutual-heading,[\s\S]*?\.chat-tabs \{ display: none; \}/);
  assert.match(sectionStyles, /body\.app-shell\.chat-conversation-open \.app-main \{[\s\S]*?position: fixed;[\s\S]*?inset: 0 0 calc\(68px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(sectionStyles, /body\.app-shell\.chat-conversation-open \.conversation-list \{ display: none; \}/);
  assert.match(sectionStyles, /body\.app-shell\.chat-conversation-open \.chat-bubble \{[\s\S]*?background: #fff/);
  assert.match(sectionStyles, /body\.app-shell\.chat-conversation-open \.chat-bubble\.mine \{[\s\S]*?background: #ffc4b4/);
  assert.match(sectionStyles, /html\[data-theme="dark"\] body\.app-shell\.chat-conversation-open \.chat-bubble\.mine \{[\s\S]*?background: var\(--rose-dark\)/);
  assert.match(dashboardStyles, /@media \(max-width: 650px\) \{[\s\S]*?\.chat-message-content \{ max-width: 90%; \}/);
});

function createAppearanceBrowser(script, initialDarkPreference) {
  const root = { dataset: {} };
  const mediaListeners = {};
  const media = {
    matches: initialDarkPreference,
    addEventListener: (type, listener) => { mediaListeners[type] = listener; },
  };
  let themeColor = null;
  const document = {
    documentElement: root,
    head: { append: (element) => { themeColor = element; } },
    createElement: () => ({ name: '', content: '' }),
    querySelector: (selector) => selector === 'meta[name="theme-color"]' ? themeColor : null,
  };
  const window = {
    matchMedia: () => media,
  };

  vm.runInNewContext(script, {
    window,
    document,
  });
  return { root, media, mediaListeners, themeColor };
}

test('the app header keeps the Boost icon visible and unavailable across sections', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, sectionStyles] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
  ]);

  assert.match(appPage, /data-app-boost[^>]*aria-label="Boost, not available yet"[^>]*disabled hidden/);
  assert.match(appPage, /data-app-boost[^>]*>[\s\S]*?<svg/);
  assert.match(sectionStyles, /\.app-boost-button\[hidden\] \{ display: none; \}/);
  assert.match(sectionStyles, /\.app-header\[data-active-section="meet_me"\]\[data-active-view="section"\] \.app-brand \{ display: flex; \}/);
});

test('My Profile uses the matching warm account-home layout across screen sizes', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, sectionStyles, profileScript] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'profile_overview.js'), 'utf8'),
  ]);
  const profileSection = appPage.match(/<section class="profile-overview"[\s\S]*?<\/section>\s*<\/section>/)?.[0] || '';

  assert.match(profileSection, /data-profile-home-photo/);
  assert.match(profileSection, /data-profile-home-name/);
  assert.match(profileSection, /data-profile-home-verification/);
  assert.match(profileSection, /data-profile-home-preview/);
  assert.match(profileSection, /href="\/pages\/edit_profile\.html"/);
  assert.match(profileSection, /data-profile-home-add-photos/);
  assert.match(profileSection, /profile-home-benefits/);
  assert.match(profileSection, /Unlock premium features\./);
  for (const destination of ['data-account-view', 'data-preferences-view', '/pages/safety-privacy.html', '/pages/account-help.html']) {
    assert.ok(profileSection.includes(destination));
  }
  assert.match(sectionStyles, /body\[data-active-view="profile"\] \.section-link\[data-section="feed"\] \{ display: none; \}/);
  assert.match(sectionStyles, /\.profile-mobile-identity \{[\s\S]*?background: #ffdbd0;/);
  assert.match(sectionStyles, /\.profile-overview:not\(\.is-profile-preview-active\) \.profile-view-tabs/);
  assert.match(sectionStyles, /body\[data-active-view="profile"\] \.app-header \{ background: #ffdbd0; \}/);
  assert.match(sectionStyles, /\.app-header-actions\[hidden\],\.app-settings-button\[hidden\] \{ display: none; \}/);
  assert.match(profileScript, /homeName\.textContent = user && user\.name \? user\.name : 'My Profile'/);
  assert.match(profileScript, /homeVerification\.hidden = !currentProfile\.faceVerifiedAt/);
});

test('the dashboard and profile questionnaire hide the public footer', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, profilePage, dashboardCss] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'pages', 'edit_profile.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'dashboard.css'), 'utf8'),
  ]);

  assert.match(appPage, /<body class="app-shell">/);
  assert.match(profilePage, /<body class="dashboard-page">/);
  assert.match(dashboardCss, /body\.app-shell > \.site-footer,body\.dashboard-page > \.site-footer \{ display: none !important; \}/);
});

test('mobile interest lists show two profiles per row and keep Viewed Me and Liked Me filters', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, sectionStyles] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
  ]);

  assert.match(appPage, /data-interest-type="views"[^>]*>Viewed Me<\/button>/);
  assert.match(appPage, /data-interest-type="likes"[^>]*>Liked Me<\/button>/);
  assert.match(sectionStyles, /@media \(max-width: 480px\) \{[\s\S]*?\.interest-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
});
