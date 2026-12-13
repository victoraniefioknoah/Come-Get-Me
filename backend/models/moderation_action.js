// Records human safety decisions, expiration, and member appeals.
const mongoose = require('mongoose');

const appealSchema = new mongoose.Schema({
  message: { type: String, trim: true, maxlength: 2000, default: '' },
  submittedAt: { type: Date, default: null },
  status: { type: String, enum: ['not_submitted', 'pending', 'accepted', 'declined'], default: 'not_submitted' },
  reviewedAt: { type: Date, default: null },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  response: { type: String, trim: true, maxlength: 1000, default: '' },
}, { _id: false });

const moderationActionSchema = new mongoose.Schema({
  targetUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  administratorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Report', required: true, index: true },
  actionType: {
    type: String,
    enum: ['warning', 'restrict_messaging', 'restrict_calls', 'suspend', 'ban'],
    required: true,
  },
  reason: { type: String, trim: true, minlength: 10, maxlength: 1000, required: true },
  expiresAt: { type: Date, default: null },
  status: { type: String, enum: ['active', 'revoked', 'failed'], default: 'active' },
  appeal: { type: appealSchema, default: () => ({}) },
}, { timestamps: true });

moderationActionSchema.index({ targetUserId: 1, createdAt: -1 });
moderationActionSchema.index({ reportId: 1, createdAt: -1 });

module.exports = mongoose.model('ModerationAction', moderationActionSchema);
