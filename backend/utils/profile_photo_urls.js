function publicProfilePhotoUrls(userId, photoFileNames) {
  if (!Array.isArray(photoFileNames) || photoFileNames.length === 0) return [];
  const profileId = encodeURIComponent(String(userId || ''));
  return photoFileNames.map((_, index) => `/api/profiles/${profileId}/photos/${index}`);
}

module.exports = { publicProfilePhotoUrls };
