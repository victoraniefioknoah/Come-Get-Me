// Computes persistent unread Chat message counts and unseen Interest activity counts, and broadcasts live updates.
const mongoose = require('mongoose');
const Like = require('../models/like');
const Match = require('../models/match');
const Message = require('../models/message');
const Profile = require('../models/profile');
const ProfileView = require('../models/profile_view');
const User = require('../models/user');
const { emitToUser } = require('./realtime_service');

async function getExcludedUserIds(userId) {
  const [viewer, blockedByIds] = await Promise.all([
    User.findById(userId).select('blockedUserIds').lean(),
    User.find({ blockedUserIds: userId }).distinct('_id'),
  ]);
  return [
    ...new Map(
      [...((viewer && viewer.blockedUserIds) || []), ...blockedByIds].map((id) => [String(id), id]),
    ).values(),
  ];
}

async function getUnreadChatCount(userId) {
  const excludedIds = await getExcludedUserIds(userId);
  const matches = await Match.find({
    $or: [{ userA: userId }, { userB: userId }],
  }).select('_id userA userB').lean();
  if (!matches.length) return 0;

  const excludedSet = new Set(excludedIds.map((id) => String(id)));
  const otherIds = matches.map((m) => (String(m.userA) === String(userId) ? m.userB : m.userA))
    .filter((id) => !excludedSet.has(String(id)));
  if (!otherIds.length) return 0;

  const [activeUsers, verifiedProfiles] = await Promise.all([
    User.find({ _id: { $in: otherIds }, isActive: true }).distinct('_id'),
    Profile.find({ userId: { $in: otherIds }, faceVerifiedAt: { $ne: null } }).distinct('userId'),
  ]);
  const activeSet = new Set(activeUsers.map((id) => String(id)));
  const verifiedSet = new Set(verifiedProfiles.map((id) => String(id)));

  const authorizedMatchIds = matches
    .filter((m) => {
      const otherId = String(m.userA) === String(userId) ? String(m.userB) : String(m.userA);
      return activeSet.has(otherId) && verifiedSet.has(otherId);
    })
    .map((m) => m._id);

  if (!authorizedMatchIds.length) return 0;

  return Message.countDocuments({
    matchId: { $in: authorizedMatchIds },
    recipientId: userId,
    senderId: { $ne: userId },
    readAt: null,
    deletedAt: null,
    hiddenForUserIds: { $ne: userId },
  });
}

async function getUnseenInterestCount(userId) {
  const excludedIds = await getExcludedUserIds(userId);
  const [unseenLikes, unseenViews] = await Promise.all([
    Like.find({
      targetUserId: userId,
      action: { $in: ['like', 'super_like'] },
      seenAt: null,
      userId: { $nin: [...excludedIds, userId] },
    }).select('userId').lean(),
    ProfileView.find({
      viewedUserId: userId,
      seenAt: null,
      viewerUserId: { $nin: [...excludedIds, userId] },
    }).select('viewerUserId').lean(),
  ]);

  const candidateIds = [
    ...new Set([
      ...unseenLikes.map((item) => String(item.userId)),
      ...unseenViews.map((item) => String(item.viewerUserId)),
    ]),
  ];
  if (!candidateIds.length) return 0;

  const candidateObjectIds = candidateIds.map((id) => new mongoose.Types.ObjectId(id));
  const [activeUsers, verifiedProfiles] = await Promise.all([
    User.find({ _id: { $in: candidateObjectIds }, isActive: true }).distinct('_id'),
    Profile.find({ userId: { $in: candidateObjectIds }, faceVerifiedAt: { $ne: null } }).distinct('userId'),
  ]);
  const eligibleSet = new Set(
    activeUsers.map((id) => String(id)).filter((id) => verifiedProfiles.some((vid) => String(vid) === id)),
  );

  const likeCount = unseenLikes.filter((item) => eligibleSet.has(String(item.userId))).length;
  const viewCount = unseenViews.filter((item) => eligibleSet.has(String(item.viewerUserId))).length;
  return likeCount + viewCount;
}

async function getBadgeCounts(userId) {
  if (!userId) return { chatUnreadCount: 0, interestUnseenCount: 0 };
  const [chatUnreadCount, interestUnseenCount] = await Promise.all([
    getUnreadChatCount(userId),
    getUnseenInterestCount(userId),
  ]);
  return { chatUnreadCount, interestUnseenCount };
}

async function emitBadgeCounts(ioOrReq, userId) {
  if (!userId) return null;
  if (mongoose.connection.readyState !== 1) return null;
  try {
    const counts = await getBadgeCounts(userId);
    emitToUser(ioOrReq, userId, 'badges:updated', counts);
    return counts;
  } catch {
    return null;
  }
}

module.exports = {
  emitBadgeCounts,
  getBadgeCounts,
  getUnreadChatCount,
  getUnseenInterestCount,
};
