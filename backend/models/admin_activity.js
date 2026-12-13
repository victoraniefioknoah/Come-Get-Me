// Stores immutable administrator actions for platform-wide operational auditability.
const mongoose = require('mongoose');

const adminActivitySchema = new mongoose.Schema({
  administratorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  action: { type: String, required: true, trim: true, maxlength: 80, index: true },
  resourceType: { type: String, required: true, trim: true, maxlength: 40 },
  resourceId: { type: String, trim: true, maxlength: 100, default: '' },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  ipAddress: { type: String, trim: true, maxlength: 80, default: '' },
}, { timestamps: true });

adminActivitySchema.index({ createdAt: -1 });

module.exports = mongoose.model('AdminActivity', adminActivitySchema);
