// Defines membership photo limits and checks whether additions are allowed.
const FREE_PROFILE_PHOTO_LIMIT = 3;
const PREMIUM_PROFILE_PHOTO_LIMIT = 6;

function getProfilePhotoLimit(user) {
  return user && user.membershipPlan === 'premium'
    ? PREMIUM_PROFILE_PHOTO_LIMIT
    : FREE_PROFILE_PHOTO_LIMIT;
}

function canAddProfilePhotos(user, existingCount, additionalCount) {
  return Number.isSafeInteger(existingCount)
    && existingCount >= 0
    && Number.isSafeInteger(additionalCount)
    && additionalCount > 0
    && existingCount + additionalCount <= getProfilePhotoLimit(user);
}

module.exports = {
  canAddProfilePhotos,
  FREE_PROFILE_PHOTO_LIMIT,
  PREMIUM_PROFILE_PHOTO_LIMIT,
  getProfilePhotoLimit,
};
