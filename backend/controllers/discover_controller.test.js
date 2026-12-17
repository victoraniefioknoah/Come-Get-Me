const test = require('node:test');
const assert = require('node:assert/strict');
const Profile = require('../models/profile');
const {
  applySearchProfileFilters,
  completeMeetMeTutorial,
  getMeetMeTutorialStatus,
  parseExploreQuery,
} = require('./discover_controller');

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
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

test('parses the Search refine filters and keeps their selected values', () => {
  const parsed = parseExploreQuery({
    mode: 'search',
    minAge: '18',
    maxAge: '30',
    gender: 'Women',
    intent: 'Serious relationship',
    ethnicity: 'Asian',
    bodyType: 'Athletic',
    educationLevel: 'Bachelor’s degree',
    minHeightCm: '152',
    maxHeightCm: '213',
    hasChildren: 'false',
    religion: 'Buddhist',
    drugUse: 'No',
    smoking: 'No',
    relationshipStatus: 'Single',
    incomeBracket: 'Over $100,000',
    wantsChildren: 'Yes',
    drinking: 'Socially',
    longestRelationship: '5',
    withinMiles: '50',
    profiles: 'verified',
    sort: 'lastOnline',
    zip: '10001',
  });

  assert.equal(parsed.error, undefined);
  assert.equal(parsed.minAge, 18);
  assert.equal(parsed.maxAge, 30);
  assert.equal(parsed.gender, 'Women');
  assert.equal(parsed.intent, 'Serious relationship');
  assert.equal(parsed.minHeightCm, 152);
  assert.equal(parsed.maxHeightCm, 213);
  assert.equal(parsed.hasChildren, 'false');
  assert.equal(parsed.withinMiles, 50);
  assert.equal(parsed.profiles, 'verified');
  assert.equal(parsed.sort, 'lastOnline');
  assert.equal(parsed.zip, '10001');
});

test('rejects invalid age, height, distance, and ZIP refine values', () => {
  assert.match(parseExploreQuery({ minAge: '31', maxAge: '30' }).error, /Minimum age/);
  assert.match(parseExploreQuery({ minHeightCm: '190', maxHeightCm: '180' }).error, /Minimum height/);
  assert.match(parseExploreQuery({ withinMiles: '51' }).error, /search distance/);
  assert.match(parseExploreQuery({ zip: '!!!' }).error, /postal code/);
  assert.match(parseExploreQuery({ hasChildren: 'maybe' }).error, /kids filter/);
});

test('builds Search profile filters from the parsed refine selections', () => {
  const parsed = parseExploreQuery({
    mode: 'search',
    intent: 'Casual dating',
    ethnicity: 'Asian',
    hasChildren: 'allAdults',
    minHeightCm: '152',
    maxHeightCm: '213',
    longestRelationship: '5',
    zip: '10001',
    profiles: 'verified',
  });
  const filter = {};

  applySearchProfileFilters(filter, parsed);

  assert.equal(filter.relationshipGoals.test('Casual dating'), true);
  assert.equal(filter.ethnicity.test('Asian'), true);
  assert.equal(filter.hasChildren, true);
  assert.equal(filter.childrenAllAdults, true);
  assert.deepEqual(filter.heightCm, { $gte: 152, $lte: 213 });
  assert.deepEqual(filter.longestRelationshipYears, { $gte: 5 });
  assert.equal(filter.postalCode.test('10001'), true);
  assert.equal(filter.identityVerificationStatus, 'approved');
});

test('Meet Me tutorial completion is loaded and persisted on the member profile', async (t) => {
  let completed = false;
  t.mock.method(Profile, 'findOne', () => ({
    select: () => ({ lean: async () => ({ meetMeTutorialCompleted: completed }) }),
  }));
  t.mock.method(Profile, 'updateOne', async (_filter, update) => {
    completed = update.$set.meetMeTutorialCompleted;
    return { matchedCount: 1 };
  });

  const req = { user: { id: 'member-id' } };
  const statusResponse = responseRecorder();
  await getMeetMeTutorialStatus(req, statusResponse, assert.ifError);
  assert.deepEqual(statusResponse.body, { completed: false });
  assert.equal(statusResponse.headers['Cache-Control'], 'no-store, private');

  const completionResponse = responseRecorder();
  await completeMeetMeTutorial(req, completionResponse, assert.ifError);
  assert.deepEqual(completionResponse.body, { completed: true });

  const refreshedStatus = responseRecorder();
  await getMeetMeTutorialStatus(req, refreshedStatus, assert.ifError);
  assert.deepEqual(refreshedStatus.body, { completed: true });
});
