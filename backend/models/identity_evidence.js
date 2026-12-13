// Persists encrypted identity submissions, server-side findings, and auditable review decisions.
const mongoose = require('mongoose');

const DOCUMENT_KEYS = [
  'selfie',
  'front',
  'back',
  'supportingOne',
  'supportingTwo',
];

const encryptedDocumentSchema = new mongoose.Schema({
  key: { type: String, enum: [...DOCUMENT_KEYS, 'face_video'], required: true },
  label: { type: String, trim: true, maxlength: 60, required: true },
  mimeType: { type: String, enum: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'], required: true },
  byteLength: { type: Number, min: 1, max: 8 * 1024 * 1024, required: true },
  iv: { type: Buffer, required: true, select: false },
  authTag: { type: Buffer, required: true, select: false },
  ciphertext: { type: Buffer, required: true, select: false },
}, { _id: false });

const movementCheckSchema = new mongoose.Schema({
  step: {
    type: String,
    enum: ['straight', 'left', 'right', 'up', 'down'],
    required: true,
  },
  observedDirection: {
    type: String,
    enum: ['straight', 'left', 'right', 'up', 'down', 'unclear'],
    required: true,
  },
  result: { type: String, enum: ['pass', 'manual_review', 'fail'], required: true },
  faceCount: { type: Number, min: 0, max: 10, required: true },
}, { _id: false });

const presentationCheckSchema = new mongoose.Schema({
  evidenceKey: { type: String, enum: ['selfie', 'face_video'], required: true },
  finding: { type: String, enum: ['real_like', 'spoof_like', 'uncertain'], required: true },
}, { _id: false });

const documentCheckSchema = new mongoose.Schema({
  evidenceKey: { type: String, enum: ['front', 'back', 'supportingOne', 'supportingTwo'], required: true },
  ocrStatus: { type: String, enum: ['text_found', 'little_or_no_text', 'analysis_unavailable'], required: true },
  ocrTextConfidence: { type: Number, min: 0, max: 100, default: null },
  nameMatch: { type: String, enum: ['match', 'not_found', 'not_available'], required: true },
  birthDateMatch: { type: String, enum: ['match', 'mismatch', 'not_found', 'not_available'], required: true },
  portraitFaceCount: { type: Number, min: 0, max: 10, default: 0 },
  faceSimilarity: { type: Number, min: -1, max: 1, default: null },
  faceComparison: {
    type: String,
    enum: ['similarity_supports_match', 'possible_mismatch', 'unavailable', 'not_applicable'],
    required: true,
  },
}, { _id: false });

const findingSchema = new mongoose.Schema({
  code: { type: String, trim: true, maxlength: 60, required: true },
  severity: { type: String, enum: ['info', 'review', 'high'], required: true },
  description: { type: String, trim: true, maxlength: 300, required: true },
}, { _id: false });

const analysisSchema = new mongoose.Schema({
  completedAt: { type: Date, required: true },
  modelVersions: {
    faceDetection: { type: String, required: true },
    faceComparison: { type: String, required: true },
    presentationAttack: { type: String, required: true },
    ocr: { type: String, required: true },
  },
  movementChecks: {
    type: [movementCheckSchema],
    required: true,
    validate: (steps) => steps.length === 5
      && steps.map((step) => step.step).join(',') === 'straight,left,right,up,down',
  },
  movementSequence: { type: String, enum: ['passed', 'manual_review', 'failed'], required: true },
  recordingDuration: { type: Number, min: 8, max: 60, required: true },
  presentationChecks: {
    type: [presentationCheckSchema],
    required: true,
    validate: (checks) => checks.length === 6,
  },
  presentationAttackFinding: {
    type: String,
    enum: ['no_spoof_signal', 'spoof_signal', 'manual_review'],
    required: true,
  },
  documentChecks: {
    type: [documentCheckSchema],
    required: true,
    validate: (checks) => checks.length === 2,
  },
  findings: { type: [findingSchema], default: [] },
  ocrIv: { type: Buffer, required: true },
  ocrAuthTag: { type: Buffer, required: true },
  ocrCiphertext: { type: Buffer, required: true },
}, { _id: false });

const reviewSchema = new mongoose.Schema({
  reviewedAt: { type: Date, default: null },
  reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reason: {
    type: String,
    enum: ['', 'unclear_images', 'details_not_matching', 'unsupported_documents', 'expired_documents'],
    default: '',
  },
}, { _id: false });

const identityEvidenceSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  challengeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'IdentityChallenge',
    required: true,
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'expired'],
    default: 'pending',
    required: true,
  },
  submittedAt: { type: Date, required: true, default: Date.now },
  expiresAt: { type: Date, required: true },
  submittedProfileName: { type: String, trim: true, maxlength: 100, required: true, select: false },
  submittedBirthDate: { type: Date, default: null, select: false },
  method: { type: String, enum: ['identity_document', 'supporting_documents'], required: true },
  documentType: {
    type: String,
    enum: ['national_id', 'drivers_license', 'passport', 'residence_permit', 'none'],
    required: true,
  },
  supportingTypes: {
    type: [{ type: String, trim: true, maxlength: 40 }],
    default: [],
    validate: (types) => types.length <= 2 && new Set(types).size === types.length,
  },
  livenessChecks: {
    source: { type: String, enum: ['server_video'], required: true },
    modelVersion: { type: String, required: true },
    steps: {
      type: [movementCheckSchema],
      required: true,
      validate: (steps) => steps.length === 5
        && steps.map((step) => step.step).join(',') === 'straight,left,right,up,down',
    },
  },
  analysis: { type: analysisSchema, required: true, select: false },
  review: { type: reviewSchema, default: () => ({}) },
  documents: {
    type: [encryptedDocumentSchema],
    required: true,
    select: false,
    validate: (documents) => {
      const keys = new Set(documents.map((document) => document.key));
      return keys.size === documents.length
        && keys.has('selfie')
        && keys.has('face_video')
        && ((keys.has('front') && keys.has('back')
          && !keys.has('supportingOne') && !keys.has('supportingTwo'))
          || (keys.has('supportingOne') && keys.has('supportingTwo')
            && !keys.has('front') && !keys.has('back')))
        && documents.length === 4;
    },
  },
}, { timestamps: true });

identityEvidenceSchema.index(
  { userId: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' }, name: 'one_pending_identity_submission_per_user' },
);
identityEvidenceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('IdentityEvidence', identityEvidenceSchema);
