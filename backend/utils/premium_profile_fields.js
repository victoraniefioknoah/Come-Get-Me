// Selects profile details that may be shown to premium members.
function getPremiumProfileFields(viewer, profile) {
  if (!viewer || viewer.membershipPlan !== 'premium') return {};
  const incomeBracket = profile && typeof profile.incomeBracket === 'string'
    ? profile.incomeBracket.trim()
    : '';
  return incomeBracket ? { incomeBracket } : {};
}

module.exports = { getPremiumProfileFields };
