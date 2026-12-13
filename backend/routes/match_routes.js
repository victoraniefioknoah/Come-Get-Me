// Restricts the mutual-match list to the signed-in member.
const express = require('express');
const { listMatches } = require('../controllers/match_controller');
const { requireAuth, requireCompleteProfileApi } = require('../middleware/auth_middleware');

const router = express.Router();

router.use(requireAuth, requireCompleteProfileApi);
router.get('/', listMatches);

module.exports = router;
