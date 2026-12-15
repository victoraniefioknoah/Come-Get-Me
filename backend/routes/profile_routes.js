// Authenticated profile routes keep private fields and photo operations member-scoped.
const express = require('express');
const rateLimit = require('express-rate-limit');
const {
  blockUser,
  getMyProfile,
  recordProfileView,
  reportUser,
  removeProfilePhoto,
  reorderProfilePhotos,
  replaceProfilePhoto,
  saveMyProfile,
  serveProfilePhoto,
  uploadProfilePhotos,
  unblockUser,
} = require('../controllers/profile_controller');
const {
  checkPhoneVerificationCode,
  getVerificationStatus,
  issueIdentityChallenge,
  startPhoneVerificationRequest,
  submitIdentityEvidence,
} = require('../controllers/verification_controller');
const { requireAuth, requireCompleteProfileApi } = require('../middleware/auth_middleware');
const { asyncHandler } = require('../utils/helpers');
const { normalizeNotificationPreferences } = require('../services/activity_notification_service');
const User = require('../models/user');
const Profile = require('../models/profile');
const {
  deactivateAccount,
  deleteAccount,
  startTwoFactorChange,
  verifyTwoFactorChange,
} = require('../controllers/account_controller');
const { identityUpload, upload } = require('../middleware/upload_middleware');

const router = express.Router();
const verificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 6,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many verification attempts. Please wait and try again.' },
});
const reportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many reports. Please wait before submitting another.' },
});

router.use(requireAuth);
router.get('/me', getMyProfile);
router.put('/me', saveMyProfile);
router.get('/me/verification', getVerificationStatus);
router.post('/me/phone-verification/start', verificationLimiter, startPhoneVerificationRequest);
router.post('/me/phone-verification/check', verificationLimiter, checkPhoneVerificationCode);
router.post('/me/identity-challenge', verificationLimiter, issueIdentityChallenge);
router.post(
  '/me/identity-verification',
  verificationLimiter,
  identityUpload.fields([
    { name: 'selfie', maxCount: 1 },
    { name: 'faceRecording', maxCount: 1 },
    { name: 'front', maxCount: 1 },
    { name: 'back', maxCount: 1 },
    { name: 'supportingOne', maxCount: 1 },
    { name: 'supportingTwo', maxCount: 1 },
  ]),
  submitIdentityEvidence,
);
router.post('/me/photos', upload.array('photos', 6), uploadProfilePhotos);
router.patch('/me/photos/order', reorderProfilePhotos);
router.patch('/me/photos/:photoIndex', upload.single('photo'), replaceProfilePhoto);
router.delete('/me/photos/:photoIndex', removeProfilePhoto);
router.get('/:targetUserId/photos/:photoIndex', serveProfilePhoto);
router.post('/:targetUserId/view', requireCompleteProfileApi, recordProfileView);
router.post('/:targetUserId/report', reportLimiter, reportUser);
router.post('/:targetUserId/block', blockUser);
router.delete('/:targetUserId/block', unblockUser);
router.get('/me/account', asyncHandler(async (req, res) => {
  const [user, profile] = await Promise.all([
    User.findById(req.user.id)
      .select('name email emailVerified role +membershipPlan twoFactorEnabled +phoneNumber +phoneVerifiedAt'),
    Profile.findOne({ userId: req.user.id })
      .select('discoverable emailNotifications emailMatchNotifications emailMessageNotifications emailActivityUpdates emailMarketing inAppNotifications notificationPreferences'),
  ]);
  if (!user) return res.status(401).json({ error: 'Your session is no longer valid.' });
  const legacyEmailNotifications = Boolean(profile && profile.emailNotifications);
  const emailPreference = (field, fallback) => (
    profile && typeof profile[field] === 'boolean' ? profile[field] : fallback
  );
  res.set('Cache-Control', 'no-store, private');
  res.json({
    user: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      membershipPlan: user.membershipPlan || 'free',
      twoFactorEnabled: Boolean(user.twoFactorEnabled),
      phoneNumber: user.phoneNumber || '',
      phoneVerified: Boolean(user.phoneVerifiedAt),
    },
    settings: profile ? {
      discoverable: profile.discoverable !== false,
      emailNotifications: legacyEmailNotifications,
      emailMatchNotifications: emailPreference('emailMatchNotifications', legacyEmailNotifications),
      emailMessageNotifications: emailPreference('emailMessageNotifications', legacyEmailNotifications),
      emailActivityUpdates: emailPreference('emailActivityUpdates', legacyEmailNotifications),
      emailMarketing: emailPreference('emailMarketing', false),
      inAppNotifications: profile.inAppNotifications !== false,
      notificationPreferences: normalizeNotificationPreferences(profile),
    } : {
      discoverable: true,
      emailNotifications: false,
      emailMatchNotifications: false,
      emailMessageNotifications: false,
      emailActivityUpdates: false,
      emailMarketing: false,
      inAppNotifications: true,
      notificationPreferences: normalizeNotificationPreferences(null),
    },
  });
}));
router.post('/me/account/deactivate', deactivateAccount);
router.delete('/me/account', deleteAccount);
router.post('/me/account/two-factor/start', verificationLimiter, startTwoFactorChange);
router.post('/me/account/two-factor/verify', verificationLimiter, verifyTwoFactorChange);

module.exports = router;
