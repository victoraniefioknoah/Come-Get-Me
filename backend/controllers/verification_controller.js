// Receives encrypted, first-party verification evidence and exposes only its review status.
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const IdentityChallenge = require('../models/identity_challenge');
const IdentityEvidence = require('../models/identity_evidence');
const Profile = require('../models/profile');
const User = require('../models/user');
const { asyncHandler } = require('../utils/helpers');
const { emitToAdmin, emitToUser } = require('../services/realtime_service');
const { isPhoneNumberForCountry } = require('../services/location_service');
const identityAnalysis = require('../services/identity_analysis_service');
const {
  encryptIdentityImage,
  encryptIdentityRecording,
  encryptIdentityText,
  getIdentityEncryptionKey,
  isIdentityVaultConfigured,
} = require('../services/identity_evidence_service');
const {
  PHONE_RESEND_COOLDOWN_SECONDS,
  checkPhoneVerification,
  createPhoneOtpChallenge,
  getSmsProvider,
  isPhoneVerificationConfigured,
  phoneResendSeconds,
  phoneOtpNumberMatches,
  startPhoneVerification,
  verifyPhoneOtpChallenge,
} = require('../services/identity_verification_service');

const SUPPORTING_DOCUMENT_TYPES = new Set([
  'utility_bill',
  'bank_statement',
  'school_record',
  'employment_record',
  'government_letter',
  'birth_certificate',
]);
const IDENTITY_DOCUMENT_TYPES = new Set([
  'national_id',
  'drivers_license',
  'passport',
  'residence_permit',
]);
const EVIDENCE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const LIVENESS_STEPS = ['straight', 'right', 'left', 'up', 'down', 'straight'];
const PHONE_OTP_FIELDS = {
  phoneVerificationNumberHash: 1,
  phoneVerificationCodeHash: 1,
  phoneVerificationExpiresAt: 1,
  phoneVerificationAttemptsRemaining: 1,
};
const PHONE_CODE_FIELDS = {
  phoneVerificationCodeHash: 1,
  phoneVerificationExpiresAt: 1,
  phoneVerificationAttemptsRemaining: 1,
};
const PHONE_CHALLENGE_FIELDS = {
  ...PHONE_OTP_FIELDS,
  phoneVerificationProvider: 1,
};

const getVerificationStatus = asyncHandler(async (req, res) => {
  const [user, profile] = await Promise.all([
    User.findById(req.user.id).select('+phoneVerifiedAt +phoneVerificationLastSentAt'),
    Profile.findOne({ userId: req.user.id }).select(
      'faceVerifiedAt identityVerificationStatus identityVerificationSubmittedAt identityVerificationReason',
    ),
  ]);
  if (!user) return res.status(401).json({ error: 'Your session is no longer valid.' });
  if (!profile) return res.status(404).json({ error: 'Your profile is not available.' });

  let identityStatus = profile.identityVerificationStatus || 'not_started';
  if (identityStatus === 'pending'
    && profile.identityVerificationSubmittedAt
    && Date.now() - profile.identityVerificationSubmittedAt.getTime() >= EVIDENCE_RETENTION_MS) {
    const now = new Date();
    await Profile.updateOne(
      { _id: profile._id, identityVerificationStatus: 'pending' },
      { $set: { identityVerificationStatus: 'expired', identityVerificationReason: '' } },
    );
    await IdentityEvidence.updateMany(
      { userId: req.user.id, status: 'pending', expiresAt: { $lte: now } },
      { $set: { status: 'expired' } },
    );
    identityStatus = 'expired';
  }
  res.set('Cache-Control', 'no-store');
  res.json({
    phoneEnabled: isPhoneVerificationConfigured(),
    phoneVerified: Boolean(user.phoneVerifiedAt),
    phoneResendAfterSeconds: phoneResendSeconds(user.phoneVerificationLastSentAt),
    phoneCodeLength: getSmsProvider() === 'textbee' ? 6 : null,
    faceEnabled: isIdentityVaultConfigured() && identityAnalysis.isIdentityAnalysisConfigured(),
    faceVerified: Boolean(profile.faceVerifiedAt),
    identityStatus,
    identitySubmittedAt: profile.identityVerificationSubmittedAt,
    identityReason: identityStatus === 'rejected' ? profile.identityVerificationReason : '',
  });
});

const issueIdentityChallenge = asyncHandler(async (req, res) => {
  if (!isIdentityVaultConfigured() || !identityAnalysis.isIdentityAnalysisConfigured()) {
    return res.status(503).json({ error: 'First-party verification is not configured.' });
  }
  const [profile, user] = await Promise.all([
    Profile.findOne({ userId: req.user.id }).select('faceVerifiedAt identityVerificationStatus'),
    User.findOne({ _id: req.user.id, isActive: true }).select('_id'),
  ]);
  if (!profile || !user) return res.status(401).json({ error: 'Your account is not available.' });
  if (profile.faceVerifiedAt || profile.identityVerificationStatus === 'approved') {
    return res.status(409).json({ error: 'This account has already completed identity verification.' });
  }
  if (profile.identityVerificationStatus === 'pending') {
    return res.status(409).json({ error: 'Your verification is already waiting for review.' });
  }

  await IdentityChallenge.deleteMany({ userId: req.user.id, consumedAt: null });
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  const challenge = await IdentityChallenge.create({
    userId: req.user.id,
    nonceHash: crypto.createHash('sha256').update(token).digest(),
    expiresAt,
  });
  res.set('Cache-Control', 'no-store');
  res.json({
    challengeId: String(challenge._id),
    token,
    expiresAt,
    steps: LIVENESS_STEPS,
  });
});

const submitIdentityEvidence = asyncHandler(async (req, res) => {
  const key = getIdentityEncryptionKey();
  if (!key) {
    return res.status(503).json({ error: 'First-party verification is unavailable until the document encryption key is configured.' });
  }
  if (req.body.consent !== 'true' || req.body.nameAndDobAttested !== 'true') {
    return res.status(400).json({ error: 'Consent and the document information confirmation are required.' });
  }

  const profile = await Profile.findOne({ userId: req.user.id });
  const user = await User.findOne({ _id: req.user.id, isActive: true }).select('_id name');
  if (!profile || !user) return res.status(401).json({ error: 'Your account is not available.' });
  if (profile.faceVerifiedAt || profile.identityVerificationStatus === 'approved') {
    return res.status(409).json({ error: 'This account has already completed identity verification.' });
  }

  const now = new Date();
  if (profile.identityVerificationStatus === 'pending'
    && profile.identityVerificationSubmittedAt
    && now.getTime() - profile.identityVerificationSubmittedAt.getTime() >= EVIDENCE_RETENTION_MS) {
    await IdentityEvidence.updateMany(
      { userId: req.user.id, status: 'pending', expiresAt: { $lte: now } },
      { $set: { status: 'expired' } },
    );
    await Profile.updateOne(
      { _id: profile._id, identityVerificationStatus: 'pending' },
      { $set: { identityVerificationStatus: 'expired', identityVerificationReason: '' } },
    );
    profile.identityVerificationStatus = 'expired';
  }

  const existingEvidence = await IdentityEvidence.exists({
    userId: req.user.id,
    status: 'pending',
    expiresAt: { $gt: now },
  });
  if (existingEvidence) {
    return res.status(409).json({ error: 'Your verification is already waiting for review.' });
  }

  const documentType = typeof req.body.documentType === 'string' ? req.body.documentType : '';
  const files = req.files || {};
  const selfieFile = files.selfie && files.selfie[0];
  if (!selfieFile) return res.status(400).json({ error: 'Capture a live selfie before submitting your documents.' });
  const faceRecording = files.faceRecording && files.faceRecording[0];
  if (!faceRecording) return res.status(400).json({ error: 'Record the complete face-verification session before submitting.' });

  let method;
  let supportingTypes = [];
  let documentEntries;
  if (documentType === 'none') {
    const firstType = req.body.supportingOneType;
    const secondType = req.body.supportingTwoType;
    const first = files.supportingOne && files.supportingOne[0];
    const second = files.supportingTwo && files.supportingTwo[0];
    if (!first || !second || !SUPPORTING_DOCUMENT_TYPES.has(firstType)
      || !SUPPORTING_DOCUMENT_TYPES.has(secondType) || firstType === secondType
      || (files.front && files.front.length) || (files.back && files.back.length)) {
      return res.status(400).json({ error: 'Choose two different supporting document types and upload both documents.' });
    }
    method = 'supporting_documents';
    supportingTypes = [firstType, secondType];
    documentEntries = [
      [selfieFile, 'Face image', 'selfie'],
      [first, `Supporting document: ${firstType.replace(/_/g, ' ')}`, 'supportingOne'],
      [second, `Supporting document: ${secondType.replace(/_/g, ' ')}`, 'supportingTwo'],
    ];
  } else {
    if (!IDENTITY_DOCUMENT_TYPES.has(documentType)) {
      return res.status(400).json({ error: 'Choose an identity document type or select the two-document option.' });
    }
    const front = files.front && files.front[0];
    const back = files.back && files.back[0];
    if (!front || !back || (files.supportingOne && files.supportingOne.length)
      || (files.supportingTwo && files.supportingTwo.length)) {
      return res.status(400).json({ error: 'Upload the front and back of your selected identity document.' });
    }
    method = 'identity_document';
    documentEntries = [
      [selfieFile, 'Face image', 'selfie'],
      [front, 'Identity document front', 'front'],
      [back, 'Identity document back', 'back'],
    ];
  }

  const totalBytes = documentEntries.reduce((total, [file]) => total + file.size, faceRecording.size);
  if (faceRecording.size > 8 * 1024 * 1024 || totalBytes > 12 * 1024 * 1024) {
    return res.status(413).json({ error: 'The recording must be 8 MB or less and the complete submission 12 MB or less.' });
  }
  const encryptedDocuments = documentEntries.map(([file, label, documentKey]) => (
    encryptIdentityImage(file, key, label, documentKey)
  ));
  encryptedDocuments.push(encryptIdentityRecording(faceRecording, key));
  const challengeId = req.body.challengeId;
  const challengeToken = req.body.challengeToken;
  if (!mongoose.isValidObjectId(challengeId)
    || typeof challengeToken !== 'string'
    || !/^[A-Za-z0-9_-]{40,60}$/.test(challengeToken)) {
    return res.status(400).json({ error: 'Start a new face verification challenge before submitting.' });
  }
  const challenge = await IdentityChallenge.findOneAndUpdate(
    {
      _id: challengeId,
      userId: req.user.id,
      nonceHash: crypto.createHash('sha256').update(challengeToken).digest(),
      consumedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { consumedAt: now } },
    { returnDocument: 'after' },
  ).select('_id expiresAt');
  if (!challenge) {
    const priorChallenge = await IdentityChallenge.findOne({
      _id: challengeId,
      userId: req.user.id,
    }).select('expiresAt consumedAt');
    if (!priorChallenge || priorChallenge.expiresAt <= now) {
      return res.status(410).json({ error: 'This face verification challenge expired. Start the face check again.' });
    }
    if (priorChallenge.consumedAt) {
      return res.status(409).json({ error: 'This face verification challenge has already been used.' });
    }
    return res.status(400).json({ error: 'This face verification challenge is not valid for your account.' });
  }

  const analysis = await identityAnalysis.analyzeIdentitySubmission({
    documentEntries,
    user,
    profile,
    method,
    faceRecording,
  });
  const encryptedOcr = encryptIdentityText(analysis.ocrText, key);
  const evidenceAnalysis = {
    completedAt: new Date(),
    modelVersions: analysis.modelVersions,
    movementChecks: analysis.movement.checks,
    movementSequence: analysis.movement.sequence,
    recordingDuration: analysis.recordingDuration,
    presentationChecks: analysis.presentationChecks,
    presentationAttackFinding: analysis.presentationAttackFinding,
    documentChecks: analysis.documentChecks,
    findings: analysis.findings,
    ...encryptedOcr,
  };
  const evidence = new IdentityEvidence({
    userId: req.user.id,
    challengeId: challenge._id,
    status: 'pending',
    submittedAt: now,
    expiresAt: new Date(now.getTime() + EVIDENCE_RETENTION_MS),
    submittedProfileName: user.name,
    submittedBirthDate: profile.birthDate || null,
    method,
    documentType,
    supportingTypes,
    livenessChecks: {
      source: 'server_video',
      modelVersion: analysis.modelVersions.faceDetection,
      steps: analysis.movement.checks,
    },
    analysis: evidenceAnalysis,
    documents: encryptedDocuments,
  });

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await evidence.save({ session });
      const result = await Profile.updateOne(
        {
          _id: profile._id,
          faceVerifiedAt: null,
          identityVerificationStatus: { $in: ['not_started', 'rejected', 'expired'] },
        },
        {
          $set: {
            identityVerificationStatus: 'pending',
            identityVerificationSubmittedAt: now,
            identityVerificationReviewedAt: null,
            identityVerificationReviewedBy: null,
            identityVerificationReason: '',
            identityVerificationConsentAt: now,
          },
        },
        { session },
      );
      if (result.matchedCount !== 1) {
        const conflict = new Error('Your profile changed before the verification submission was saved.');
        conflict.statusCode = 409;
        throw conflict;
      }
    });
  } catch (error) {
    if (error && error.code === 11000) {
      return res.status(409).json({ error: 'Your verification is already waiting for review.' });
    }
    if (error && error.statusCode === 409) {
      return res.status(409).json({ error: error.message });
    }
    throw error;
  } finally {
    await session.endSession();
  }

  emitToAdmin(req, 'admin:identity-review', { userId: String(req.user.id) });
  emitToUser(req, req.user.id, 'profile:updated', { userId: String(req.user.id) });
  emitToAdmin(req, 'admin:identity-review', { userId: String(req.user.id) });
  emitToUser(req, req.user.id, 'profile:updated', { userId: String(req.user.id) });
  res.set('Cache-Control', 'no-store');
  res.status(202).json({
    submitted: true,
    identityStatus: 'pending',
    analysisStatus: analysis.findings.length ? 'manual_review' : 'review_required',
    message: 'Your verification has been submitted and is waiting to be reviewed.',
  });
});

const startPhoneVerificationRequest = asyncHandler(async (req, res) => {
  const provider = getSmsProvider();
  if (!isPhoneVerificationConfigured()) {
    return res.status(503).json({ error: 'Phone verification is not available right now. Please try again later.' });
  }
  const phoneNumber = req.body && typeof req.body.phoneNumber === 'string'
    ? req.body.phoneNumber.trim()
    : '';
  const countryCode = req.body && typeof req.body.countryCode === 'string'
    ? req.body.countryCode.trim().toUpperCase()
    : '';
  if (!isPhoneNumberForCountry(phoneNumber, countryCode)) {
    return res.status(400).json({ error: 'Enter a valid mobile number for the selected country.' });
  }

  const user = await User.findById(req.user.id)
    .select('+phoneVerificationLastSentAt');
  if (!user) return res.status(401).json({ error: 'Your session is no longer valid.' });
  const existingUser = await User.findOne({ phoneNumber }).select('_id');
  if (existingUser && !existingUser._id.equals(req.user._id)) {
    return res.status(409).json({ error: 'This phone number is already in use. Try another number.' });
  }

  const phoneChallenge = createPhoneOtpChallenge(user._id, phoneNumber);
  const textBeeChallenge = provider === 'textbee' ? phoneChallenge : null;
  const requestedAt = new Date();
  const reservationUpdate = {
    $set: {
      phoneVerificationLastSentAt: requestedAt,
      phoneVerificationProvider: provider,
      phoneVerificationNumberHash: phoneChallenge.phoneNumberHash,
      ...(textBeeChallenge ? {
        phoneVerificationCodeHash: textBeeChallenge.codeHash,
        phoneVerificationExpiresAt: textBeeChallenge.expiresAt,
        phoneVerificationAttemptsRemaining: textBeeChallenge.attemptsRemaining,
      } : {}),
    },
  };
  if (!textBeeChallenge) reservationUpdate.$unset = PHONE_CODE_FIELDS;
  const reservation = await User.updateOne(
    {
      _id: user._id,
      isActive: true,
      $or: [
        { phoneVerificationLastSentAt: { $exists: false } },
        { phoneVerificationLastSentAt: null },
        {
          phoneVerificationLastSentAt: {
            $lte: new Date(requestedAt.getTime() - PHONE_RESEND_COOLDOWN_SECONDS * 1000),
          },
        },
      ],
    },
    reservationUpdate,
  );
  if (reservation.matchedCount !== 1) {
    const currentUser = await User.findById(user._id)
      .select('+phoneVerificationLastSentAt');
    if (!currentUser) return res.status(401).json({ error: 'Your session is no longer valid.' });
    if (!currentUser.isActive) {
      return res.status(403).json({ error: 'This account cannot request a code right now.' });
    }
    const retryAfterSeconds = phoneResendSeconds(currentUser.phoneVerificationLastSentAt);
    if (retryAfterSeconds === 0) {
      return res.status(409).json({ error: 'Refresh your profile and try again.' });
    }
    res.set('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
      error: `Please wait ${retryAfterSeconds} seconds before requesting another code.`,
      retryAfterSeconds,
    });
  }

  const result = await startPhoneVerification(
    phoneNumber,
    textBeeChallenge && textBeeChallenge.code,
  );
  if (result.status === 429) {
    await User.updateOne(
      { _id: user._id, phoneVerificationLastSentAt: requestedAt },
      { $unset: PHONE_CHALLENGE_FIELDS },
    );
    res.set('Retry-After', String(PHONE_RESEND_COOLDOWN_SECONDS));
    return res.status(429).json({
      error: `Please wait ${PHONE_RESEND_COOLDOWN_SECONDS} seconds before requesting another code.`,
      retryAfterSeconds: PHONE_RESEND_COOLDOWN_SECONDS,
    });
  }
  if (!result.ok || !result.payload || result.payload.status !== 'pending') {
    if (result.status >= 400 && result.status < 500) {
      await User.updateOne(
        { _id: user._id, phoneVerificationLastSentAt: requestedAt },
        { $unset: { ...PHONE_CHALLENGE_FIELDS, phoneVerificationLastSentAt: 1 } },
      );
    }
    return res.status(502).json({ error: 'We could not send a verification code. Please try again later.' });
  }
  res.set('Cache-Control', 'no-store');
  res.json({ sent: true });
});

const checkPhoneVerificationCode = asyncHandler(async (req, res) => {
  const provider = getSmsProvider();
  if (!isPhoneVerificationConfigured()) {
    return res.status(503).json({ error: 'Phone verification is not available right now. Please try again later.' });
  }
  const phoneNumber = req.body && typeof req.body.phoneNumber === 'string'
    ? req.body.phoneNumber.trim()
    : '';
  const countryCode = req.body && typeof req.body.countryCode === 'string'
    ? req.body.countryCode.trim().toUpperCase()
    : '';
  const code = req.body && typeof req.body.code === 'string' ? req.body.code.trim() : '';
  const validCodeFormat = provider === 'textbee' ? /^\d{6}$/.test(code) : /^\d{4,10}$/.test(code);
  if (!isPhoneNumberForCountry(phoneNumber, countryCode) || !validCodeFormat) {
    return res.status(400).json({ error: 'Enter a valid phone number and verification code.' });
  }
  const user = await User.findById(req.user.id).select(
    '+phoneNumber +phoneVerifiedAt +phoneVerificationProvider +phoneVerificationNumberHash +phoneVerificationCodeHash +phoneVerificationExpiresAt +phoneVerificationAttemptsRemaining +phoneVerificationLastSentAt',
  );
  if (!user) return res.status(401).json({ error: 'Your session is no longer valid.' });
  const existingUser = await User.findOne({ phoneNumber }).select('_id');
  if (existingUser && !existingUser._id.equals(req.user._id)) {
    return res.status(409).json({ error: 'This phone number is already in use. Try another number.' });
  }
  if (user.phoneVerificationProvider && user.phoneVerificationProvider !== provider) {
    return res.status(400).json({ error: 'That code is no longer valid. Request a new code and try again.' });
  }
  if (!phoneOtpNumberMatches(phoneNumber, user.phoneVerificationNumberHash)) {
    return res.status(400).json({ error: 'That code is not valid for this number. Request a new code and try again.' });
  }

  if (provider === 'textbee') {
    const challenge = {
      phoneNumberHash: user.phoneVerificationNumberHash,
      codeHash: user.phoneVerificationCodeHash,
      expiresAt: user.phoneVerificationExpiresAt,
      attemptsRemaining: user.phoneVerificationAttemptsRemaining,
    };
    if (!challenge.expiresAt || new Date(challenge.expiresAt).getTime() <= Date.now()
      || !Number.isInteger(challenge.attemptsRemaining) || challenge.attemptsRemaining <= 0) {
      await User.updateOne(
        {
          _id: user._id,
          phoneVerificationProvider: 'textbee',
          phoneVerificationCodeHash: challenge.codeHash,
        },
        { $unset: PHONE_CHALLENGE_FIELDS },
      );
      return res.status(400).json({ error: 'That code may have expired. Request a new code and try again.' });
    }
    const attempt = await User.updateOne(
      {
        _id: user._id,
        phoneVerificationProvider: 'textbee',
        phoneVerificationNumberHash: challenge.phoneNumberHash,
        phoneVerificationCodeHash: challenge.codeHash,
        phoneVerificationExpiresAt: { $gt: new Date() },
        phoneVerificationAttemptsRemaining: { $gt: 0 },
      },
      { $inc: { phoneVerificationAttemptsRemaining: -1 } },
    );
    if (attempt.matchedCount !== 1) {
      return res.status(400).json({ error: 'That code may have expired or reached its attempt limit. Request a new code and try again.' });
    }
    if (!verifyPhoneOtpChallenge(user._id, phoneNumber, code, challenge)) {
      if (challenge.attemptsRemaining <= 1) {
        await User.updateOne(
          {
            _id: user._id,
            phoneVerificationProvider: 'textbee',
            phoneVerificationCodeHash: challenge.codeHash,
          },
          { $unset: PHONE_CHALLENGE_FIELDS },
        );
      }
      return res.status(400).json({ error: 'That code is incorrect. Check it and try again.' });
    }
  } else {
    const result = await checkPhoneVerification(phoneNumber, code);
    if (result.status === 429) {
      return res.status(429).json({ error: 'Too many attempts. Please wait before trying again.' });
    }
    if (result.status === 404) {
      return res.status(400).json({ error: 'That code may have expired or was incorrect. Request a new code and try again.' });
    }
    if (!result.ok || !result.payload) {
      return res.status(502).json({ error: 'We could not check that code. Please try again later.' });
    }
    if (result.payload.status !== 'approved') {
      return res.status(400).json({ error: 'That code may have expired or was incorrect. Request a new code and try again.' });
    }
  }
  let updateResult;
  try {
    updateResult = await User.updateOne(
      {
        _id: req.user._id,
        isActive: true,
        phoneVerificationProvider: provider,
        phoneVerificationNumberHash: user.phoneVerificationNumberHash,
        phoneVerificationLastSentAt: user.phoneVerificationLastSentAt,
      },
      {
        $set: { phoneNumber, phoneVerifiedAt: new Date() },
        $unset: { ...PHONE_CHALLENGE_FIELDS, phoneVerificationLastSentAt: 1 },
      },
    );
  } catch (error) {
    if (error && error.code === 11000) {
      return res.status(409).json({ error: 'This phone number is already in use. Try another number.' });
    }
    throw error;
  }
  if (updateResult.matchedCount !== 1) {
    return res.status(409).json({ error: 'Your phone verification has already changed. Refresh your profile and try again.' });
  }
  res.set('Cache-Control', 'no-store');
  res.json({ verified: true });
});

module.exports = {
  checkPhoneVerificationCode,
  getVerificationStatus,
  issueIdentityChallenge,
  startPhoneVerificationRequest,
  submitIdentityEvidence,
};
