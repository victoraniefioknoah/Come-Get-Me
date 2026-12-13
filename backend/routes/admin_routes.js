// Admin-only identity review endpoints never expose evidence to member sessions.
const express = require('express');
const rateLimit = require('express-rate-limit');
const {
  decideIdentityReview,
  expirePendingIdentityReviews,
  listPendingIdentityReviews,
  serveIdentityDocument,
} = require('../controllers/identity_review_controller');
const {
  listContactMessages,
  markContactMessageReviewed,
} = require('../controllers/contact_message_controller');
const {
  listContactDetections,
} = require('../controllers/contact_detection_controller');
const {
  getReportedConversation,
  listReports,
  removeReportedContent,
  serveConversationMessageMedia,
  serveReportedMessageMedia,
  updateReportStatus,
} = require('../controllers/report_moderation_controller');
const {
  getUserSafetyHistory,
  reinstateModerationAction,
  reviewModerationAppeal,
  takeModerationAction,
} = require('../controllers/safety_controller');
const { requireAdmin } = require('../middleware/admin_middleware');
const { requireAuth } = require('../middleware/auth_middleware');
const {
  getDashboard,
  listMembers,
  getMember,
  serveMemberPhoto,
  updateMember,
  suspendMember,
  restoreMember,
  updateProfile,
  removeMemberPhoto,
  listPosts,
  serveAdminPostImage,
  updatePost,
  listComments,
  updateComment,
  listMatches,
  listLikes,
  listProfileViews,
  listActivity,
  getSettings,
  updateSettings,
  getWebsiteCopy,
  getWebsiteCopySources,
  updateWebsiteCopy,
  listNotifications,
  createNotification,
} = require('../controllers/admin_management_controller');

const router = express.Router();
const reviewLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many identity review actions. Please wait and try again.' },
});

router.use(requireAuth, requireAdmin);
router.get('/identity-verifications', listPendingIdentityReviews);
router.get('/identity-verifications/:userId/:evidenceId/documents/:documentKey', serveIdentityDocument);
router.patch('/identity-verifications/:userId', reviewLimiter, decideIdentityReview);
router.post('/identity-verifications/expire', reviewLimiter, expirePendingIdentityReviews);
router.get('/contact-messages', listContactMessages);
router.patch('/contact-messages/:messageId', reviewLimiter, markContactMessageReviewed);
router.get('/contact-detections', listContactDetections);
router.get('/reports', listReports);
router.patch('/reports/:reportId', reviewLimiter, updateReportStatus);
router.get('/reports/:reportId/evidence/media', serveReportedMessageMedia);
router.get('/reports/:reportId/conversation', reviewLimiter, getReportedConversation);
router.get('/reports/:reportId/conversation/:messageId/media', reviewLimiter, serveConversationMessageMedia);
router.post('/reports/:reportId/remove-content', reviewLimiter, removeReportedContent);
router.get('/users/:userId/safety', reviewLimiter, getUserSafetyHistory);
router.post('/users/:userId/moderation-actions', reviewLimiter, takeModerationAction);
router.patch('/moderation-actions/:actionId/appeal', reviewLimiter, reviewModerationAppeal);
router.post('/moderation-actions/:actionId/reinstate', reviewLimiter, reinstateModerationAction);
router.get('/dashboard', getDashboard);
router.get('/activity', listActivity);
router.get('/settings', getSettings);
router.put('/settings', reviewLimiter, updateSettings);
router.get('/website-copy/sources', getWebsiteCopySources);
router.get('/website-copy', getWebsiteCopy);
router.put('/website-copy', reviewLimiter, express.json({ limit: '1mb' }), updateWebsiteCopy);
router.get('/notifications', listNotifications);
router.post('/notifications', reviewLimiter, createNotification);
router.get('/members', listMembers);
router.get('/members/:userId/photos/:photoIndex', serveMemberPhoto);
router.get('/members/:userId', getMember);
router.patch('/members/:userId', reviewLimiter, updateMember);
router.post('/members/:userId/suspend', reviewLimiter, suspendMember);
router.post('/members/:userId/restore', reviewLimiter, restoreMember);
router.put('/members/:userId/profile', reviewLimiter, updateProfile);
router.delete('/members/:userId/photos/:photoIndex', reviewLimiter, removeMemberPhoto);
router.get('/posts', listPosts);
router.get('/posts/:postId/image', serveAdminPostImage);
router.patch('/posts/:postId', reviewLimiter, updatePost);
router.get('/comments', listComments);
router.patch('/comments/:commentId', reviewLimiter, updateComment);
router.get('/matches', listMatches);
router.get('/likes', listLikes);
router.get('/profile-views', listProfileViews);

module.exports = router;
