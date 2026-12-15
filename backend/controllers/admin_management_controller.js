// Provides real MongoDB-backed administration for members, profiles, content, and platform operations.
const mongoose = require('mongoose');
const fs = require('node:fs/promises');
const path = require('node:path');
const AdminActivity = require('../models/admin_activity');
const Comment = require('../models/comment');
const ContactMessage = require('../models/contact_message');
const IdentityEvidence = require('../models/identity_evidence');
const Like = require('../models/like');
const Match = require('../models/match');
const Message = require('../models/message');
const ModerationAction = require('../models/moderation_action');
const Notification = require('../models/notification');
const PlatformSetting = require('../models/platform_setting');
const Post = require('../models/post');
const PostLike = require('../models/post_like');
const Profile = require('../models/profile');
const ProfileView = require('../models/profile_view');
const Report = require('../models/report');
const User = require('../models/user');
const {
  removeProfileImage,
  resolvePostImagePath,
  resolveProfileImagePath,
} = require('../services/local_image_storage');
const { asyncHandler } = require('../utils/helpers');
const { getPostImageFileName, getPostImageFileNames } = require('../utils/post_images');
const { emitToAdmin, emitToMembers, emitToUser } = require('../services/realtime_service');
const websiteCopyCore = require('../../frontend/assets/js/website_copy_core');

const publicFrontendDirectory = path.resolve(__dirname, '..', '..', 'frontend');
const publicBackendDirectory = path.resolve(__dirname, '..');
const publicCopyBackendFiles = [
  'controllers/auth_controller.js',
  'controllers/contact_message_controller.js',
  'controllers/discover_controller.js',
  'controllers/feed_controller.js',
  'controllers/interest_controller.js',
  'controllers/location_controller.js',
  'controllers/match_controller.js',
  'controllers/message_controller.js',
  'controllers/profile_controller.js',
  'controllers/safety_controller.js',
  'controllers/verification_controller.js',
  'middleware/auth_middleware.js',
  'middleware/error_middleware.js',
  'middleware/rate_limit_middleware.js',
  'middleware/upload_middleware.js',
  'routes/auth_routes.js',
  'routes/contact_routes.js',
  'routes/discover_routes.js',
  'routes/feed_routes.js',
  'routes/interest_routes.js',
  'routes/location_routes.js',
  'routes/match_routes.js',
  'routes/message_routes.js',
  'routes/notification_routes.js',
  'routes/profile_routes.js',
  'routes/safety_routes.js',
  'utils/validators.js',
];

async function findHtmlFiles(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await findHtmlFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      files.push(fullPath);
    }
  }
  return files;
}

function isWebsiteCopyScript(sourcePath) {
  return sourcePath.startsWith('/assets/js/')
    && /\.(?:js|mjs)$/.test(sourcePath)
    && !/(?:^|\/)(?:admin[^/]*|page_state|global_footer|placedb_country_data|location_data|website_copy_(?:core|apply))\.(?:js|mjs)$/.test(sourcePath);
}

function validObjectId(value) {
  return typeof value === 'string' && mongoose.isValidObjectId(value);
}

function positiveInteger(value, fallback, maximum = 100) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, maximum) : fallback;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function logActivity(req, action, resourceType, resourceId = '', details = {}) {
  await AdminActivity.create({
    administratorId: req.user._id || req.user.id,
    action,
    resourceType,
    resourceId,
    details,
    ipAddress: req.ip || '',
  });
}

function safeProfile(profile) {
  if (!profile) return null;
  const value = profile.toObject ? profile.toObject() : profile;
  return {
    ...value,
    identityVerificationConsentAt: undefined,
    identityVerificationReviewedBy: undefined,
  };
}

const getDashboard = asyncHandler(async (req, res) => {
  const now = new Date();
  const [
    users, activeUsers, admins, profiles, completeProfiles, posts, comments,
    matches, likes, messages, reports, pendingReports, identityPending,
    contactNew, activeSuspensions, notifications,
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ isActive: true }),
    User.countDocuments({ role: 'admin' }),
    Profile.countDocuments(),
    Profile.countDocuments({ onboardingComplete: true }),
    Post.countDocuments({ deletedAt: null }),
    Comment.countDocuments({ deletedAt: null }),
    Match.countDocuments(),
    Like.countDocuments(),
    Message.countDocuments({ deletedAt: { $exists: false } }),
    Report.countDocuments(),
    Report.countDocuments({ status: 'pending' }),
    Profile.countDocuments({ identityVerificationStatus: 'pending' }),
    ContactMessage.countDocuments({ status: 'new' }),
    User.countDocuments({ $or: [{ isActive: false }, { suspendedUntil: { $gt: now } }] }),
    Notification.countDocuments({ audience: { $ne: 'selected' } }),
  ]);

  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const [recentUsers, recentPosts, recentMessages, recentActivity] = await Promise.all([
    User.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
    Post.countDocuments({ createdAt: { $gte: sevenDaysAgo }, deletedAt: null }),
    Message.countDocuments({ createdAt: { $gte: sevenDaysAgo }, deletedAt: { $exists: false } }),
    AdminActivity.find().sort({ createdAt: -1 }).limit(12)
      .populate('administratorId', 'name email role')
      .lean(),
  ]);

  res.set('Cache-Control', 'no-store, private');
  res.json({
    stats: {
      users, activeUsers, admins, profiles, completeProfiles,
      posts, comments, matches, likes, messages, reports, pendingReports,
      identityPending, contactNew, activeSuspensions, notifications,
    },
    activity: {
      recentUsers, recentPosts, recentMessages,
      administrators: recentActivity.map((item) => ({
        id: String(item._id),
        action: item.action,
        resourceType: item.resourceType,
        resourceId: item.resourceId,
        details: item.details,
        createdAt: item.createdAt,
        administrator: item.administratorId
          ? { id: String(item.administratorId._id), name: item.administratorId.name, role: item.administratorId.role }
          : null,
      })),
    },
  });
});

const listMembers = asyncHandler(async (req, res) => {
  const page = positiveInteger(req.query.page, 1);
  const limit = positiveInteger(req.query.limit, 25, 100);
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const status = ['all', 'active', 'inactive', 'suspended', 'admin'].includes(req.query.status)
    ? req.query.status : 'all';
  const filter = {};
  if (query) {
    const regex = new RegExp(escapeRegex(query), 'i');
    filter.$or = [{ name: regex }, { email: regex }];
  }
  if (status === 'active') filter.isActive = true;
  if (status === 'inactive') filter.isActive = false;
  if (status === 'admin') filter.role = 'admin';
  if (status === 'suspended') filter.suspendedUntil = { $gt: new Date() };

  const [users, total] = await Promise.all([
    User.find(filter).select('name email role isActive emailVerified suspendedUntil messagingRestrictedUntil callingRestrictedUntil lastSeenAt createdAt')
      .sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  const ids = users.map((user) => user._id);
  const profiles = await Profile.find({ userId: { $in: ids } })
    .select('userId country region city birthDate gender photoUrl photoFileNames onboardingComplete identityVerificationStatus faceVerifiedAt')
    .lean();
  const profileById = new Map(profiles.map((profile) => [String(profile.userId), profile]));
  res.set('Cache-Control', 'no-store, private');
  res.json({
    members: users.map((user) => ({
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      active: Boolean(user.isActive),
      emailVerified: Boolean(user.emailVerified),
      suspendedUntil: user.suspendedUntil || null,
      messagingRestrictedUntil: user.messagingRestrictedUntil || null,
      callingRestrictedUntil: user.callingRestrictedUntil || null,
      lastSeenAt: user.lastSeenAt || null,
      createdAt: user.createdAt,
      profile: profileById.get(String(user._id)) || null,
    })),
    page,
    limit,
    total,
  });
});

const getMember = asyncHandler(async (req, res) => {
  if (!validObjectId(req.params.userId)) return res.status(400).json({ error: 'The member identifier is invalid.' });
  const [user, profile] = await Promise.all([
    User.findById(req.params.userId).select('name email role isActive emailVerified suspendedUntil messagingRestrictedUntil callingRestrictedUntil lastSeenAt blockedUserIds createdAt +phoneNumber +phoneVerifiedAt'),
    Profile.findOne({ userId: req.params.userId }),
  ]);
  if (!user) return res.status(404).json({ error: 'The member was not found.' });
  const [moderation, reports, matches, posts, likes, viewCount] = await Promise.all([
    ModerationAction.find({ targetUserId: user._id }).sort({ createdAt: -1 }).limit(100).lean(),
    Report.countDocuments({ $or: [{ reporterUserId: user._id }, { targetId: user._id }] }),
    Match.countDocuments({ $or: [{ userA: user._id }, { userB: user._id }] }),
    Post.countDocuments({ authorUserId: user._id, deletedAt: null }),
    Like.countDocuments({ $or: [{ userId: user._id }, { targetUserId: user._id }] }),
    ProfileView.countDocuments({ viewedUserId: user._id }),
  ]);
  await logActivity(req, 'member.content.viewed', 'user', String(user._id));
  res.set('Cache-Control', 'no-store, private');
  res.json({
    member: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      active: Boolean(user.isActive),
      emailVerified: Boolean(user.emailVerified),
      phoneNumber: user.phoneNumber || null,
      phoneVerifiedAt: user.phoneVerifiedAt || null,
      suspendedUntil: user.suspendedUntil || null,
      messagingRestrictedUntil: user.messagingRestrictedUntil || null,
      callingRestrictedUntil: user.callingRestrictedUntil || null,
      lastSeenAt: user.lastSeenAt || null,
      blockedUserIds: (user.blockedUserIds || []).map(String),
      createdAt: user.createdAt,
    },
    profile: safeProfile(profile),
    summary: { reports, matches, posts, likes, profileViews: viewCount },
    moderation,
  });
});

const serveMemberPhoto = asyncHandler(async (req, res) => {
  if (!validObjectId(req.params.userId) || !/^\d+$/.test(req.params.photoIndex)) {
    return res.status(404).json({ error: 'That profile photo is not available.' });
  }
  const photoIndex = Number(req.params.photoIndex);
  if (!Number.isInteger(photoIndex) || photoIndex < 0 || photoIndex > 5) {
    return res.status(404).json({ error: 'That profile photo is not available.' });
  }
  const profile = await Profile.findOne({ userId: req.params.userId }).select('photoFileNames');
  const fileName = profile && profile.photoFileNames[photoIndex];
  if (!fileName) return res.status(404).json({ error: 'That profile photo is not available.' });
  const imagePath = resolveProfileImagePath(fileName);
  const contentType = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[fileName.split('.').pop()];
  await logActivity(req, 'member.photo.viewed', 'user', req.params.userId, { photoIndex });
  res.set({
    'Cache-Control': 'private, no-store',
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
  });
  res.sendFile(imagePath, { dotfiles: 'deny' }, (error) => {
    if (error) {
      if (!res.headersSent) return res.status(404).json({ error: 'That profile photo is not available.' });
      console.error('Unable to stream administrator profile photo:', error.message);
    }
  });
});

const updateMember = asyncHandler(async (req, res) => {
  if (!validObjectId(req.params.userId)) return res.status(400).json({ error: 'The member identifier is invalid.' });
  const body = req.body || {};
  const updates = {};
  if (typeof body.name === 'string') updates.name = body.name.trim();
  if (typeof body.emailVerified === 'boolean') updates.emailVerified = body.emailVerified;
  if (typeof body.role === 'string' && ['user', 'admin'].includes(body.role)) updates.role = body.role;
  if (typeof body.isActive === 'boolean') updates.isActive = body.isActive;
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'No valid account changes were supplied.' });
  if (updates.name && (updates.name.length < 2 || updates.name.length > 60)) {
    return res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
  }
  if (String(req.params.userId) === String(req.user.id) && updates.role === 'user') {
    return res.status(400).json({ error: 'You cannot remove your own administrator role.' });
  }
  const user = await User.findByIdAndUpdate(req.params.userId, { $set: updates }, { new: true, runValidators: true })
    .select('name email role isActive emailVerified suspendedUntil');
  if (!user) return res.status(404).json({ error: 'The member was not found.' });
  await logActivity(req, 'member.updated', 'user', String(user._id), updates);
  emitToAdmin(req, 'admin:member-updated', { userId: String(user._id) });
  emitToUser(req, user._id, 'profile:updated', { userId: String(user._id) });
  res.json({ member: user });
});

const suspendMember = asyncHandler(async (req, res) => {
  if (!validObjectId(req.params.userId)) return res.status(400).json({ error: 'The member identifier is invalid.' });
  const durationHours = Number(req.body && req.body.durationHours);
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
  if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 720) {
    return res.status(400).json({ error: 'Choose a suspension duration between 1 hour and 30 days.' });
  }
  if (reason.length < 10 || reason.length > 1000) {
    return res.status(400).json({ error: 'Enter a suspension reason between 10 and 1000 characters.' });
  }
  if (String(req.params.userId) === String(req.user.id)) {
    return res.status(400).json({ error: 'You cannot suspend your own administrator account.' });
  }
  const suspendedUntil = new Date(Date.now() + durationHours * 60 * 60 * 1000);
  const user = await User.findOneAndUpdate(
    { _id: req.params.userId, role: { $ne: 'admin' } },
    { $set: { isActive: true, suspendedUntil } },
    { new: true, runValidators: true },
  ).select('name email role isActive suspendedUntil');
  if (!user) return res.status(404).json({ error: 'The member was not found or is an administrator.' });
  await logActivity(req, 'member.suspended', 'user', String(user._id), { suspendedUntil, reason });
  emitToAdmin(req, 'admin:member-updated', { userId: String(user._id) });
  emitToUser(req, user._id, 'profile:updated', { userId: String(user._id) });
  res.json({ member: user });
});

const restoreMember = asyncHandler(async (req, res) => {
  if (!validObjectId(req.params.userId)) return res.status(400).json({ error: 'The member identifier is invalid.' });
  const activeModerationAction = await ModerationAction.findOne({
    targetUserId: req.params.userId,
    status: 'active',
    actionType: { $in: ['restrict_messaging', 'restrict_calls', 'suspend', 'ban'] },
  }).select('actionType');
  if (activeModerationAction) {
    return res.status(409).json({ error: 'Reinstate this account from its safety case so the decision history stays accurate.' });
  }
  const user = await User.findOneAndUpdate(
    { _id: req.params.userId, moderationDisabledByActionId: null },
    { $set: { isActive: true }, $unset: { suspendedUntil: 1, messagingRestrictedUntil: 1, callingRestrictedUntil: 1 } },
    { new: true, runValidators: true },
  ).select('name email role isActive suspendedUntil');
  if (!user) {
    if (await User.exists({ _id: req.params.userId })) {
      return res.status(409).json({ error: 'Reinstate this account from its safety case so the decision history stays accurate.' });
    }
    return res.status(404).json({ error: 'The member was not found.' });
  }
  await logActivity(req, 'member.restored', 'user', String(user._id));
  emitToAdmin(req, 'admin:member-updated', { userId: String(user._id) });
  emitToUser(req, user._id, 'profile:updated', { userId: String(user._id) });
  res.json({ member: user });
});

const updateProfile = asyncHandler(async (req, res) => {
  if (!validObjectId(req.params.userId)) return res.status(400).json({ error: 'The member identifier is invalid.' });
  const allowed = new Set([
    'birthDate', 'gender', 'genderShown', 'ethnicity', 'relationshipStatus', 'country', 'region', 'city',
    'postalCode', 'headline', 'bio', 'talkAbout', 'personalityDescription', 'occupation', 'industry',
    'educationLevel', 'interests', 'personalityTypes', 'languages', 'discoverable',
  ]);
  const updates = {};
  for (const [key, value] of Object.entries(req.body || {})) {
    if (allowed.has(key)) updates[key] = value;
  }
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'No supported profile fields were supplied.' });
  const profile = await Profile.findOneAndUpdate(
    { userId: req.params.userId },
    { $set: updates },
    { new: true, runValidators: true },
  );
  if (!profile) return res.status(404).json({ error: 'The member profile was not found.' });
  await logActivity(req, 'profile.updated', 'profile', String(profile._id), { userId: req.params.userId, fields: Object.keys(updates) });
  emitToAdmin(req, 'admin:member-updated', { userId: String(profile.userId) });
  emitToMembers(req, 'profile:updated', { userId: String(profile.userId) });
  res.json({ profile: safeProfile(profile) });
});

const removeMemberPhoto = asyncHandler(async (req, res) => {
  if (!validObjectId(req.params.userId) || !Number.isInteger(Number(req.params.photoIndex))) {
    return res.status(400).json({ error: 'A valid member and photo index are required.' });
  }
  const photoIndex = Number(req.params.photoIndex);
  const profile = await Profile.findOne({ userId: req.params.userId });
  if (!profile) return res.status(404).json({ error: 'The member profile was not found.' });
  if (photoIndex < 0 || photoIndex >= profile.photoFileNames.length) {
    return res.status(404).json({ error: 'That profile photo was not found.' });
  }
  const removedFileName = profile.photoFileNames[photoIndex];
  const remaining = profile.photoFileNames.filter((_, index) => index !== photoIndex);
  profile.photoFileNames = remaining;
  profile.photoUrl = remaining.length ? `/api/profiles/${profile.userId}/photos/0` : '';
  await profile.save();
  await removeProfileImage(removedFileName);
  await logActivity(req, 'profile.photo.removed', 'profile', String(profile._id), { userId: req.params.userId, photoIndex });
  emitToAdmin(req, 'admin:member-updated', { userId: String(profile.userId) });
  emitToMembers(req, 'profile:updated', { userId: String(profile.userId) });
  res.json({ photoFileNames: remaining, photoUrl: profile.photoUrl });
});

const listPosts = asyncHandler(async (req, res) => {
  const page = positiveInteger(req.query.page, 1);
  const limit = positiveInteger(req.query.limit, 25, 100);
  const includeDeleted = req.query.includeDeleted === 'true';
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
  const filter = includeDeleted ? {} : { deletedAt: null };
  if (query) {
    const pattern = new RegExp(escapeRegex(query), 'i');
    const matchingAuthors = await User.find({ $or: [{ name: pattern }, { email: pattern }] })
      .select('_id').limit(100).lean();
    filter.$or = [{ content: pattern }];
    if (validObjectId(query)) filter.$or.push({ _id: query });
    if (matchingAuthors.length) {
      filter.$or.push({ authorUserId: { $in: matchingAuthors.map((user) => user._id) } });
    }
  }
  const [posts, total] = await Promise.all([
    Post.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Post.countDocuments(filter),
  ]);
  const authorIds = [...new Set(posts.map((post) => String(post.authorUserId)))];
  const users = await User.find({ _id: { $in: authorIds } }).select('name email isActive').lean();
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  const postIds = posts.map((post) => post._id);
  const [commentCounts, likeCounts] = await Promise.all([
    Comment.aggregate([
      { $match: { postId: { $in: postIds }, deletedAt: null } },
      { $group: { _id: '$postId', count: { $sum: 1 } } },
    ]),
    PostLike.aggregate([
      {
        $match: {
          postId: { $in: postIds },
          $or: [{ reaction: 'like' }, { reaction: { $exists: false } }],
        },
      },
      { $group: { _id: '$postId', count: { $sum: 1 } } },
    ]),
  ]);
  const commentsById = new Map(commentCounts.map((item) => [String(item._id), item.count]));
  const likesById = new Map(likeCounts.map((item) => [String(item._id), item.count]));
  res.set('Cache-Control', 'no-store, private');
  res.json({
    posts: posts.map((post) => {
      const author = usersById.get(String(post.authorUserId));
      const imageFileNames = getPostImageFileNames(post);
      const imageBaseUrl = `/api/admin/posts/${encodeURIComponent(String(post._id))}/image`;
      return {
        id: String(post._id),
        content: post.content,
        hasImage: Boolean(imageFileNames.length),
        imageUrl: imageFileNames.length
          ? imageBaseUrl
          : null,
        imageUrls: imageFileNames.map((_, imageIndex) => `${imageBaseUrl}?imageIndex=${imageIndex}`),
        deleted: Boolean(post.deletedAt),
        createdAt: post.createdAt,
        updatedAt: post.updatedAt,
        commentCount: commentsById.get(String(post._id)) || 0,
        likeCount: likesById.get(String(post._id)) || 0,
        author: author ? { id: String(author._id), name: author.name, email: author.email, active: author.isActive } : null,
      };
    }),
    page,
    limit,
    total,
  });
});

const serveAdminPostImage = asyncHandler(async (req, res) => {
  if (!validObjectId(req.params.postId)) return res.status(404).json({ error: 'That post image is not available.' });
  const post = await Post.findById(req.params.postId).select('imageFileName imageFileNames');
  const imageFileName = getPostImageFileName(post, req.query.imageIndex);
  if (!imageFileName) return res.status(404).json({ error: 'That post image is not available.' });
  const imagePath = resolvePostImagePath(imageFileName);
  const contentType = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[imageFileName.split('.').pop()];
  await logActivity(req, 'post.image.viewed', 'post', String(post._id));
  res.set({
    'Cache-Control': 'private, no-store',
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
  });
  res.sendFile(imagePath, { dotfiles: 'deny' }, (error) => {
    if (error) {
      if (!res.headersSent) return res.status(404).json({ error: 'That post image is not available.' });
      console.error('Unable to stream administrator post image:', error.message);
    }
  });
});

const updatePost = asyncHandler(async (req, res) => {
  if (!validObjectId(req.params.postId)) return res.status(400).json({ error: 'The post identifier is invalid.' });
  const content = typeof req.body.content === 'string' ? req.body.content.trim() : null;
  if (content !== null && content.length > 1000) return res.status(400).json({ error: 'Posts must be 1000 characters or fewer.' });
  if (content === null && typeof req.body.deleted !== 'boolean') {
    return res.status(400).json({ error: 'No supported post changes were supplied.' });
  }
  const update = {};
  if (content !== null) update.content = content;
  if (typeof req.body.deleted === 'boolean') update.deletedAt = req.body.deleted ? new Date() : null;
  const post = await Post.findByIdAndUpdate(req.params.postId, { $set: update }, { new: true, runValidators: true });
  if (!post) return res.status(404).json({ error: 'The post was not found.' });
  await logActivity(req, 'post.updated', 'post', String(post._id), Object.keys(update));
  emitToMembers(req, 'feed:updated', { type: 'post-updated', postId: String(post._id) });
  emitToAdmin(req, 'feed:updated', { type: 'post-updated', postId: String(post._id) });
  res.json({ post: { id: String(post._id), content: post.content, deleted: Boolean(post.deletedAt) } });
});

const listComments = asyncHandler(async (req, res) => {
  const page = positiveInteger(req.query.page, 1);
  const limit = positiveInteger(req.query.limit, 25, 100);
  const includeDeleted = req.query.includeDeleted === 'true';
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
  const filter = includeDeleted ? {} : { deletedAt: null };
  if (query) {
    const pattern = new RegExp(escapeRegex(query), 'i');
    const matchingAuthors = await User.find({ $or: [{ name: pattern }, { email: pattern }] })
      .select('_id').limit(100).lean();
    filter.$or = [{ content: pattern }];
    if (validObjectId(query)) filter.$or.push({ _id: query }, { postId: query });
    if (matchingAuthors.length) {
      filter.$or.push({ authorUserId: { $in: matchingAuthors.map((user) => user._id) } });
    }
  }
  const [comments, total] = await Promise.all([
    Comment.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Comment.countDocuments(filter),
  ]);
  const userIds = [...new Set(comments.map((comment) => String(comment.authorUserId)))];
  const users = await User.find({ _id: { $in: userIds } }).select('name email isActive').lean();
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  res.set('Cache-Control', 'no-store, private');
  res.json({
    comments: comments.map((comment) => {
      const author = usersById.get(String(comment.authorUserId));
      return {
        id: String(comment._id),
        postId: String(comment.postId),
        parentCommentId: comment.parentCommentId ? String(comment.parentCommentId) : null,
        content: comment.content,
        deleted: Boolean(comment.deletedAt),
        createdAt: comment.createdAt,
        author: author ? { id: String(author._id), name: author.name, email: author.email } : null,
      };
    }),
    page,
    limit,
    total,
  });
});

const updateComment = asyncHandler(async (req, res) => {
  if (!validObjectId(req.params.commentId)) return res.status(400).json({ error: 'The comment identifier is invalid.' });
  if (typeof req.body.deleted !== 'boolean') return res.status(400).json({ error: 'Choose whether this comment is deleted.' });
  const comment = await Comment.findByIdAndUpdate(
    req.params.commentId,
    { $set: { deletedAt: req.body.deleted ? new Date() : null } },
    { new: true, runValidators: true },
  );
  if (!comment) return res.status(404).json({ error: 'The comment was not found.' });
  await logActivity(req, 'comment.updated', 'comment', String(comment._id), { deleted: req.body.deleted });
  emitToMembers(req, 'feed:updated', { type: 'comment-updated', commentId: String(comment._id) });
  emitToAdmin(req, 'feed:updated', { type: 'comment-updated', commentId: String(comment._id) });
  res.json({ comment: { id: String(comment._id), deleted: Boolean(comment.deletedAt) } });
});

const listMatches = asyncHandler(async (req, res) => {
  const page = positiveInteger(req.query.page, 1);
  const limit = positiveInteger(req.query.limit, 25, 100);
  const [matches, total] = await Promise.all([
    Match.find().sort({ matchedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Match.countDocuments(),
  ]);
  const userIds = [...new Set(matches.flatMap((match) => [String(match.userA), String(match.userB)]))];
  const users = await User.find({ _id: { $in: userIds } }).select('name email isActive').lean();
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  res.set('Cache-Control', 'no-store, private');
  res.json({
    matches: matches.map((match) => ({
      id: String(match._id),
      matchedAt: match.matchedAt,
      members: [usersById.get(String(match.userA)), usersById.get(String(match.userB))]
        .filter(Boolean)
        .map((user) => ({ id: String(user._id), name: user.name, email: user.email, active: user.isActive })),
    })),
    page,
    limit,
    total,
  });
});

const listLikes = asyncHandler(async (req, res) => {
  const page = positiveInteger(req.query.page, 1);
  const limit = positiveInteger(req.query.limit, 25, 100);
  const action = ['like', 'pass', 'super_like'].includes(req.query.action) ? req.query.action : null;
  const filter = action ? { action } : {};
  const [likes, total] = await Promise.all([
    Like.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Like.countDocuments(filter),
  ]);
  const userIds = [...new Set(likes.flatMap((like) => [String(like.userId), String(like.targetUserId)]))];
  const users = await User.find({ _id: { $in: userIds } }).select('name email isActive').lean();
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  res.set('Cache-Control', 'no-store, private');
  res.json({
    likes: likes.map((like) => ({
      id: String(like._id),
      action: like.action,
      createdAt: like.createdAt,
      from: usersById.get(String(like.userId)) || null,
      to: usersById.get(String(like.targetUserId)) || null,
    })),
    page,
    limit,
    total,
  });
});

const listProfileViews = asyncHandler(async (req, res) => {
  const page = positiveInteger(req.query.page, 1);
  const limit = positiveInteger(req.query.limit, 25, 100);
  const [views, total] = await Promise.all([
    ProfileView.find().sort({ lastViewedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ProfileView.countDocuments(),
  ]);
  const userIds = [...new Set(views.flatMap((view) => [String(view.viewerUserId), String(view.viewedUserId)]))];
  const users = await User.find({ _id: { $in: userIds } }).select('name email').lean();
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  res.set('Cache-Control', 'no-store, private');
  res.json({
    views: views.map((view) => ({
      id: String(view._id),
      lastViewedAt: view.lastViewedAt,
      viewer: usersById.get(String(view.viewerUserId)) || null,
      viewed: usersById.get(String(view.viewedUserId)) || null,
    })),
    page,
    limit,
    total,
  });
});

const listActivity = asyncHandler(async (req, res) => {
  const page = positiveInteger(req.query.page, 1);
  const limit = positiveInteger(req.query.limit, 50, 200);
  const filter = {};
  if (typeof req.query.action === 'string' && req.query.action.trim()) {
    filter.action = new RegExp(escapeRegex(req.query.action.trim()), 'i');
  }
  if (typeof req.query.resourceType === 'string' && req.query.resourceType.trim()) {
    filter.resourceType = req.query.resourceType.trim().slice(0, 40);
  }
  const [entries, total] = await Promise.all([
    AdminActivity.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .populate('administratorId', 'name email role').lean(),
    AdminActivity.countDocuments(filter),
  ]);
  res.set('Cache-Control', 'no-store, private');
  res.json({
    activity: entries.map((entry) => ({
      id: String(entry._id),
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      details: entry.details,
      ipAddress: entry.ipAddress,
      createdAt: entry.createdAt,
      administrator: entry.administratorId
        ? { id: String(entry.administratorId._id), name: entry.administratorId.name, email: entry.administratorId.email, role: entry.administratorId.role }
        : null,
    })),
    page,
    limit,
    total,
  });
});

const getSettings = asyncHandler(async (req, res) => {
  let settings = await PlatformSetting.findOne({ key: 'default' });
  if (!settings) settings = await PlatformSetting.create({ key: 'default', updatedBy: req.user._id || req.user.id });
  res.set('Cache-Control', 'no-store, private');
  res.json({
    settings: {
      registrationEnabled: settings.registrationEnabled,
      discoveryEnabled: settings.discoveryEnabled,
      feedEnabled: settings.feedEnabled,
      chatEnabled: settings.chatEnabled,
      soundEffectsEnabled: settings.soundEffectsEnabled,
      showPhotoNavigationToMembers: settings.showPhotoNavigationToMembers,
      maintenanceMessage: settings.maintenanceMessage,
      updatedAt: settings.updatedAt,
    },
  });
});

const getWebsiteCopy = asyncHandler(async (req, res) => {
  const settings = await PlatformSetting.findOne({ key: 'default' }).select('onboardingCopy').lean();
  res.set('Cache-Control', 'no-store, private');
  res.json({ overrides: Array.isArray(settings && settings.onboardingCopy) ? settings.onboardingCopy : [] });
});

const getWebsiteCopySources = asyncHandler(async (req, res) => {
  const pageFiles = [
    path.join(publicFrontendDirectory, 'index.html'),
    ...await findHtmlFiles(path.join(publicFrontendDirectory, 'pages')),
    ...await findHtmlFiles(path.join(publicFrontendDirectory, 'assets', 'components')),
  ];
  const pages = await Promise.all(pageFiles.map(async (filePath) => {
    const relativePath = path.relative(publicFrontendDirectory, filePath).split(path.sep).join('/');
    const url = relativePath === 'index.html' ? '/' : `/${relativePath}`;
    return { url, source: await fs.readFile(filePath, 'utf8') };
  }));
  const scriptSources = new Map();
  const scriptQueue = [];
  pages.forEach(({ url, source }) => {
    const scriptTags = source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi);
    for (const match of scriptTags) {
      const sourceAttribute = match[1].match(/\bsrc\s*=\s*["']([^"']+)["']/i);
      if (sourceAttribute && isWebsiteCopyScript(sourceAttribute[1])) {
        scriptQueue.push({ url: sourceAttribute[1], source: null });
      } else if (!sourceAttribute && match[2].trim()) {
        scriptSources.set(`${url} inline`, match[2]);
      }
    }
  });
  while (scriptQueue.length) {
    const { url } = scriptQueue.shift();
    if (scriptSources.has(url)) continue;
    const filePath = path.resolve(publicFrontendDirectory, `.${url}`);
    if (!filePath.startsWith(`${publicFrontendDirectory}${path.sep}`)) continue;
    let source;
    try {
      source = await fs.readFile(filePath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    scriptSources.set(url, source);
    const imports = source.matchAll(/(?:\bfrom\s*|\bimport\s*)["']([^"']+)["']/g);
    for (const match of imports) {
      if (!match[1].startsWith('.')) continue;
      const importedUrl = path.posix.normalize(path.posix.join(path.posix.dirname(url), match[1]));
      if (isWebsiteCopyScript(importedUrl) && !scriptSources.has(importedUrl)) {
        scriptQueue.push({ url: importedUrl, source: null });
      }
    }
  }
  const serverMessages = new Map();
  await Promise.all(publicCopyBackendFiles.map(async (relativePath) => {
    const source = await fs.readFile(path.join(publicBackendDirectory, relativePath), 'utf8');
    const messages = new Map();
    websiteCopyCore.collectScriptCopy(messages, source, path.basename(relativePath), 'Server message');
    websiteCopyCore.catalogItems(messages).forEach((item) => {
      const existing = serverMessages.get(item.source);
      if (!existing) serverMessages.set(item.source, { source: item.source, contexts: new Set(item.contexts) });
      else item.contexts.forEach((context) => existing.contexts.add(context));
    });
  }));
  res.set('Cache-Control', 'no-store, private');
  res.json({
    pages,
    scripts: [...scriptSources].map(([url, source]) => ({ url, source })),
    serverMessages: websiteCopyCore.catalogItems(serverMessages),
  });
});

const updateWebsiteCopy = asyncHandler(async (req, res) => {
  const entries = req.body && req.body.overrides;
  if (!Array.isArray(entries) || entries.length > 1000) {
    return res.status(400).json({ error: 'The website text changes are not valid.' });
  }
  const seen = new Set();
  const overrides = [];
  let totalCharacters = 0;
  for (const entry of entries) {
    if (!entry || typeof entry.source !== 'string' || typeof entry.value !== 'string') {
      return res.status(400).json({ error: 'Each website text change must include source and replacement text.' });
    }
    const source = entry.source.trim();
    if (!source || source.length > 1000 || entry.value.length > 1000 || seen.has(source)) {
      return res.status(400).json({ error: 'Each website text entry must be unique and no longer than 1,000 characters.' });
    }
    seen.add(source);
    if (source !== entry.value) {
      totalCharacters += source.length + entry.value.length;
      overrides.push({ source, value: entry.value });
    }
  }
  if (totalCharacters > 900000) {
    return res.status(413).json({ error: 'Save a smaller set of website text changes at once.' });
  }
  const settings = await PlatformSetting.findOneAndUpdate(
    { key: 'default' },
    {
      $set: {
        onboardingCopy: overrides,
        updatedBy: req.user._id || req.user.id,
      },
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await logActivity(req, 'website-copy.updated', 'platform', 'website', {
    changedEntries: settings.onboardingCopy.length,
  });
  emitToMembers(req, 'platform:settings-updated', { type: 'website-copy' });
  emitToAdmin(req, 'platform:settings-updated', { type: 'website-copy' });
  res.set('Cache-Control', 'no-store, private');
  res.json({ saved: settings.onboardingCopy.length });
});

const updateSettings = asyncHandler(async (req, res) => {
  const allowed = [
    'registrationEnabled',
    'discoveryEnabled',
    'feedEnabled',
    'chatEnabled',
    'soundEffectsEnabled',
    'showPhotoNavigationToMembers',
  ];
  const updates = {};
  for (const key of allowed) {
    if (typeof req.body[key] === 'boolean') updates[key] = req.body[key];
  }
  if (typeof req.body.maintenanceMessage === 'string') {
    const message = req.body.maintenanceMessage.trim();
    if (message.length > 500) return res.status(400).json({ error: 'The maintenance message must be 500 characters or fewer.' });
    updates.maintenanceMessage = message;
  }
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'No supported platform settings were supplied.' });
  updates.updatedBy = req.user._id || req.user.id;
  const settings = await PlatformSetting.findOneAndUpdate(
    { key: 'default' },
    { $set: updates },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await logActivity(req, 'settings.updated', 'platform', 'default', { fields: Object.keys(updates).filter((key) => key !== 'updatedBy') });
  emitToMembers(req, 'platform:settings-updated', { type: 'settings' });
  emitToAdmin(req, 'platform:settings-updated', { type: 'settings' });
  res.json({
    settings: {
      registrationEnabled: settings.registrationEnabled,
      discoveryEnabled: settings.discoveryEnabled,
      feedEnabled: settings.feedEnabled,
      chatEnabled: settings.chatEnabled,
      soundEffectsEnabled: settings.soundEffectsEnabled,
      showPhotoNavigationToMembers: settings.showPhotoNavigationToMembers,
      maintenanceMessage: settings.maintenanceMessage,
      updatedAt: settings.updatedAt,
    },
  });
});

const listNotifications = asyncHandler(async (req, res) => {
  const page = positiveInteger(req.query.page, 1);
  const limit = positiveInteger(req.query.limit, 25, 100);
  const [notifications, total] = await Promise.all([
    Notification.find().sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .populate('createdBy', 'name email').lean(),
    Notification.countDocuments(),
  ]);
  res.set('Cache-Control', 'no-store, private');
  res.json({
    notifications: notifications.map((item) => ({
      id: String(item._id),
      audience: item.audience,
      recipientUserId: item.recipientUserId ? String(item.recipientUserId) : null,
      title: item.title,
      body: item.body,
      type: item.type,
      expiresAt: item.expiresAt,
      readAt: item.readAt,
      createdAt: item.createdAt,
      createdBy: item.createdBy ? { id: String(item.createdBy._id), name: item.createdBy.name } : null,
    })),
    page,
    limit,
    total,
  });
});

const createNotification = asyncHandler(async (req, res) => {
  const { title, body, type, audience, recipientUserIds, expiresAt } = req.body || {};
  if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 120) {
    return res.status(400).json({ error: 'Enter a notification title of 1 to 120 characters.' });
  }
  if (typeof body !== 'string' || body.trim().length < 1 || body.trim().length > 1000) {
    return res.status(400).json({ error: 'Enter notification text of 1 to 1000 characters.' });
  }
  if (!['announcement', 'safety', 'system'].includes(type)) {
    return res.status(400).json({ error: 'Choose a supported notification type.' });
  }
  if (!['all', 'active', 'selected'].includes(audience)) {
    return res.status(400).json({ error: 'Choose an all-members, active-members, or selected-members audience.' });
  }
  let expiry = null;
  if (expiresAt) {
    expiry = new Date(expiresAt);
    if (Number.isNaN(expiry.getTime()) || expiry <= new Date()) {
      return res.status(400).json({ error: 'Choose a future notification expiry date.' });
    }
  }

  let recipientIds = [];
  if (audience === 'selected') {
    if (!Array.isArray(recipientUserIds) || !recipientUserIds.length) {
      return res.status(400).json({ error: 'Select at least one recipient member.' });
    }
    recipientIds = [...new Set(recipientUserIds.filter(validObjectId))];
  } else if (audience === 'active') {
    recipientIds = await User.find({ isActive: true }).distinct('_id');
  } else {
    recipientIds = await User.find().distinct('_id');
  }
  if (!recipientIds.length) return res.status(400).json({ error: 'There are no eligible recipients.' });
  const documents = recipientIds.map((recipientUserId) => ({
    audience,
    recipientUserId,
    title: title.trim(),
    body: body.trim(),
    type,
    createdBy: req.user._id || req.user.id,
    expiresAt: expiry,
  }));
  const created = await Notification.insertMany(documents);
  recipientIds.forEach((recipientId) => {
    emitToUser(req, recipientId, 'notification:created', { type });
  });
  await logActivity(req, 'notification.created', 'notification', '', {
    audience,
    recipientCount: created.length,
    title: title.trim(),
  });
  res.status(201).json({ created: created.length });
});

module.exports = {
  getDashboard,
  listMembers,
  getMember,
  serveMemberPhoto,
  updateMember,
  suspendMember,
  restoreMember,
  updateProfile,
  removeMemberPhoto,
  listPosts,
  serveAdminPostImage,
  updatePost,
  listComments,
  updateComment,
  listMatches,
  listLikes,
  listProfileViews,
  listActivity,
  getSettings,
  updateSettings,
  getWebsiteCopy,
  getWebsiteCopySources,
  updateWebsiteCopy,
  listNotifications,
  createNotification,
};
