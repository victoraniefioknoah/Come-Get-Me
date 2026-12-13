// Returns active mutual matches with only the conversation summary members need.
const Match = require('../models/match');
const Message = require('../models/message');
const Profile = require('../models/profile');
const User = require('../models/user');
const { asyncHandler, isIdentityAndPhotoVerified } = require('../utils/helpers');

function getMemberPresence(user, io) {
  return {
    online: Boolean(user && isUserOnline(io, user._id)),
    lastSeenAt: user && user.lastSeenAt || null,
  };
}

function messageSummaryForViewer(message, viewer) {
  if (!message || message.senderId !== String(viewer.id || viewer._id)
    || viewer.role === 'admin' || viewer.membershipPlan === 'premium') {
    return message;
  }
  return { ...message, readAt: null };
}

const listMatches = asyncHandler(async (req, res) => {
  const matches = await Match.find({
    $or: [{ userA: req.user.id }, { userB: req.user.id }],
  }).sort({ matchedAt: -1 }).lean();
  const blockedByIds = await User.find({ blockedUserIds: req.user._id }).distinct('_id');
  const blockedIds = new Set(
    [...(req.user.blockedUserIds || []), ...blockedByIds].map((id) => String(id)),
  );
  const visibleMatches = matches.filter((match) => {
    const otherId = String(match.userA) === String(req.user.id) ? match.userB : match.userA;
    return !blockedIds.has(String(otherId));
  });
  const candidateIds = visibleMatches.map((match) => (
    String(match.userA) === String(req.user.id) ? match.userB : match.userA
  ));
  const profiles = await Profile.find({
    userId: { $in: candidateIds },
    faceVerifiedAt: { $ne: null },
  }).select('userId city photoUrl identityVerificationStatus faceVerifiedAt').lean();
  const verifiedIds = new Set(profiles.map((profile) => String(profile.userId)));
  const verifiedMatches = visibleMatches.filter((match) => {
    const otherId = String(match.userA) === String(req.user.id) ? match.userB : match.userA;
    return verifiedIds.has(String(otherId));
  });
  const otherIds = verifiedMatches.map((match) => (
    String(match.userA) === String(req.user.id) ? match.userB : match.userA
  ));
  const [users, latestMessages, latestSentMessages, unreadCounts] = await Promise.all([
    User.find({ _id: { $in: otherIds }, isActive: true }).select('name lastSeenAt').lean(),
    latestMessagesForMatches(verifiedMatches.map((match) => match._id), undefined, req.user._id),
    latestMessagesForMatches(verifiedMatches.map((match) => match._id), req.user._id, req.user._id),
    unreadMessagesForMatches(verifiedMatches.map((match) => match._id), req.user._id),
  ]);
  const namesById = new Map(users.map((user) => [String(user._id), user.name]));
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  const profilesById = new Map(profiles.map((profile) => [String(profile.userId), profile]));
  const latestMessagesByMatch = new Map(latestMessages.map((item) => [item.matchId, item.message]));
  const latestSentMessagesByMatch = new Map(latestSentMessages.map((item) => [item.matchId, item.message]));
  const unreadCountsByMatch = new Map(unreadCounts.map((item) => [String(item._id), item.count]));
  const io = req.app && req.app.get('io');

  res.json({
    matches: verifiedMatches
      .filter((match) => {
        const otherId = String(match.userA) === String(req.user.id) ? match.userB : match.userA;
        return namesById.has(String(otherId));
      })
      .map((match) => {
        const otherId = String(match.userA) === String(req.user.id) ? match.userB : match.userA;
        const profile = profilesById.get(String(otherId));
        const user = usersById.get(String(otherId));
        return {
          id: String(match._id),
          matchedAt: match.matchedAt,
          lastMessage: messageSummaryForViewer(latestMessagesByMatch.get(String(match._id)) || null, req.user),
          lastSentMessage: messageSummaryForViewer(latestSentMessagesByMatch.get(String(match._id)) || null, req.user),
          person: {
            id: String(otherId),
            name: namesById.get(String(otherId)),
            city: profile ? profile.city : '',
            photoUrl: profile ? profile.photoUrl : '',
            identityVerified: isIdentityAndPhotoVerified(profile),
            ...getMemberPresence(user, io),
          },
          unreadCount: unreadCountsByMatch.get(String(match._id)) || 0,
        };
      }),
  });
});

async function latestMessagesForMatches(matchIds, senderId, hiddenForUserId) {
  if (!matchIds.length) return [];
  const match = { matchId: { $in: matchIds } };
  if (senderId) match.senderId = senderId;
  if (hiddenForUserId) match.hiddenForUserIds = { $ne: hiddenForUserId };
  return Message.aggregate([
    { $match: match },
    { $sort: { createdAt: -1, _id: -1 } },
    { $group: { _id: '$matchId', latest: { $first: '$$ROOT' } } },
    {
      $project: {
        _id: 0,
        matchId: { $toString: '$_id' },
        message: {
          id: { $toString: '$latest._id' },
          senderId: { $toString: '$latest.senderId' },
          recipientId: { $toString: '$latest.recipientId' },
          body: '$latest.body',
          kind: '$latest.kind',
          deliveredAt: '$latest.deliveredAt',
          readAt: '$latest.readAt',
          createdAt: '$latest.createdAt',
        },
      },
    },
  ]);
}

async function unreadMessagesForMatches(matchIds, recipientId) {
  if (!matchIds.length) return [];
  return Message.aggregate([
    {
      $match: {
        matchId: { $in: matchIds },
        recipientId,
        hiddenForUserIds: { $ne: recipientId },
        readAt: null,
      },
    },
    { $group: { _id: '$matchId', count: { $sum: 1 } } },
  ]);
}

function isUserOnline(io, userId) {
  const rooms = io && io.sockets && io.sockets.adapter && io.sockets.adapter.rooms;
  const room = rooms && rooms.get(`user:${String(userId)}`);
  return Boolean(room && room.size);
}

module.exports = {
  getMemberPresence,
  isUserOnline,
  listMatches,
  messageSummaryForViewer,
  unreadMessagesForMatches,
};
