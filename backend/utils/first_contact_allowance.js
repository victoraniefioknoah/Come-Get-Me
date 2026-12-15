// Calculates rolling 24-hour free first-contact messaging eligibility from server timestamps.
const FREE_FIRST_CONTACT_WINDOW_MS = 24 * 60 * 60 * 1000;

function hasPaidMessagingAccess(user) {
  return Boolean(user && (user.membershipPlan === 'premium' || user.role === 'admin'));
}

function buildFirstContactAllowance(user, now = new Date()) {
  const isPremium = hasPaidMessagingAccess(user);
  const lastSentAt = user && user.lastFreeFirstContactAt ? new Date(user.lastFreeFirstContactAt) : null;
  const lastTargetUserId = user && user.lastFreeFirstContactTargetUserId
    ? String(user.lastFreeFirstContactTargetUserId)
    : null;
  if (isPremium) {
    return {
      isPremium: true,
      eligible: true,
      nextAvailableAt: null,
      remainingMs: 0,
      lastSentAt: lastSentAt ? lastSentAt.toISOString() : null,
      lastTargetUserId,
    };
  }
  if (!lastSentAt || Number.isNaN(lastSentAt.getTime())) {
    return {
      isPremium: false,
      eligible: true,
      nextAvailableAt: null,
      remainingMs: 0,
      lastSentAt: null,
      lastTargetUserId: null,
    };
  }
  const nextAvailableTime = lastSentAt.getTime() + FREE_FIRST_CONTACT_WINDOW_MS;
  const remainingMs = Math.max(0, nextAvailableTime - now.getTime());
  return {
    isPremium: false,
    eligible: remainingMs === 0,
    nextAvailableAt: remainingMs > 0 ? new Date(nextAvailableTime).toISOString() : null,
    remainingMs,
    lastSentAt: lastSentAt.toISOString(),
    lastTargetUserId,
  };
}

module.exports = {
  FREE_FIRST_CONTACT_WINDOW_MS,
  buildFirstContactAllowance,
  hasPaidMessagingAccess,
};
