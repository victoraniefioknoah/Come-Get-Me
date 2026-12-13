// Lets members review their own actions and appeal without exposing suspended account data.
const express = require('express');
const rateLimit = require('express-rate-limit');
const {
  getMyModerationActions,
  submitModerationAppeal,
} = require('../controllers/safety_controller');
const { requireAppealAuth } = require('../middleware/auth_middleware');

const router = express.Router();
const appealLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many appeal attempts. Please wait before trying again.' },
});

router.use(requireAppealAuth);
router.get('/actions', getMyModerationActions);
router.post('/actions/:actionId/appeal', appealLimiter, submitModerationAppeal);

module.exports = router;
