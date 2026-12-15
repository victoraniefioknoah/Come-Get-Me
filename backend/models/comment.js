// Stores post comments and threaded replies, including soft-deletion timestamps.
const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema({
  postId: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', required: true, index: true },
  authorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  parentCommentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Comment', default: null },
  replyToCommentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Comment', default: null },
  content: { type: String, required: true, trim: true, minlength: 1, maxlength: 500 },
  deletedAt: { type: Date, default: null },
}, { timestamps: true });

commentSchema.index({ postId: 1, parentCommentId: 1, createdAt: -1, _id: -1 });

module.exports = mongoose.model('Comment', commentSchema);
