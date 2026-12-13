// Limits unauthenticated public submissions while keeping inbox access in admin routes.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { submitContactMessage } = require('../controllers/contact_message_controller');

const router = express.Router();
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many messages were submitted. Please try again later.' },
});

router.post('/messages', contactLimiter, submitContactMessage);

module.exports = router;
