// Authorizes match conversations and provides protected text and media operations.
const mongoose = require('mongoose');
const Like = require('../models/like');
const Match = require('../models/match');
const Message = require('../models/message');
const Profile = require('../models/profile');
const Report = require('../models/report');
const User = require('../models/user');
const { removeMessageMedia, resolveMessageMediaPath, storeMessageMedia } = require('../services/message_media_storage');
const { createMessage, emitMessage, getIceServers, publicMessage } = require('../services/message_service');
const { emitBadgeCounts } = require('../services/badge_counts_service');
const { emitToUser } = require('../services/realtime_service');
const {
  FREE_FIRST_CONTACT_WINDOW_MS,
  buildFirstContactAllowance,
  hasPaidMessagingAccess,
} = require('../utils/first_contact_allowance');
const { asyncHandler } = require('../utils/helpers');
const { isReportReason } = require('../utils/report_reasons');

const DELETE_FOR_EVERYONE_WINDOW_MS = 15 * 60 * 1000;

function canViewReadReceipts(user) {
  return user && (user.role === 'admin' || user.membershipPlan === 'premium');
}

function messageForViewer(message, user) {
  return publicMessage(message, { includeReadAt: canViewReadReceipts(user) });
}

async function findAuthorizedMatch(matchId, userId) {
  if (!mongoose.isValidObjectId(matchId)) return null;
  const match = await Match.findOne({
    _id: matchId,
    $or: [{ userA: userId }, { userB: userId }],
  });
  if (!match) return null;
  const otherUserId = String(match.userA) === String(userId) ? match.userB : match.userA;
  const [activeOtherUser, otherProfile, viewerBlockedOther, otherBlockedViewer] = await Promise.all([
    User.exists({ _id: otherUserId, isActive: true }),
    Profile.exists({ userId: otherUserId, faceVerifiedAt: { $ne: null } }),
    User.exists({ _id: userId, blockedUserIds: otherUserId }),
    User.exists({ _id: otherUserId, blockedUserIds: userId }),
  ]);
  return activeOtherUser && otherProfile && !viewerBlockedOther && !otherBlockedViewer ? match : null;
}

async function findReplyTarget(matchId, messageId, userId) {
  if (!messageId) return null;
  if (!mongoose.isValidObjectId(messageId)) {
    const error = new Error('Choose a valid message to reply to.');
    error.statusCode = 400;
    throw error;
  }
  const message = await Message.findOne({
    _id: messageId,
    matchId,
    hiddenForUserIds: { $ne: userId },
    deletedAt: null,
  });
  if (!message) {
    const error = new Error('That message is no longer available to reply to.');
    error.status = 404;
    throw error;
  }
  return message;
}

function otherParticipantId(match, userId) {
  return String(match.userA) === String(userId) ? match.userB : match.userA;
}

function messagingRestriction(user) {
  const until = user && user.messagingRestrictedUntil;
  return until && new Date(until).getTime() > Date.now() ? new Date(until) : null;
}

const listMessages = asyncHandler(async (req, res) => {
  const match = await findAuthorizedMatch(req.params.matchId, req.user.id);
  if (!match) return res.status(404).json({ error: 'Conversation not found.' });

  const readAt = new Date();
  await markConversationRead(match._id, req.user.id, readAt);
  await emitReadReceipt(req.app && req.app.get('io'), match, req.user.id, readAt);
  emitBadgeCounts(req, req.user.id);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
  const messages = await Message.find({
    matchId: match.id,
    hiddenForUserIds: { $ne: req.user.id },
  })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
  res.set('Cache-Control', 'no-store, private');
  res.json({ messages: messages.reverse().map((message) => messageForViewer(message, req.user)) });
});

const getMessage = asyncHandler(async (req, res) => {
  const match = await findAuthorizedMatch(req.params.matchId, req.user.id);
  if (!match || !mongoose.isValidObjectId(req.params.messageId)) {
    return res.status(404).json({ error: 'That message is not available.' });
  }
  const message = await Message.findOne({
    _id: req.params.messageId,
    matchId: match._id,
    hiddenForUserIds: { $ne: req.user.id },
    deletedAt: null,
  });
  if (!message) return res.status(404).json({ error: 'That message is not available.' });
  res.set('Cache-Control', 'no-store, private');
  res.json({ message: messageForViewer(message, req.user) });
});

const setMessagePinned = asyncHandler(async (req, res) => {
  const match = await findAuthorizedMatch(req.params.matchId, req.user.id);
  if (!match || !mongoose.isValidObjectId(req.params.messageId)) {
    return res.status(404).json({ error: 'That message is not available.' });
  }
  if (!req.body || typeof req.body.pinned !== 'boolean') {
    return res.status(400).json({ error: 'Choose whether to pin or unpin this message.' });
  }
  const update = req.body.pinned
    ? { $set: { pinnedAt: new Date(), pinnedBy: req.user._id } }
    : { $set: { pinnedAt: null, pinnedBy: null } };
  const message = await Message.findOneAndUpdate(
    {
      _id: req.params.messageId,
      matchId: match._id,
      hiddenForUserIds: { $ne: req.user.id },
      deletedAt: null,
    },
    update,
    { new: true },
  );
  if (!message) return res.status(404).json({ error: 'That message is not available to pin.' });
  const pinnedMessage = publicMessage(message, { includeReadAt: false });
  const io = req.app && req.app.get('io');
  if (io) {
    io.to(`user:${String(message.senderId)}`).emit('message-pinned', pinnedMessage);
    io.to(`user:${String(message.recipientId)}`).emit('message-pinned', pinnedMessage);
  }
  res.json({ message: pinnedMessage });
});

const markMessagesRead = asyncHandler(async (req, res) => {
  const match = await findAuthorizedMatch(req.params.matchId, req.user.id);
  if (!match) return res.status(404).json({ error: 'Conversation not found.' });

  const readAt = new Date();
  await markConversationRead(match._id, req.user.id, readAt);
  await emitReadReceipt(req.app && req.app.get('io'), match, req.user.id, readAt);
  emitBadgeCounts(req, req.user.id);
  res.status(204).end();
});

const sendMessage = asyncHandler(async (req, res) => {
  const match = await findAuthorizedMatch(req.params.matchId, req.user.id);
  if (!match) return res.status(404).json({ error: 'Conversation not found.' });
  const restrictedUntil = messagingRestriction(req.user);
  if (restrictedUntil) {
    return res.status(403).json({
      error: `Messaging is temporarily restricted until ${restrictedUntil.toISOString()}.`,
    });
  }
  const recipientId = otherParticipantId(match, req.user.id);
  const ongoingAccess = await checkOngoingConversationAccess(match, req.user, recipientId);
  if (!ongoingAccess.allowed) {
    return res.status(403).json({
      error: 'You have already used your free daily message.',
      code: 'FREE_MESSAGE_LIMIT_REACHED',
      allowance: ongoingAccess.allowance,
    });
  }
  const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
  if (!body || body.length > 10000) {
    return res.status(400).json({ error: 'Messages must be between 1 and 10000 characters.' });
  }
  const replyToMessage = await findReplyTarget(match._id, req.body.replyToId, req.user.id);
  const message = await createMessage({
    matchId: match.id,
    senderId: req.user.id,
    recipientId,
    body,
    replyToMessage,
  });
  emitMessage(req.app && req.app.get('io'), message);
  res.status(201).json({ message: publicMessage(message) });
});

const sendMediaMessage = asyncHandler(async (req, res) => {
  const match = await findAuthorizedMatch(req.params.matchId, req.user.id);
  if (!match) return res.status(404).json({ error: 'Conversation not found.' });
  const restrictedUntil = messagingRestriction(req.user);
  if (restrictedUntil) {
    return res.status(403).json({
      error: `Messaging is temporarily restricted until ${restrictedUntil.toISOString()}.`,
    });
  }
  const mediaRecipientId = otherParticipantId(match, req.user.id);
  const ongoingAccess = await checkOngoingConversationAccess(match, req.user, mediaRecipientId);
  if (!ongoingAccess.allowed) {
    return res.status(403).json({
      error: 'You have already used your free daily message.',
      code: 'FREE_MESSAGE_LIMIT_REACHED',
      allowance: ongoingAccess.allowance,
    });
  }
  if (!req.file) return res.status(400).json({ error: 'Choose a picture, video, or voice note to send.' });
  const caption = typeof req.body.caption === 'string' ? req.body.caption.trim() : '';
  if (caption.length > 1000) return res.status(400).json({ error: 'Captions must be 1000 characters or fewer.' });
  const replyToMessage = await findReplyTarget(match._id, req.body.replyToId, req.user.id);
  const durationValue = req.body.durationSeconds;
  const durationSeconds = durationValue === undefined || durationValue === ''
    ? null
    : Number(durationValue);
  if (durationSeconds !== null && (!Number.isFinite(durationSeconds) || durationSeconds < 0 || durationSeconds > 300)) {
    return res.status(400).json({ error: 'Voice notes must be five minutes or shorter.' });
  }

  const stored = await storeMessageMedia(req.file);
  let message;
  try {
    const recipientId = otherParticipantId(match, req.user.id);
    message = await createMessage({
      matchId: match.id,
      senderId: req.user.id,
      recipientId,
      kind: stored.mimeType.startsWith('image/')
        ? 'image'
        : stored.mimeType.startsWith('video/') ? 'video' : 'audio',
      body: caption,
      media: {
        fileName: stored.fileName,
        mimeType: stored.mimeType,
        byteLength: req.file.size,
        durationSeconds,
      },
      replyToMessage,
    });
  } catch (error) {
    await removeMessageMedia(stored.fileName);
    throw error;
  }
  emitMessage(req.app && req.app.get('io'), message);
  return res.status(201).json({ message: publicMessage(message) });
});

const serveMessageMedia = asyncHandler(async (req, res) => {
  const match = await findAuthorizedMatch(req.params.matchId, req.user.id);
  if (!match || !mongoose.isValidObjectId(req.params.messageId)) {
    return res.status(404).json({ error: 'That message attachment is not available.' });
  }
  const message = await Message.findOne({
    _id: req.params.messageId,
    matchId: match._id,
    hiddenForUserIds: { $ne: req.user.id },
    deletedAt: null,
  }).select('+media.fileName');
  if (!message || !message.media || !message.media.fileName) {
    return res.status(404).json({ error: 'That message attachment is not available.' });
  }
  const filePath = resolveMessageMediaPath(message.media.fileName);
  res.set({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Type': message.media.mimeType,
    'Content-Disposition': 'inline',
  });
  res.sendFile(filePath, { dotfiles: 'deny' }, (error) => {
    if (error) {
      if (!res.headersSent) return res.status(404).json({ error: 'That message attachment is not available.' });
      console.error('Unable to stream protected message media:', error.message);
    }
  });
});

const deleteMessage = asyncHandler(async (req, res) => {
  const match = await findAuthorizedMatch(req.params.matchId, req.user.id);
  if (!match || !mongoose.isValidObjectId(req.params.messageId)) {
    return res.status(404).json({ error: 'That message is not available.' });
  }
  const message = await Message.findOne({
    _id: req.params.messageId,
    matchId: match._id,
    hiddenForUserIds: { $ne: req.user.id },
  }).select('+media.fileName');
  if (!message) return res.status(404).json({ error: 'That message is not available.' });

  const scope = req.query.scope || 'me';
  if (scope === 'me') {
    await Message.updateOne(
      { _id: message._id, matchId: match._id },
      { $addToSet: { hiddenForUserIds: req.user._id } },
    );
    return res.status(204).end();
  }
  if (scope !== 'everyone') return res.status(400).json({ error: 'Choose whether to delete this message for you or everyone.' });
  if (String(message.senderId) !== String(req.user.id)) {
    return res.status(403).json({ error: 'Only the sender can remove a message for everyone.' });
  }
  if (Date.now() - new Date(message.createdAt).getTime() > DELETE_FOR_EVERYONE_WINDOW_MS) {
    return res.status(403).json({ error: 'Messages can only be removed for everyone within 15 minutes.' });
  }

  const reportExists = await Report.exists({ targetType: 'message', targetId: message._id });
  const deletedAt = new Date();
  const updated = await Message.findOneAndUpdate(
    { _id: message._id, matchId: match._id, senderId: req.user._id, deletedAt: null },
    {
      $set: { deletedAt, deletedBy: req.user._id, body: '', pinnedAt: null, pinnedBy: null },
      $unset: { media: 1 },
    },
    { new: true },
  );
  if (!updated) return res.status(409).json({ error: 'This message has already been removed.' });
  await Message.updateMany(
    { matchId: match._id, replyToMessageId: message._id },
    { $set: { replyToKind: 'deleted', replyToBody: '', replyToSenderId: null } },
  );
  if (message.media && message.media.fileName && !reportExists) {
    await removeMessageMedia(message.media.fileName);
  }
  const io = req.app && req.app.get('io');
  if (io) {
    const deletedMessage = publicMessage(updated, { includeReadAt: false });
    io.to(`user:${String(message.senderId)}`).emit('message-deleted', deletedMessage);
    io.to(`user:${String(message.recipientId)}`).emit('message-deleted', deletedMessage);
    const replyTargetDeleted = { matchId: String(match._id), messageId: String(message._id) };
    io.to(`user:${String(message.senderId)}`).emit('message-reply-target-deleted', replyTargetDeleted);
    io.to(`user:${String(message.recipientId)}`).emit('message-reply-target-deleted', replyTargetDeleted);
  }
  res.status(204).end();
});

const reportMessage = asyncHandler(async (req, res) => {
  const match = await findAuthorizedMatch(req.params.matchId, req.user.id);
  if (!match || !mongoose.isValidObjectId(req.params.messageId)) {
    return res.status(404).json({ error: 'That message is not available to report.' });
  }
  const message = await Message.findOne({
    _id: req.params.messageId,
    matchId: match._id,
    hiddenForUserIds: { $ne: req.user.id },
    deletedAt: null,
  }).select('+media.fileName +safetySignals');
  if (!message) return res.status(404).json({ error: 'That message is not available to report.' });
  if (String(message.senderId) === String(req.user._id)) {
    return res.status(403).json({ error: 'You cannot report a message you sent.' });
  }

  const reason = req.body && req.body.reason;
  if (!isReportReason(reason)) {
    return res.status(400).json({ error: 'Choose a reason for your report.' });
  }
  const details = typeof req.body.details === 'string' ? req.body.details.trim() : '';
  if (details.length > 500) return res.status(400).json({ error: 'Report details must be 500 characters or fewer.' });
  try {
    const report = await Report.create({
      reporterUserId: req.user._id,
      targetType: 'message',
      targetId: message._id,
      reason,
      details,
      evidence: {
        matchId: match._id,
        senderId: message.senderId,
        recipientId: message.recipientId,
        kind: message.kind,
        body: message.body,
        mediaFileName: message.media && message.media.fileName,
        mediaMimeType: message.media && message.media.mimeType,
        mediaByteLength: message.media && message.media.byteLength,
        mediaDurationSeconds: message.media && message.media.durationSeconds,
        createdAt: message.createdAt,
        safetySignals: message.safetySignals || [],
      },
    });
    res.status(201).json({ reported: true, reportId: String(report._id) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'You have already reported this message.' });
    throw error;
  }
});

const getCallConfig = asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store, private');
  res.json(getIceServers(req.user.id));
});

async function checkOngoingConversationAccess(match, viewer, otherUserId) {
  if (hasPaidMessagingAccess(viewer)) return { allowed: true };
  const [likeCount, hasIncomingMessage, hasOutgoingMessage] = await Promise.all([
    Like.countDocuments({
      $or: [
        { userId: viewer._id, targetUserId: otherUserId, action: { $in: ['like', 'super_like'] } },
        { userId: otherUserId, targetUserId: viewer._id, action: { $in: ['like', 'super_like'] } },
      ],
    }),
    Message.exists({
      matchId: match._id,
      senderId: otherUserId,
      hiddenForUserIds: { $ne: viewer._id },
      deletedAt: null,
    }),
    Message.exists({
      matchId: match._id,
      senderId: viewer._id,
      hiddenForUserIds: { $ne: viewer._id },
      deletedAt: null,
    }),
  ]);
  if (likeCount >= 2 || hasIncomingMessage || !hasOutgoingMessage) {
    return { allowed: true };
  }
  const sender = await User.findById(viewer._id)
    .select('role membershipPlan lastFreeFirstContactAt lastFreeFirstContactTargetUserId')
    .lean();
  return {
    allowed: false,
    allowance: buildFirstContactAllowance(sender || viewer),
  };
}

const getFirstContactAllowance = asyncHandler(async (req, res) => {
  const sender = await User.findById(req.user._id)
    .select('role membershipPlan lastFreeFirstContactAt lastFreeFirstContactTargetUserId')
    .lean();
  res.set('Cache-Control', 'no-store, private');
  res.json({ allowance: buildFirstContactAllowance(sender || req.user) });
});

const sendFirstContactMessage = asyncHandler(async (req, res) => {
  const { targetUserId } = req.params;
  if (!mongoose.isValidObjectId(targetUserId) || String(targetUserId) === String(req.user.id)) {
    return res.status(404).json({ error: 'That profile is no longer available.' });
  }
  const targetId = new mongoose.Types.ObjectId(targetUserId);
  const restrictedUntil = messagingRestriction(req.user);
  if (restrictedUntil) {
    return res.status(403).json({
      error: `Messaging is temporarily restricted until ${restrictedUntil.toISOString()}.`,
    });
  }
  const body = typeof (req.body && req.body.body) === 'string' ? req.body.body.trim() : '';
  if (!body || body.length > 10000) {
    return res.status(400).json({ error: 'Messages must be between 1 and 10000 characters.' });
  }

  const [targetUser, targetProfile, viewerBlockedTarget, targetBlockedViewer] = await Promise.all([
    User.findOne({ _id: targetId, isActive: true }).select('_id').lean(),
    Profile.exists({ userId: targetId, discoverable: true, faceVerifiedAt: { $ne: null } }),
    User.exists({ _id: req.user._id, blockedUserIds: targetId }),
    User.exists({ _id: targetId, blockedUserIds: req.user._id }),
  ]);
  if (!targetUser || !targetProfile || viewerBlockedTarget || targetBlockedViewer) {
    return res.status(404).json({ error: 'That profile is no longer available.' });
  }

  const [userA, userB] = [String(req.user._id), String(targetId)].sort();
  const [likeCount, existingMatch] = await Promise.all([
    Like.countDocuments({
      $or: [
        { userId: req.user._id, targetUserId: targetId, action: { $in: ['like', 'super_like'] } },
        { userId: targetId, targetUserId: req.user._id, action: { $in: ['like', 'super_like'] } },
      ],
    }),
    Match.findOne({ userA, userB }).select('_id').lean(),
  ]);
  const hasIncomingMessage = existingMatch
    ? Boolean(await Message.exists({
      matchId: existingMatch._id,
      senderId: targetId,
      hiddenForUserIds: { $ne: req.user._id },
      deletedAt: null,
    }))
    : false;
  const isOngoingConversation = likeCount >= 2 || hasIncomingMessage;
  const senderAccount = await User.findById(req.user._id)
    .select('role membershipPlan lastFreeFirstContactAt lastFreeFirstContactTargetUserId')
    .lean();
  const isPaid = hasPaidMessagingAccess(senderAccount || req.user);

  const now = new Date();
  let claimedAllowance = false;
  const previousFreeAt = senderAccount ? senderAccount.lastFreeFirstContactAt || null : null;
  const previousFreeTarget = senderAccount ? senderAccount.lastFreeFirstContactTargetUserId || null : null;

  if (!isOngoingConversation && !isPaid) {
    const cutoff = new Date(now.getTime() - FREE_FIRST_CONTACT_WINDOW_MS);
    const claimedUser = await User.findOneAndUpdate(
      {
        _id: req.user._id,
        $or: [
          { lastFreeFirstContactAt: null },
          { lastFreeFirstContactAt: { $exists: false } },
          { lastFreeFirstContactAt: { $lte: cutoff } },
        ],
      },
      {
        $set: {
          lastFreeFirstContactAt: now,
          lastFreeFirstContactTargetUserId: targetId,
        },
      },
      { returnDocument: 'after' },
    ).select('role membershipPlan lastFreeFirstContactAt lastFreeFirstContactTargetUserId').lean();

    if (!claimedUser) {
      const latestSender = await User.findById(req.user._id)
        .select('role membershipPlan lastFreeFirstContactAt lastFreeFirstContactTargetUserId')
        .lean();
      return res.status(403).json({
        error: 'You have already used your free daily message.',
        code: 'FREE_MESSAGE_LIMIT_REACHED',
        allowance: buildFirstContactAllowance(latestSender || senderAccount || req.user, now),
      });
    }
    claimedAllowance = true;
  }

  let match = null;
  let message = null;
  try {
    try {
      match = await Match.findOneAndUpdate(
        { userA, userB },
        { $setOnInsert: { userA, userB } },
        { upsert: true, returnDocument: 'after', runValidators: true },
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      match = await Match.findOne({ userA, userB });
    }
    if (!match) throw new Error('We could not start this conversation.');

    message = await createMessage({
      matchId: match.id,
      senderId: req.user.id,
      recipientId: targetId,
      body,
    });
  } catch (error) {
    if (claimedAllowance) {
      await User.updateOne(
        { _id: req.user._id, lastFreeFirstContactAt: now },
        {
          $set: {
            lastFreeFirstContactAt: previousFreeAt,
            lastFreeFirstContactTargetUserId: previousFreeTarget,
          },
        },
      ).catch(() => {});
    }
    throw error;
  }

  const io = req.app && req.app.get('io');
  emitMessage(io, message);
  emitBadgeCounts(req, targetId);
  emitToUser(req, req.user.id, 'match:created', { matchId: String(match._id) });
  emitToUser(req, targetId, 'match:created', { matchId: String(match._id) });

  const updatedSender = claimedAllowance
    ? {
      ...(senderAccount || {}),
      role: req.user.role,
      membershipPlan: senderAccount ? senderAccount.membershipPlan : req.user.membershipPlan,
      lastFreeFirstContactAt: now,
      lastFreeFirstContactTargetUserId: targetId,
    }
    : (senderAccount || req.user);

  return res.status(201).json({
    matchId: String(match._id),
    message: publicMessage(message),
    allowance: buildFirstContactAllowance(updatedSender, now),
  });
});

async function markConversationRead(matchId, recipientId, readAt = new Date()) {
  return Message.updateMany(
    { matchId, recipientId, hiddenForUserIds: { $ne: recipientId }, readAt: null },
    { $set: { readAt } },
  );
}

async function emitReadReceipt(io, match, readerId, readAt) {
  if (!io) return;
  const senderId = otherParticipantId(match, readerId);
  const sender = await User.findById(senderId).select('membershipPlan role');
  if (!canViewReadReceipts(sender)) return;
  io.to(`user:${String(senderId)}`).emit('message-read', {
    matchId: String(match._id || match.id),
    readerId: String(readerId),
    readAt,
  });
}

module.exports = {
  canViewReadReceipts,
  deleteMessage,
  emitReadReceipt,
  findAuthorizedMatch,
  findReplyTarget,
  getMessage,
  getCallConfig,
  getFirstContactAllowance,
  listMessages,
  markConversationRead,
  markMessagesRead,
  otherParticipantId,
  reportMessage,
  sendFirstContactMessage,
  sendMediaMessage,
  sendMessage,
  setMessagePinned,
  serveMessageMedia,
};
