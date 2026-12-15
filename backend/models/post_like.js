// Records one unique member reaction per post for feed counts and state.
const mongoose = require('mongoose');

const postLikeSchema = new mongoose.Schema({
  postId: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reaction: {
    type: String,
    enum: ['love', 'like', 'haha', 'wow', 'sad', 'angry'],
    default: 'like',
  },
}, { timestamps: true });

postLikeSchema.index({ postId: 1, userId: 1 }, { unique: true });
postLikeSchema.index({ userId: 1, postId: 1 });

module.exports = mongoose.model('PostLike', postLikeSchema);
