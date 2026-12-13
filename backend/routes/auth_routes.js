// Rate-limits account and administrator credentials through the existing session provider.
const express = require('express');
const rateLimit = require('express-rate-limit');
const {
  adminLogin,
  currentUser,
  login,
  logout,
  register,
  verifyLoginTwoFactor,
} = require('../controllers/auth_controller');
const { requireAuth } = require('../middleware/auth_middleware');
const { validateCredentials } = require('../utils/validators');

const router = express.Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.' },
});

router.post('/register', authLimiter, validateCredentials('register'), register);
router.post('/login', authLimiter, validateCredentials('login'), login);
router.post('/admin-login', authLimiter, validateCredentials('login'), adminLogin);
router.post('/two-factor/verify', authLimiter, verifyLoginTwoFactor);
router.post('/logout', logout);
router.get('/me', requireAuth, currentUser);

module.exports = router;
