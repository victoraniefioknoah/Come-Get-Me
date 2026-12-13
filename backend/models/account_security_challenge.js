// Stores short-lived, single-use email codes for login and security settings.
const mongoose = require('mongoose');

const challengeSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  purpose: { type: String, enum: ['enable_2fa', 'disable_2fa', 'login', 'admin_login'], required: true },
  codeHash: { type: String, required: true, select: false },
  attemptsRemaining: { type: Number, min: 0, max: 5, default: 5 },
  expiresAt: { type: Date, required: true },
  usedAt: { type: Date, default: null },
});

challengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AccountSecurityChallenge', challengeSchema);
