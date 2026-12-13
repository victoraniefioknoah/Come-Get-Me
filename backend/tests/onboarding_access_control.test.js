const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const test = require('node:test');
const Profile = require('../models/profile');
const PlatformSetting = require('../models/platform_setting');
const User = require('../models/user');
const { saveMyProfile } = require('../controllers/profile_controller');

function request(port, path, token) {
  return new Promise((resolve, reject) => {
    const headers = token ? { Cookie: `session=${token}` } : {};
    http.get({ host: '127.0.0.1', port, path, headers }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({
        status: response.statusCode,
        location: response.headers.location,
        body,
      }));
    }).on('error', reject);
  });
}

test('direct page and feature requests cannot bypass profile onboarding', async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  const originalUserFindOne = User.findOne;
  const originalProfileFindOne = Profile.findOne;
  const originalPlatformSettingFindOne = PlatformSetting.findOne;
  const secret = 'onboarding-access-control-test-secret';
  const userId = '507f1f77bcf86cd799439011';
  process.env.JWT_SECRET = secret;
  User.findOne = () => ({
    select: async () => ({
      _id: userId,
      id: userId,
      isActive: true,
      suspendedUntil: null,
    }),
  });
  Profile.findOne = () => ({
    select: async () => ({ onboardingComplete: false }),
  });
  PlatformSetting.findOne = () => ({
    select: () => ({
      lean: async () => ({ chatEnabled: true }),
    }),
  });

  const app = require('../app');
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    User.findOne = originalUserFindOne;
    Profile.findOne = originalProfileFindOne;
    PlatformSetting.findOne = originalPlatformSettingFindOne;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const token = jwt.sign({ sub: userId }, secret, { expiresIn: '1h' });

  for (const path of [
    '/pages/edit_profile.html',
    '/pages/edit_profile',
    '/pages/app.html',
    '/pages/app',
    '/pages/discover.html',
    '/pages/discover',
    '/pages/matches.html',
    '/pages/matches',
    '/pages/messages.html',
    '/pages/messages',
  ]) {
    const response = await request(port, path);
    assert.equal(response.status, 302, `${path} should require a member session`);
    assert.equal(response.location, '/pages/login.html');
  }

  for (const path of [
    '/pages/app.html',
    '/pages/discover.html',
    '/pages/matches.html',
    '/pages/messages.html',
  ]) {
    const response = await request(port, path, token);
    assert.equal(response.status, 302, `${path} should require completed onboarding`);
    assert.equal(response.location, '/pages/edit_profile.html');
  }

  const setupPage = await request(port, '/pages/edit_profile.html', token);
  assert.equal(setupPage.status, 200);

  const messages = await request(port, '/api/messages', token);
  assert.equal(messages.status, 403);
  assert.equal(JSON.parse(messages.body).redirectUrl, '/pages/edit_profile.html');
});

test('profile completion cannot skip configured phone verification', async (t) => {
  const previousProvider = process.env.SMS_PROVIDER;
  const previousApiKey = process.env.TEXTBEE_API_KEY;
  const originalUserFindById = User.findById;
  const originalProfileFindOne = Profile.findOne;
  process.env.SMS_PROVIDER = 'textbee';
  process.env.TEXTBEE_API_KEY = 'test-key';
  User.findById = () => ({
    select: async () => ({ phoneVerifiedAt: null }),
  });
  Profile.findOne = () => ({
    select: async () => ({ onboardingComplete: false }),
  });
  t.after(() => {
    User.findById = originalUserFindById;
    Profile.findOne = originalProfileFindOne;
    if (previousProvider === undefined) delete process.env.SMS_PROVIDER;
    else process.env.SMS_PROVIDER = previousProvider;
    if (previousApiKey === undefined) delete process.env.TEXTBEE_API_KEY;
    else process.env.TEXTBEE_API_KEY = previousApiKey;
  });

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
  await saveMyProfile({
    user: { id: '507f1f77bcf86cd799439011' },
    body: {
      onboardingComplete: true,
      termsAccepted: true,
      communityPledgeAccepted: true,
    },
  }, response, (error) => { throw error; });

  assert.equal(response.statusCode, 400);
  assert.match(response.payload.error, /verify your phone number/i);
});
