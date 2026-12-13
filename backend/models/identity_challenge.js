// Stores expiring, single-use verification challenges bound to one authenticated member.
const mongoose = require('mongoose');

const identityChallengeSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  nonceHash: { type: Buffer, required: true, select: false },
  expiresAt: { type: Date, required: true },
  consumedAt: { type: Date, default: null },
}, { timestamps: true });

identityChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('IdentityChallenge', identityChallengeSchema);
