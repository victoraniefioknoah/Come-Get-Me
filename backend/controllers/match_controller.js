// Returns active mutual matches with only the conversation summary members need.
const Match = require('../models/match');
const Message = require('../models/message');
const Profile = require('../models/profile');
const User = require('../models/user');
const { asyncHandler, isIdentityAndPhotoVerified } = require('../utils/helpers');
const { profilePhotoFields } = require('../utils/profile_photo_urls');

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
  }).select('userId city photoUrl photoFileNames identityVerificationStatus faceVerifiedAt').lean();
  const verifiedIds = new Set(profiles.map((profile) => String(profile.userId)));
  const verifiedMatches = visibleMatches.filter((match) => {
    const otherId = String(match.userA) === String(req.user.id) ? match.userB : match.userA;
    return verifiedIds.has(String(otherId));
  });
  const otherIds = verifiedMatches.map((match) => (
    String(match.userA) === String(req.user.id) ? match.userB : match.userA
  ));
  const [users, latestMessages, latestSentMessages, firstMessages, latestIncomingMessages, unreadCounts] = await Promise.all([
    User.find({ _id: { $in: otherIds }, isActive: true }).select('name lastSeenAt').lean(),
    latestMessagesForMatches(verifiedMatches.map((match) => match._id), undefined, req.user._id, -1),
    latestMessagesForMatches(verifiedMatches.map((match) => match._id), req.user._id, req.user._id, -1),
    latestMessagesForMatches(verifiedMatches.map((match) => match._id), undefined, req.user._id, 1),
    latestIncomingForMatches(verifiedMatches.map((match) => match._id), req.user._id),
    unreadMessagesForMatches(verifiedMatches.map((match) => match._id), req.user._id),
  ]);
  const namesById = new Map(users.map((user) => [String(user._id), user.name]));
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  const profilesById = new Map(profiles.map((profile) => [String(profile.userId), profile]));
  const latestMessagesByMatch = new Map(latestMessages.map((item) => [item.matchId, item.message]));
  const latestSentMessagesByMatch = new Map(latestSentMessages.map((item) => [item.matchId, item.message]));
  const firstMessagesByMatch = new Map(firstMessages.map((item) => [item.matchId, item.message]));
  const incomingMatchIds = new Set(latestIncomingMessages.map((item) => item.matchId));
  const unreadCountsByMatch = new Map(unreadCounts.map((item) => [String(item._id), item.count]));
  const io = req.app && req.app.get('io');

  const serializedMatches = verifiedMatches
    .filter((match) => {
      const otherId = String(match.userA) === String(req.user.id) ? match.userB : match.userA;
      return namesById.has(String(otherId));
    })
    .map((match) => {
      const matchId = String(match._id);
      const otherId = String(match.userA) === String(req.user.id) ? match.userB : match.userA;
      const profile = profilesById.get(String(otherId));
      const user = usersById.get(String(otherId));
      const firstMessage = firstMessagesByMatch.get(matchId) || null;
      const firstSentMessage = firstMessage && firstMessage.senderId === String(req.user.id)
        ? messageSummaryForViewer(firstMessage, req.user)
        : null;
      return {
        id: matchId,
        matchedAt: match.matchedAt,
        lastMessage: messageSummaryForViewer(latestMessagesByMatch.get(matchId) || null, req.user),
        lastSentMessage: messageSummaryForViewer(latestSentMessagesByMatch.get(matchId) || null, req.user),
        firstSentMessage,
        hasIncomingMessage: incomingMatchIds.has(matchId),
        person: {
          id: String(otherId),
          name: namesById.get(String(otherId)),
          city: profile ? profile.city : '',
          ...profilePhotoFields(otherId, profile),
          identityVerified: isIdentityAndPhotoVerified(profile),
          selfieVerified: Boolean(profile && profile.faceVerifiedAt),
          ...getMemberPresence(user, io),
        },
        unreadCount: unreadCountsByMatch.get(matchId) || 0,
      };
    });

  serializedMatches.sort((a, b) => {
    const aTime = new Date(a.lastMessage ? a.lastMessage.createdAt : a.matchedAt).getTime();
    const bTime = new Date(b.lastMessage ? b.lastMessage.createdAt : b.matchedAt).getTime();
    return bTime - aTime;
  });

  res.json({ matches: serializedMatches });
});

async function latestMessagesForMatches(matchIds, senderId, hiddenForUserId, sortDirection = -1) {
  if (!matchIds.length) return [];
  const match = { matchId: { $in: matchIds } };
  if (senderId) match.senderId = senderId;
  if (hiddenForUserId) match.hiddenForUserIds = { $ne: hiddenForUserId };
  return Message.aggregate([
    { $match: match },
    { $sort: { createdAt: sortDirection, _id: sortDirection } },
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

async function latestIncomingForMatches(matchIds, recipientId) {
  if (!matchIds.length) return [];
  return Message.aggregate([
    {
      $match: {
        matchId: { $in: matchIds },
        recipientId,
        hiddenForUserIds: { $ne: recipientId },
      },
    },
    { $group: { _id: '$matchId' } },
    { $project: { _id: 0, matchId: { $toString: '$_id' } } },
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
