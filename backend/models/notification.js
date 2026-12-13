// Stores durable in-app administrator notices and member notification history.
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
  title: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
  body: { type: String, required: true, trim: true, minlength: 1, maxlength: 1000 },
  type: { type: String, enum: ['announcement', 'safety', 'system'], default: 'announcement' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  readAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null, index: true },
}, { timestamps: true });

notificationSchema.index({ recipientUserId: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
