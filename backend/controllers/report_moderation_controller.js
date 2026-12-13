// Gives administrators a privacy-limited queue for member-submitted reports.
const mongoose = require('mongoose');
const AdminActivity = require('../models/admin_activity');
const Comment = require('../models/comment');
const Message = require('../models/message');
const Post = require('../models/post');
const Report = require('../models/report');
const User = require('../models/user');
const { resolvePostImagePath } = require('../services/local_image_storage');
const { resolveMessageMediaPath } = require('../services/message_media_storage');
const { publicMessage } = require('../services/message_service');
const { asyncHandler } = require('../utils/helpers');
const { emitToAdmin, emitToMembers } = require('../services/realtime_service');
const { getPostImageFileName, getPostImageFileNames } = require('../utils/post_images');

const REPORT_STATUSES = new Set(['all', 'pending', 'reviewed', 'dismissed', 'actioned']);
const REPORT_TARGETS = new Set(['all', 'post', 'comment', 'user', 'message']);
const CONVERSATION_PAGE_LIMIT = 50;

async function recordReportAccess(req, report, action, details = {}) {
  const administratorId = req.user._id || req.user.id;
  const accessedAt = new Date();
  await Promise.all([
    Report.updateOne(
      { _id: report._id },
      {
        $push: {
          accessHistory: {
            $each: [{ administratorId, action, accessedAt }],
            $slice: -100,
          },
        },
      },
    ),
    AdminActivity.create({
      administratorId,
      action: `report.${action.replace(/-/g, '.')}`,
      resourceType: 'report',
      resourceId: String(report._id),
      details,
      ipAddress: req.ip || '',
    }),
  ]);
}

function findByIds(Model, ids, fields) {
  if (!ids.length) return Promise.resolve([]);
  return Model.find({ _id: { $in: ids } }).select(fields).lean();
}

function indexById(records) {
  return new Map(records.map((record) => [String(record._id), record]));
}

const listReports = asyncHandler(async (req, res) => {
  const status = req.query.status || 'pending';
  if (!REPORT_STATUSES.has(status)) {
    return res.status(400).json({ error: 'Choose a valid report status.' });
  }
  const targetType = req.query.targetType || 'all';
  if (!REPORT_TARGETS.has(targetType)) {
    return res.status(400).json({ error: 'Choose a valid report type.' });
  }
  const filter = {
    ...(status === 'all' ? {} : { status }),
    ...(targetType === 'all' ? {} : { targetType }),
  };
  const parsedPage = Number.parseInt(req.query.page, 10);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const parsedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 25;
  const [reports, total] = await Promise.all([
    Report.find(filter)
      .select([
        'reporterUserId',
        'targetType',
        'targetId',
        'reason',
        'details',
        'status',
        'createdAt',
        'reviewedAt',
        'reviewedBy',
        'moderationActionId',
        'evidence.matchId',
        'evidence.senderId',
        'evidence.recipientId',
        'evidence.kind',
        'evidence.body',
        'evidence.mediaMimeType',
        'evidence.mediaByteLength',
        'evidence.mediaDurationSeconds',
        'evidence.createdAt',
        '+evidence.mediaFileName',
        '+evidence.safetySignals',
        '+accessHistory',
      ].join(' '))
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Report.countDocuments(filter),
  ]);

  const postIds = reports.filter((report) => report.targetType === 'post').map((report) => report.targetId);
  const commentIds = reports.filter((report) => report.targetType === 'comment').map((report) => report.targetId);
  const userTargetIds = reports.filter((report) => report.targetType === 'user').map((report) => report.targetId);
  const messageIds = reports.filter((report) => report.targetType === 'message').map((report) => report.targetId);
  const privateContentReports = reports.filter((report) => report.targetType === 'message');
  const userIds = [...new Set([
    ...reports.map((report) => String(report.reporterUserId)),
    ...userTargetIds.map(String),
  ])];
  const [posts, comments, messages, users] = await Promise.all([
    findByIds(Post, postIds, 'authorUserId content imageFileName imageFileNames deletedAt createdAt'),
    findByIds(Comment, commentIds, 'authorUserId postId content deletedAt createdAt'),
    findByIds(Message, messageIds, 'deletedAt'),
    findByIds(User, userIds, 'name isActive'),
  ]);
  await Promise.all(privateContentReports.map((report) => recordReportAccess(
    req,
    report,
    'view-evidence',
    { targetId: String(report.targetId), entryPoint: 'report-queue' },
  )));
  const postById = indexById(posts);
  const commentById = indexById(comments);
  const messageById = indexById(messages);
  const userById = indexById(users);

  const serializedReports = reports.map((report) => {
    const targetId = String(report.targetId);
    const targetRecord = report.targetType === 'post'
      ? postById.get(targetId)
      : report.targetType === 'comment'
        ? commentById.get(targetId)
        : userById.get(targetId);
    const targetImageFileNames = report.targetType === 'post' && targetRecord
      ? getPostImageFileNames(targetRecord)
      : [];
    const mediaBaseUrl = `/api/admin/reports/${encodeURIComponent(String(report._id))}/evidence/media`;
    const target = report.targetType === 'message'
      ? {
        id: targetId,
        type: 'message',
        matchId: report.evidence && String(report.evidence.matchId),
        senderId: report.evidence && String(report.evidence.senderId),
        recipientId: report.evidence && String(report.evidence.recipientId),
        kind: report.evidence && report.evidence.kind,
        content: report.evidence && report.evidence.body,
        mediaMimeType: report.evidence && report.evidence.mediaMimeType,
        mediaByteLength: report.evidence && report.evidence.mediaByteLength,
        mediaDurationSeconds: report.evidence && report.evidence.mediaDurationSeconds,
        deleted: Boolean(messageById.get(targetId) && messageById.get(targetId).deletedAt),
        mediaUrl: report.evidence && report.evidence.mediaFileName ? mediaBaseUrl : null,
        createdAt: report.evidence && report.evidence.createdAt,
        safetySignals: report.evidence && report.evidence.safetySignals || [],
      }
      : targetRecord && report.targetType === 'post'
      ? {
        id: targetId,
        type: 'post',
        content: targetRecord.content,
        hasImage: targetImageFileNames.length > 0,
        mediaUrl: targetImageFileNames.length ? mediaBaseUrl : null,
        mediaUrls: targetImageFileNames.map((_, imageIndex) => `${mediaBaseUrl}?imageIndex=${imageIndex}`),
        authorId: String(targetRecord.authorUserId),
        deleted: Boolean(targetRecord.deletedAt),
        createdAt: targetRecord.createdAt,
      }
      : targetRecord && report.targetType === 'comment'
        ? {
          id: targetId,
          type: 'comment',
          content: targetRecord.content,
          authorId: String(targetRecord.authorUserId),
          postId: String(targetRecord.postId),
          deleted: Boolean(targetRecord.deletedAt),
          createdAt: targetRecord.createdAt,
        }
        : targetRecord
          ? {
            id: targetId,
            type: 'user',
            name: targetRecord.name,
            active: Boolean(targetRecord.isActive),
          }
          : { id: targetId, type: report.targetType, unavailable: true };
    const reporter = userById.get(String(report.reporterUserId));

    return {
      id: String(report._id),
      reason: report.reason,
      details: report.details,
      status: report.status,
      createdAt: report.createdAt,
      reviewedAt: report.reviewedAt,
      moderationActionId: report.moderationActionId ? String(report.moderationActionId) : null,
      accessHistory: (report.accessHistory || []).map((entry) => ({
        administratorId: String(entry.administratorId),
        action: entry.action,
        accessedAt: entry.accessedAt,
      })),
      reporter: {
        id: String(report.reporterUserId),
        name: reporter ? reporter.name : 'Unavailable account',
      },
      target,
    };
  });

  res.set('Cache-Control', 'no-store, private');
  res.json({ reports: serializedReports, page, limit, total });
});

const getReportedConversation = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.reportId)) {
    return res.status(400).json({ error: 'The report identifier is invalid.' });
  }
  const report = await Report.findById(req.params.reportId)
    .select('targetType targetId evidence +evidence.mediaFileName +evidence.safetySignals');
  if (!report || report.targetType !== 'message') {
    return res.status(404).json({ error: 'A reported conversation is not available for this case.' });
  }
  const evidence = report.evidence;
  if (!evidence || !mongoose.isValidObjectId(evidence.matchId)) {
    return res.status(404).json({ error: 'The reported conversation context is not available.' });
  }
  const pageValue = Number.parseInt(req.query.page, 10);
  const page = Number.isInteger(pageValue) && pageValue > 0 ? pageValue : 1;
  const limitValue = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(limitValue) && limitValue > 0
    ? Math.min(limitValue, CONVERSATION_PAGE_LIMIT)
    : CONVERSATION_PAGE_LIMIT;
  const matchId = evidence.matchId;
  const [messages, total, participants] = await Promise.all([
    Message.find({ matchId })
      .select([
        'matchId', 'senderId', 'recipientId', 'kind', 'body',
        'media.mimeType', 'media.byteLength', 'media.durationSeconds',
        'deletedAt', 'createdAt', '+media.fileName', '+safetySignals',
      ].join(' '))
      .sort({ createdAt: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Message.countDocuments({ matchId }),
    User.find({ _id: { $in: [evidence.senderId, evidence.recipientId] } }).select('name').lean(),
  ]);
  if (page > 1 && (page - 1) * limit >= total) {
    return res.status(404).json({ error: 'That conversation page is not available.' });
  }
  const participantNames = new Map(participants.map((user) => [String(user._id), user.name]));
  const serializedMessages = messages.map((message) => ({
    id: String(message._id),
    senderName: participantNames.get(String(message.senderId)) || 'Unavailable member',
    kind: message.kind,
    body: message.deletedAt ? 'Message removed' : message.body,
    deleted: Boolean(message.deletedAt),
    createdAt: message.createdAt,
    safetySignals: message.safetySignals || [],
    media: message.media && message.media.fileName ? {
      mimeType: message.media.mimeType,
      byteLength: message.media.byteLength,
      durationSeconds: message.media.durationSeconds,
      url: `/api/admin/reports/${encodeURIComponent(String(report._id))}/conversation/${encodeURIComponent(String(message._id))}/media`,
    } : null,
    isReported: String(message._id) === String(report.targetId),
  }));
  const messageIds = serializedMessages.map((message) => message.id);
  await recordReportAccess(req, report, 'view-conversation', {
    matchId: String(matchId),
    reportedMessageId: String(report.targetId),
    page,
    limit,
    total,
    contextMessageIds: messageIds,
  });

  res.set('Cache-Control', 'no-store, private');
  res.json({
    reportId: String(report._id),
    matchId: String(matchId),
    messages: serializedMessages,
    page,
    limit,
    total,
  });
});

const serveReportedMessageMedia = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.reportId)) {
    return res.status(404).json({ error: 'Reported media is not available.' });
  }
  const report = await Report.findById(req.params.reportId)
    .select('targetType targetId evidence +evidence.mediaFileName');
  if (!report) return res.status(404).json({ error: 'Reported media is not available.' });
  let filePath;
  let contentType;
  if (report.targetType === 'message' && report.evidence && report.evidence.mediaFileName) {
    filePath = resolveMessageMediaPath(report.evidence.mediaFileName);
    contentType = report.evidence.mediaMimeType;
  } else if (report.targetType === 'post') {
    const post = await Post.findById(report.targetId).select('imageFileName imageFileNames');
    const imageFileName = getPostImageFileName(post, req.query.imageIndex);
    if (imageFileName) {
      filePath = resolvePostImagePath(imageFileName);
      contentType = imageFileName.endsWith('.png') ? 'image/png'
        : imageFileName.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    }
  }
  if (!filePath || !contentType) return res.status(404).json({ error: 'Reported media is not available.' });
  await recordReportAccess(req, report, 'view-media', {
    targetId: String(report.targetId),
    targetType: report.targetType,
  });
  res.set({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Type': contentType,
    'Content-Disposition': 'inline',
  });
  res.sendFile(filePath, { dotfiles: 'deny' }, (error) => {
    if (error) {
      if (!res.headersSent) return res.status(404).json({ error: 'Reported media is not available.' });
      console.error('Unable to stream reported message media:', error.message);
    }
  });
});

const serveConversationMessageMedia = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.reportId) || !mongoose.isValidObjectId(req.params.messageId)) {
    return res.status(404).json({ error: 'Conversation media is not available.' });
  }
  const report = await Report.findById(req.params.reportId)
    .select('targetType targetId evidence +evidence.mediaFileName');
  if (!report || report.targetType !== 'message') {
    return res.status(404).json({ error: 'Conversation media is not available.' });
  }
  let fileName;
  let contentType;
  if (String(report.targetId) === req.params.messageId && report.evidence.mediaFileName) {
    fileName = report.evidence.mediaFileName;
    contentType = report.evidence.mediaMimeType;
  } else if (report.evidence.matchId) {
    const message = await Message.findOne({
      _id: req.params.messageId,
      matchId: report.evidence.matchId,
    }).select('+media.fileName media.mimeType');
    if (message && message.media && message.media.fileName) {
      fileName = message.media.fileName;
      contentType = message.media.mimeType;
    }
  }
  if (!fileName || !contentType) {
    return res.status(404).json({ error: 'Conversation media is not available.' });
  }
  await recordReportAccess(req, report, 'view-media', {
    messageId: req.params.messageId,
    matchId: String(report.evidence.matchId),
  });
  res.set({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Type': contentType,
    'Content-Disposition': 'inline',
  });
  res.sendFile(resolveMessageMediaPath(fileName), { dotfiles: 'deny' }, (error) => {
    if (error) {
      if (!res.headersSent) return res.status(404).json({ error: 'Conversation media is not available.' });
      console.error('Unable to stream reported conversation media:', error.message);
    }
  });
});

const removeReportedContent = asyncHandler(async (req, res) => {
  const { reportId } = req.params;
  if (!mongoose.isValidObjectId(reportId)) {
    return res.status(400).json({ error: 'The report identifier is invalid.' });
  }
  const report = await Report.findById(reportId).select('targetType targetId status evidence');
  if (!report || report.status === 'dismissed') {
    return res.status(404).json({ error: 'That report is not available for content removal.' });
  }
  if (!['post', 'comment', 'message'].includes(report.targetType)) {
    return res.status(400).json({ error: 'This report does not identify a removable content item.' });
  }
  if (report.targetType === 'message' && !report.evidence?.matchId) {
    return res.status(409).json({ error: 'The reported message evidence is incomplete.' });
  }

  const session = await mongoose.startSession();
  const removedAt = new Date();
  try {
    await session.withTransaction(async () => {
      const update = report.targetType === 'post'
        ? await Post.updateOne(
          { _id: report.targetId, deletedAt: null },
          { $set: { deletedAt: removedAt } },
          { session },
        )
        : report.targetType === 'comment'
          ? await Comment.updateOne(
            { _id: report.targetId, deletedAt: null },
            { $set: { deletedAt: removedAt } },
            { session },
          )
          : await Message.updateOne(
            { _id: report.targetId, matchId: report.evidence.matchId, deletedAt: null },
            {
              $set: {
                deletedAt: removedAt,
                deletedBy: req.user._id || req.user.id,
                body: '',
                pinnedAt: null,
                pinnedBy: null,
              },
              $unset: { media: 1 },
            },
            { session },
          );
      if (update.matchedCount !== 1) {
        const conflict = new Error('The reported content is already unavailable. Refresh the report.');
        conflict.statusCode = 409;
        throw conflict;
      }
      if (report.targetType === 'message') {
        await Message.updateMany(
          { matchId: report.evidence.matchId, replyToMessageId: report.targetId },
          { $set: { replyToKind: 'deleted', replyToBody: '', replyToSenderId: null } },
          { session },
        );
      }
      const statusUpdate = await Report.updateOne(
        { _id: report._id, status: { $ne: 'dismissed' } },
        { $set: { status: 'actioned', reviewedAt: removedAt, reviewedBy: req.user._id || req.user.id } },
        { session },
      );
      if (statusUpdate.matchedCount !== 1) {
        const conflict = new Error('This report changed before the content could be removed. Refresh the queue.');
        conflict.statusCode = 409;
        throw conflict;
      }
      await new AdminActivity({
        administratorId: req.user._id || req.user.id,
        action: 'report.content.removed',
        resourceType: report.targetType,
        resourceId: String(report.targetId),
        details: { reportId: String(report._id) },
        ipAddress: req.ip || '',
      }).save({ session });
    });
  } catch (error) {
    if (error && error.statusCode === 409) return res.status(409).json({ error: error.message });
    throw error;
  } finally {
    await session.endSession();
  }

  if (report.targetType === 'message') {
    const io = req.app && req.app.get('io');
    if (io) {
      const deletedMessage = publicMessage({
        _id: report.targetId,
        matchId: report.evidence.matchId,
        senderId: report.evidence.senderId,
        recipientId: report.evidence.recipientId,
        kind: 'deleted',
        body: '',
        deletedAt: removedAt,
        createdAt: report.evidence.createdAt,
      });
      io.to(`user:${String(report.evidence.senderId)}`).emit('message-deleted', deletedMessage);
      io.to(`user:${String(report.evidence.recipientId)}`).emit('message-deleted', deletedMessage);
      const replyTargetDeleted = {
        matchId: String(report.evidence.matchId),
        messageId: String(report.targetId),
      };
      io.to(`user:${String(report.evidence.senderId)}`).emit('message-reply-target-deleted', replyTargetDeleted);
      io.to(`user:${String(report.evidence.recipientId)}`).emit('message-reply-target-deleted', replyTargetDeleted);
    }
  }

  emitToAdmin(req, 'admin:report-updated', { reportId: String(report._id), targetType: report.targetType });
  if (report.targetType === 'post' || report.targetType === 'comment') {
    emitToMembers(req, 'feed:updated', { type: 'moderation-removed' });
  }
  res.set('Cache-Control', 'no-store, private');
  res.json({ removed: true, reportId: String(report._id), targetType: report.targetType });
});

const updateReportStatus = asyncHandler(async (req, res) => {
  const { reportId } = req.params;
  const status = req.body && req.body.status;
  if (!mongoose.isValidObjectId(reportId)) {
    return res.status(400).json({ error: 'The report identifier is invalid.' });
  }
  if (!['reviewed', 'dismissed'].includes(status)) {
    return res.status(400).json({ error: 'Choose reviewed or dismissed for this report.' });
  }

  const reviewerId = req.user && (req.user.id || req.user._id);
  const report = await Report.findOneAndUpdate(
    { _id: reportId, status: 'pending' },
    { $set: { status, reviewedAt: new Date(), reviewedBy: reviewerId } },
    { returnDocument: 'after', runValidators: true },
  ).select('status reviewedAt reviewedBy');
  if (!report) {
    return res.status(409).json({ error: 'This report is no longer pending. Refresh the queue.' });
  }
  await AdminActivity.create({
    administratorId: reviewerId,
    action: `report.${status}`,
    resourceType: 'report',
    resourceId: String(report._id),
    details: { status },
    ipAddress: req.ip || '',
  });

  emitToAdmin(req, 'admin:report-updated', { reportId: String(report._id), status });
  res.set('Cache-Control', 'no-store, private');
  res.json({ report });
});

module.exports = {
  getReportedConversation,
  listReports,
  removeReportedContent,
  serveConversationMessageMedia,
  serveReportedMessageMedia,
  updateReportStatus,
};
