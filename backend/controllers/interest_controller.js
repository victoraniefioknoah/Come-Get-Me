// Builds privacy-filtered lists of profile views and incoming likes.
const Like = require('../models/like');
const Match = require('../models/match');
const Profile = require('../models/profile');
const ProfileView = require('../models/profile_view');
const User = require('../models/user');
const { asyncHandler, isIdentityAndPhotoVerified } = require('../utils/helpers');
const { emitBadgeCounts, getBadgeCounts } = require('../services/badge_counts_service');
const { primaryProfilePhotoUrl, publicProfilePhotoUrls } = require('../utils/profile_photo_urls');
const { getPremiumProfileFields } = require('../utils/premium_profile_fields');

const listInterests = asyncHandler(async (req, res) => {
  const query = parseInterestQuery(req.query);
  if (query.error) return res.status(400).json({ error: query.error });

  const [blockedByIds, ownProfile] = await Promise.all([
    User.find({ blockedUserIds: req.user._id }).distinct('_id'),
    query.filter === 'nearby'
      ? Profile.findOne({ userId: req.user._id }).select('city').lean()
      : null,
  ]);
  const excludedIds = [...new Map(
    [...(req.user.blockedUserIds || []), ...blockedByIds].map((id) => [String(id), id]),
  ).values()];
  const nearbyCity = ownProfile && typeof ownProfile.city === 'string'
    ? ownProfile.city.trim()
    : '';
  if (query.filter === 'nearby' && !nearbyCity) {
    return res.status(400).json({ error: 'Add a city to your profile to find nearby interest.' });
  }

  const pipeline = [
    { $match: { viewedUserId: req.user._id } },
    {
      $addFields: {
        personId: '$viewerUserId',
        eventType: { $literal: 'views' },
        eventAction: { $literal: 'view' },
        activityAt: '$lastViewedAt',
      },
    },
    {
      $unionWith: {
        coll: Like.collection.name,
        pipeline: [
          {
            $match: {
              targetUserId: req.user._id,
              action: { $in: ['like', 'super_like'] },
            },
          },
          {
            $addFields: {
              personId: '$userId',
              eventType: { $literal: 'likes' },
              eventAction: '$action',
              activityAt: '$createdAt',
            },
          },
        ],
      },
    },
    { $match: { personId: { $nin: excludedIds } } },
    {
      $lookup: {
        from: User.collection.name,
        localField: 'personId',
        foreignField: '_id',
        as: 'person',
      },
    },
    { $unwind: '$person' },
    { $match: { 'person.isActive': true } },
    {
      $lookup: {
        from: Profile.collection.name,
        localField: 'personId',
        foreignField: 'userId',
        as: 'profile',
      },
    },
    { $unwind: '$profile' },
    {
      $match: {
        'profile.discoverable': { $ne: false },
      },
    },
  ];

  if (query.filter === 'verified') {
    pipeline.push({ $match: { 'profile.faceVerifiedAt': { $ne: null } } });
  }
  if (query.filter === 'nearby') {
    pipeline.push({
      $match: {
        'profile.city': new RegExp(`^${escapeRegExp(nearbyCity)}$`, 'i'),
      },
    });
  }

  pipeline.push(
    { $sort: { activityAt: -1, _id: -1 } },
    {
      $group: {
        _id: '$personId',
        activityAt: { $max: '$activityAt' },
        hasViewed: { $max: { $cond: [{ $eq: ['$eventType', 'views'] }, 1, 0] } },
        hasLiked: { $max: { $cond: [{ $eq: ['$eventType', 'likes'] }, 1, 0] } },
        hasSuperLiked: {
          $max: {
            $cond: [
              { $and: [{ $eq: ['$eventType', 'likes'] }, { $eq: ['$eventAction', 'super_like'] }] },
              1,
              0,
            ],
          },
        },
        person: { $first: '$person' },
        profile: { $first: '$profile' },
      },
    },
    {
      $lookup: {
        from: Like.collection.name,
        let: { personId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$userId', req.user._id] },
                  { $eq: ['$targetUserId', '$$personId'] },
                ],
              },
            },
          },
          { $sort: { createdAt: -1, _id: -1 } },
          { $project: { _id: 0, action: 1 } },
          { $limit: 1 },
        ],
        as: 'viewerResponse',
      },
    },
    {
      $addFields: {
        viewerAction: {
          $ifNull: [{ $arrayElemAt: ['$viewerResponse.action', 0] }, null],
        },
      },
    },
    {
      $addFields: {
        status: { $cond: [{ $eq: ['$viewerAction', null] }, 'new', 'handled'] },
      },
    },
    { $sort: { activityAt: -1, _id: -1 } },
    { $skip: (query.page - 1) * query.limit },
    { $limit: query.limit + 1 },
    {
      $project: {
        _id: 0,
        personId: '$_id',
        personName: '$person.name',
        birthDate: '$profile.birthDate',
        city: '$profile.city',
        bio: '$profile.bio',
        incomeBracket: '$profile.incomeBracket',
        interests: '$profile.interests',
        photoUrl: { $ifNull: ['$profile.photoUrl', ''] },
        photoFileNames: '$profile.photoFileNames',
        identityVerificationStatus: '$profile.identityVerificationStatus',
        faceVerifiedAt: '$profile.faceVerifiedAt',
        hasViewed: { $eq: ['$hasViewed', 1] },
        hasLiked: { $eq: ['$hasLiked', 1] },
        action: {
          $cond: [
            { $eq: ['$hasLiked', 1] },
            { $cond: [{ $eq: ['$hasSuperLiked', 1] }, 'super_like', 'like'] },
            null,
          ],
        },
        viewerAction: 1,
        status: 1,
        createdAt: '$activityAt',
      },
    },
  );

  const results = await ProfileView.aggregate(pipeline);
  const hasMore = results.length > query.limit;
  const visibleResults = results.slice(0, query.limit);
  const personIds = visibleResults.map((item) => item.personId);
  const matches = personIds.length
    ? await Match.find({
      $or: [
        { userA: req.user._id, userB: { $in: personIds } },
        { userB: req.user._id, userA: { $in: personIds } },
      ],
    }).select('_id userA userB').lean()
    : [];
  const matchesByPersonId = new Map(matches.map((match) => {
    const personId = String(match.userA) === String(req.user._id) ? match.userB : match.userA;
    return [String(personId), String(match._id)];
  }));

  res.set('Cache-Control', 'no-store, private');
  res.json({
    filter: query.filter,
    interests: visibleResults.map((item) => ({
      id: String(item.personId),
      createdAt: item.createdAt,
      hasViewed: item.hasViewed,
      hasLiked: item.hasLiked,
      action: item.action,
      viewerAction: item.viewerAction || null,
      status: item.status,
      matchId: matchesByPersonId.get(String(item.personId)) || null,
      person: {
        id: String(item.personId),
        name: item.personName,
        age: calculateAge(item.birthDate),
        city: item.city || '',
        bio: item.bio || '',
        ...getPremiumProfileFields(req.user, item),
        interests: item.interests || [],
        photoUrl: primaryProfilePhotoUrl(item.personId, item.photoFileNames, item.photoUrl),
        photoUrls: publicProfilePhotoUrls(item.personId, item.photoFileNames),
        identityVerified: isIdentityAndPhotoVerified(item),
        selfieVerified: Boolean(item.faceVerifiedAt),
      },
    })),
    page: query.page,
    limit: query.limit,
    hasMore,
  });
});

function parseInterestQuery(query) {
  if (query.direction !== undefined) {
    return { error: 'Choose everyone, verified, or nearby.' };
  }
  if (query.type !== undefined) {
    return { error: 'Choose everyone, verified, or nearby.' };
  }
  const filter = query.filter === undefined ? 'everyone' : query.filter;
  if (typeof filter !== 'string' || !['everyone', 'verified', 'nearby'].includes(filter)) {
    return { error: 'Choose everyone, verified, or nearby.' };
  }

  const page = parseInteger(query.page, 1, 1, 1000);
  if (page.error) return page;
  const limit = parseInteger(query.limit, 12, 1, 24);
  if (limit.error) return limit;
  return { filter, page: page.value, limit: limit.value };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseInteger(value, fallback, minimum, maximum) {
  if (value === undefined) return { value: fallback };
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    return { error: `Enter a whole number between ${minimum} and ${maximum}.` };
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    return { error: `Enter a whole number between ${minimum} and ${maximum}.` };
  }
  return { value: parsed };
}

function calculateAge(birthDate) {
  const today = new Date();
  const date = new Date(birthDate);
  return today.getUTCFullYear() - date.getUTCFullYear()
    - (today.getUTCMonth() < date.getUTCMonth()
      || (today.getUTCMonth() === date.getUTCMonth() && today.getUTCDate() < date.getUTCDate()) ? 1 : 0);
}

const markInterestsSeen = asyncHandler(async (req, res) => {
  const type = req.body && typeof req.body.type === 'string' ? req.body.type : 'all';
  if (!['all', 'views', 'likes'].includes(type)) {
    return res.status(400).json({ error: 'Choose profile views, Likes, or all.' });
  }
  const now = new Date();
  const tasks = [];
  if (type === 'all' || type === 'views') {
    tasks.push(ProfileView.updateMany(
      { viewedUserId: req.user._id, seenAt: null },
      { $set: { seenAt: now } },
    ));
  }
  if (type === 'all' || type === 'likes') {
    tasks.push(Like.updateMany(
      { targetUserId: req.user._id, action: { $in: ['like', 'super_like'] }, seenAt: null },
      { $set: { seenAt: now } },
    ));
  }
  await Promise.all(tasks);
  const counts = (await emitBadgeCounts(req, req.user._id)) || (await getBadgeCounts(req.user._id));
  res.json(counts);
});

module.exports = { listInterests, markInterestsSeen };
