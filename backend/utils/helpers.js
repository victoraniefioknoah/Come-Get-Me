// Forwards rejected async Express handlers to the centralized error middleware.
function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function isIdentityAndPhotoVerified(profile) {
  return Boolean(profile && profile.faceVerifiedAt && profile.identityVerificationStatus === 'approved');
}

module.exports = { asyncHandler, isIdentityAndPhotoVerified };
