const assert = require('node:assert/strict');
const { test } = require('node:test');
const Profile = require('../models/profile');
const User = require('../models/user');
const { getDiscoverProfile } = require('../controllers/discover_controller');

const viewerId = '507f1f77bcf86cd799439011';
const targetId = '507f1f77bcf86cd799439012';

function queryResult(value) {
  return {
    selectedFields: '',
    select(fields) {
      this.selectedFields = fields;
      return this;
    },
    async lean() {
      return value;
    },
  };
}

function responseStub() {
  return {
    statusCode: 200,
    headers: {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('full discovered profiles return presentation fields without private data or free-viewer income', async () => {
  const originals = {
    profileFindOne: Profile.findOne,
    userFindOne: User.findOne,
    userExists: User.exists,
  };
  const profile = {
    _id: 'internal-profile-id',
    userId: targetId,
    name: 'must not leak',
    birthDate: new Date('1990-04-15T00:00:00.000Z'),
    city: 'Toronto',
    region: 'Ontario',
    bio: 'Loves live music',
    talkAbout: 'Travel',
    interests: ['Music', 'Books', 'Cooking'],
    photoFileNames: ['private-filename.jpg'],
    photoUrl: 'private-storage-path',
    postalCode: 'M5V 2T6',
    locationLatitude: 43.6,
    locationLongitude: -79.4,
    incomeBracket: 'Under $25,000',
    faceVerifiedAt: new Date(),
    identityVerificationStatus: 'approved',
  };
  let profileFilter;
  let selectedFields;

  Profile.findOne = (filter) => {
    profileFilter = filter;
    const query = queryResult(profile);
    const select = query.select.bind(query);
    query.select = (fields) => {
      selectedFields = fields;
      return select(fields);
    };
    return query;
  };
  User.findOne = () => queryResult({ name: 'Taylor' });
  User.exists = async () => false;

  try {
    const res = responseStub();
    await getDiscoverProfile({
      params: { targetUserId: targetId },
      user: { id: viewerId, _id: viewerId, blockedUserIds: [], membershipPlan: 'free' },
    }, res, (error) => {
      if (error) throw error;
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['Cache-Control'], 'no-store, private');
    assert.equal(res.body.user.name, 'Taylor');
    assert.equal(res.body.profile.city, 'Toronto');
    assert.equal(res.body.profile.photoUrls[0], `/api/profiles/${targetId}/photos/0`);
    assert.equal(res.body.profile.identityVerified, true);
    assert.equal('incomeBracket' in res.body.profile, false);
    assert.equal('userId' in res.body.profile, false);
    assert.equal('_id' in res.body.profile, false);
    assert.equal('photoFileNames' in res.body.profile, false);
    assert.equal('postalCode' in res.body.profile, false);
    assert.equal('locationLatitude' in res.body.profile, false);
    assert.equal(profileFilter.discoverable, true);
    assert.equal(profileFilter.userId.toString(), targetId);
    assert.match(selectedFields, /talkAbout/);
    assert.doesNotMatch(selectedFields, /postalCode|locationLatitude|emailNotifications/);
  } finally {
    Profile.findOne = originals.profileFindOne;
    User.findOne = originals.userFindOne;
    User.exists = originals.userExists;
  }
});

test('full discovered profiles keep income available only to Premium viewers', async () => {
  const originals = {
    profileFindOne: Profile.findOne,
    userFindOne: User.findOne,
    userExists: User.exists,
  };
  Profile.findOne = () => queryResult({
    userId: targetId,
    photoFileNames: [],
    incomeBracket: 'Under $25,000',
    faceVerifiedAt: new Date(),
    identityVerificationStatus: 'approved',
  });
  User.findOne = () => queryResult({ name: 'Taylor' });
  User.exists = async () => false;

  try {
    const res = responseStub();
    await getDiscoverProfile({
      params: { targetUserId: targetId },
      user: { id: viewerId, _id: viewerId, blockedUserIds: [], membershipPlan: 'premium' },
    }, res, (error) => {
      if (error) throw error;
    });

    assert.equal(res.body.profile.incomeBracket, 'Under $25,000');
  } finally {
    Profile.findOne = originals.profileFindOne;
    User.findOne = originals.userFindOne;
    User.exists = originals.userExists;
  }
});
