// Stores browser push subscriptions per member device.
const mongoose = require('mongoose');

const pushSubscriptionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  endpoint: {
    type: String,
    required: true,
    trim: true,
    maxlength: 2048,
  },
  keys: {
    p256dh: { type: String, trim: true, maxlength: 512, default: '' },
    auth: { type: String, trim: true, maxlength: 256, default: '' },
  },
  userAgent: {
    type: String,
    trim: true,
    maxlength: 300,
    default: '',
  },
}, { timestamps: true });

pushSubscriptionSchema.index({ userId: 1, endpoint: 1 }, { unique: true });

module.exports = mongoose.model('PushSubscription', pushSubscriptionSchema);
