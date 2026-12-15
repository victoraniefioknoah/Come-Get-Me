// Stores a member's latest like, pass, or super-like response to another member.
const mongoose = require('mongoose');

const likeSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  targetUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, enum: ['like', 'pass', 'super_like'], required: true },
  seenAt: { type: Date, default: null },
}, { timestamps: true });

likeSchema.index({ userId: 1, targetUserId: 1 }, { unique: true });
likeSchema.index({ targetUserId: 1, action: 1, createdAt: -1 });
likeSchema.index({ targetUserId: 1, action: 1, seenAt: 1 });

module.exports = mongoose.model('Like', likeSchema);
