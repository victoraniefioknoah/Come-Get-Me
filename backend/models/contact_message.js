// Stores contact and feedback submissions for access through the restricted admin inbox.
const mongoose = require('mongoose');

const contactMessageSchema = new mongoose.Schema({
  kind: { type: String, enum: ['contact', 'feedback'], required: true },
  name: { type: String, trim: true, required: true, maxlength: 80 },
  email: { type: String, trim: true, lowercase: true, required: true, maxlength: 254 },
  subject: { type: String, trim: true, required: true, maxlength: 120 },
  message: { type: String, trim: true, required: true, maxlength: 3000 },
  status: { type: String, enum: ['new', 'reviewed'], default: 'new', required: true },
  reviewedAt: { type: Date, default: null },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

contactMessageSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('ContactMessage', contactMessageSchema);
