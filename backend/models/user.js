// Stores authentication identity and security state; profile answers live separately.
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    minlength: 2,
    maxlength: 60,
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    maxlength: 254,
  },
  password: {
    type: String,
    required: true,
    minlength: 8,
    maxlength: 50,
    select: false,
  },
  termsAcceptedAt: Date,
  emailVerified: {
    type: Boolean,
    default: false,
  },
  phoneNumber: {
    type: String,
    trim: true,
    maxlength: 16,
    default: undefined,
    select: false,
    unique: true,
    sparse: true,
  },
  phoneVerifiedAt: {
    type: Date,
    default: null,
    select: false,
  },
  phoneVerificationLastSentAt: {
    type: Date,
    default: undefined,
    select: false,
  },
  phoneVerificationProvider: {
    type: String,
    enum: ['textbee', 'twilio'],
    default: undefined,
    select: false,
  },
  phoneVerificationNumberHash: {
    type: String,
    default: undefined,
    select: false,
  },
  phoneVerificationCodeHash: {
    type: String,
    default: undefined,
    select: false,
  },
  phoneVerificationExpiresAt: {
    type: Date,
    default: undefined,
    select: false,
  },
  phoneVerificationAttemptsRemaining: {
    type: Number,
    default: undefined,
    select: false,
  },
  role: {
    type: String,
    enum: ['user', 'admin'],
    default: 'user',
  },
  membershipPlan: {
    type: String,
    enum: ['free', 'premium'],
    default: 'free',
    select: false,
  },
  lastFreeFirstContactAt: {
    type: Date,
    default: null,
    select: false,
  },
  lastFreeFirstContactTargetUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    select: false,
  },
  twoFactorEnabled: {
    type: Boolean,
    default: false,
  },
  deactivatedAt: {
    type: Date,
    default: null,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  blockedUserIds: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    default: [],
    index: true,
  },
  lastSeenAt: Date,
  messagingRestrictedUntil: Date,
  callingRestrictedUntil: Date,
  suspendedUntil: Date,
  moderationDisabledByActionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ModerationAction',
    default: null,
    select: false,
  },
}, { timestamps: true });

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

module.exports = mongoose.model('User', userSchema);
