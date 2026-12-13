// Stores member reports and their moderation status for admin review.
const mongoose = require('mongoose');

const reportEvidenceSchema = new mongoose.Schema({
  matchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Match' },
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  kind: { type: String, enum: ['text', 'image', 'audio', 'video', 'call'] },
  body: { type: String, maxlength: 10000, default: '' },
  mediaFileName: { type: String, maxlength: 80, select: false },
  mediaMimeType: { type: String, maxlength: 40 },
  mediaByteLength: { type: Number, min: 1, max: 12 * 1024 * 1024 },
  mediaDurationSeconds: { type: Number, min: 0, max: 300, default: null },
  createdAt: Date,
  safetySignals: {
    type: [{ type: String, enum: ['repeated_text', 'suspicious_link', 'financial_solicitation'] }],
    default: [],
    select: false,
  },
}, { _id: false });

const accessHistorySchema = new mongoose.Schema({
  administratorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  action: {
    type: String,
    enum: ['view-evidence', 'view-media', 'view-investigation', 'view-conversation'],
    required: true,
  },
  accessedAt: { type: Date, required: true },
}, { _id: false });

const reportSchema = new mongoose.Schema({
  reporterUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  targetType: { type: String, enum: ['post', 'comment', 'user', 'message'], required: true },
  targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
  reason: {
    type: String,
    enum: [
      'sexual_content',
      'sexual_harassment',
      'bullying',
      'threats',
      'scam_impersonation',
      'spam',
      'other',
      'harassment',
      'inappropriate',
      'scam',
    ],
    required: true,
  },
  details: { type: String, trim: true, default: '', maxlength: 500 },
  evidence: { type: reportEvidenceSchema, default: undefined },
  status: {
    type: String,
    enum: ['pending', 'reviewed', 'dismissed', 'actioned'],
    default: 'pending',
  },
  reviewedAt: { type: Date, default: null },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  moderationActionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ModerationAction', default: null },
  accessHistory: {
    type: [accessHistorySchema],
    default: [],
    select: false,
  },
}, { timestamps: true });

reportSchema.index({ reporterUserId: 1, targetType: 1, targetId: 1 }, { unique: true });
reportSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('Report', reportSchema);
