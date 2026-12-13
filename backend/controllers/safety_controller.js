// Limits safety investigations to a specific report and records each private-evidence access.
const mongoose = require('mongoose');
const AdminActivity = require('../models/admin_activity');
const Comment = require('../models/comment');
const Message = require('../models/message');
const ModerationAction = require('../models/moderation_action');
const Notification = require('../models/notification');
const Post = require('../models/post');
const Report = require('../models/report');
const User = require('../models/user');
const { asyncHandler } = require('../utils/helpers');

const MODERATION_ACTIONS = new Set([
  'warning',
  'restrict_messaging',
  'restrict_calls',
  'suspend',
  'ban',
]);
const TEMPORARY_ACTIONS = new Set(['restrict_messaging', 'restrict_calls', 'suspend']);

async function createSafetyNotification(session, recipientUserId, administratorId, title, body) {
  await new Notification({
    audience: 'selected',
    recipientUserId,
    title,
    body,
    type: 'safety',
    createdBy: administratorId,
  }).save({ session });
}

const getMyModerationActions = asyncHandler(async (req, res) => {
  const actions = await ModerationAction.find({ targetUserId: req.user._id })
    .select('actionType reason expiresAt status appeal createdAt')
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  res.set('Cache-Control', 'no-store, private');
  res.json({
    actions: actions.map((action) => ({
      id: String(action._id),
      actionType: action.actionType,
      reason: action.reason,
      expiresAt: action.expiresAt,
      status: effectiveStatus(action),
      appeal: action.appeal,
      createdAt: action.createdAt,
    })),
  });
});

const submitModerationAppeal = asyncHandler(async (req, res) => {
  const actionId = req.params.actionId;
  const message = typeof (req.body && req.body.message) === 'string'
    ? req.body.message.trim()
    : '';
  if (!mongoose.isValidObjectId(actionId)) {
    return res.status(400).json({ error: 'The moderation decision identifier is invalid.' });
  }
  if (message.length < 20 || message.length > 2000) {
    return res.status(400).json({ error: 'Appeals must be between 20 and 2000 characters.' });
  }
  const action = await ModerationAction.findOneAndUpdate(
    {
      _id: actionId,
      targetUserId: req.user._id,
      status: 'active',
      'appeal.status': 'not_submitted',
      $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
    },
    {
      $set: {
        'appeal.message': message,
        'appeal.submittedAt': new Date(),
        'appeal.status': 'pending',
      },
    },
    { new: true, runValidators: true },
  ).select('actionType expiresAt appeal createdAt');
  if (!action) return res.status(404).json({ error: 'This decision is not available for appeal.' });
  res.status(201).json({ action });
});

const getUserSafetyHistory = asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  const reportId = req.query.reportId;
  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(reportId)) {
    return res.status(400).json({ error: 'A valid account and report are required for an investigation.' });
  }
  const report = await Report.findById(reportId).select('targetType targetId evidence');
  if (!report || !(await reportContainsUser(report, userId))) {
    return res.status(404).json({ error: 'That account is not part of this report.' });
  }
  const [authoredPosts, authoredComments] = await Promise.all([
    Post.find({ authorUserId: userId }).select('_id').lean(),
    Comment.find({ authorUserId: userId }).select('_id').lean(),
  ]);
  const reportHistoryFilter = {
    $or: [
      { targetType: 'user', targetId: userId },
      { targetType: 'message', 'evidence.senderId': userId },
      { targetType: 'post', targetId: { $in: authoredPosts.map((post) => post._id) } },
      { targetType: 'comment', targetId: { $in: authoredComments.map((comment) => comment._id) } },
    ],
  };
  await recordReportAccess(req, report, 'view-investigation', {
    userId: String(userId),
    reportId: String(report._id),
  });
  const [user, actions, userReportCount, messageReportCount, postReportCount, commentReportCount, flaggedMessageCount, reportHistory] = await Promise.all([
    User.findById(userId).select('name isActive createdAt lastSeenAt messagingRestrictedUntil callingRestrictedUntil suspendedUntil').lean(),
    ModerationAction.find({ targetUserId: userId })
      .select('actionType reason expiresAt status appeal createdAt administratorId')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    Report.countDocuments({ targetType: 'user', targetId: userId }),
    Report.countDocuments({ targetType: 'message', 'evidence.senderId': userId }),
    Report.countDocuments({ targetType: 'post', targetId: { $in: authoredPosts.map((post) => post._id) } }),
    Report.countDocuments({ targetType: 'comment', targetId: { $in: authoredComments.map((comment) => comment._id) } }),
    Message.countDocuments({ senderId: userId, safetySignals: { $ne: [] } }),
    Report.find(reportHistoryFilter)
      .select('targetType targetId reason details status createdAt reviewedAt')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
  ]);
  if (!user) return res.status(404).json({ error: 'That account is not available.' });
  res.set('Cache-Control', 'no-store, private');
  res.json({
    user: {
      id: String(user._id),
      name: user.name,
      active: Boolean(user.isActive),
      createdAt: user.createdAt,
      lastSeenAt: user.lastSeenAt || null,
      messagingRestrictedUntil: user.messagingRestrictedUntil || null,
      callingRestrictedUntil: user.callingRestrictedUntil || null,
      suspendedUntil: user.suspendedUntil || null,
    },
    counts: {
      userReports: userReportCount,
      messageReports: messageReportCount,
      postReports: postReportCount,
      commentReports: commentReportCount,
      flaggedMessages: flaggedMessageCount,
    },
    reports: reportHistory.map((entry) => ({
      id: String(entry._id),
      targetType: entry.targetType,
      reason: entry.reason,
      details: entry.details,
      status: entry.status,
      createdAt: entry.createdAt,
      reviewedAt: entry.reviewedAt,
    })),
    actions: actions.map((action) => ({
      id: String(action._id),
      actionType: action.actionType,
      reason: action.reason,
      status: effectiveStatus(action),
      expiresAt: action.expiresAt,
      appeal: action.appeal,
      administratorId: String(action.administratorId),
      createdAt: action.createdAt,
    })),
  });
});

const takeModerationAction = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const body = req.body || {};
  const { actionType, reason, reportId } = body;
  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(reportId)) {
    return res.status(400).json({ error: 'A valid account and report are required.' });
  }
  if (!MODERATION_ACTIONS.has(actionType)) {
    return res.status(400).json({ error: 'Choose a supported moderation action.' });
  }
  const normalizedReason = typeof reason === 'string' ? reason.trim() : '';
  if (normalizedReason.length < 10 || normalizedReason.length > 1000) {
    return res.status(400).json({ error: 'The decision reason must be between 10 and 1000 characters.' });
  }
  if (actionType === 'ban' && body.confirmPermanent !== true) {
    return res.status(400).json({ error: 'Confirm the permanent account ban explicitly.' });
  }
  let expiresAt = null;
  if (TEMPORARY_ACTIONS.has(actionType)) {
    const durationHours = Number(body.durationHours);
    if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 720) {
      return res.status(400).json({ error: 'Choose a restriction duration between 1 hour and 30 days.' });
    }
    expiresAt = new Date(Date.now() + durationHours * 60 * 60 * 1000);
  }

  const report = await Report.findById(reportId).select('targetType targetId evidence status moderationActionId');
  if (!report || report.status === 'dismissed' || !(await reportContainsUser(report, userId))) {
    return res.status(404).json({ error: 'That account is not an actionable subject of this report.' });
  }
  const targetExists = await User.exists({ _id: userId, role: { $ne: 'admin' } });
  if (!targetExists) return res.status(404).json({ error: 'That account is not available for moderation.' });
  const session = await mongoose.startSession();
  let action;
  try {
    await session.withTransaction(async () => {
      const restrictionField = actionType === 'restrict_messaging' ? 'messagingRestrictedUntil'
        : actionType === 'restrict_calls' ? 'callingRestrictedUntil'
          : actionType === 'suspend' ? 'suspendedUntil' : null;
      if (restrictionField) {
        const target = await User.findById(userId).select(restrictionField).session(session);
        if (!target) {
          const conflict = new Error('The account changed before this action could be applied.');
          conflict.statusCode = 409;
          throw conflict;
        }
        const currentExpiry = target[restrictionField] && new Date(target[restrictionField]);
        if (currentExpiry && currentExpiry > expiresAt) expiresAt = currentExpiry;
      }

      action = new ModerationAction({
        targetUserId: userId,
        administratorId: req.user._id || req.user.id,
        reportId,
        actionType,
        reason: normalizedReason,
        expiresAt,
      });
      await action.save({ session });

      const updatedUser = actionType === 'warning'
        ? await User.findOne({ _id: userId, isActive: true }).select('_id').session(session)
        : await User.findOneAndUpdate(
          { _id: userId, ...(actionType === 'ban' ? { isActive: true } : {}) },
          moderationUserUpdate(action),
          { new: true, runValidators: true, session },
        ).select('_id');
      if (!updatedUser) {
        const conflict = new Error('The account changed before this action could be applied.');
        conflict.statusCode = 409;
        throw conflict;
      }

      const reportUpdate = await Report.updateOne(
        {
          _id: report._id,
          $or: [
            { status: { $in: ['pending', 'reviewed'] } },
            { status: 'actioned', moderationActionId: null },
          ],
        },
        {
          $set: {
            status: 'actioned',
            reviewedAt: new Date(),
            reviewedBy: req.user._id || req.user.id,
            moderationActionId: action._id,
          },
        },
        { session },
      );
      if (reportUpdate.matchedCount !== 1) {
        const conflict = new Error('This report has already been actioned. Refresh the queue.');
        conflict.statusCode = 409;
        throw conflict;
      }
      const administratorId = req.user._id || req.user.id;
      await new AdminActivity({
        administratorId,
        action: 'moderation.action.applied',
        resourceType: 'moderation-action',
        resourceId: String(action._id),
        details: { actionType, reportId: String(reportId), targetUserId: String(userId), reason: normalizedReason, expiresAt },
        ipAddress: req.ip || '',
      }).save({ session });
      await createSafetyNotification(
        session,
        userId,
        administratorId,
        actionType === 'warning' ? 'Community guidelines warning' : 'Account safety decision',
        'The safety team recorded a decision for your account. Visit Safety Decisions to review the reason and any appeal options.',
      );
    });
  } catch (error) {
    if (error && error.statusCode === 409) return res.status(409).json({ error: error.message });
    throw error;
  } finally {
    await session.endSession();
  }
  const io = req.app && req.app.get('io');
  let realtimeCleanup = true;
  if (io && ['restrict_calls', 'suspend', 'ban'].includes(actionType)) {
    try {
      if (typeof io.endCallsForUser === 'function') await io.endCallsForUser(userId);
      if (['suspend', 'ban'].includes(actionType) && typeof io.disconnectUser === 'function') {
        io.disconnectUser(userId);
      }
    } catch (error) {
      realtimeCleanup = false;
      console.error('Unable to close realtime access after moderation:', error.message);
    }
  }
  res.status(201).json({
    action: {
      id: String(action._id),
      actionType,
      reason: normalizedReason,
      expiresAt,
      status: 'active',
    },
    realtimeCleanup,
  });
});

const reviewModerationAppeal = asyncHandler(async (req, res) => {
  const { actionId } = req.params;
  const { decision, response } = req.body || {};
  if (!mongoose.isValidObjectId(actionId)) {
    return res.status(400).json({ error: 'The moderation decision identifier is invalid.' });
  }
  if (!['accepted', 'declined'].includes(decision)) {
    return res.status(400).json({ error: 'Choose whether to accept or decline the appeal.' });
  }
  const responseText = typeof response === 'string' ? response.trim() : '';
  if (responseText.length < 10 || responseText.length > 1000) {
    return res.status(400).json({ error: 'The appeal response must be between 10 and 1000 characters.' });
  }
  const session = await mongoose.startSession();
  let action;
  try {
    await session.withTransaction(async () => {
      action = await ModerationAction.findOneAndUpdate(
        { _id: actionId, status: 'active', 'appeal.status': 'pending' },
        {
          $set: {
            'appeal.status': decision,
            'appeal.response': responseText,
            'appeal.reviewedAt': new Date(),
            'appeal.reviewedBy': req.user._id || req.user.id,
            ...(decision === 'accepted' ? { status: 'revoked' } : {}),
          },
        },
        { new: true, runValidators: true, session },
      );
      if (!action) return;
      if (decision === 'accepted') await revokeModerationAction(action, session);
      await new AdminActivity({
        administratorId: req.user._id || req.user.id,
        action: `moderation.appeal.${decision}`,
        resourceType: 'moderation-action',
        resourceId: String(action._id),
        details: { targetUserId: String(action.targetUserId), response: responseText },
        ipAddress: req.ip || '',
      }).save({ session });
      await createSafetyNotification(
        session,
        action.targetUserId,
        req.user._id || req.user.id,
        'Appeal decision',
        decision === 'accepted'
          ? 'Your appeal was accepted and the related restriction was removed.'
          : 'Your appeal was reviewed. Visit Safety Decisions to read the safety team’s response.',
      );
    });
  } finally {
    await session.endSession();
  }
  if (!action) return res.status(404).json({ error: 'No pending appeal was found for this decision.' });
  res.json({ action: { id: String(action._id), status: action.status, appeal: action.appeal } });
});

const reinstateModerationAction = asyncHandler(async (req, res) => {
  const { actionId } = req.params;
  const reason = typeof (req.body && req.body.reason) === 'string' ? req.body.reason.trim() : '';
  if (!mongoose.isValidObjectId(actionId)) {
    return res.status(400).json({ error: 'The moderation decision identifier is invalid.' });
  }
  if (reason.length < 10 || reason.length > 1000) {
    return res.status(400).json({ error: 'Enter a reinstatement reason between 10 and 1000 characters.' });
  }

  const session = await mongoose.startSession();
  let action;
  try {
    await session.withTransaction(async () => {
      action = await ModerationAction.findOneAndUpdate(
        {
          _id: actionId,
          status: 'active',
          actionType: { $in: ['restrict_messaging', 'restrict_calls', 'suspend', 'ban'] },
          'appeal.status': { $ne: 'pending' },
        },
        { $set: { status: 'revoked' } },
        { new: true, runValidators: true, session },
      );
      if (!action) return;
      await revokeModerationAction(action, session);
      const administratorId = req.user._id || req.user.id;
      await new AdminActivity({
        administratorId,
        action: 'moderation.account.reinstated',
        resourceType: 'moderation-action',
        resourceId: String(action._id),
        details: {
          targetUserId: String(action.targetUserId),
          reportId: String(action.reportId),
          actionType: action.actionType,
          reason,
        },
        ipAddress: req.ip || '',
      }).save({ session });
      await createSafetyNotification(
        session,
        action.targetUserId,
        administratorId,
        'Account access restored',
        'The safety team restored access to your account. Visit Safety Decisions to review the update.',
      );
    });
  } catch (error) {
    if (error && error.statusCode === 409) return res.status(409).json({ error: error.message });
    throw error;
  } finally {
    await session.endSession();
  }
  if (!action) return res.status(409).json({ error: 'This active restriction could not be reinstated.' });
  res.set('Cache-Control', 'no-store, private');
  res.json({ action: { id: String(action._id), status: action.status, actionType: action.actionType } });
});

function moderationUserUpdate(action) {
  const update = { $set: {} };
  if (action.actionType === 'restrict_messaging') update.$set.messagingRestrictedUntil = action.expiresAt;
  if (action.actionType === 'restrict_calls') update.$set.callingRestrictedUntil = action.expiresAt;
  if (action.actionType === 'suspend') update.$set.suspendedUntil = action.expiresAt;
  if (action.actionType === 'ban') {
    update.$set.isActive = false;
    update.$set.moderationDisabledByActionId = action._id;
  }
  return update;
}

async function revokeModerationAction(action, session) {
  const restrictionField = action.actionType === 'restrict_messaging' ? 'messagingRestrictedUntil'
    : action.actionType === 'restrict_calls' ? 'callingRestrictedUntil'
      : action.actionType === 'suspend' ? 'suspendedUntil' : null;
  const update = { $unset: {} };
  const match = { _id: action.targetUserId };
  if (restrictionField) {
    const remaining = await ModerationAction.findOne({
      targetUserId: action.targetUserId,
      actionType: action.actionType,
      status: 'active',
      expiresAt: { $gt: new Date() },
    }).sort({ expiresAt: -1 }).select('expiresAt').session(session);
    if (remaining) update.$set = { [restrictionField]: remaining.expiresAt };
    else update.$unset[restrictionField] = 1;
  }
  if (action.actionType === 'ban') {
    update.$set = { isActive: true };
    update.$unset.moderationDisabledByActionId = 1;
    match.moderationDisabledByActionId = action._id;
  }
  if (!Object.keys(update.$unset).length && !Object.keys(update.$set || {}).length) return;
  const result = await User.updateOne(match, update, { session });
  if (result.matchedCount !== 1) {
    const conflict = new Error('The account no longer matches this moderation decision.');
    conflict.statusCode = 409;
    throw conflict;
  }
}

async function reportContainsUser(report, userId) {
  if (report.targetType === 'user') return String(report.targetId) === String(userId);
  if (report.targetType === 'message') return String(report.evidence && report.evidence.senderId) === String(userId);
  if (report.targetType === 'post') {
    const post = await Post.findById(report.targetId).select('authorUserId');
    return Boolean(post && String(post.authorUserId) === String(userId));
  }
  if (report.targetType === 'comment') {
    const comment = await Comment.findById(report.targetId).select('authorUserId');
    return Boolean(comment && String(comment.authorUserId) === String(userId));
  }
  return false;
}

function effectiveStatus(action) {
  if (action.status !== 'active') return action.status;
  if (action.expiresAt && new Date(action.expiresAt).getTime() <= Date.now()) return 'expired';
  return 'active';
}

module.exports = {
  getMyModerationActions,
  getUserSafetyHistory,
  reinstateModerationAction,
  reviewModerationAppeal,
  submitModerationAppeal,
  takeModerationAction,
};
