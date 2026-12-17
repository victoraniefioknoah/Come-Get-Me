const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hasSubmittedIdentity,
  missingProfileAnswers,
  profileQuestionnaireFilter,
} = require('./profile_completion');

function completeProfile() {
  return {
    gender: 'Woman',
    city: 'Toronto',
    birthDate: new Date('1995-01-01T00:00:00.000Z'),
    photoFileNames: ['profile.jpg'],
    relationshipGoals: ['Friendship'],
    interestedIn: ['Everyone'],
    personalityTypes: ['Creative'],
    languages: ['None'],
    partnerQualities: ['Kindness'],
    relationshipPriorities: ['Trust'],
    interests: ['Reading', 'Music', 'Traveling'],
    relationshipStatus: 'Single',
    eyeColor: 'Brown',
    hairColor: 'Black',
    bodyType: 'Average',
    drinking: 'Socially',
    smoking: 'No',
    drugUse: 'No',
    vehicleOwnership: 'Yes',
    exercise: 'Sometimes',
    wantsChildren: 'Undecided',
    pets: 'Dog',
    parentsMaritalStatus: 'Still married',
    birthOrder: 'Oldest',
    headline: 'A friendly hello',
    bio: 'I enjoy quiet weekends and good conversation.',
    talkAbout: 'Books',
    personalityDescription: 'Thoughtful',
    socialPreference: 'In between',
    romantic: 'Sometimes',
    goingOutPreference: 'A little of both',
    whatMakesHappy: 'Good food',
    idealWeekend: 'Relaxing',
    educationLevel: 'Bachelor’s degree',
    ethnicity: 'Asian',
    occupation: 'Designer',
    industry: 'Arts',
    incomeBracket: '$50,001–$75,000',
    religion: 'Christian - other',
    longestRelationshipYears: 0,
    heightCm: 170,
    siblingCount: 0,
    hasChildren: false,
    partnerAgeMin: 18,
    partnerAgeMax: 100,
    distanceKm: 500,
    preferredSmoking: '',
    dateOthersWithChildren: '',
  };
}

test('requires every profile answer', () => {
  const profile = completeProfile();
  assert.deepEqual(missingProfileAnswers(profile), []);
  profile.heightCm = null;
  assert.deepEqual(missingProfileAnswers(profile), ['heightCm']);
  profile.heightCm = 170;
  profile.religion = '';
  assert.deepEqual(missingProfileAnswers(profile), ['religion']);
});

test('requires three interests and one answer for every multi-choice question', () => {
  const profile = completeProfile();
  profile.interests = ['Music'];
  profile.languages = [];
  assert.deepEqual(missingProfileAnswers(profile), ['languages', 'interests']);
});

test('allows dashboard entry only after identity evidence is submitted', () => {
  assert.equal(hasSubmittedIdentity({ identityVerificationStatus: 'not_started' }), false);
  assert.equal(hasSubmittedIdentity({
    identityVerificationStatus: 'pending',
    identityVerificationSubmittedAt: new Date(),
  }), true);
  assert.equal(hasSubmittedIdentity({ identityVerificationStatus: 'approved' }), true);
  assert.equal(hasSubmittedIdentity({
    identityVerificationStatus: 'pending',
    identityVerificationSubmittedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
  }), false);
});

test('discovery filter requires completed answers as well as a completed wizard', () => {
  const filter = profileQuestionnaireFilter();
  assert.equal(filter.onboardingComplete, true);
  assert.ok(filter.$and.some((condition) => condition.religion
    && condition.religion.$regex));
  assert.ok(filter.$and.some((condition) => condition.$expr));
});
