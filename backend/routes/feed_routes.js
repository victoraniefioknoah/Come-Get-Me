// Protects community feed actions and applies image parsing at upload endpoints.
const express = require('express');
const {
  createComment,
  createPost,
  deleteComment,
  deletePost,
  getPost,
  likeComment,
  likePost,
  listComments,
  listFeed,
  listPostReactions,
  listReplies,
  reportComment,
  reportPost,
  servePostImage,
  setPostReaction,
  updateComment,
  removePostReaction,
  unlikeComment,
  unlikePost,
  updatePost,
} = require('../controllers/feed_controller');
const { requireAuth, requireCompleteProfileApi } = require('../middleware/auth_middleware');
const { upload } = require('../middleware/upload_middleware');
const { MAX_POST_IMAGES } = require('../utils/post_images');

const router = express.Router();
const uploadPostImages = upload.fields([
  { name: 'images', maxCount: MAX_POST_IMAGES },
  { name: 'image', maxCount: 1 },
]);

router.use(requireAuth, requireCompleteProfileApi);
router.get('/', listFeed);
router.post('/posts', uploadPostImages, createPost);
router.patch('/posts/:postId', uploadPostImages, updatePost);
router.delete('/posts/:postId', deletePost);
router.get('/posts/:postId', getPost);
router.get('/posts/:postId/reactions', listPostReactions);
router.put('/posts/:postId/reaction', setPostReaction);
router.delete('/posts/:postId/reaction', removePostReaction);
router.put('/posts/:postId/like', likePost);
router.delete('/posts/:postId/like', unlikePost);
router.get('/posts/:postId/images/:imageIndex', servePostImage);
router.get('/posts/:postId/image', servePostImage);
router.get('/posts/:postId/comments', listComments);
router.post('/posts/:postId/comments', createComment);
router.patch('/comments/:commentId', updateComment);
router.delete('/comments/:commentId', deleteComment);
router.post('/posts/:postId/report', reportPost);
router.get('/comments/:commentId/replies', listReplies);
router.put('/comments/:commentId/like', likeComment);
router.delete('/comments/:commentId/like', unlikeComment);
router.post('/comments/:commentId/report', reportComment);

module.exports = router;
