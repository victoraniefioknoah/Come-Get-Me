// Keeps the latest view per viewer/profile pair for privacy-aware interest lists.
const mongoose = require('mongoose');

const profileViewSchema = new mongoose.Schema({
  viewerUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  viewedUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  lastViewedAt: { type: Date, default: Date.now, required: true },
  seenAt: { type: Date, default: null },
}, { timestamps: true });

profileViewSchema.index({ viewerUserId: 1, viewedUserId: 1 }, { unique: true });
profileViewSchema.index({ viewedUserId: 1, lastViewedAt: -1 });
profileViewSchema.index({ viewedUserId: 1, seenAt: 1 });
profileViewSchema.index({ viewerUserId: 1, lastViewedAt: -1 });

module.exports = mongoose.model('ProfileView', profileViewSchema);
