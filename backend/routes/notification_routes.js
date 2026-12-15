// Serves durable in-app activity notifications, filter views, push subscriptions, and notification preferences.
const express = require('express');
const mongoose = require('mongoose');
const Notification = require('../models/notification');
const Profile = require('../models/profile');
const PushSubscription = require('../models/push_subscription');
const User = require('../models/user');
const { requireAuth, requireCompleteProfileApi } = require('../middleware/auth_middleware');
const { asyncHandler, isIdentityAndPhotoVerified } = require('../utils/helpers');
const { profilePhotoFields } = require('../utils/profile_photo_urls');
const {
  buildDeepLink,
  countUnreadNotifications,
  normalizeNotificationPreferences,
} = require('../services/activity_notification_service');
const { getBadgeCounts } = require('../services/badge_counts_service');

const router = express.Router();

router.use(requireAuth, requireCompleteProfileApi);

const COMMENT_FILTER_TYPES = ['comment', 'reply', 'reply_to_reply', 'comment_like'];
const MENTION_FILTER_TYPES = ['mention'];

router.get('/', asyncHandler(async (req, res) => {
  const filterParam = typeof req.query.filter === 'string' ? req.query.filter.trim().toLowerCase() : 'all';
  if (!['all', 'comments', 'mentions'].includes(filterParam)) {
    return res.status(400).json({ error: 'Choose a valid notification filter.' });
  }

  const baseQuery = {
    recipientUserId: req.user._id,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
  };
  if (filterParam === 'comments') {
    baseQuery.type = { $in: COMMENT_FILTER_TYPES };
  } else if (filterParam === 'mentions') {
    baseQuery.type = { $in: MENTION_FILTER_TYPES };
  }

  const [notifications, unreadCount] = await Promise.all([
    Notification.find(baseQuery).sort({ createdAt: -1 }).limit(100).lean(),
    countUnreadNotifications(req.user._id),
  ]);

  const actorIds = [...new Set(
    notifications.map((item) => item.actorUserId).filter(Boolean).map((id) => String(id)),
  )];
  const [actors, actorProfiles] = actorIds.length
    ? await Promise.all([
      User.find({ _id: { $in: actorIds } }).select('name').lean(),
      Profile.find({ userId: { $in: actorIds } })
        .select('userId photoUrl photoFileNames identityVerificationStatus faceVerifiedAt')
        .lean(),
    ])
    : [[], []];

  const actorById = new Map(actors.map((u) => [String(u._id), u]));
  const profileByUserId = new Map(actorProfiles.map((p) => [String(p.userId), p]));

  res.set('Cache-Control', 'no-store, private');
  res.json({
    unreadCount,
    notifications: notifications.map((item) => {
      const actorId = item.actorUserId ? String(item.actorUserId) : '';
      const actorUser = actorId ? actorById.get(actorId) : null;
      const actorProfile = actorId ? profileByUserId.get(actorId) : null;
      return {
        id: String(item._id),
        title: item.title,
        body: item.body,
        type: item.type,
        postId: item.postId ? String(item.postId) : null,
        matchId: item.matchId ? String(item.matchId) : null,
        commentId: item.commentId ? String(item.commentId) : null,
        parentCommentId: item.parentCommentId ? String(item.parentCommentId) : null,
        groupCount: item.groupCount || 1,
        deepLink: item.matchId
          ? buildDeepLink({ matchId: item.matchId })
          : item.postId ? buildDeepLink({
            postId: item.postId,
            commentId: item.commentId,
            parentCommentId: item.parentCommentId,
          }) : null,
        actor: actorUser ? {
          id: actorId,
          name: actorUser.name,
          ...profilePhotoFields(actorId, actorProfile),
          identityVerified: isIdentityAndPhotoVerified(actorProfile),
        } : null,
        readAt: item.readAt,
        createdAt: item.createdAt,
      };
    }),
  });
}));

router.get('/badges', asyncHandler(async (req, res) => {
  const counts = await getBadgeCounts(req.user._id);
  res.set('Cache-Control', 'no-store, private');
  res.json(counts);
}));

router.post('/read-all', asyncHandler(async (req, res) => {
  const now = new Date();
  const result = await Notification.updateMany(
    { recipientUserId: req.user._id, readAt: null },
    { $set: { readAt: now } },
  );
  res.json({ updated: result.modifiedCount || 0, unreadCount: 0, readAt: now });
}));

router.patch('/:notificationId/read', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.notificationId)) {
    return res.status(404).json({ error: 'The notification was not found.' });
  }
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.notificationId, recipientUserId: req.user._id },
    { $set: { readAt: new Date() } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!notification) return res.status(404).json({ error: 'The notification was not found.' });
  const unreadCount = await countUnreadNotifications(req.user._id);
  res.json({
    notification: { id: String(notification._id), readAt: notification.readAt },
    unreadCount,
  });
}));

router.get('/preferences', asyncHandler(async (req, res) => {
  const profile = await Profile.findOne({ userId: req.user._id })
    .select('notificationPreferences')
    .lean();
  res.set('Cache-Control', 'no-store, private');
  res.json({ preferences: normalizeNotificationPreferences(profile) });
}));

router.put('/preferences', asyncHandler(async (req, res) => {
  const body = req.body || {};
  const pushInput = body.push && typeof body.push === 'object' ? body.push : {};
  const emailInput = body.email && typeof body.email === 'object' ? body.email : {};

  const pushFields = ['postReactions', 'comments', 'commentLikes', 'replies', 'mentions'];
  const emailFields = ['postReactionsDigest', 'comments', 'commentLikesDigest', 'replies', 'mentions'];

  const setDoc = {};
  for (const field of pushFields) {
    if (Object.prototype.hasOwnProperty.call(pushInput, field)) {
      if (typeof pushInput[field] !== 'boolean') {
        return res.status(400).json({ error: 'Notification preferences must be on or off.' });
      }
      setDoc[`notificationPreferences.push.${field}`] = pushInput[field];
    }
  }
  for (const field of emailFields) {
    if (Object.prototype.hasOwnProperty.call(emailInput, field)) {
      if (typeof emailInput[field] !== 'boolean') {
        return res.status(400).json({ error: 'Notification preferences must be on or off.' });
      }
      setDoc[`notificationPreferences.email.${field}`] = emailInput[field];
    }
  }

  if (!Object.keys(setDoc).length) {
    return res.status(400).json({ error: 'Choose at least one notification preference to update.' });
  }

  const profile = await Profile.findOneAndUpdate(
    { userId: req.user._id },
    { $set: setDoc },
    { returnDocument: 'after', runValidators: true },
  ).select('notificationPreferences').lean();

  res.json({ preferences: normalizeNotificationPreferences(profile) });
}));

router.post('/push-subscription', asyncHandler(async (req, res) => {
  const subscription = req.body && req.body.subscription;
  const endpoint = subscription && typeof subscription.endpoint === 'string' ? subscription.endpoint.trim() : '';
  if (!endpoint || !/^https?:\/\//i.test(endpoint)) {
    return res.status(400).json({ error: 'A valid browser push subscription endpoint is required.' });
  }
  const keys = subscription.keys && typeof subscription.keys === 'object' ? subscription.keys : {};
  await PushSubscription.findOneAndUpdate(
    { userId: req.user._id, endpoint },
    {
      $set: {
        keys: {
          p256dh: typeof keys.p256dh === 'string' ? keys.p256dh.slice(0, 512) : '',
          auth: typeof keys.auth === 'string' ? keys.auth.slice(0, 256) : '',
        },
        userAgent: String(req.get('user-agent') || '').slice(0, 300),
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  res.status(201).json({ subscribed: true });
}));

router.delete('/push-subscription', asyncHandler(async (req, res) => {
  const endpoint = req.body && typeof req.body.endpoint === 'string' ? req.body.endpoint.trim() : '';
  if (endpoint) {
    await PushSubscription.deleteOne({ userId: req.user._id, endpoint });
  } else {
    await PushSubscription.deleteMany({ userId: req.user._id });
  }
  res.json({ subscribed: false });
}));

module.exports = router;
