// Applies compatibility, safety, and privacy rules before discovery results are returned.
const mongoose = require('mongoose');
const Profile = require('../models/profile');
const User = require('../models/user');
const Like = require('../models/like');
const Match = require('../models/match');
const Message = require('../models/message');
const {
  createMatchIfMutual,
  genderCategoryExpression,
  genderPreferenceExpression,
  normalizeGenderCategory,
  normalizeGenderPreference,
} = require('../services/matching_service');
const { asyncHandler, isIdentityAndPhotoVerified } = require('../utils/helpers');
const { profilePhotoFields } = require('../utils/profile_photo_urls');
const { getPremiumProfileFields } = require('../utils/premium_profile_fields');
const { buildFirstContactAllowance } = require('../utils/first_contact_allowance');
const { emitToUser } = require('../services/realtime_service');
const { emitBadgeCounts } = require('../services/badge_counts_service');
const { notifyMatchCreated } = require('../services/activity_notification_service');
const {
  LocationLookupError,
  distanceBetweenCoordinatesKm,
  geocodeCityLocation,
} = require('../services/location_service');

const publicProfileFields = [
  'birthDate', 'gender', 'genderShown', 'ethnicity', 'interestedIn', 'relationshipGoals',
  'relationshipStatus', 'city', 'region', 'countryOfOrigin', 'languages', 'heightCm',
  'bodyType', 'eyeColor', 'hairColor', 'smoking', 'drinking', 'exercise', 'hasChildren',
  'childrenAllAdults', 'wantsChildren', 'pets', 'longestRelationshipYears', 'preferredSmoking',
  'dateOthersWithChildren', 'drugUse', 'vehicleOwnership', 'siblingCount', 'birthOrder',
  'interests', 'personalityTypes', 'headline', 'bio', 'talkAbout', 'personalityDescription',
  'socialPreference', 'romantic', 'goingOutPreference', 'whatMakesHappy', 'idealWeekend',
  'partnerAgeMin', 'partnerAgeMax', 'partnerQualities', 'partnerPersonality',
  'relationshipPriorities', 'educationLevel', 'occupation', 'industry', 'incomeBracket',
  'religion', 'secondLanguage', 'photoFileNames', 'faceVerifiedAt',
  'identityVerificationStatus',
];

const exploreProfiles = asyncHandler(async (req, res) => {
  const parsedQuery = parseExploreQuery(req.query);
  if (parsedQuery.error) return res.status(400).json({ error: parsedQuery.error });

  const ownProfile = await Profile.findOne({ userId: req.user.id })
    .select('birthDate gender interestedIn relationshipGoals city region country interests partnerQualities relationshipPriorities partnerAgeMin partnerAgeMax distanceKm +locationLatitude +locationLongitude');
  if (!ownProfile) return res.status(409).json({ error: 'Complete your profile before exploring people.' });

  const [seenIds, blockedByIds, likedIds] = await Promise.all([
    Like.find({ userId: req.user.id }).distinct('targetUserId'),
    User.find({ blockedUserIds: req.user.id }).distinct('_id'),
    parsedQuery.mode === 'liked'
      ? Like.find({ userId: req.user.id, action: { $in: ['like', 'super_like'] } }).distinct('targetUserId')
      : [],
  ]);
  const blockedIds = [
    req.user._id,
    ...(req.user.blockedUserIds || []),
    ...blockedByIds,
  ];
  const ownAge = getAge(ownProfile.birthDate);
  const preferredMinAge = Number.isInteger(ownProfile.partnerAgeMin) ? ownProfile.partnerAgeMin : 18;
  const preferredMaxAge = Number.isInteger(ownProfile.partnerAgeMax) ? ownProfile.partnerAgeMax : 100;
  const minAge = parsedQuery.mode === 'recommended'
    ? Math.max(parsedQuery.minAge, preferredMinAge)
    : parsedQuery.minAge;
  const maxAge = parsedQuery.mode === 'recommended'
    ? Math.min(parsedQuery.maxAge, preferredMaxAge)
    : parsedQuery.maxAge;
  const profileFilter = {
    userId: parsedQuery.mode === 'liked'
      ? { $in: likedIds, $nin: blockedIds }
      : { $nin: [...blockedIds, ...seenIds] },
    discoverable: true,
    faceVerifiedAt: { $ne: null },
    birthDate: {
      $gt: subtractUtcYears(new Date(), maxAge + 1),
      $lte: subtractUtcYears(new Date(), minAge),
    },
  };
  if (parsedQuery.mode === 'recommended') {
    profileFilter.$expr = {
      $and: [
        { $lte: [{ $ifNull: ['$partnerAgeMin', 18] }, ownAge] },
        { $gte: [{ $ifNull: ['$partnerAgeMax', 100] }, ownAge] },
      ],
    };
  }
  if (parsedQuery.gender) {
    profileFilter.gender = buildGenderFilter(parsedQuery.gender);
  }
  if (parsedQuery.interests.length) {
    profileFilter.interests = {
      $in: parsedQuery.interests.map((interest) => new RegExp(escapeRegExp(interest), 'i')),
    };
  }

  if (parsedQuery.location) {
    const locationFilter = buildLocationFilter(parsedQuery.location);
    if (locationFilter) {
      profileFilter.$and = [...(profileFilter.$and || []), locationFilter];
    }
  } else if (parsedQuery.mode === 'nearby' && ownProfile.city) {
    profileFilter.city = new RegExp(`^${escapeRegExp(ownProfile.city)}$`, 'i');
  }

  const pipeline = [
    { $match: profileFilter },
    {
      $lookup: {
        from: User.collection.name,
        localField: 'userId',
        foreignField: '_id',
        as: 'user',
      },
    },
    { $unwind: '$user' },
    { $match: { 'user.isActive': true } },
  ];

  if (parsedQuery.search) {
    const searchPattern = new RegExp(escapeRegExp(parsedQuery.search), 'i');
    pipeline.push({
      $match: {
        $or: [
          { 'user.name': searchPattern },
          { city: searchPattern },
          { bio: searchPattern },
          { interests: searchPattern },
        ],
      },
    });
  }

  if (parsedQuery.mode === 'recommended') {
    const ownInterests = (ownProfile.interests || []).map((interest) => interest.toLowerCase());
    const preferredGenders = (ownProfile.interestedIn || [])
      .map(normalizeGenderPreference)
      .filter(Boolean);
    const ownGender = normalizeGenderCategory(ownProfile.gender);
    const ownGoals = (ownProfile.relationshipGoals || []).map((goal) => goal.toLowerCase());
    const ownQualities = (ownProfile.partnerQualities || []).map((quality) => quality.toLowerCase());
    const ownPriorities = (ownProfile.relationshipPriorities || []).map((priority) => priority.toLowerCase());
    const ownCity = typeof ownProfile.city === 'string' ? ownProfile.city.toLowerCase() : '';
    pipeline.push(
      {
        $addFields: {
          _normalizedInterests: {
            $map: {
              input: { $ifNull: ['$interests', []] },
              as: 'interest',
              in: { $toLower: '$$interest' },
            },
          },
          _normalizedInterestedIn: {
            $map: {
              input: { $ifNull: ['$interestedIn', []] },
              as: 'preference',
              in: genderPreferenceExpression('$$preference'),
            },
          },
          _normalizedRelationshipGoals: {
            $map: {
              input: { $ifNull: ['$relationshipGoals', []] },
              as: 'goal',
              in: { $toLower: '$$goal' },
            },
          },
          _normalizedPartnerQualities: {
            $map: {
              input: { $ifNull: ['$partnerQualities', []] },
              as: 'quality',
              in: { $toLower: '$$quality' },
            },
          },
          _normalizedRelationshipPriorities: {
            $map: {
              input: { $ifNull: ['$relationshipPriorities', []] },
              as: 'priority',
              in: { $toLower: '$$priority' },
            },
          },
          _genderCategory: genderCategoryExpression('$gender'),
        },
      },
      {
        $addFields: {
          recommendationScore: {
            $add: [
              {
                $multiply: [
                  { $size: { $setIntersection: ['$_normalizedInterests', ownInterests] } },
                  3,
                ],
              },
              {
                $multiply: [
                  { $size: { $setIntersection: ['$_normalizedRelationshipGoals', ownGoals] } },
                  4,
                ],
              },
              { $size: { $setIntersection: ['$_normalizedPartnerQualities', ownQualities] } },
              { $size: { $setIntersection: ['$_normalizedRelationshipPriorities', ownPriorities] } },
              {
                $cond: [
                  { $eq: [{ $toLower: { $ifNull: ['$city', ''] } }, ownCity] },
                  2,
                  0,
                ],
              },
              {
                $cond: [
                  {
                    $or: [
                      { $in: ['everyone', preferredGenders] },
                      { $in: ['$_genderCategory', preferredGenders] },
                    ],
                  },
                  2,
                  0,
                ],
              },
              {
                $cond: [
                  {
                    $or: [
                      { $in: ['everyone', '$_normalizedInterestedIn'] },
                      { $in: [ownGender, '$_normalizedInterestedIn'] },
                    ],
                  },
                  2,
                  0,
                ],
              },
            ],
          },
        },
      },
    );
  }

  if (parsedQuery.mode === 'liked') {
    pipeline.push(
      {
        $lookup: {
          from: Like.collection.name,
          let: { profileUserId: '$userId' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$userId', req.user._id] },
                    { $eq: ['$targetUserId', '$$profileUserId'] },
                    { $in: ['$action', ['like', 'super_like']] },
                  ],
                },
              },
            },
            { $sort: { createdAt: -1, _id: -1 } },
            { $limit: 1 },
            { $project: { _id: 0, createdAt: 1 } },
          ],
          as: 'viewerLike',
        },
      },
      {
        $addFields: {
          viewerLikedAt: { $arrayElemAt: ['$viewerLike.createdAt', 0] },
        },
      },
    );
  }

  const offset = (parsedQuery.page - 1) * parsedQuery.limit;
  const maximumDistance = Number.isFinite(ownProfile.distanceKm) ? ownProfile.distanceKm : 500;
  const filterByDistance = parsedQuery.mode === 'recommended' && maximumDistance < 500;
  pipeline.push(
    {
      $sort: parsedQuery.mode === 'recommended'
        ? { recommendationScore: -1, createdAt: -1, _id: 1 }
        : parsedQuery.mode === 'liked'
          ? { viewerLikedAt: -1, _id: 1 }
          : { createdAt: -1, _id: 1 },
    },
  );

  const projection = {
    $project: {
      _id: 0,
      id: { $toString: '$userId' },
      name: '$user.name',
      birthDate: 1,
      city: 1,
      region: 1,
      country: 1,
      locationLatitude: 1,
      locationLongitude: 1,
      bio: 1,
      incomeBracket: 1,
      interests: 1,
      photoUrl: 1,
      photoFileNames: 1,
      identityVerificationStatus: 1,
      faceVerifiedAt: 1,
    },
  };
  let results;
  if (filterByDistance) {
    let ownCoordinates = readCoordinates(ownProfile);
    if (!ownCoordinates) {
      try {
        ownCoordinates = await geocodeCityLocation(ownProfile.city, ownProfile.region, ownProfile.country);
      } catch (error) {
        if (!(error instanceof LocationLookupError)) throw error;
        return res.status(503).json({
          error: 'We could not estimate distance for your location. Please try again or choose Anywhere.',
        });
      }
      if (!ownCoordinates) {
        return res.status(503).json({
          error: 'We could not estimate distance for your location. Update it or choose Anywhere.',
        });
      }
      await Profile.updateOne(
        { _id: ownProfile._id },
        { $set: { locationLatitude: ownCoordinates.latitude, locationLongitude: ownCoordinates.longitude } },
      );
    }

    const candidateBatchSize = 40;
    const nearbyProfiles = [];
    let candidateOffset = 0;
    while (nearbyProfiles.length <= offset + parsedQuery.limit) {
      const candidates = await Profile.aggregate([
        ...pipeline,
        { $skip: candidateOffset },
        { $limit: candidateBatchSize },
        projection,
      ]);
      if (!candidates.length) break;
      candidateOffset += candidates.length;

      let distanceLookupUnavailable = false;
      const resolved = await mapWithConcurrency(candidates, 8, async (profile) => {
        let coordinates = readCoordinates(profile);
        if (!coordinates) {
          try {
            coordinates = await geocodeCityLocation(profile.city, profile.region, profile.country);
          } catch (error) {
            if (error instanceof LocationLookupError) {
              distanceLookupUnavailable = true;
              return { profile, coordinates: null };
            }
            throw error;
          }
          if (coordinates) {
            await Profile.updateOne(
              { userId: profile.id },
              { $set: { locationLatitude: coordinates.latitude, locationLongitude: coordinates.longitude } },
            );
          }
        }
        return { profile, coordinates };
      });
      if (distanceLookupUnavailable) {
        return res.status(503).json({
          error: 'We could not estimate nearby distances right now. Please try again or choose Anywhere.',
        });
      }
      nearbyProfiles.push(...resolved
        .filter(({ coordinates }) => coordinates
          && distanceBetweenCoordinatesKm(ownCoordinates, coordinates) <= maximumDistance)
        .map(({ profile }) => profile));
      if (candidates.length < candidateBatchSize) break;
    }
    results = nearbyProfiles;
  } else {
    results = await Profile.aggregate([
      ...pipeline,
      { $skip: offset },
      { $limit: parsedQuery.limit + 1 },
      projection,
    ]);
  }
  const pageResults = results.slice(filterByDistance ? offset : 0, (filterByDistance ? offset : 0) + parsedQuery.limit + 1);
  const hasMore = pageResults.length > parsedQuery.limit;
  const profiles = pageResults.slice(0, parsedQuery.limit).map((profile) => ({
    id: profile.id,
    name: profile.name,
    age: getAge(profile.birthDate),
    city: profile.city,
    bio: profile.bio,
    ...getPremiumProfileFields(req.user, profile),
    interests: profile.interests || [],
    ...profilePhotoFields(profile.id, profile),
    identityVerified: isIdentityAndPhotoVerified(profile),
    selfieVerified: Boolean(profile.faceVerifiedAt),
  }));

  function readCoordinates(profile) {
    const rawLatitude = profile && profile.locationLatitude;
    const rawLongitude = profile && profile.locationLongitude;
    if (rawLatitude === null || rawLatitude === undefined || rawLatitude === ''
      || rawLongitude === null || rawLongitude === undefined || rawLongitude === '') return null;
    const latitude = Number(profile && profile.locationLatitude);
    const longitude = Number(profile && profile.locationLongitude);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;
    return { latitude, longitude };
  }

  async function mapWithConcurrency(values, concurrency, mapper) {
    const results = new Array(values.length);
    let nextIndex = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, async () => {
      while (nextIndex < values.length) {
        const currentIndex = nextIndex;
        nextIndex += 1;
        results[currentIndex] = await mapper(values[currentIndex], currentIndex);
      }
    }));
    return results;
  }
  res.set('Cache-Control', 'no-store, private');
  res.json({ profiles, page: parsedQuery.page, limit: parsedQuery.limit, hasMore });
});

const discover = asyncHandler(async (req, res) => {
  const ownProfile = await Profile.exists({ userId: req.user.id });
  if (!ownProfile) return res.status(409).json({ error: 'Complete your profile before discovering people.' });

  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 12, 1), 24);
  const [seen, blockedByIds] = await Promise.all([
    Like.find({ userId: req.user.id }).distinct('targetUserId'),
    User.find({ blockedUserIds: req.user.id }).distinct('_id'),
  ]);
  const blockedIds = [
    req.user._id,
    ...(req.user.blockedUserIds || []),
    ...blockedByIds,
  ];
  const profiles = await Profile.find({
    userId: { $nin: [...blockedIds, ...seen] },
    discoverable: true,
    faceVerifiedAt: { $ne: null },
    birthDate: { $lte: new Date(new Date().setFullYear(new Date().getFullYear() - 18)) },
  }).sort({ createdAt: -1 }).limit(limit).lean();

  const users = await User.find({
    _id: { $in: profiles.map((profile) => profile.userId) },
    isActive: true,
  }).select('name').lean();
  const namesById = new Map(users.map((user) => [String(user._id), user.name]));
  res.json({
    profiles: profiles
      .filter((profile) => namesById.has(String(profile.userId)))
      .map((profile) => ({
        id: String(profile.userId),
        name: namesById.get(String(profile.userId)),
        age: getAge(profile.birthDate),
        gender: profile.genderShown === false ? '' : profile.gender,
        city: profile.city,
        bio: profile.bio,
        interests: profile.interests,
        ...profilePhotoFields(profile.userId, profile),
        identityVerified: isIdentityAndPhotoVerified(profile),
        selfieVerified: Boolean(profile.faceVerifiedAt),
      })),
  });
});

const getDiscoverProfile = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.targetUserId)
    || String(req.params.targetUserId) === String(req.user.id)) {
    return res.status(404).json({ error: 'That profile is no longer available.' });
  }
  const targetId = new mongoose.Types.ObjectId(req.params.targetUserId);
  const viewerBlockedTarget = (req.user.blockedUserIds || [])
    .some((blockedId) => String(blockedId) === String(targetId));
  if (viewerBlockedTarget) {
    return res.status(404).json({ error: 'That profile is no longer available.' });
  }

  const adultCutoff = new Date();
  adultCutoff.setUTCFullYear(adultCutoff.getUTCFullYear() - 18);
  const [userA, userB] = [String(req.user.id), String(targetId)].sort();
  const [profile, user, blockedByTarget, viewerUser, viewerLike, reciprocalLike, existingMatch] = await Promise.all([
    Profile.findOne({
      userId: targetId,
      discoverable: true,
      faceVerifiedAt: { $ne: null },
      birthDate: { $lte: adultCutoff },
    }).select(publicProfileFields.join(' ')).lean(),
    User.findOne({
      _id: targetId,
      isActive: true,
      blockedUserIds: { $ne: req.user._id },
    }).select('name').lean(),
    User.exists({ _id: targetId, blockedUserIds: req.user._id }),
    User.findById(req.user._id)
      .select('role membershipPlan lastFreeFirstContactAt lastFreeFirstContactTargetUserId')
      .lean(),
    Like.findOne({ userId: req.user._id, targetUserId: targetId }).select('action').lean(),
    Like.exists({ userId: targetId, targetUserId: req.user._id, action: { $in: ['like', 'super_like'] } }),
    Match.findOne({ userA, userB }).select('_id').lean(),
  ]);
  if (!profile || !user || blockedByTarget) {
    return res.status(404).json({ error: 'That profile is no longer available.' });
  }

  const hasLiked = Boolean(viewerLike && ['like', 'super_like'].includes(viewerLike.action));
  const isMatched = Boolean(hasLiked && reciprocalLike);
  const hasIncomingMessage = existingMatch
    ? Boolean(await Message.exists({
      matchId: existingMatch._id,
      senderId: targetId,
      hiddenForUserIds: { $ne: req.user._id },
      deletedAt: null,
    }))
    : false;
  const firstContactAllowance = buildFirstContactAllowance(viewerUser || req.user);
  const canOpenOngoingConversation = Boolean(existingMatch && (isMatched || hasIncomingMessage));

  const premiumFields = getPremiumProfileFields(req.user, profile);
  const publicProfile = Object.fromEntries(
    publicProfileFields
      .filter((field) => field !== 'photoFileNames' && field !== 'incomeBracket')
      .filter((field) => profile[field] !== undefined)
      .map((field) => [field, profile[field]]),
  );
  Object.assign(publicProfile, premiumFields, {
    ...profilePhotoFields(targetId, profile),
    identityVerified: isIdentityAndPhotoVerified(profile),
    selfieVerified: Boolean(profile.faceVerifiedAt),
  });

  res.set('Cache-Control', 'no-store, private');
  res.json({
    profile: publicProfile,
    user: { name: user.name },
    viewerState: {
      hasLiked,
      likeAction: viewerLike ? viewerLike.action : null,
      isMatched,
      hasIncomingMessage,
      canOpenOngoingConversation,
      matchId: existingMatch ? String(existingMatch._id) : null,
      canMessageDirectly: Boolean(
        canOpenOngoingConversation
        || firstContactAllowance.isPremium
        || firstContactAllowance.eligible,
      ),
      firstContactAllowance,
    },
  });
});

const respondToProfile = asyncHandler(async (req, res) => {
  const { targetUserId } = req.params;
  const { action } = req.body || {};
  if (!mongoose.isValidObjectId(targetUserId)) {
    return res.status(400).json({ error: 'That profile cannot be selected.' });
  }
  const targetId = new mongoose.Types.ObjectId(targetUserId);
  if (targetId.equals(req.user._id)) {
    return res.status(400).json({ error: 'That profile cannot be selected.' });
  }
  if (!['like', 'pass', 'super_like'].includes(action)) {
    return res.status(400).json({ error: 'Choose like, pass, or super like.' });
  }

  const [targetProfile, targetUser, existingInteraction, blockedByTarget] = await Promise.all([
    Profile.exists({ userId: targetId, discoverable: true, faceVerifiedAt: { $ne: null } }),
    User.findOne({ _id: targetId, isActive: true }).select('name').lean(),
    Like.exists({ userId: req.user.id, targetUserId: targetId }),
    User.exists({ _id: targetId, blockedUserIds: req.user._id }),
  ]);
  if (!targetProfile || !targetUser) return res.status(404).json({ error: 'That profile is no longer available.' });
  const viewerBlockedTarget = (req.user.blockedUserIds || [])
    .some((blockedId) => String(blockedId) === String(targetId));
  if (viewerBlockedTarget || blockedByTarget) {
    return res.status(404).json({ error: 'That profile is no longer available.' });
  }
  if (existingInteraction) return res.status(409).json({ error: 'You have already responded to this profile.' });

  let interaction;
  try {
    [interaction] = await Like.create([{ userId: req.user.id, targetUserId: targetId, action }]);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: 'You have already responded to this profile.' });
    }
    throw error;
  }

  const match = action === 'pass'
    ? null
    : await createMatchIfMutual(req.user.id, targetId);
  if (action !== 'pass') {
    emitToUser(req, targetId, 'interest:updated', {
      type: 'like',
      fromUserId: String(req.user.id),
    });
    emitBadgeCounts(req, targetId);
  }
  if (match) {
    const matchPayload = { matchId: String(match.id) };
    await Promise.all([
      notifyMatchCreated({
        req,
        matchId: match.id,
        recipientId: req.user.id,
        actorId: targetId,
        actorName: targetUser.name,
      }),
      notifyMatchCreated({
        req,
        matchId: match.id,
        recipientId: targetId,
        actorId: req.user.id,
        actorName: req.user.name,
      }),
    ]);
    emitToUser(req, req.user.id, 'match:created', matchPayload);
    emitToUser(req, targetId, 'match:created', matchPayload);
  }
  res.json({
    action: interaction.action,
    matched: Boolean(match),
    matchId: match ? String(match.id) : null,
  });
});

const undoLastResponse = asyncHandler(async (req, res) => {
  const lastInteraction = await Like.findOne({ userId: req.user.id })
    .sort({ createdAt: -1, _id: -1 });
  if (!lastInteraction) return res.status(404).json({ error: 'There is no recent choice to undo.' });
  if (lastInteraction.action !== 'pass') {
    return res.status(409).json({ error: 'Only your most recent pass can be undone.' });
  }

  const targetId = lastInteraction.targetUserId;
  const [profile, user, blockedByTarget] = await Promise.all([
    Profile.findOne({ userId: targetId, discoverable: true, faceVerifiedAt: { $ne: null } }).lean(),
    User.findOne({ _id: targetId, isActive: true }).select('name').lean(),
    User.exists({ _id: targetId, blockedUserIds: req.user._id }),
  ]);
  const viewerBlockedTarget = (req.user.blockedUserIds || [])
    .some((blockedId) => String(blockedId) === String(targetId));
  if (!profile || !user || viewerBlockedTarget || blockedByTarget) {
    return res.status(404).json({ error: 'That profile is no longer available.' });
  }

  const removed = await Like.deleteOne({
    _id: lastInteraction._id,
    userId: req.user.id,
    action: 'pass',
  });
  if (removed.deletedCount !== 1) {
    return res.status(409).json({ error: 'Your last choice has changed. Please try again.' });
  }

  res.set('Cache-Control', 'no-store, private');
  res.json({
    profile: {
      id: String(targetId),
      name: user.name,
      age: getAge(profile.birthDate),
      city: profile.city,
      bio: profile.bio,
      ...getPremiumProfileFields(req.user, profile),
      interests: profile.interests || [],
      ...profilePhotoFields(targetId, profile),
      identityVerified: isIdentityAndPhotoVerified(profile),
      selfieVerified: Boolean(profile.faceVerifiedAt),
    },
  });
});

function getAge(birthDate) {
  const today = new Date();
  const date = new Date(birthDate);
  return today.getUTCFullYear() - date.getUTCFullYear()
    - (today.getUTCMonth() < date.getUTCMonth()
      || (today.getUTCMonth() === date.getUTCMonth() && today.getUTCDate() < date.getUTCDate()) ? 1 : 0);
}

function parseExploreQuery(query) {
  const mode = query.mode === undefined ? 'search' : query.mode;
  if (typeof mode !== 'string' || !['search', 'nearby', 'recommended', 'liked', 'new_members'].includes(mode)) {
    return { error: 'Choose a supported Explore section.' };
  }

  const page = parseIntegerQuery(query.page, 1, 1, 1000);
  if (page.error) return page;
  const limit = parseIntegerQuery(query.limit, 12, 1, 24);
  if (limit.error) return limit;
  const minAge = parseIntegerQuery(query.minAge, 18, 18, 100);
  if (minAge.error) return minAge;
  const maxAge = parseIntegerQuery(query.maxAge, 100, 18, 100);
  if (maxAge.error) return maxAge;
  if (minAge.value > maxAge.value) return { error: 'Minimum age must not exceed maximum age.' };

  const search = parseStringQuery(query.q, 'Search', 80);
  if (search.error) return search;
  const gender = parseStringQuery(query.gender, 'Gender', 40);
  if (gender.error) return gender;
  const location = parseStringQuery(query.location, 'Location', 100);
  if (location.error) return location;
  const interests = parseStringQuery(query.interests, 'Interests', 300);
  if (interests.error) return interests;

  const interestList = interests.value
    ? [...new Set(interests.value.split(',').map((interest) => interest.trim().toLowerCase()).filter(Boolean))]
    : [];
  if (interestList.length > 10 || interestList.some((interest) => interest.length > 30)) {
    return { error: 'Use up to 10 interests, each no longer than 30 characters.' };
  }

  return {
    mode,
    page: page.value,
    limit: limit.value,
    minAge: minAge.value,
    maxAge: maxAge.value,
    search: search.value,
    gender: gender.value,
    location: location.value,
    interests: interestList,
  };
}

function parseIntegerQuery(rawValue, fallback, minimum, maximum) {
  if (rawValue === undefined) return { value: fallback };
  if (typeof rawValue !== 'string' || !/^\d+$/.test(rawValue)) {
    return { error: `Enter a whole number between ${minimum} and ${maximum}.` };
  }
  const value = Number(rawValue);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    return { error: `Enter a whole number between ${minimum} and ${maximum}.` };
  }
  return { value };
}

function parseStringQuery(rawValue, label, maximumLength) {
  if (rawValue === undefined) return { value: '' };
  if (typeof rawValue !== 'string') return { error: `${label} must be a single text value.` };
  const value = rawValue.trim();
  if (value.length > maximumLength) return { error: `${label} must be ${maximumLength} characters or fewer.` };
  return { value };
}

function buildGenderFilter(rawGender) {
  const category = normalizeGenderPreference(rawGender);
  if (category === 'women') return /^(?:(?:cis|trans)[ -]?)?(?:woman|female)$/i;
  if (category === 'men') return /^(?:(?:cis|trans)[ -]?)?(?:man|male)$/i;
  if (category === 'nonbinary') return /non[ -]?binary/i;
  return new RegExp(escapeRegExp(rawGender), 'i');
}

function buildLocationFilter(rawLocation) {
  const tokens = String(rawLocation || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!tokens.length) return null;
  if (tokens.length === 1) {
    const pattern = new RegExp(escapeRegExp(tokens[0]), 'i');
    return { $or: [{ city: pattern }, { region: pattern }, { country: pattern }] };
  }
  return {
    $and: tokens.map((token) => {
      const pattern = new RegExp(escapeRegExp(token), 'i');
      return { $or: [{ city: pattern }, { region: pattern }, { country: pattern }] };
    }),
  };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function subtractUtcYears(date, years) {
  const result = new Date(date);
  const originalMonth = result.getUTCMonth();
  result.setUTCFullYear(result.getUTCFullYear() - years);
  if (result.getUTCMonth() !== originalMonth) result.setUTCDate(0);
  return result;
}

module.exports = {
  discover,
  exploreProfiles,
  getDiscoverProfile,
  respondToProfile,
  undoLastResponse,
};
