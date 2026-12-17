// Requires a member session for discovery and profile-response endpoints.
const express = require('express');
const {
  discover,
  exploreProfiles,
  getDiscoverProfile,
  getMeetMeTutorialStatus,
  completeMeetMeTutorial,
  respondToProfile,
  undoLastResponse,
} = require('../controllers/discover_controller');
const { requireAuth, requireCompleteProfileApi } = require('../middleware/auth_middleware');

const router = express.Router();

router.use(requireAuth, requireCompleteProfileApi);
router.get('/tutorial', getMeetMeTutorialStatus);
router.post('/tutorial', completeMeetMeTutorial);
router.get('/explore', exploreProfiles);
router.get('/profiles/:targetUserId', getDiscoverProfile);
router.post('/undo', undoLastResponse);
router.get('/', discover);
router.post('/:targetUserId/response', respondToProfile);

module.exports = router;
