// Stores one singleton of durable platform feature controls for administrators.
const mongoose = require('mongoose');

const platformSettingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, enum: ['default'], index: true },
  registrationEnabled: { type: Boolean, default: true },
  discoveryEnabled: { type: Boolean, default: true },
  feedEnabled: { type: Boolean, default: true },
  chatEnabled: { type: Boolean, default: true },
  soundEffectsEnabled: { type: Boolean, default: true },
  showPhotoNavigationToMembers: { type: Boolean, default: true },
  maintenanceMessage: { type: String, trim: true, maxlength: 500, default: '' },
  onboardingCopy: {
    type: [{
      _id: false,
      source: { type: String, required: true, maxlength: 1000 },
      value: { type: String, required: true, maxlength: 1000 },
    }],
    default: [],
  },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('PlatformSetting', platformSettingSchema);
