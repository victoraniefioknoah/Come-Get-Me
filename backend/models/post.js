// Stores member-authored feed entries and the filename of any private image.
const mongoose = require('mongoose');
const { MAX_POST_IMAGES } = require('../utils/post_images');

const postSchema = new mongoose.Schema({
  authorUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  content: {
    type: String,
    trim: true,
    default: '',
    maxlength: 1000,
  },
  audience: {
    type: String,
    enum: ['all', 'matches', 'private'],
    default: 'all',
    index: true,
  },
  imageFileName: {
    type: String,
    default: '',
    maxlength: 80,
  },
  imageFileNames: {
    type: [{
      type: String,
      maxlength: 80,
    }],
    default: [],
    validate: {
      validator: (fileNames) => fileNames.length <= MAX_POST_IMAGES,
      message: 'A post can include up to five photos.',
    },
  },
  deletedAt: {
    type: Date,
    default: null,
  },
}, { timestamps: true });

postSchema.index({ createdAt: -1, _id: -1 });

module.exports = mongoose.model('Post', postSchema);
