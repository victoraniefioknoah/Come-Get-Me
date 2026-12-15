// Protects conversation history and message submission with member authentication.
const express = require('express');
const rateLimit = require('express-rate-limit');
const {
  deleteMessage,
  getCallConfig,
  getFirstContactAllowance,
  getMessage,
  listMessages,
  markMessagesRead,
  reportMessage,
  sendFirstContactMessage,
  sendMediaMessage,
  sendMessage,
  setMessagePinned,
  serveMessageMedia,
} = require('../controllers/message_controller');
const { requireAuth, requireCompleteProfileApi } = require('../middleware/auth_middleware');
const { messageMediaUpload } = require('../middleware/upload_middleware');

const router = express.Router();
const messageLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'You are sending messages too quickly. Please wait a moment.' },
});
const reportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many reports. Please wait before submitting another.' },
});

router.use(requireAuth, requireCompleteProfileApi);
router.get('/call-config', getCallConfig);
router.get('/first-contact/allowance', getFirstContactAllowance);
router.post('/first-contact/:targetUserId', messageLimiter, sendFirstContactMessage);
router.post('/:matchId/media', messageLimiter, messageMediaUpload.single('media'), sendMediaMessage);
router.get('/:matchId/:messageId/media', serveMessageMedia);
router.get('/:matchId/:messageId', getMessage);
router.delete('/:matchId/:messageId', deleteMessage);
router.patch('/:matchId/:messageId/pin', messageLimiter, setMessagePinned);
router.post('/:matchId/:messageId/report', reportLimiter, reportMessage);
router.get('/:matchId', listMessages);
router.put('/:matchId/read', markMessagesRead);
router.post('/:matchId', messageLimiter, sendMessage);

module.exports = router;
