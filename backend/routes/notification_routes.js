// Returns durable in-app notices only to their authenticated recipient.
const express = require('express');
const mongoose = require('mongoose');
const Notification = require('../models/notification');
const { requireAuth, requireCompleteProfileApi } = require('../middleware/auth_middleware');
const { asyncHandler } = require('../utils/helpers');

const router = express.Router();

router.use(requireAuth, requireCompleteProfileApi);

router.get('/', asyncHandler(async (req, res) => {
  const notifications = await Notification.find({
    recipientUserId: req.user._id,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
  }).sort({ createdAt: -1 }).limit(100).lean();
  res.set('Cache-Control', 'no-store, private');
  res.json({
    notifications: notifications.map((item) => ({
      id: String(item._id),
      title: item.title,
      body: item.body,
      type: item.type,
      readAt: item.readAt,
      createdAt: item.createdAt,
    })),
  });
}));

router.patch('/:notificationId/read', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.notificationId)) {
    return res.status(404).json({ error: 'The notification was not found.' });
  }
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.notificationId, recipientUserId: req.user._id },
    { $set: { readAt: new Date() } },
    { new: true, runValidators: true },
  );
  if (!notification) return res.status(404).json({ error: 'The notification was not found.' });
  res.json({ notification: { id: String(notification._id), readAt: notification.readAt } });
}));

module.exports = router;
