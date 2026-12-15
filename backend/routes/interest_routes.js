// Exposes profile-interest lists only to authenticated members.
const express = require('express');
const { listInterests, markInterestsSeen } = require('../controllers/interest_controller');
const { requireAuth, requireCompleteProfileApi } = require('../middleware/auth_middleware');

const router = express.Router();

router.use(requireAuth, requireCompleteProfileApi);
router.get('/', listInterests);
router.post('/seen', markInterestsSeen);

module.exports = router;
