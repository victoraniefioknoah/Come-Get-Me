// Builds privacy-filtered lists of profile views and incoming likes.
const Like = require('../models/like');
const Match = require('../models/match');
const Profile = require('../models/profile');
const ProfileView = require('../models/profile_view');
const User = require('../models/user');
const { asyncHandler, isIdentityAndPhotoVerified } = require('../utils/helpers');
const { publicProfilePhotoUrls } = require('../utils/profile_photo_urls');
const { getPremiumProfileFields } = require('../utils/premium_profile_fields');

const listInterests = asyncHandler(async (req, res) => {
  const query = parseInterestQuery(req.query);
  if (query.error) return res.status(400).json({ error: query.error });

  const blockedByIds = await User.find({ blockedUserIds: req.user._id }).distinct('_id');
  const excludedIds = [...new Map(
    [...(req.user.blockedUserIds || []), ...blockedByIds].map((id) => [String(id), id]),
  ).values()];
  const isViewsQuery = query.type === 'views';
  const sourceModel = isViewsQuery ? ProfileView : Like;
  const personIdField = isViewsQuery ? 'viewerUserId' : 'userId';
  const matchStage = isViewsQuery
    ? { viewedUserId: req.user._id }
    : { targetUserId: req.user._id, action: { $in: ['like', 'super_like'] } };

  const pipeline = [
    { $match: matchStage },
    { $addFields: { personId: `$${personIdField}` } },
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
        'profile.faceVerifiedAt': { $ne: null },
      },
    },
    {
      $lookup: {
        from: Like.collection.name,
        let: { personId: '$personId' },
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
        activityAt: isViewsQuery ? '$lastViewedAt' : '$createdAt',
        interestAction: isViewsQuery ? { $literal: 'view' } : '$action',
      },
    },
    {
      $addFields: {
        status: { $cond: [{ $eq: ['$viewerAction', null] }, 'new', 'handled'] },
      },
    },
  ];

  pipeline.push(
    { $sort: { activityAt: -1, _id: -1 } },
    { $skip: (query.page - 1) * query.limit },
    { $limit: query.limit + 1 },
    {
      $project: {
        _id: 1,
        personId: 1,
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
        action: '$interestAction',
        viewerAction: 1,
        status: 1,
        createdAt: '$activityAt',
      },
    },
  );

  const results = await sourceModel.aggregate(pipeline);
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
    type: query.type,
    interests: visibleResults.map((item) => ({
      id: String(item._id),
      createdAt: item.createdAt,
      type: query.type,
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
        photoUrl: item.photoUrl || '',
        photoUrls: publicProfilePhotoUrls(item.personId, item.photoFileNames),
        identityVerified: isIdentityAndPhotoVerified(item),
      },
    })),
    page: query.page,
    limit: query.limit,
    hasMore,
  });
});

function parseInterestQuery(query) {
  if (query.direction !== undefined) {
    return { error: 'Interest lists show profile views or Likes.' };
  }
  const type = query.type === undefined ? 'views' : query.type;
  if (typeof type !== 'string' || !['views', 'likes'].includes(type)) {
    return { error: 'Choose profile views or Likes.' };
  }

  const page = parseInteger(query.page, 1, 1, 1000);
  if (page.error) return page;
  const limit = parseInteger(query.limit, 12, 1, 24);
  if (limit.error) return limit;
  return { type, page: page.value, limit: limit.value };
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

module.exports = { listInterests };
