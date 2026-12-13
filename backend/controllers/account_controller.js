// Handles member-owned account lifecycle actions and removes associated private data.
const mongoose = require('mongoose');
const User = require('../models/user');
const Profile = require('../models/profile');
const Like = require('../models/like');
const Match = require('../models/match');
const Message = require('../models/message');
const Post = require('../models/post');
const PostLike = require('../models/post_like');
const Comment = require('../models/comment');
const ProfileView = require('../models/profile_view');
const Notification = require('../models/notification');
const IdentityChallenge = require('../models/identity_challenge');
const IdentityEvidence = require('../models/identity_evidence');
const Report = require('../models/report');
const ModerationAction = require('../models/moderation_action');
const AccountSecurityChallenge = require('../models/account_security_challenge');
const {
  removePostImage,
  removeProfileImage,
} = require('../services/local_image_storage');
const { removeMessageMedia } = require('../services/message_media_storage');
const { asyncHandler } = require('../utils/helpers');
const { getPostImageFileNames } = require('../utils/post_images');
const {
  sendAccountSecurityCode,
  verifyAccountSecurityCode,
} = require('../services/account_security_service');

const startTwoFactorChange = asyncHandler(async (req, res) => {
  const action = req.body && req.body.action;
  if (!['enable', 'disable'].includes(action)) {
    return res.status(400).json({ error: 'Choose whether to turn two-factor authentication on or off.' });
  }
  const user = await User.findById(req.user._id).select('email twoFactorEnabled');
  if (!user) return res.status(401).json({ error: 'Your session is no longer valid.' });
  if (Boolean(user.twoFactorEnabled) === (action === 'enable')) {
    return res.status(409).json({ error: `Two-factor authentication is already ${action === 'enable' ? 'on' : 'off'}.` });
  }
  let challenge;
  try {
    challenge = await sendAccountSecurityCode(user, `${action}_2fa`);
  } catch (error) {
    if (error.statusCode === 503) {
      return res.status(503).json({ error: 'Email codes are temporarily unavailable. Please try again later.' });
    }
    throw error;
  }
  res.json(challenge);
});

const verifyTwoFactorChange = asyncHandler(async (req, res) => {
  const action = req.body && req.body.action;
  if (!['enable', 'disable'].includes(action)) {
    return res.status(400).json({ error: 'Choose whether to turn two-factor authentication on or off.' });
  }
  const user = await User.findOne({ _id: req.user._id, isActive: true })
    .select('twoFactorEnabled');
  if (!user) return res.status(401).json({ error: 'Your session is no longer valid.' });
  await verifyAccountSecurityCode({
    userId: user._id,
    challengeId: req.body.challengeId,
    purpose: `${action}_2fa`,
    code: req.body.code,
  });
  const enabled = action === 'enable';
  await User.updateOne(
    { _id: user._id },
    { $set: { twoFactorEnabled: enabled, ...(enabled ? { emailVerified: true } : {}) } },
  );
  res.json({ twoFactorEnabled: enabled });
});

const deactivateAccount = asyncHandler(async (req, res) => {
  const password = req.body && req.body.password;
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Enter your password to deactivate your account.' });
  }
  const user = await User.findById(req.user._id).select('+password');
  if (!user || !(await user.comparePassword(password))) {
    return res.status(401).json({ error: 'Your password is incorrect.' });
  }
  await User.updateOne(
    { _id: user._id, isActive: true },
    { $set: { isActive: false, deactivatedAt: new Date() } },
  );
  clearSession(res);
  res.status(204).end();
});

const deleteAccount = asyncHandler(async (req, res) => {
  const password = req.body && req.body.password;
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Enter your password to delete your account.' });
  }
  const user = await User.findById(req.user._id).select('+password');
  if (!user || !(await user.comparePassword(password))) {
    return res.status(401).json({ error: 'Your password is incorrect.' });
  }

  const userId = new mongoose.Types.ObjectId(user._id);
  const [profile, posts, matches, messages, reports] = await Promise.all([
    Profile.findOne({ userId }).select('photoFileNames').lean(),
    Post.find({ authorUserId: userId }).select('_id imageFileName imageFileNames').lean(),
    Match.find({ $or: [{ userA: userId }, { userB: userId }] }).select('_id').lean(),
    Message.find({ $or: [{ senderId: userId }, { recipientId: userId }] }).select('+media.fileName').lean(),
    Report.find({
      $or: [
        { reporterUserId: userId },
        { targetType: 'user', targetId: userId },
        { 'evidence.senderId': userId },
        { 'evidence.recipientId': userId },
      ],
    }).select('+evidence.mediaFileName').lean(),
  ]);
  const postIds = posts.map((post) => post._id);
  const matchIds = matches.map((match) => match._id);

  await Promise.all([
    ...(profile ? profile.photoFileNames.map(removeProfileImage) : []),
    ...posts.flatMap((post) => getPostImageFileNames(post).map(removePostImage)),
    ...messages.map((message) => removeMessageMedia(message.media && message.media.fileName)),
    ...reports.map((report) => removeMessageMedia(report.evidence && report.evidence.mediaFileName)),
  ]);

  await Promise.all([
    Profile.deleteOne({ userId }),
    Like.deleteMany({ $or: [{ userId }, { targetUserId: userId }] }),
    Match.deleteMany({ _id: { $in: matchIds } }),
    Message.deleteMany({
      $or: [
        { senderId: userId },
        { recipientId: userId },
        { matchId: { $in: matchIds } },
      ],
    }),
    PostLike.deleteMany({ $or: [{ userId }, { postId: { $in: postIds } }] }),
    Comment.deleteMany({ $or: [{ authorUserId: userId }, { postId: { $in: postIds } }] }),
    Post.deleteMany({ authorUserId: userId }),
    ProfileView.deleteMany({ $or: [{ viewerUserId: userId }, { viewedUserId: userId }] }),
    Notification.deleteMany({ recipientUserId: userId }),
    IdentityChallenge.deleteMany({ userId }),
    IdentityEvidence.deleteMany({ userId }),
    AccountSecurityChallenge.deleteMany({ userId }),
    Report.deleteMany({
      $or: [
        { reporterUserId: userId },
        { targetType: 'user', targetId: userId },
        { 'evidence.senderId': userId },
        { 'evidence.recipientId': userId },
      ],
    }),
    ModerationAction.deleteMany({ targetUserId: userId }),
    User.deleteOne({ _id: userId }),
  ]);

  clearSession(res);
  res.status(204).end();
});

function clearSession(res) {
  res.clearCookie('session', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
  });
}

module.exports = {
  deactivateAccount,
  deleteAccount,
  startTwoFactorChange,
  verifyTwoFactorChange,
};
