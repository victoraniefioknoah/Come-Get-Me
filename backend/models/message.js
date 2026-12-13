// Persists messages scoped to a match and records when each recipient reads them.
const mongoose = require('mongoose');

const mediaSchema = new mongoose.Schema({
  fileName: { type: String, maxlength: 80, select: false },
  mimeType: { type: String, enum: ['image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/aac', 'video/mp4', 'video/webm'] },
  byteLength: { type: Number, min: 1, max: 12 * 1024 * 1024 },
  durationSeconds: { type: Number, min: 0, max: 300, default: null },
}, { _id: false });

const messageSchema = new mongoose.Schema({
  matchId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Match',
    required: true,
    index: true,
  },
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: ['text', 'image', 'audio', 'video', 'call'], default: 'text', required: true },
  body: { type: String, trim: true, default: '', maxlength: 10000 },
  media: {
    type: mediaSchema,
    default: undefined,
  },
  callType: { type: String, enum: ['audio', 'video'] },
  callStatus: { type: String, enum: ['missed', 'declined', 'completed'] },
  callDurationSeconds: { type: Number, min: 0, max: 86400 },
  replyToMessageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
  replyToKind: { type: String, enum: ['text', 'image', 'audio', 'video', 'call', 'deleted'], default: null },
  replyToBody: { type: String, maxlength: 160, default: '' },
  replyToSenderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  pinnedAt: { type: Date, default: null },
  pinnedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  deliveredAt: Date,
  readAt: Date,
  deletedAt: Date,
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  hiddenForUserIds: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    default: [],
  },
  safetySignals: {
    type: [{ type: String, enum: ['repeated_text', 'suspicious_link', 'financial_solicitation'] }],
    default: [],
    select: false,
  },
}, { timestamps: true });

messageSchema.index({ matchId: 1, createdAt: -1 });
messageSchema.index({ recipientId: 1, matchId: 1, readAt: 1 });
messageSchema.index({ senderId: 1, matchId: 1, createdAt: -1 });
messageSchema.pre('validate', function validateMessageContent() {
  if (this.kind === 'text' && !this.body.trim()) this.invalidate('body', 'Text messages cannot be empty.');
  if (this.kind === 'image' || this.kind === 'audio' || this.kind === 'video') {
    if (!this.media || !this.media.fileName || !this.media.mimeType || !this.media.byteLength) {
      this.invalidate('media', 'A valid uploaded attachment is required.');
    }
  }
  if (this.kind === 'call' && (!this.callType || !this.callStatus)) {
    this.invalidate('callType', 'Call records require a type and status.');
  }
});

module.exports = mongoose.model('Message', messageSchema);
