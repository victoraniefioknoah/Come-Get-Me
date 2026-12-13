const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { test } = require('node:test');

const { exploreProfiles } = require('../controllers/discover_controller');
const { listInterests } = require('../controllers/interest_controller');
const Like = require('../models/like');
const Match = require('../models/match');
const Profile = require('../models/profile');
const ProfileView = require('../models/profile_view');
const User = require('../models/user');

function createResponse() {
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

test('Explore returns income only to Premium viewers', async (t) => {
  const originals = {
    findOne: Profile.findOne,
    aggregate: Profile.aggregate,
    likeFind: Like.find,
    userFind: User.find,
  };
  t.after(() => {
    Profile.findOne = originals.findOne;
    Profile.aggregate = originals.aggregate;
    Like.find = originals.likeFind;
    User.find = originals.userFind;
  });

  const viewerId = new mongoose.Types.ObjectId();
  const incomeBracket = '$50,001–$75,000';
  Profile.findOne = () => ({
    select: async () => ({ birthDate: new Date('1990-01-01'), distanceKm: 500 }),
  });
  Profile.aggregate = async () => [{
    id: String(new mongoose.Types.ObjectId()),
    name: 'Member',
    birthDate: new Date('1990-01-01'),
    city: 'Toronto',
    bio: '',
    incomeBracket,
    interests: [],
    photoFileNames: [],
  }];
  Like.find = () => ({ distinct: async () => [] });
  User.find = () => ({ distinct: async () => [] });

  for (const membershipPlan of ['free', 'premium']) {
    const response = createResponse();
    await exploreProfiles({
      query: { mode: 'new_members' },
      user: { id: String(viewerId), _id: viewerId, membershipPlan, blockedUserIds: [] },
    }, response, (error) => { throw error; });

    const profile = response.body.profiles[0];
    assert.equal(Object.hasOwn(profile, 'incomeBracket'), membershipPlan === 'premium');
    if (membershipPlan === 'premium') assert.equal(profile.incomeBracket, incomeBracket);
    assert.equal(response.headers['Cache-Control'], 'no-store, private');
  }
});

test('profile-view lists return income only to Premium viewers', async (t) => {
  const originals = {
    aggregate: ProfileView.aggregate,
    userFind: User.find,
    matchFind: Match.find,
  };
  t.after(() => {
    ProfileView.aggregate = originals.aggregate;
    User.find = originals.userFind;
    Match.find = originals.matchFind;
  });

  const viewerId = new mongoose.Types.ObjectId();
  const personId = new mongoose.Types.ObjectId();
  const incomeBracket = '$50,001–$75,000';
  ProfileView.aggregate = async () => [{
    _id: new mongoose.Types.ObjectId(),
    personId,
    personName: 'Member',
    birthDate: new Date('1990-01-01'),
    city: 'Toronto',
    bio: '',
    incomeBracket,
    interests: [],
    photoFileNames: [],
    action: 'view',
    status: 'new',
    createdAt: new Date(),
  }];
  User.find = () => ({ distinct: async () => [] });
  Match.find = () => ({ select: () => ({ lean: async () => [] }) });

  for (const membershipPlan of ['free', 'premium']) {
    const response = createResponse();
    await listInterests({
      query: { type: 'views' },
      user: { _id: viewerId, membershipPlan, blockedUserIds: [] },
    }, response, (error) => { throw error; });

    const profile = response.body.interests[0].person;
    assert.equal(Object.hasOwn(profile, 'incomeBracket'), membershipPlan === 'premium');
    if (membershipPlan === 'premium') assert.equal(profile.incomeBracket, incomeBracket);
    assert.equal(response.headers['Cache-Control'], 'no-store, private');
  }
});
