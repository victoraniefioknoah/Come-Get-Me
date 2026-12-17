// Builds consistent public URLs for uploaded profile photos.
function publicProfilePhotoUrls(userId, photoFileNames) {
  if (!Array.isArray(photoFileNames) || photoFileNames.length === 0) return [];
  const profileId = encodeURIComponent(String(userId || ''));
  return photoFileNames.map((_, index) => `/api/profiles/${profileId}/photos/${index}`);
}

function primaryProfilePhotoUrl(userId, photoFileNames, fallback = '') {
  return publicProfilePhotoUrls(userId, photoFileNames)[0] || fallback || '';
}

function profilePhotoFields(userId, profile) {
  const photoFileNames = profile && profile.photoFileNames;
  const photoUrl = profile && profile.photoUrl;
  const photoUrls = publicProfilePhotoUrls(userId, photoFileNames);
  return {
    photoUrl: primaryProfilePhotoUrl(userId, photoFileNames, photoUrl),
    photoUrls,
  };
}

module.exports = {
  primaryProfilePhotoUrl,
  profilePhotoFields,
  publicProfilePhotoUrls,
};
