// Restricts identity evidence access and final verification decisions to authenticated admins.
const mongoose = require('mongoose');
const IdentityEvidence = require('../models/identity_evidence');
const Profile = require('../models/profile');
const User = require('../models/user');
const { asyncHandler } = require('../utils/helpers');
const { emitToAdmin, emitToUser } = require('../services/realtime_service');
const {
  decryptIdentityImage,
  decryptIdentityText,
  getIdentityEncryptionKey,
} = require('../services/identity_evidence_service');

const REJECTION_REASONS = new Set([
  'unclear_images',
  'details_not_matching',
  'unsupported_documents',
  'expired_documents',
]);
const DOCUMENT_KEYS = new Set([
  'selfie',
  'face_video',
  'front',
  'back',
  'supportingOne',
  'supportingTwo',
]);
const FACE_DOCUMENT_KEYS = [
  'selfie',
  'face_video',
];
const EVIDENCE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function documentKeysFor(item) {
  return [
    ...FACE_DOCUMENT_KEYS,
    ...(item.method === 'identity_document'
      ? ['front', 'back']
      : ['supportingOne', 'supportingTwo']),
  ];
}

function serializeReview(item, user, key) {
  const analysis = item.analysis;
  const {
    ocrIv,
    ocrAuthTag,
    ocrCiphertext,
    ...safeAnalysis
  } = analysis;
  return {
    evidenceId: String(item._id),
    userId: String(item.userId),
    name: item.submittedProfileName || user.name,
    email: user.email,
    accountActive: Boolean(user.isActive),
    birthDate: item.submittedBirthDate,
    submittedAt: item.submittedAt,
    expiresAt: item.expiresAt,
    status: item.status,
    method: item.method,
    documentType: item.documentType,
    supportingTypes: item.supportingTypes,
    livenessChecks: item.livenessChecks,
    analysis: {
      ...safeAnalysis,
      ocrText: decryptIdentityText({ ocrIv, ocrAuthTag, ocrCiphertext }, key),
    },
    review: item.review,
    documentKeys: documentKeysFor(item),
  };
}

const listPendingIdentityReviews = asyncHandler(async (req, res) => {
  const key = getIdentityEncryptionKey();
  if (!key) return res.status(503).json({ error: 'The encrypted identity vault is not configured.' });
  const now = new Date();
  const parsedPendingPage = Number.parseInt(req.query.pendingPage, 10);
  const pendingPage = Number.isInteger(parsedPendingPage) && parsedPendingPage > 0 ? parsedPendingPage : 1;
  const parsedHistoryPage = Number.parseInt(req.query.historyPage, 10);
  const historyPage = Number.isInteger(parsedHistoryPage) && parsedHistoryPage > 0 ? parsedHistoryPage : 1;
  const limit = 25;
  const fields = 'userId submittedAt expiresAt status method documentType supportingTypes livenessChecks review';
  const pendingFilter = { status: 'pending', expiresAt: { $gt: now } };
  const historyFilter = { status: { $in: ['approved', 'rejected', 'expired'] }, expiresAt: { $gt: now } };
  const [pending, history, pendingTotal, historyTotal] = await Promise.all([
    IdentityEvidence.find(pendingFilter)
      .select(`${fields} +submittedProfileName +submittedBirthDate +analysis`)
      .sort({ submittedAt: 1 })
      .skip((pendingPage - 1) * limit)
      .limit(limit)
      .lean(),
    IdentityEvidence.find(historyFilter)
      .select(`${fields} +submittedProfileName +submittedBirthDate +analysis`)
      .sort({ 'review.reviewedAt': -1, submittedAt: -1 })
      .skip((historyPage - 1) * limit)
      .limit(limit)
      .lean(),
    IdentityEvidence.countDocuments(pendingFilter),
    IdentityEvidence.countDocuments(historyFilter),
  ]);
  const evidence = [...pending, ...history];
  if (!evidence.length) {
    res.set('Cache-Control', 'no-store');
    return res.json({
      reviews: [],
      history: [],
      pendingPage,
      historyPage,
      limit,
      pendingTotal,
      historyTotal,
    });
  }

  const userIds = [...new Set(evidence.map((item) => String(item.userId)))];
  const users = await User.find({ _id: { $in: userIds } })
    .select('name email isActive')
    .lean();
  const userById = new Map(users.map((user) => [String(user._id), user]));
  const serialize = (item) => {
    const user = userById.get(String(item.userId));
    return user ? serializeReview(item, user, key) : null;
  };
  const reviews = pending.map(serialize).filter(Boolean);
  const reviewHistory = history.map(serialize).filter(Boolean);
  console.info('Identity review records accessed by administrator', {
    administratorId: String(req.user.id),
    pendingCount: reviews.length,
    historyCount: reviewHistory.length,
    evidenceIds: [...reviews, ...reviewHistory].map((review) => review.evidenceId),
  });
  res.set('Cache-Control', 'no-store, private');
  res.json({ reviews, history: reviewHistory, pendingPage, historyPage, limit, pendingTotal, historyTotal });
});

const serveIdentityDocument = asyncHandler(async (req, res) => {
  const { userId, evidenceId, documentKey } = req.params;
  if (!mongoose.isValidObjectId(userId)
    || !mongoose.isValidObjectId(evidenceId)
    || !DOCUMENT_KEYS.has(documentKey)) {
    return res.status(404).json({ error: 'That verification image is not available.' });
  }
  const key = getIdentityEncryptionKey();
  if (!key) return res.status(503).json({ error: 'The encrypted identity vault is not configured.' });
  const evidence = await IdentityEvidence.findOne({
    _id: evidenceId,
    userId,
    expiresAt: { $gt: new Date() },
  }).select('+documents +documents.iv +documents.authTag +documents.ciphertext');
  if (!evidence) return res.status(404).json({ error: 'That verification is no longer available for review.' });
  const document = evidence.documents.find((item) => item.key === documentKey);
  if (!document) return res.status(404).json({ error: 'That verification image is not available.' });

  const image = decryptIdentityImage(document, key);
  console.info('Identity evidence image viewed by administrator', {
    administratorId: String(req.user.id),
    subjectUserId: String(evidence.userId),
    evidenceId: String(evidence._id),
    documentKey: document.key,
  });
  res.set({
    'Cache-Control': 'no-store, private',
    'Content-Type': document.mimeType,
    'Content-Length': String(image.length),
    'Content-Disposition': 'inline',
    'Content-Security-Policy': 'sandbox',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(image);
});

const decideIdentityReview = asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  const { decision, confirmDocuments, confirmSelfie, reason } = req.body || {};
  if (!mongoose.isValidObjectId(userId) || !['approve', 'reject'].includes(decision)) {
    return res.status(400).json({ error: 'Choose a valid account and review decision.' });
  }
  if (decision === 'approve' && (confirmDocuments !== true || confirmSelfie !== true)) {
    return res.status(400).json({ error: 'Confirm that you reviewed the documents and compared the live selfie before approval.' });
  }
  if (decision === 'reject' && !REJECTION_REASONS.has(reason)) {
    return res.status(400).json({ error: 'Choose a reason for rejecting the verification.' });
  }

  const now = new Date();
  const evidence = await IdentityEvidence.findOne({
    userId,
    status: 'pending',
    expiresAt: { $gt: now },
  }).select('_id');
  if (!evidence) return res.status(404).json({ error: 'That verification is no longer waiting for review.' });

  const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
  const nextReason = decision === 'approve' ? '' : reason;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const evidenceUpdate = await IdentityEvidence.updateOne(
        { _id: evidence._id, status: 'pending', expiresAt: { $gt: now } },
        {
          $set: {
            status: nextStatus,
            'review.reviewedAt': now,
            'review.reviewerId': req.user.id,
            'review.reason': nextReason,
          },
        },
        { session },
      );
      if (evidenceUpdate.matchedCount !== 1) {
        const conflict = new Error('The evidence changed before this review could be completed. Refresh the queue.');
        conflict.statusCode = 409;
        throw conflict;
      }

      const profile = await Profile.findOneAndUpdate(
        { userId, identityVerificationStatus: 'pending', identityVerificationConsentAt: { $ne: null } },
        {
          $set: {
            identityVerificationStatus: nextStatus,
            identityVerificationReviewedAt: now,
            identityVerificationReviewedBy: req.user.id,
            identityVerificationReason: nextReason,
            faceVerifiedAt: decision === 'approve' ? now : null,
          },
        },
        { returnDocument: 'after', session },
      ).select('_id');
      if (!profile) {
        const conflict = new Error('The profile is no longer awaiting verification review.');
        conflict.statusCode = 409;
        throw conflict;
      }
    });
  } catch (error) {
    if (error && error.statusCode === 409) return res.status(409).json({ error: error.message });
    throw error;
  } finally {
    await session.endSession();
  }

  emitToAdmin(req, 'admin:identity-review', { userId: String(userId), status: nextStatus });
  emitToUser(req, userId, 'profile:updated', { userId: String(userId), identityStatus: nextStatus });
  res.set('Cache-Control', 'no-store');
  res.json({
    evidenceId: String(evidence._id),
    identityStatus: nextStatus,
    evidenceRetainedUntil: new Date(now.getTime() + EVIDENCE_RETENTION_MS),
  });
});

const expirePendingIdentityReviews = asyncHandler(async (req, res) => {
  const now = new Date();
  const cutoff = new Date(now.getTime() - EVIDENCE_RETENTION_MS);
  const expiredProfiles = await Profile.updateMany(
    {
      identityVerificationStatus: 'pending',
      identityVerificationSubmittedAt: { $lte: cutoff },
    },
    { $set: { identityVerificationStatus: 'expired', identityVerificationReason: '' } },
  );
  const expiredEvidence = await IdentityEvidence.updateMany(
    { status: 'pending', expiresAt: { $lte: now } },
    { $set: { status: 'expired' } },
  );
  res.set('Cache-Control', 'no-store');
  res.json({
    expired: true,
    expiredProfiles: expiredProfiles.modifiedCount,
    expiredEvidence: expiredEvidence.modifiedCount,
  });
});

module.exports = {
  decideIdentityReview,
  expirePendingIdentityReviews,
  listPendingIdentityReviews,
  serveIdentityDocument,
};
