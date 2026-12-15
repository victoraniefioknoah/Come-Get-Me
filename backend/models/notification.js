// Stores durable in-app administrator notices and grouped/individual feed activity notifications.
const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  audience: {
    type: String,
    enum: ['all', 'active', 'selected'],
    required: true,
    index: true,
  },
  recipientUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true,
  },
  actorUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  actorIds: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    default: [],
  },
  title: { type: String, required: true, trim: true, minlength: 1, maxlength: 160 },
  body: { type: String, required: true, trim: true, minlength: 1, maxlength: 1000 },
  type: {
    type: String,
    enum: [
      'announcement',
      'safety',
      'system',
      'post_reaction',
      'comment',
      'comment_like',
      'reply',
      'reply_to_reply',
      'mention',
      'match',
    ],
    default: 'announcement',
  },
  postId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Post',
    default: null,
    index: true,
  },
  matchId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Match',
    default: null,
    index: true,
  },
  commentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Comment',
    default: null,
  },
  parentCommentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Comment',
    default: null,
  },
  reactionKey: {
    type: String,
    trim: true,
    maxlength: 24,
    default: '',
  },
  groupKey: {
    type: String,
    trim: true,
    maxlength: 120,
    default: '',
  },
  groupCount: {
    type: Number,
    min: 1,
    default: 1,
  },
  deliveryStatus: {
    inApp: { type: Boolean, default: true },
    push: { type: Boolean, default: false },
    email: { type: Boolean, default: false },
    digestQueued: { type: Boolean, default: false },
  },
  digestSentAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  readAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null, index: true },
}, { timestamps: true });

notificationSchema.index({ recipientUserId: 1, createdAt: -1 });
notificationSchema.index({ recipientUserId: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ recipientUserId: 1, groupKey: 1, readAt: 1 });
notificationSchema.index({ recipientUserId: 1, type: 1, createdAt: -1 });
notificationSchema.index(
  { recipientUserId: 1, matchId: 1 },
  { unique: true, partialFilterExpression: { type: 'match', matchId: { $type: 'objectId' } } },
);

module.exports = mongoose.model('Notification', notificationSchema);
