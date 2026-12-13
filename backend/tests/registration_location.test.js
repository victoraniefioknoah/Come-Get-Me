const assert = require('node:assert/strict');
const test = require('node:test');
const PlatformSetting = require('../models/platform_setting');
const Profile = require('../models/profile');
const User = require('../models/user');
const { register } = require('../controllers/auth_controller');

test('persists the submitted city on the profile created during signup', async (t) => {
  const originalEnvironmentSecret = process.env.JWT_SECRET;
  const originalUserExists = User.exists;
  const originalUserCreate = User.create;
  const originalProfileCreate = Profile.create;
  const originalSettingsFindOne = PlatformSetting.findOne;
  let createdProfile;
  process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters';
  User.exists = async () => null;
  User.create = async () => ({ id: 'test-member-id', _id: 'test-member-id' });
  Profile.create = async (value) => { createdProfile = value; };
  PlatformSetting.findOne = () => ({
    select: () => ({ lean: async () => null }),
  });
  t.after(() => {
    if (originalEnvironmentSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalEnvironmentSecret;
    User.exists = originalUserExists;
    User.create = originalUserCreate;
    Profile.create = originalProfileCreate;
    PlatformSetting.findOne = originalSettingsFindOne;
  });

  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    cookie() {},
    json(value) { this.body = value; return this; },
  };
  let handlerError;
  await register({
    body: {
      name: 'Taylor',
      email: 'taylor@example.test',
      password: 'StrongPass9!',
      gender: 'Non-binary',
      genderShown: true,
      birthDate: '1990-01-01',
      city: '  Toronto  ',
    },
  }, response, (error) => { handlerError = error; });

  assert.equal(handlerError, undefined);
  assert.equal(response.statusCode, 201);
  assert.equal(createdProfile.city, 'Toronto');
  assert.ok(Profile.schema.path('city'));
});
