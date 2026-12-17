// Restricts Nearby results to signed-in members with a complete profile.
const express = require('express');
const { getNearby } = require('../controllers/nearby_controller');
const { requireAuth, requireCompleteProfileApi } = require('../middleware/auth_middleware');

const router = express.Router();
router.use(requireAuth, requireCompleteProfileApi);
router.get('/', getNearby);

module.exports = router;
