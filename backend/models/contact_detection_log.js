// Stores background detections of phone numbers and email addresses shared in private messages.
const mongoose = require('mongoose');

const detectedItemSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['phone', 'email'],
    required: true,
  },
  value: {
    type: String,
    required: true,
    trim: true,
    maxlength: 320,
  },
}, { _id: false });

const contactDetectionLogSchema = new mongoose.Schema({
  messageId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Message',
    required: true,
    index: true,
  },
  matchId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Match',
    required: true,
    index: true,
  },
  senderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  recipientId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  messageKind: {
    type: String,
    enum: ['text', 'image', 'audio', 'video', 'call'],
    default: 'text',
  },
  detections: {
    type: [detectedItemSchema],
    required: true,
    validate: (items) => Array.isArray(items) && items.length > 0,
  },
  detectedTypes: {
    type: [{ type: String, enum: ['phone', 'email'] }],
    default: [],
    index: true,
  },
  messageExcerpt: {
    type: String,
    trim: true,
    maxlength: 500,
    default: '',
  },
}, { timestamps: true });

contactDetectionLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('ContactDetectionLog', contactDetectionLogSchema);
