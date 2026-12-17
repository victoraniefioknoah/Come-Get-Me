// Keeps the dashboard gate aligned with the profile wizard's required answers.
const QUESTION_GROUPS = {
  oneAnswer: [
    'relationshipGoals',
    'interestedIn',
    'personalityTypes',
    'languages',
    'partnerQualities',
    'relationshipPriorities',
  ],
  threeInterests: 'interests',
  text: [
    'relationshipStatus',
    'eyeColor',
    'hairColor',
    'bodyType',
    'drinking',
    'smoking',
    'drugUse',
    'vehicleOwnership',
    'exercise',
    'wantsChildren',
    'pets',
    'parentsMaritalStatus',
    'birthOrder',
    'headline',
    'bio',
    'talkAbout',
    'personalityDescription',
    'socialPreference',
    'romantic',
    'goingOutPreference',
    'whatMakesHappy',
    'idealWeekend',
    'educationLevel',
    'ethnicity',
    'occupation',
    'industry',
    'incomeBracket',
    'religion',
  ],
  numbers: ['longestRelationshipYears', 'heightCm', 'siblingCount'],
  preferences: ['partnerAgeMin', 'partnerAgeMax', 'distanceKm'],
};
const IDENTITY_REVIEW_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

function hasValue(profile, field) {
  const value = profile[field];
  if (typeof value === 'string') return value.trim().length > 0;
  return Number.isFinite(value);
}

function missingProfileAnswers(profile) {
  if (!profile) return ['profile'];
  const missing = [];
  ['gender', 'city'].forEach((field) => {
    if (!hasValue(profile, field)) missing.push(field);
  });
  const birthDate = new Date(profile.birthDate);
  const today = new Date();
  const age = today.getUTCFullYear() - birthDate.getUTCFullYear()
    - (today.getUTCMonth() < birthDate.getUTCMonth()
      || (today.getUTCMonth() === birthDate.getUTCMonth()
        && today.getUTCDate() < birthDate.getUTCDate()) ? 1 : 0);
  if (!Number.isFinite(birthDate.getTime()) || age < 18 || age > 100) missing.push('birthDate');
  QUESTION_GROUPS.oneAnswer.forEach((field) => {
    const answers = profile[field];
    if (!Array.isArray(answers) || !answers.some((answer) => (
      typeof answer === 'string' && answer.trim()
    ))) missing.push(field);
  });
  const interests = profile[QUESTION_GROUPS.threeInterests];
  if (!Array.isArray(interests)
    || interests.filter((answer) => typeof answer === 'string' && answer.trim()).length < 3) {
    missing.push(QUESTION_GROUPS.threeInterests);
  }
  QUESTION_GROUPS.text.forEach((field) => {
    if (!hasValue(profile, field)) missing.push(field);
  });
  QUESTION_GROUPS.numbers.forEach((field) => {
    if (!Number.isFinite(profile[field])) missing.push(field);
  });
  if (profile.hasChildren !== true && profile.hasChildren !== false) missing.push('hasChildren');
  QUESTION_GROUPS.preferences.forEach((field) => {
    if (profile[field] != null && !Number.isFinite(profile[field])) missing.push(field);
  });
  ['preferredSmoking', 'dateOthersWithChildren'].forEach((field) => {
    if (!hasValue(profile, field) && profile[field] !== '') missing.push(field);
  });
  return missing;
}

function hasSubmittedIdentity(profile) {
  if (!profile) return false;
  if (profile.identityVerificationStatus === 'approved') return true;
  return profile.identityVerificationStatus === 'pending'
    && profile.identityVerificationSubmittedAt instanceof Date
    && Date.now() - profile.identityVerificationSubmittedAt.getTime() < IDENTITY_REVIEW_WINDOW_MS;
}

function profileQuestionnaireFilter() {
  const conditions = [];
  const addAnsweredCondition = (field, array = false) => {
    const answer = array
      ? { [field]: { $elemMatch: { $type: 'string', $regex: /\S/ } } }
      : { [field]: { $type: 'string', $regex: /\S/ } };
    conditions.push(answer);
  };
  addAnsweredCondition('gender');
  addAnsweredCondition('city');
  conditions.push({ birthDate: { $type: 'date' } });
  QUESTION_GROUPS.oneAnswer.forEach((field) => addAnsweredCondition(field, true));
  conditions.push({
    $expr: {
      $gte: [{ $size: { $cond: [{ $isArray: '$interests' }, '$interests', []] } }, 3],
    },
  });
  QUESTION_GROUPS.text.forEach((field) => addAnsweredCondition(field));
  QUESTION_GROUPS.numbers.forEach((field) => {
    conditions.push({ [field]: { $type: 'number' } });
  });
  conditions.push({ hasChildren: { $type: 'bool' } });
  QUESTION_GROUPS.preferences.forEach((field) => {
    conditions.push({ $or: [{ [field]: { $type: 'number' } }, { [field]: null }] });
  });
  ['preferredSmoking', 'dateOthersWithChildren'].forEach((field) => {
    conditions.push({ [field]: { $type: 'string' } });
  });
  return {
    onboardingComplete: true,
    'photoFileNames.0': { $exists: true },
    $and: conditions,
  };
}

module.exports = {
  hasSubmittedIdentity,
  missingProfileAnswers,
  profileQuestionnaireFilter,
};
