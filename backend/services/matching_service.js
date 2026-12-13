// Creates a match only after a reciprocal positive response exists.
const Like = require('../models/like');
const Match = require('../models/match');

function normalizeGenderCategory(gender) {
  const value = typeof gender === 'string' ? gender.trim().toLowerCase() : '';
  if (/^(?:(?:cis|trans)[ -]?)?(?:man|male)$/.test(value)) return 'men';
  if (/^(?:(?:cis|trans)[ -]?)?(?:woman|female)$/.test(value)) return 'women';
  if (/non[ -]?binary|gender.?queer|agender|gender[ -]?fluid/.test(value)) return 'nonbinary';
  return 'other';
}

function normalizeGenderPreference(preference) {
  const value = typeof preference === 'string' ? preference.trim().toLowerCase() : '';
  if (['men', 'man', 'male'].includes(value)) return 'men';
  if (['women', 'woman', 'female'].includes(value)) return 'women';
  if (/^non[ -]?binary(?: people)?$/.test(value)) return 'nonbinary';
  if (value === 'everyone') return 'everyone';
  return null;
}

function genderCategoryExpression(input) {
  const value = { $toLower: { $ifNull: [input, ''] } };
  return {
    $switch: {
      branches: [
        {
          case: { $regexMatch: { input: value, regex: '^(cis[ -]?|trans[ -]?)?(man|male)$' } },
          then: 'men',
        },
        {
          case: { $regexMatch: { input: value, regex: '^(cis[ -]?|trans[ -]?)?(woman|female)$' } },
          then: 'women',
        },
        {
          case: { $regexMatch: { input: value, regex: 'non[ -]?binary|gender.?queer|agender|gender[ -]?fluid' } },
          then: 'nonbinary',
        },
      ],
      default: 'other',
    },
  };
}

function genderPreferenceExpression(input) {
  const value = { $toLower: { $ifNull: [input, ''] } };
  return {
    $switch: {
      branches: [
        { case: { $in: [value, ['men', 'man', 'male']] }, then: 'men' },
        { case: { $in: [value, ['women', 'woman', 'female']] }, then: 'women' },
        {
          case: { $regexMatch: { input: value, regex: '^non[ -]?binary(?: people)?$' } },
          then: 'nonbinary',
        },
        { case: { $eq: [value, 'everyone'] }, then: 'everyone' },
      ],
      default: 'none',
    },
  };
}

async function createMatchIfMutual(userId, targetUserId) {
  const reciprocalLike = await Like.exists({
    userId: targetUserId,
    targetUserId: userId,
    action: { $in: ['like', 'super_like'] },
  });
  if (!reciprocalLike) return null;

  // Canonical ordering makes the unique pair key stable across both request directions.
  const [userA, userB] = [String(userId), String(targetUserId)].sort();
  try {
    return await Match.findOneAndUpdate(
      { userA, userB },
      { $setOnInsert: { userA, userB } },
      { upsert: true, returnDocument: 'after', runValidators: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    return Match.findOne({ userA, userB });
  }
}

module.exports = {
  createMatchIfMutual,
  genderCategoryExpression,
  genderPreferenceExpression,
  normalizeGenderCategory,
  normalizeGenderPreference,
};
