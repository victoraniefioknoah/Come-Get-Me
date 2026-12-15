// Implements paginated feed access and post, reaction, comment, image, and report actions.
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const mongoose = require('mongoose');
const Comment = require('../models/comment');
const CommentLike = require('../models/comment_like');
const Match = require('../models/match');
const Post = require('../models/post');
const PostLike = require('../models/post_like');
const Notification = require('../models/notification');
const Profile = require('../models/profile');
const Report = require('../models/report');
const User = require('../models/user');
const { asyncHandler, isIdentityAndPhotoVerified } = require('../utils/helpers');
const { primaryProfilePhotoUrl } = require('../utils/profile_photo_urls');
const { isReportReason } = require('../utils/report_reasons');
const {
  getPostImageFileName,
  getPostImageFileNames,
  getUploadedPostImages,
  MAX_POST_IMAGES,
  parseKeptPostImageIndexes,
} = require('../utils/post_images');
const { emitToAdmin, emitToMembers, emitToUser } = require('../services/realtime_service');
const {
  notifyCommentLike,
  notifyPostComment,
  notifyPostReaction,
} = require('../services/activity_notification_service');
const {
  removePostImage,
  resolvePostImagePath,
  storePostImage,
} = require('../services/local_image_storage');

const POST_REACTIONS = ['love', 'like', 'haha', 'wow', 'sad', 'angry'];
const POST_REACTION_LABELS = {
  love: '❤️ Love',
  like: '👍 Like',
  haha: '😂 Haha',
  wow: '😮 Wow',
  sad: '😢 Sad',
  angry: '😡 Angry',
};

const listFeed = asyncHandler(async (req, res) => {
  const mode = req.query.mode === undefined ? 'recent' : req.query.mode;
  if (!['for-you', 'recent'].includes(mode)) {
    return res.status(400).json({ error: 'Choose For you or Recent posts.' });
  }
  const query = parsePageQuery({ ...req.query, cursor: undefined }, 10, 20);
  if (query.error) return res.status(400).json({ error: query.error });

  const decodedCursor = mode === 'for-you'
    ? decodeForYouCursor(req.query.cursor)
    : decodeCursor(req.query.cursor);
  if (decodedCursor.error) return res.status(400).json({ error: decodedCursor.error });

  const [blockedUserIds, matchedUserIds, viewerProfile] = await Promise.all([
    getBlockedUserIds(req.user),
    getMatchedUserIds(req.user._id),
    mode === 'for-you'
      ? Profile.findOne({ userId: req.user._id }).select('interests').lean()
      : null,
  ]);
  const audienceOptions = [
    { audience: { $in: ['all', null] } },
    { authorUserId: req.user._id },
  ];
  if (matchedUserIds.length) {
    audienceOptions.push({ audience: 'matches', authorUserId: { $in: matchedUserIds } });
  }
  const match = {
    authorUserId: { $nin: blockedUserIds },
    deletedAt: null,
    $and: [{ $or: audienceOptions }],
  };
  if (mode === 'recent' && decodedCursor.value) {
    match.$and.push({ $or: cursorMatch(decodedCursor.value) });
  }

  const pipeline = [
    { $match: match },
    {
      $lookup: {
        from: User.collection.name,
        localField: 'authorUserId',
        foreignField: '_id',
        as: 'author',
      },
    },
    { $unwind: '$author' },
    { $match: { 'author.isActive': true } },
    {
      $lookup: {
        from: Profile.collection.name,
        localField: 'authorUserId',
        foreignField: 'userId',
        as: 'authorProfile',
      },
    },
    { $unwind: { path: '$authorProfile', preserveNullAndEmptyArrays: true } },
  ];
  if (mode === 'for-you') {
    const viewerInterests = Array.isArray(viewerProfile && viewerProfile.interests)
      ? viewerProfile.interests
      : [];
    pipeline.push(
      {
        $addFields: {
          sharedInterestCount: {
            $size: {
              $setIntersection: [
                { $ifNull: ['$authorProfile.interests', []] },
                viewerInterests,
              ],
            },
          },
        },
      },
      {
        $lookup: {
          from: PostLike.collection.name,
          let: { postId: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$postId', '$$postId'] } } },
            { $count: 'count' },
          ],
          as: 'rankLikes',
        },
      },
      {
        $lookup: {
          from: Comment.collection.name,
          let: { postId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ['$postId', '$$postId'] },
                deletedAt: null,
                authorUserId: { $nin: blockedUserIds },
              },
            },
            {
              $lookup: {
                from: User.collection.name,
                localField: 'authorUserId',
                foreignField: '_id',
                as: 'commentAuthor',
              },
            },
            { $unwind: '$commentAuthor' },
            { $match: { 'commentAuthor.isActive': true } },
            { $count: 'count' },
          ],
          as: 'rankComments',
        },
      },
      {
        $addFields: {
          rankScore: {
            $add: [
              { $multiply: ['$sharedInterestCount', 10] },
              { $ifNull: [{ $arrayElemAt: ['$rankLikes.count', 0] }, 0] },
              { $multiply: [{ $ifNull: [{ $arrayElemAt: ['$rankComments.count', 0] }, 0] }, 2] },
            ],
          },
        },
      },
    );
    if (decodedCursor.value) {
      const { score, date, id } = decodedCursor.value;
      pipeline.push({
        $match: {
          $or: [
            { rankScore: { $lt: score } },
            { rankScore: score, createdAt: { $lt: date } },
            { rankScore: score, createdAt: date, _id: { $lt: id } },
          ],
        },
      });
    }
    pipeline.push({ $sort: { rankScore: -1, createdAt: -1, _id: -1 } });
  } else {
    pipeline.push({ $sort: { createdAt: -1, _id: -1 } });
  }
  pipeline.push(
    { $limit: query.limit + 1 },
    {
      $project: {
        _id: 1,
        content: 1,
        imageFileName: 1,
        imageFileNames: 1,
        createdAt: 1,
        updatedAt: 1,
        authorId: '$author._id',
        authorName: '$author.name',
        authorPhotoUrl: { $ifNull: ['$authorProfile.photoUrl', ''] },
        authorPhotoFileNames: { $ifNull: ['$authorProfile.photoFileNames', []] },
        authorCity: { $ifNull: ['$authorProfile.city', ''] },
        authorIdentityVerificationStatus: '$authorProfile.identityVerificationStatus',
        authorFaceVerifiedAt: '$authorProfile.faceVerifiedAt',
        audience: { $ifNull: ['$audience', 'all'] },
        rankScore: { $ifNull: ['$rankScore', 0] },
      },
    },
  );
  const posts = await Post.aggregate(pipeline);
  const hasMore = posts.length > query.limit;
  const visiblePosts = posts.slice(0, query.limit);
  const postIds = visiblePosts.map((post) => post._id);
  const [reactionRows, commentCounts] = postIds.length
    ? await Promise.all([
      PostLike.aggregate([
        { $match: { postId: { $in: postIds } } },
        {
          $group: {
            _id: {
              postId: '$postId',
              reaction: { $ifNull: ['$reaction', 'like'] },
            },
            count: { $sum: 1 },
            reactedByMe: {
              $max: { $cond: [{ $eq: ['$userId', req.user._id] }, 1, 0] },
            },
          },
        },
      ]),
      countVisibleComments(postIds, blockedUserIds),
    ])
    : [[], []];
  const reactionsByPostId = groupReactionStats(reactionRows, postIds);
  const commentsByPostId = new Map(commentCounts.map((stats) => [String(stats._id), stats]));

  res.json({
    posts: visiblePosts.map((post) => {
      const reactionStats = reactionsByPostId.get(String(post._id));
      return serializePost(post, {
        likeCount: reactionStats ? reactionStats.reactionCounts.like : 0,
        likedByMe: Boolean(reactionStats && reactionStats.myReaction === 'like'),
        reactionCount: reactionStats ? reactionStats.reactionCount : 0,
        reactionCounts: reactionStats ? reactionStats.reactionCounts : emptyReactionCounts(),
        myReaction: reactionStats ? reactionStats.myReaction : null,
        commentCount: commentsByPostId.get(String(post._id))?.count || 0,
        latestComment: serializeLatestComment(
          commentsByPostId.get(String(post._id))?.latestComment || null,
        ),
        viewerId: req.user._id,
      });
    }),
    hasMore,
    nextCursor: hasMore
      ? encodeFeedCursor(visiblePosts[visiblePosts.length - 1], mode)
      : null,
  });
});

const getPost = asyncHandler(async (req, res) => {
  const visible = await findVisiblePost(req, req.params.postId);
  if (visible.error) return res.status(visible.status).json({ error: visible.error });

  const [author, authorProfile, reactionRows, commentCounts] = await Promise.all([
    User.findOne({ _id: visible.post.authorUserId, isActive: true }).select('name').lean(),
    Profile.findOne({ userId: visible.post.authorUserId })
      .select('photoUrl photoFileNames city identityVerificationStatus faceVerifiedAt')
      .lean(),
    PostLike.aggregate([
      { $match: { postId: visible.post._id } },
      {
        $group: {
          _id: {
            postId: '$postId',
            reaction: { $ifNull: ['$reaction', 'like'] },
          },
          count: { $sum: 1 },
          reactedByMe: { $max: { $cond: [{ $eq: ['$userId', req.user._id] }, 1, 0] } },
        },
      },
    ]),
    countVisibleComments([visible.post._id], visible.blockedUserIds),
  ]);
  if (!author) return res.status(404).json({ error: 'That post is no longer available.' });

  const reactionStats = groupReactionStats(reactionRows, [visible.post._id])
    .get(String(visible.post._id));
  const commentStats = commentCounts[0];
  const post = {
    ...visible.post,
    authorId: author._id,
    authorName: author.name,
    authorPhotoUrl: authorProfile && authorProfile.photoUrl,
    authorPhotoFileNames: authorProfile && authorProfile.photoFileNames,
    authorCity: authorProfile && authorProfile.city,
    authorIdentityVerificationStatus: authorProfile && authorProfile.identityVerificationStatus,
    authorFaceVerifiedAt: authorProfile && authorProfile.faceVerifiedAt,
  };
  res.set('Cache-Control', 'private, no-store');
  res.json({
    post: serializePost(post, {
      likeCount: reactionStats ? reactionStats.reactionCounts.like : 0,
      likedByMe: Boolean(reactionStats && reactionStats.myReaction === 'like'),
      reactionCount: reactionStats ? reactionStats.reactionCount : 0,
      reactionCounts: reactionStats ? reactionStats.reactionCounts : emptyReactionCounts(),
      myReaction: reactionStats ? reactionStats.myReaction : null,
      commentCount: commentStats ? commentStats.count : 0,
      latestComment: serializeLatestComment(commentStats && commentStats.latestComment),
      viewerId: req.user._id,
    }),
  });
});

const createPost = asyncHandler(async (req, res) => {
  const content = parsePostContent(req.body && req.body.content);
  if (content.error) return res.status(400).json({ error: content.error });
  const audience = parsePostAudience(req.body && req.body.audience);
  if (audience.error) return res.status(400).json({ error: audience.error });
  const uploadedImages = getUploadedPostImages(req);
  if (uploadedImages.length > MAX_POST_IMAGES) {
    return res.status(400).json({ error: 'Choose up to five photos per post.' });
  }
  if (!content.value && !uploadedImages.length) {
    return res.status(400).json({ error: 'Add a note or choose a photo to share.' });
  }

  const imageFileNames = [];
  let post;
  try {
    for (const image of uploadedImages) {
      imageFileNames.push(await storePostImage(image));
    }
    post = await Post.create({
      authorUserId: req.user._id,
      content: content.value,
      audience: audience.value,
      imageFileName: imageFileNames[0] || '',
      imageFileNames,
    });
  } catch (error) {
    if (imageFileNames.length) {
      try {
        await removePostImages(imageFileNames);
      } catch (cleanupError) {
        console.error('Unable to remove an unused post image:', cleanupError.message);
      }
    }
    throw error;
  }
  const author = await getAuthorSummary(req.user);
  emitToMembers(req, 'feed:updated', { type: 'post-created', postId: String(post._id) });
  emitToAdmin(req, 'feed:updated', { type: 'post-created', postId: String(post._id) });
  return res.status(201).json({
    post: serializePost({
      _id: post._id,
      authorId: req.user._id,
      authorName: author.name,
      authorPhotoUrl: author.photoUrl,
      authorCity: author.city,
      authorIdentityVerified: author.identityVerified,
      authorFaceVerifiedAt: author.selfieVerified,
      content: post.content,
      audience: post.audience,
      imageFileName: post.imageFileName,
      imageFileNames: getPostImageFileNames(post),
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
    }, { viewerId: req.user._id }),
  });
});

const updatePost = asyncHandler(async (req, res) => {
  const postId = toObjectId(req.params.postId);
  if (!postId) return res.status(400).json({ error: 'That post is not available.' });

  const post = await Post.findOne({
    _id: postId,
    authorUserId: req.user._id,
    deletedAt: null,
  }).lean();
  if (!post) return res.status(404).json({ error: 'That post is no longer available.' });

  const hasContent = Object.prototype.hasOwnProperty.call(req.body || {}, 'content');
  const hasAudience = Object.prototype.hasOwnProperty.call(req.body || {}, 'audience');
  const content = hasContent ? parsePostContent(req.body.content) : { value: post.content };
  if (content.error) return res.status(400).json({ error: content.error });
  const audience = hasAudience ? parsePostAudience(req.body.audience) : { value: post.audience || 'all' };
  if (audience.error) return res.status(400).json({ error: audience.error });
  const removeImage = parseRemoveImageFlag(req.body && req.body.removeImage);
  if (removeImage.error) return res.status(400).json({ error: removeImage.error });
  const uploadedImages = getUploadedPostImages(req);
  const previousImageFileNames = getPostImageFileNames(post);
  const keptIndexes = parseKeptPostImageIndexes(
    req.body && req.body.keepImageIndexes,
    previousImageFileNames.length,
  );
  if (keptIndexes.error) return res.status(400).json({ error: keptIndexes.error });
  if (uploadedImages.length > MAX_POST_IMAGES) {
    return res.status(400).json({ error: 'Choose up to five photos per post.' });
  }
  if (removeImage.value && (uploadedImages.length || keptIndexes.value !== null)) {
    return res.status(400).json({ error: 'Choose which photos to keep or remove, not both.' });
  }
  if (
    !hasContent
    && !hasAudience
    && !uploadedImages.length
    && !removeImage.value
    && keptIndexes.value === null
  ) {
    return res.status(400).json({ error: 'Make a change before saving your post.' });
  }

  const newImageFileNames = [];
  try {
    let retainedImageFileNames = previousImageFileNames;
    if (keptIndexes.value !== null) {
      retainedImageFileNames = previousImageFileNames
        .filter((_, index) => keptIndexes.value.includes(index));
    } else if (uploadedImages.length || removeImage.value) {
      retainedImageFileNames = [];
    }
    if (retainedImageFileNames.length + uploadedImages.length > MAX_POST_IMAGES) {
      return res.status(400).json({ error: 'Choose up to five photos per post.' });
    }
    if (
      keptIndexes.value !== null
      && uploadedImages.length
      && await hasDuplicatePostImageContent(uploadedImages, retainedImageFileNames)
    ) {
      return res.status(400).json({ error: 'A selected photo is already included in this post.' });
    }
    for (const image of uploadedImages) {
      newImageFileNames.push(await storePostImage(image));
    }
    const imageFileNames = [...retainedImageFileNames, ...newImageFileNames];
    if (!content.value && !imageFileNames.length) {
      await removePostImages(newImageFileNames);
      return res.status(400).json({ error: 'A post needs a note or a photo.' });
    }

    const updates = {
      content: content.value,
      imageFileName: imageFileNames[0] || '',
      imageFileNames,
    };
    if (hasAudience) updates.audience = audience.value;
    const updated = await Post.findOneAndUpdate(
      { _id: postId, authorUserId: req.user._id, deletedAt: null },
      { $set: updates },
      { returnDocument: 'after', runValidators: true },
    ).lean();
    if (!updated) {
      await removePostImages(newImageFileNames);
      return res.status(404).json({ error: 'That post is no longer available.' });
    }
    const removedImageFileNames = previousImageFileNames.filter((fileName) => !imageFileNames.includes(fileName));
    if (removedImageFileNames.length) {
      try {
        await removePostImages(removedImageFileNames);
      } catch (cleanupError) {
        console.error('Unable to remove the previous post image:', cleanupError.message);
      }
    }
    emitToMembers(req, 'feed:updated', { type: 'post-updated', postId: String(updated._id) });
    emitToAdmin(req, 'feed:updated', { type: 'post-updated', postId: String(updated._id) });
    return res.json({
      post: {
        id: String(updated._id),
        content: updated.content,
        imageUrl: serializePost(updated).imageUrl,
        imageUrls: serializePost(updated).imageUrls,
        audience: updated.audience || 'all',
        updatedAt: updated.updatedAt,
      },
    });
  } catch (error) {
    if (newImageFileNames.length) {
      try {
        await removePostImages(newImageFileNames);
      } catch (cleanupError) {
        console.error('Unable to remove an unused post image:', cleanupError.message);
      }
    }
    throw error;
  }
});

const deletePost = asyncHandler(async (req, res) => {
  const postId = toObjectId(req.params.postId);
  if (!postId) return res.status(400).json({ error: 'That post is not available.' });
  const post = await Post.findOne({
    _id: postId,
    authorUserId: req.user._id,
    deletedAt: null,
  }).lean();
  if (!post) return res.status(404).json({ error: 'That post is no longer available.' });

  const deletedAt = new Date();
  const result = await Post.updateOne(
    { _id: postId, authorUserId: req.user._id, deletedAt: null },
    { $set: { deletedAt, content: '', imageFileName: '', imageFileNames: [] } },
  );
  if (!result.matchedCount) return res.status(404).json({ error: 'That post is no longer available.' });

  await Promise.all([
    PostLike.deleteMany({ postId }),
    Comment.deleteMany({ postId }),
    removePostImages(getPostImageFileNames(post)),
  ]);
  emitToMembers(req, 'feed:updated', { type: 'post-deleted', postId: String(postId) });
  emitToAdmin(req, 'feed:updated', { type: 'post-deleted', postId: String(postId) });
  res.json({ deleted: true });
});

const setPostReaction = asyncHandler(async (req, res) => {
  const parsed = parsePostReaction(req.body && req.body.reaction);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  return savePostReaction(req, res, parsed.value);
});

const removePostReaction = asyncHandler(async (req, res) => (
  removeReaction(req, res)
));

const likePost = asyncHandler(async (req, res) => savePostReaction(req, res, 'like'));

const unlikePost = asyncHandler(async (req, res) => removeReaction(req, res, true));

const listPostReactions = asyncHandler(async (req, res) => {
  const query = parsePageQuery(req.query, 30, 50);
  if (query.error) return res.status(400).json({ error: query.error });
  const visible = await findVisiblePost(req, req.params.postId);
  if (visible.error) return res.status(visible.status).json({ error: visible.error });
  const filter = {
    postId: visible.post._id,
    userId: { $nin: visible.blockedUserIds },
  };
  if (query.cursor) filter.$or = cursorMatch(query.cursor);
  const records = await PostLike.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(query.limit + 1)
    .lean();
  const hasMore = records.length > query.limit;
  const visibleRecords = records.slice(0, query.limit);
  const userIds = [...new Set(visibleRecords.map((record) => String(record.userId)))];
  const [users, profiles] = userIds.length
    ? await Promise.all([
      User.find({ _id: { $in: userIds }, isActive: true }).select('name').lean(),
      Profile.find({ userId: { $in: userIds } }).select('userId photoUrl photoFileNames').lean(),
    ])
    : [[], []];
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  const profilesByUserId = new Map(profiles.map((profile) => [String(profile.userId), profile]));
  const reactions = visibleRecords.flatMap((record) => {
    const user = usersById.get(String(record.userId));
    if (!user) return [];
    const profile = profilesByUserId.get(String(record.userId));
    const reaction = POST_REACTIONS.includes(record.reaction) ? record.reaction : 'like';
    return [{
      id: String(record._id),
      name: user.name,
      photoUrl: profile
        ? primaryProfilePhotoUrl(record.userId, profile.photoFileNames, profile.photoUrl)
        : '',
      reaction,
      createdAt: record.createdAt,
    }];
  });
  res.set('Cache-Control', 'private, no-store');
  res.json({
    reactions,
    hasMore,
    nextCursor: hasMore ? encodeCursor(visibleRecords[visibleRecords.length - 1]) : null,
  });
});

async function savePostReaction(req, res, reaction) {
  const visible = await findVisiblePost(req, req.params.postId);
  if (visible.error) return res.status(visible.status).json({ error: visible.error });
  const filter = { postId: visible.post._id, userId: req.user._id };
  let result;
  try {
    result = await PostLike.updateOne(
      filter,
      {
        $set: { reaction },
        $setOnInsert: { postId: visible.post._id, userId: req.user._id },
      },
      { upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    await PostLike.updateOne(filter, { $set: { reaction } }, { runValidators: true });
    result = { upsertedCount: 0 };
  }

  const stats = await readPostReactionStats(visible.post._id, req.user._id);
  if (result.upsertedCount || mongoose.connection.readyState === 1) {
    const actor = await getAuthorSummary(req.user);
    await notifyPostReaction({
      req,
      post: visible.post,
      actor: { _id: req.user._id, name: actor.name, photoUrl: actor.photoUrl },
      reaction,
    });
  }
  emitToMembers(req, 'feed:updated', {
    type: 'post-reaction',
    postId: String(visible.post._id),
  });
  res.json({
    ...stats,
    liked: stats.myReaction === 'like',
    likeCount: stats.reactionCounts.like,
  });
}

async function removeReaction(req, res, onlyLike = false) {
  const visible = await findVisiblePost(req, req.params.postId);
  if (visible.error) return res.status(visible.status).json({ error: visible.error });
  const filter = { postId: visible.post._id, userId: req.user._id };
  if (onlyLike) {
    filter.$or = [{ reaction: 'like' }, { reaction: { $exists: false } }];
  }
  await PostLike.deleteOne(filter);
  const stats = await readPostReactionStats(visible.post._id, req.user._id);
  emitToMembers(req, 'feed:updated', {
    type: 'post-reaction',
    postId: String(visible.post._id),
  });
  res.json({
    ...stats,
    liked: false,
    likeCount: stats.reactionCounts.like,
  });
}

async function notifyPostOwnerOfReaction(req, post, reaction) {
  const ownerId = post.authorUserId;
  const ownerProfile = await Profile.findOne({ userId: ownerId })
    .select('inAppNotifications')
    .lean();
  if (ownerProfile && ownerProfile.inAppNotifications === false) return;
  await Notification.create({
    audience: 'selected',
    recipientUserId: ownerId,
    title: 'Someone reacted to your post',
    body: `Someone reacted ${POST_REACTION_LABELS[reaction]} to your post.`,
    type: 'system',
    createdBy: req.user._id,
  });
  emitToUser(req, ownerId, 'notification:created', { type: 'system' });
}

async function readPostReactionStats(postId, userId) {
  const rows = await PostLike.aggregate([
    { $match: { postId } },
    {
      $group: {
        _id: { postId: '$postId', reaction: { $ifNull: ['$reaction', 'like'] } },
        count: { $sum: 1 },
        reactedByMe: {
          $max: { $cond: [{ $eq: ['$userId', userId] }, 1, 0] },
        },
      },
    },
  ]);
  return groupReactionStats(rows, [postId]).get(String(postId));
}

function groupReactionStats(rows, postIds) {
  const statsByPostId = new Map(
    postIds.map((postId) => [String(postId), {
      reactionCount: 0,
      reactionCounts: emptyReactionCounts(),
      myReaction: null,
    }]),
  );
  rows.forEach((row) => {
    const postId = String(row._id.postId);
    if (!statsByPostId.has(postId)) {
      statsByPostId.set(postId, {
        reactionCount: 0,
        reactionCounts: emptyReactionCounts(),
        myReaction: null,
      });
    }
    const stats = statsByPostId.get(postId);
    const reaction = POST_REACTIONS.includes(row._id.reaction) ? row._id.reaction : 'like';
    stats.reactionCount += row.count;
    stats.reactionCounts[reaction] += row.count;
    if (row.reactedByMe) stats.myReaction = reaction;
  });
  return statsByPostId;
}

function emptyReactionCounts() {
  return Object.fromEntries(POST_REACTIONS.map((reaction) => [reaction, 0]));
}

function parsePostReaction(value) {
  if (!POST_REACTIONS.includes(value)) {
    return { error: 'Choose one of the available reactions.' };
  }
  return { value };
}

const listComments = asyncHandler(async (req, res) => {
  const query = parsePageQuery(req.query, 20, 50);
  if (query.error) return res.status(400).json({ error: query.error });
  const visible = await findVisiblePost(req, req.params.postId);
  if (visible.error) return res.status(visible.status).json({ error: visible.error });

  const match = {
    postId: visible.post._id,
    parentCommentId: null,
    deletedAt: null,
    authorUserId: { $nin: visible.blockedUserIds },
  };
  if (query.cursor) match.$or = cursorMatch(query.cursor);
  const comments = await aggregateCommentPage(match, query.limit);
  const hasMore = comments.length > query.limit;
  const visibleComments = comments.slice(0, query.limit);
  const nextCursor = hasMore ? encodeCursor(visibleComments[visibleComments.length - 1]) : null;
  const targetCommentId = req.query.targetCommentId ? toObjectId(req.query.targetCommentId) : null;
  if (req.query.targetCommentId && !targetCommentId) {
    return res.status(400).json({ error: 'That comment is not available.' });
  }
  if (targetCommentId && !visibleComments.some((comment) => comment._id.equals(targetCommentId))) {
    const [targetComment] = await aggregateCommentPage({
      _id: targetCommentId,
      postId: visible.post._id,
      parentCommentId: null,
      deletedAt: null,
      authorUserId: { $nin: visible.blockedUserIds },
    }, 1);
    if (targetComment) visibleComments.push(targetComment);
  }
  const replyCounts = await countVisibleReplies(
    visibleComments.map((comment) => comment._id),
    visible.blockedUserIds,
  );
  const replyCountsById = new Map(replyCounts.map((item) => [String(item._id), item.count]));
  const commentIds = visibleComments.map((c) => c._id);
  const [commentLikeCounts, viewerCommentLikes] = commentIds.length
    ? await Promise.all([
      CommentLike.aggregate([
        { $match: { commentId: { $in: commentIds } } },
        { $group: { _id: '$commentId', count: { $sum: 1 } } },
      ]),
      CommentLike.find({ commentId: { $in: commentIds }, userId: req.user._id }).select('commentId').lean(),
    ])
    : [[], []];
  const likeCountById = new Map(commentLikeCounts.map((item) => [String(item._id), item.count]));
  const likedCommentIds = new Set(viewerCommentLikes.map((item) => String(item.commentId)));
  res.json({
    comments: visibleComments.map((comment) => ({
      ...serializeComment(comment, req.user._id),
      replyCount: replyCountsById.get(String(comment._id)) || 0,
      likeCount: likeCountById.get(String(comment._id)) || 0,
      likedByMe: likedCommentIds.has(String(comment._id)),
    })),
    hasMore,
    nextCursor,
  });
});

const listReplies = asyncHandler(async (req, res) => {
  const query = parsePageQuery(req.query, 10, 30);
  if (query.error) return res.status(400).json({ error: query.error });
  const parentId = toObjectId(req.params.commentId);
  if (!parentId) return res.status(400).json({ error: 'That comment is not available.' });
  const parent = await Comment.findOne({
    _id: parentId,
    deletedAt: null,
  }).lean();
  if (!parent) return res.status(404).json({ error: 'That comment is no longer available.' });
  if (parent.parentCommentId) {
    return res.status(400).json({ error: 'Replies must stay in the original comment thread.' });
  }

  const visible = await findVisiblePost(req, parent.postId);
  if (visible.error) return res.status(visible.status).json({ error: visible.error });
  const parentAuthorIsActive = await User.exists({ _id: parent.authorUserId, isActive: true });
  if (!parentAuthorIsActive || isBlocked(visible.blockedUserIds, parent.authorUserId)) {
    return res.status(404).json({ error: 'That comment is no longer available.' });
  }
  const match = {
    postId: visible.post._id,
    parentCommentId: parent._id,
    deletedAt: null,
    authorUserId: { $nin: visible.blockedUserIds },
  };
  if (query.cursor) match.$or = cursorMatch(query.cursor);
  const replies = await aggregateCommentPage(match, query.limit);
  const hasMore = replies.length > query.limit;
  const visibleReplies = replies.slice(0, query.limit);
  const nextCursor = hasMore ? encodeCursor(visibleReplies[visibleReplies.length - 1]) : null;
  const targetReplyId = req.query.targetReplyId ? toObjectId(req.query.targetReplyId) : null;
  if (req.query.targetReplyId && !targetReplyId) {
    return res.status(400).json({ error: 'That reply is not available.' });
  }
  if (targetReplyId && !visibleReplies.some((reply) => reply._id.equals(targetReplyId))) {
    const [targetReply] = await aggregateCommentPage({
      _id: targetReplyId,
      postId: visible.post._id,
      parentCommentId: parent._id,
      deletedAt: null,
      authorUserId: { $nin: visible.blockedUserIds },
    }, 1);
    if (targetReply) visibleReplies.push(targetReply);
  }
  const replyIds = visibleReplies.map((reply) => reply._id);
  const [likeCounts, viewerLikes] = replyIds.length
    ? await Promise.all([
      CommentLike.aggregate([
        { $match: { commentId: { $in: replyIds } } },
        { $group: { _id: '$commentId', count: { $sum: 1 } } },
      ]),
      CommentLike.find({ commentId: { $in: replyIds }, userId: req.user._id }).select('commentId').lean(),
    ])
    : [[], []];
  const likeCountById = new Map(likeCounts.map((item) => [String(item._id), item.count]));
  const likedReplyIds = new Set(viewerLikes.map((item) => String(item.commentId)));
  res.json({
    replies: visibleReplies.map((reply) => ({
      ...serializeComment(reply, req.user._id),
      likeCount: likeCountById.get(String(reply._id)) || 0,
      likedByMe: likedReplyIds.has(String(reply._id)),
    })),
    hasMore,
    nextCursor,
  });
});

const createComment = asyncHandler(async (req, res) => {
  const visible = await findVisiblePost(req, req.params.postId);
  if (visible.error) return res.status(visible.status).json({ error: visible.error });
  const content = parseCommentContent(req.body && req.body.content);
  if (content.error) return res.status(400).json({ error: content.error });

  let parent = null;
  let replyToComment = null;
  if ((!req.body.parentCommentId || req.body.parentCommentId === '')
    && req.body.replyToCommentId) {
    return res.status(400).json({ error: 'Choose the original comment thread before replying.' });
  }
  if (req.body.parentCommentId !== undefined && req.body.parentCommentId !== '') {
    const parentId = toObjectId(req.body.parentCommentId);
    if (!parentId) return res.status(400).json({ error: 'Choose a valid comment to reply to.' });
    parent = await Comment.findOne({
      _id: parentId,
      postId: visible.post._id,
      deletedAt: null,
    }).lean();
    if (!parent || isBlocked(visible.blockedUserIds, parent.authorUserId)) {
      return res.status(404).json({ error: 'That comment is no longer available.' });
    }
    if (parent.parentCommentId) {
      return res.status(400).json({ error: 'Replies must stay in the original comment thread.' });
    }
    const parentAuthorIsActive = await User.exists({ _id: parent.authorUserId, isActive: true });
    if (!parentAuthorIsActive) return res.status(404).json({ error: 'That comment is no longer available.' });

    const replyToCommentId = req.body.replyToCommentId
      ? toObjectId(req.body.replyToCommentId)
      : parent._id;
    if (!replyToCommentId) return res.status(400).json({ error: 'Choose a valid comment to reply to.' });
    replyToComment = replyToCommentId.equals(parent._id)
      ? parent
      : await Comment.findOne({
        _id: replyToCommentId,
        postId: visible.post._id,
        parentCommentId: parent._id,
        deletedAt: null,
      }).lean();
    if (!replyToComment || isBlocked(visible.blockedUserIds, replyToComment.authorUserId)) {
      return res.status(404).json({ error: 'That reply is no longer available.' });
    }
    const replyTargetAuthorIsActive = await User.exists({ _id: replyToComment.authorUserId, isActive: true });
    if (!replyTargetAuthorIsActive) return res.status(404).json({ error: 'That reply is no longer available.' });
  }

  const comment = await Comment.create({
    postId: visible.post._id,
    authorUserId: req.user._id,
    parentCommentId: parent ? parent._id : null,
    replyToCommentId: replyToComment ? replyToComment._id : null,
    content: content.value,
  });
  const author = await getAuthorSummary(req.user);
  await notifyPostComment({
    req,
    post: visible.post,
    comment,
    parentComment: parent,
    replyToComment,
    actor: { _id: req.user._id, name: author.name, photoUrl: author.photoUrl },
  });
  emitToMembers(req, 'feed:updated', { type: 'comment-created', postId: String(comment.postId) });
  res.status(201).json({
    comment: {
      id: String(comment._id),
      postId: String(comment.postId),
      parentCommentId: comment.parentCommentId ? String(comment.parentCommentId) : null,
      replyToCommentId: comment.replyToCommentId ? String(comment.replyToCommentId) : null,
      author,
      content: comment.content,
      createdAt: comment.createdAt,
      replyCount: 0,
      likeCount: 0,
      likedByMe: false,
      canEdit: true,
    },
  });
});

const updateComment = asyncHandler(async (req, res) => {
  const commentId = toObjectId(req.params.commentId);
  if (!commentId) return res.status(400).json({ error: 'That comment is not available.' });
  const content = parseCommentContent(req.body && req.body.content);
  if (content.error) return res.status(400).json({ error: content.error });
  const comment = await Comment.findOne({ _id: commentId, deletedAt: null }).lean();
  if (!comment || String(comment.authorUserId) !== String(req.user._id)) {
    return res.status(404).json({ error: 'That comment is no longer available.' });
  }
  const visible = await findVisiblePost(req, comment.postId);
  if (visible.error || isBlocked(visible.blockedUserIds, comment.authorUserId)) {
    return res.status(404).json({ error: 'That comment is no longer available.' });
  }
  if (comment.parentCommentId) {
    const parent = await Comment.findOne({
      _id: comment.parentCommentId,
      postId: comment.postId,
      deletedAt: null,
    }).lean();
    if (!parent || parent.parentCommentId) {
      return res.status(404).json({ error: 'That comment is no longer available.' });
    }
  }

  const updated = await Comment.findOneAndUpdate(
    { _id: commentId, authorUserId: req.user._id, deletedAt: null },
    { $set: { content: content.value } },
    { new: true, runValidators: true },
  ).lean();
  if (!updated) return res.status(404).json({ error: 'That comment is no longer available.' });
  emitToMembers(req, 'feed:updated', {
    type: 'comment-updated',
    postId: String(updated.postId),
    commentId: String(updated._id),
  });
  res.json({
    comment: {
      id: String(updated._id),
      content: updated.content,
      updatedAt: updated.updatedAt,
    },
  });
});

const deleteComment = asyncHandler(async (req, res) => {
  const commentId = toObjectId(req.params.commentId);
  if (!commentId) return res.status(400).json({ error: 'That comment is not available.' });
  const comment = await Comment.findOne({ _id: commentId, deletedAt: null }).lean();
  if (!comment || String(comment.authorUserId) !== String(req.user._id)) {
    return res.status(404).json({ error: 'That comment is no longer available.' });
  }
  const visible = await findVisiblePost(req, comment.postId);
  if (visible.error || isBlocked(visible.blockedUserIds, comment.authorUserId)) {
    return res.status(404).json({ error: 'That comment is no longer available.' });
  }
  if (comment.parentCommentId) {
    const parent = await Comment.findOne({
      _id: comment.parentCommentId,
      postId: comment.postId,
      deletedAt: null,
    }).lean();
    if (!parent || parent.parentCommentId) {
      return res.status(404).json({ error: 'That comment is no longer available.' });
    }
  }

  const commentIds = [comment._id];
  if (!comment.parentCommentId) {
    const replies = await Comment.find({
      parentCommentId: comment._id,
      postId: comment.postId,
      deletedAt: null,
    }).select('_id').lean();
    commentIds.push(...replies.map((reply) => reply._id));
  }
  const deletedAt = new Date();
  await Comment.updateMany(
    { _id: { $in: commentIds }, deletedAt: null },
    { $set: { deletedAt } },
  );
  await CommentLike.deleteMany({ commentId: { $in: commentIds } });
  emitToMembers(req, 'feed:updated', {
    type: 'comment-deleted',
    postId: String(comment.postId),
    commentId: String(comment._id),
  });
  res.json({ deleted: true, deletedIds: commentIds.map(String) });
});

const reportPost = asyncHandler(async (req, res) => {
  const visible = await findVisiblePost(req, req.params.postId);
  if (visible.error) return res.status(visible.status).json({ error: visible.error });
  if (String(visible.post.authorUserId) === String(req.user._id)) {
    return res.status(400).json({ error: 'You cannot report your own post.' });
  }
  const reason = req.body && req.body.reason;
  if (!isReportReason(reason)) {
    return res.status(400).json({ error: 'Choose a reason for your report.' });
  }
  const details = parseReportDetails(req.body && req.body.details);
  if (details.error) return res.status(400).json({ error: details.error });
  try {
    await Report.create({
      reporterUserId: req.user._id,
      targetType: 'post',
      targetId: visible.post._id,
      reason,
      details: details.value,
    });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'You have already reported this post.' });
    throw error;
  }
  emitToAdmin(req, 'admin:report-updated', { targetType: 'post', targetId: String(visible.post._id) });
  res.status(201).json({ reported: true });
});

const reportComment = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.commentId)) {
    return res.status(400).json({ error: 'That comment is not available.' });
  }
  const comment = await Comment.findOne({ _id: req.params.commentId, deletedAt: null }).lean();
  if (!comment) return res.status(404).json({ error: 'That comment is no longer available.' });
  const visible = await findVisiblePost(req, comment.postId);
  if (visible.error) return res.status(visible.status).json({ error: 'That comment is no longer available.' });
  if (String(comment.authorUserId) === String(req.user._id)) {
    return res.status(400).json({ error: 'You cannot report your own comment.' });
  }
  const reason = req.body && req.body.reason;
  if (!isReportReason(reason)) {
    return res.status(400).json({ error: 'Choose a reason for your report.' });
  }
  const details = parseReportDetails(req.body && req.body.details);
  if (details.error) return res.status(400).json({ error: details.error });
  try {
    await Report.create({
      reporterUserId: req.user._id,
      targetType: 'comment',
      targetId: comment._id,
      reason,
      details: details.value,
    });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'You have already reported this comment.' });
    throw error;
  }
  emitToAdmin(req, 'admin:report-updated', { targetType: 'comment', targetId: String(comment._id) });
  res.status(201).json({ reported: true });
});

const servePostImage = asyncHandler(async (req, res, next) => {
  const visible = await findVisiblePost(req, req.params.postId);
  if (visible.error) return res.status(visible.status).json({ error: visible.error });
  const imageFileNames = getPostImageFileNames(visible.post);
  const imageIndex = req.params.imageIndex === undefined ? 0 : Number(req.params.imageIndex);
  const imageFileName = getPostImageFileName(visible.post, req.params.imageIndex);
  if (!Number.isSafeInteger(imageIndex) || imageIndex < 0 || imageIndex >= imageFileNames.length || !imageFileName) {
    return res.status(404).json({ error: 'That post photo is not available.' });
  }
  const imagePath = resolvePostImagePath(imageFileName);
  res.set('Cache-Control', 'private, no-store');
  res.sendFile(imagePath, { dotfiles: 'deny' }, (error) => {
    if (error) next(error);
  });
});

async function findVisiblePost(req, postIdValue) {
  const postId = toObjectId(postIdValue);
  if (!postId) return { status: 400, error: 'That post is not available.' };
  const post = await Post.findOne({ _id: postId, deletedAt: null }).lean();
  if (!post) return { status: 404, error: 'That post is no longer available.' };
  const [blockedUserIds, authorIsActive] = await Promise.all([
    getBlockedUserIds(req.user),
    User.exists({ _id: post.authorUserId, isActive: true }),
  ]);
  if (!authorIsActive || isBlocked(blockedUserIds, post.authorUserId)) {
    return { status: 404, error: 'That post is no longer available.' };
  }
  if (String(post.authorUserId) !== String(req.user._id)) {
    if (post.audience === 'private') {
      return { status: 404, error: 'That post is no longer available.' };
    }
    if (post.audience === 'matches') {
      const mutualMatch = await Match.exists({
        $or: [
          { userA: req.user._id, userB: post.authorUserId },
          { userA: post.authorUserId, userB: req.user._id },
        ],
      });
      if (!mutualMatch) return { status: 404, error: 'That post is no longer available.' };
    }
  }
  return { post, blockedUserIds };
}

async function getBlockedUserIds(user) {
  const blockedByUserIds = await User.find({ blockedUserIds: user._id }).distinct('_id');
  const uniqueIds = new Map();
  [...(user.blockedUserIds || []), ...blockedByUserIds].forEach((id) => {
    uniqueIds.set(String(id), id);
  });
  return [...uniqueIds.values()];
}

async function getMatchedUserIds(userId) {
  const matches = await Match.find({
    $or: [{ userA: userId }, { userB: userId }],
  }).select('userA userB').lean();
  return matches.map((match) => (
    String(match.userA) === String(userId) ? match.userB : match.userA
  ));
}

function isBlocked(blockedUserIds, userId) {
  return blockedUserIds.some((blockedId) => String(blockedId) === String(userId));
}

function parsePageQuery(query, defaultLimit, maxLimit) {
  const rawLimit = query.limit;
  let limit = defaultLimit;
  if (rawLimit !== undefined) {
    if (typeof rawLimit !== 'string' || !/^\d+$/.test(rawLimit)) {
      return { error: `Choose a page size from 1 to ${maxLimit}.` };
    }
    limit = Number(rawLimit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > maxLimit) {
      return { error: `Choose a page size from 1 to ${maxLimit}.` };
    }
  }
  const cursor = decodeCursor(query.cursor);
  if (cursor.error) return cursor;
  return { limit, cursor: cursor.value };
}

function decodeCursor(value) {
  if (value === undefined || value === '') return { value: null };
  if (typeof value !== 'string' || value.length > 256 || !/^[a-zA-Z0-9_-]+$/.test(value)) {
    return { error: 'That feed page cursor is invalid.' };
  }
  try {
    const [dateValue, idValue, ...extra] = Buffer.from(value, 'base64url').toString('utf8').split('|');
    const date = new Date(dateValue);
    const id = toObjectId(idValue);
    if (extra.length || !id || !Number.isFinite(date.getTime())) {
      return { error: 'That feed page cursor is invalid.' };
    }
    return { value: { date, id } };
  } catch {
    return { error: 'That feed page cursor is invalid.' };
  }
}

function decodeForYouCursor(value) {
  if (value === undefined || value === '') return { value: null };
  if (typeof value !== 'string' || value.length > 256 || !/^[a-zA-Z0-9_-]+$/.test(value)) {
    return { error: 'That feed page cursor is invalid.' };
  }
  try {
    const [scoreValue, dateValue, idValue, ...extra] = Buffer.from(value, 'base64url')
      .toString('utf8')
      .split('|');
    const score = Number(scoreValue);
    const date = new Date(dateValue);
    const id = toObjectId(idValue);
    if (extra.length || !Number.isSafeInteger(score) || score < 0
      || !id || !Number.isFinite(date.getTime())) {
      return { error: 'That feed page cursor is invalid.' };
    }
    return { value: { score, date, id } };
  } catch {
    return { error: 'That feed page cursor is invalid.' };
  }
}

function cursorMatch(cursor) {
  return [
    { createdAt: { $lt: cursor.date } },
    { createdAt: cursor.date, _id: { $lt: cursor.id } },
  ];
}

function encodeCursor(record) {
  return Buffer.from(`${new Date(record.createdAt).toISOString()}|${record._id}`).toString('base64url');
}

function encodeFeedCursor(record, mode) {
  if (mode === 'recent') return encodeCursor(record);
  return Buffer.from(
    `${Math.max(0, Math.round(record.rankScore || 0))}|${new Date(record.createdAt).toISOString()}|${record._id}`,
  ).toString('base64url');
}

function toObjectId(value) {
  return mongoose.isValidObjectId(value) ? new mongoose.Types.ObjectId(value) : null;
}

function parsePostContent(value) {
  if (value === undefined) return { value: '' };
  if (typeof value !== 'string') return { error: 'Post text must be plain text.' };
  const content = value.trim();
  if (content.length > 1000) return { error: 'Posts can be up to 1000 characters.' };
  return { value: content };
}

function parsePostAudience(value) {
  if (value === undefined || value === '' || value === 'all') return { value: 'all' };
  if (value === 'matches' || value === 'private') return { value };
  return { error: 'Choose who can see this post.' };
}

function parseCommentContent(value) {
  if (typeof value !== 'string') return { error: 'Write a comment before sending.' };
  const content = value.trim();
  if (!content || content.length > 500) {
    return { error: 'Comments must be between 1 and 500 characters.' };
  }
  return { value: content };
}

function parseReportDetails(value) {
  if (value === undefined) return { value: '' };
  if (typeof value !== 'string') return { error: 'Report details must be plain text.' };
  const details = value.trim();
  if (details.length > 500) return { error: 'Report details can be up to 500 characters.' };
  return { value: details };
}

function parseRemoveImageFlag(value) {
  if (value === undefined || value === false || value === 'false') return { value: false };
  if (value === true || value === 'true') return { value: true };
  return { error: 'Choose whether to remove the current photo.' };
}

function serializePost(post, {
  likeCount = 0,
  likedByMe = false,
  reactionCount = 0,
  reactionCounts = emptyReactionCounts(),
  myReaction = null,
  commentCount = 0,
  latestComment = null,
  viewerId,
} = {}) {
  const id = String(post._id);
  const imageUrls = getPostImageFileNames(post)
    .map((fileName, imageIndex) => `/api/feed/posts/${id}/images/${imageIndex}`);
  return {
    id,
    author: {
      id: String(post.authorId || post.authorUserId),
      name: post.authorName || '',
      photoUrl: primaryProfilePhotoUrl(
        post.authorId || post.authorUserId,
        post.authorPhotoFileNames,
        post.authorPhotoUrl,
      ),
      city: post.authorCity || '',
      identityVerified: Boolean(
        post.authorIdentityVerified
        || (post.authorFaceVerifiedAt && post.authorIdentityVerificationStatus === 'approved'),
      ),
      selfieVerified: Boolean(post.authorFaceVerifiedAt),
    },
    content: post.content || '',
    audience: post.audience || 'all',
    imageUrl: imageUrls[0] || '',
    imageUrls,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    likeCount,
    likedByMe,
    reactionCount,
    reactionCounts,
    myReaction,
    commentCount,
    latestComment,
    canEdit: Boolean(viewerId && String(post.authorId || post.authorUserId) === String(viewerId)),
  };
}

function removePostImages(imageFileNames) {
  return Promise.all(imageFileNames.map(removePostImage));
}

async function hasDuplicatePostImageContent(uploadedImages, retainedImageFileNames) {
  const fingerprints = new Set();
  for (const fileName of retainedImageFileNames) {
    const buffer = await readFile(resolvePostImagePath(fileName));
    fingerprints.add(createHash('sha256').update(buffer).digest('hex'));
  }
  for (const image of uploadedImages) {
    const fingerprint = createHash('sha256').update(image.buffer).digest('hex');
    if (fingerprints.has(fingerprint)) return true;
    fingerprints.add(fingerprint);
  }
  return false;
}

async function getAuthorSummary(user) {
  const profile = await Profile.findOne({ userId: user._id })
    .select('photoUrl photoFileNames city identityVerificationStatus faceVerifiedAt')
    .lean();
  return {
    id: String(user._id),
    name: user.name,
    photoUrl: profile
      ? primaryProfilePhotoUrl(user._id, profile.photoFileNames, profile.photoUrl)
      : '',
    city: profile ? profile.city || '' : '',
    identityVerified: isIdentityAndPhotoVerified(profile),
    selfieVerified: Boolean(profile && profile.faceVerifiedAt),
  };
}

async function countVisibleComments(postIds, blockedUserIds) {
  return Comment.aggregate([
    {
      $match: {
        postId: { $in: postIds },
        deletedAt: null,
        authorUserId: { $nin: blockedUserIds },
      },
    },
    {
      $lookup: {
        from: User.collection.name,
        localField: 'authorUserId',
        foreignField: '_id',
        as: 'author',
      },
    },
    { $unwind: '$author' },
    { $match: { 'author.isActive': true } },
    { $sort: { createdAt: -1, _id: -1 } },
    {
      $group: {
        _id: '$postId',
        count: { $sum: 1 },
        latestComment: {
          $first: {
            id: { $toString: '$_id' },
            authorId: '$authorUserId',
            authorName: '$author.name',
            content: '$content',
            createdAt: '$createdAt',
          },
        },
      },
    },
    {
      $lookup: {
        from: Profile.collection.name,
        localField: 'latestComment.authorId',
        foreignField: 'userId',
        as: 'latestAuthorProfile',
      },
    },
    { $unwind: { path: '$latestAuthorProfile', preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 1,
        count: 1,
        latestComment: {
          id: '$latestComment.id',
          author: {
            id: { $toString: '$latestComment.authorId' },
            name: '$latestComment.authorName',
            photoUrl: { $ifNull: ['$latestAuthorProfile.photoUrl', ''] },
            photoFileNames: { $ifNull: ['$latestAuthorProfile.photoFileNames', []] },
            identityVerified: {
              $and: [
                { $ne: ['$latestAuthorProfile.faceVerifiedAt', null] },
                { $eq: ['$latestAuthorProfile.identityVerificationStatus', 'approved'] },
              ],
            },
            selfieVerified: {
              $ne: [{ $ifNull: ['$latestAuthorProfile.faceVerifiedAt', null] }, null],
            },
          },
          content: '$latestComment.content',
          createdAt: '$latestComment.createdAt',
        },
      },
    },
  ]);
}

async function countVisibleReplies(commentIds, blockedUserIds) {
  if (!commentIds.length) return [];
  return Comment.aggregate([
    {
      $match: {
        parentCommentId: { $in: commentIds },
        deletedAt: null,
        authorUserId: { $nin: blockedUserIds },
      },
    },
    {
      $lookup: {
        from: User.collection.name,
        localField: 'authorUserId',
        foreignField: '_id',
        as: 'author',
      },
    },
    { $unwind: '$author' },
    { $match: { 'author.isActive': true } },
    { $group: { _id: '$parentCommentId', count: { $sum: 1 } } },
  ]);
}

async function aggregateCommentPage(match, limit) {
  return Comment.aggregate([
    { $match: match },
    {
      $lookup: {
        from: User.collection.name,
        localField: 'authorUserId',
        foreignField: '_id',
        as: 'author',
      },
    },
    { $unwind: '$author' },
    { $match: { 'author.isActive': true } },
    {
      $lookup: {
        from: Profile.collection.name,
        localField: 'authorUserId',
        foreignField: 'userId',
        as: 'authorProfile',
      },
    },
    { $unwind: { path: '$authorProfile', preserveNullAndEmptyArrays: true } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $limit: limit + 1 },
    {
      $lookup: {
        from: Comment.collection.name,
        let: { replyToId: '$replyToCommentId' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $ne: ['$$replyToId', null] },
                  { $eq: ['$_id', '$$replyToId'] },
                ],
              },
            },
          },
          { $limit: 1 },
        ],
        as: 'replyToComment',
      },
    },
    { $unwind: { path: '$replyToComment', preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: User.collection.name,
        localField: 'replyToComment.authorUserId',
        foreignField: '_id',
        as: 'replyToUser',
      },
    },
    { $unwind: { path: '$replyToUser', preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 1,
        postId: 1,
        parentCommentId: 1,
        replyToCommentId: 1,
        content: 1,
        createdAt: 1,
        authorId: '$author._id',
        authorName: '$author.name',
        authorPhotoUrl: { $ifNull: ['$authorProfile.photoUrl', ''] },
        authorPhotoFileNames: { $ifNull: ['$authorProfile.photoFileNames', []] },
        authorIdentityVerificationStatus: '$authorProfile.identityVerificationStatus',
        authorFaceVerifiedAt: '$authorProfile.faceVerifiedAt',
        replyTo: {
          $cond: [
            { $ne: ['$replyToCommentId', null] },
            { id: '$replyToUser._id', name: '$replyToUser.name' },
            null,
          ],
        },
      },
    },
  ]);
}

function serializeComment(comment, viewerId) {
  return {
    id: String(comment._id),
    postId: String(comment.postId),
    parentCommentId: comment.parentCommentId ? String(comment.parentCommentId) : null,
    replyToCommentId: comment.replyToCommentId ? String(comment.replyToCommentId) : null,
    replyTo: comment.replyTo || null,
    author: {
      id: String(comment.authorId),
      name: comment.authorName,
      photoUrl: primaryProfilePhotoUrl(
        comment.authorId,
        comment.authorPhotoFileNames,
        comment.authorPhotoUrl,
      ),
      identityVerified: Boolean(comment.authorFaceVerifiedAt && comment.authorIdentityVerificationStatus === 'approved'),
      selfieVerified: Boolean(comment.authorFaceVerifiedAt),
    },
    content: comment.content,
    createdAt: comment.createdAt,
    canEdit: Boolean(viewerId && String(comment.authorId) === String(viewerId)),
  };
}

function serializeLatestComment(comment) {
  if (!comment) return null;
  const { photoFileNames, ...author } = comment.author;
  return {
    ...comment,
    author: {
      ...author,
      photoUrl: primaryProfilePhotoUrl(author.id, photoFileNames, author.photoUrl),
    },
  };
}

const likeComment = asyncHandler(async (req, res) => {
  const commentId = toObjectId(req.params.commentId);
  if (!commentId) return res.status(400).json({ error: 'That comment is not available.' });
  const comment = await Comment.findOne({ _id: commentId, deletedAt: null }).lean();
  if (!comment) return res.status(404).json({ error: 'That comment is no longer available.' });
  const visible = await findVisiblePost(req, comment.postId);
  if (visible.error) return res.status(visible.status).json({ error: visible.error });
  if (isBlocked(visible.blockedUserIds, comment.authorUserId)) {
    return res.status(404).json({ error: 'That comment is no longer available.' });
  }
  try {
    await CommentLike.updateOne(
      { commentId: comment._id, userId: req.user._id },
      { $setOnInsert: { commentId: comment._id, userId: req.user._id } },
      { upsert: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  const [likeCount, actor] = await Promise.all([
    CommentLike.countDocuments({ commentId: comment._id }),
    getAuthorSummary(req.user),
  ]);
  await notifyCommentLike({
    req,
    comment,
    actor: { _id: req.user._id, name: actor.name, photoUrl: actor.photoUrl },
  });
  emitToMembers(req, 'feed:updated', { type: 'comment-like', postId: String(comment.postId) });
  res.json({ liked: true, likeCount });
});

const unlikeComment = asyncHandler(async (req, res) => {
  const commentId = toObjectId(req.params.commentId);
  if (!commentId) return res.status(400).json({ error: 'That comment is not available.' });
  const comment = await Comment.findOne({ _id: commentId, deletedAt: null }).lean();
  if (!comment) return res.status(404).json({ error: 'That comment is no longer available.' });
  await CommentLike.deleteOne({ commentId: comment._id, userId: req.user._id });
  const likeCount = await CommentLike.countDocuments({ commentId: comment._id });
  emitToMembers(req, 'feed:updated', { type: 'comment-like', postId: String(comment.postId) });
  res.json({ liked: false, likeCount });
});

module.exports = {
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
  parsePostReaction,
  reportComment,
  reportPost,
  removePostReaction,
  servePostImage,
  setPostReaction,
  updateComment,
  unlikeComment,
  unlikePost,
  updatePost,
};
