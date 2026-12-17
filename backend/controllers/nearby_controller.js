// Returns distance-sorted Nearby cards using only saved member locations.
const Profile = require('../models/profile');
const User = require('../models/user');
const Like = require('../models/like');
const ProfileView = require('../models/profile_view');
const { profilePhotoFields } = require('../utils/profile_photo_urls');
const { isUserOnline } = require('../services/realtime_service');
const {
  genderCategoryExpression,
  genderPreferenceExpression,
  normalizeGenderCategory,
  normalizeGenderPreference,
} = require('../services/matching_service');
const {
  locationFields,
  resolveProfileCoordinates,
} = require('../services/geonames_location_service');
const { readGeoJsonCoordinates } = require('../services/nearby_service');
const { asyncHandler } = require('../utils/helpers');
const { profileQuestionnaireFilter } = require('../utils/profile_completion');

const responseCache = new Map();
const responseCacheTtlMs = 60 * 1000;
const responseCacheLimit = 500;

function subtractUtcYears(date, years) {
  const result = new Date(date);
  result.setUTCFullYear(result.getUTCFullYear() - years);
  return result;
}

function ageAt(dateOfBirth, today = new Date()) {
  if (!(dateOfBirth instanceof Date) || Number.isNaN(dateOfBirth.getTime())) return null;
  return today.getUTCFullYear() - dateOfBirth.getUTCFullYear()
    - (today.getUTCMonth() < dateOfBirth.getUTCMonth()
      || (today.getUTCMonth() === dateOfBirth.getUTCMonth()
        && today.getUTCDate() < dateOfBirth.getUTCDate()) ? 1 : 0);
}

function parseLimit(value) {
  const limit = Number.parseInt(value, 10);
  return Number.isInteger(limit) ? Math.min(24, Math.max(1, limit)) : 24;
}

function validAgePreference(value, fallback) {
  return Number.isInteger(value) && value >= 18 && value <= 100 ? value : fallback;
}

function getLocationData(profile) {
  return {
    country: profile.country,
    region: profile.region,
    city: profile.city,
    postalCode: profile.postalCode,
    locationLatitude: profile.locationLatitude,
    locationLongitude: profile.locationLongitude,
    ipLocationLatitude: profile.ipLocationLatitude,
    ipLocationLongitude: profile.ipLocationLongitude,
  };
}

async function saveResolvedLocation(profile, resolved) {
  const fields = locationFields(resolved);
  if (!fields) return null;
  const result = await Profile.updateOne(
    { _id: profile._id, updatedAt: profile.updatedAt },
    { $set: fields },
  );
  return result.matchedCount === 1 ? readGeoJsonCoordinates(fields.location) : null;
}

function memberUserStages(now) {
  return [
    {
      $lookup: {
        from: User.collection.name,
        localField: 'userId',
        foreignField: '_id',
        as: 'user',
      },
    },
    { $unwind: '$user' },
    {
      $match: {
        'user.isActive': true,
        $or: [
          { 'user.suspendedUntil': { $exists: false } },
          { 'user.suspendedUntil': null },
          { 'user.suspendedUntil': { $lte: now } },
        ],
      },
    },
  ];
}

async function resolveMissingMemberLocations(profileFilter, preferenceStages, now) {
  const profiles = await Profile.aggregate([
    { $match: profileFilter },
    ...memberUserStages(now),
    ...preferenceStages,
    {
      $match: {
        $or: [
          { location: { $exists: false } },
          { 'location.coordinates': { $exists: false } },
          { 'location.type': { $ne: 'Point' } },
        ],
      },
    },
    {
      $project: {
        country: 1,
        region: 1,
        city: 1,
        postalCode: 1,
        updatedAt: 1,
        locationLatitude: 1,
        locationLongitude: 1,
        ipLocationLatitude: 1,
        ipLocationLongitude: 1,
      },
    },
  ]);
  const operations = [];
  for (const profile of profiles) {
    const coordinates = resolveProfileCoordinates(profile);
    const fields = locationFields(coordinates);
    if (!fields) continue;
    operations.push({
      updateOne: {
        filter: { _id: profile._id, updatedAt: profile.updatedAt },
        update: { $set: fields },
      },
    });
  }
  if (operations.length) await Profile.bulkWrite(operations, { ordered: false });
}

function buildPreferenceStages(ownProfile, ownAge) {
  const viewerPreferences = [...new Set(
    (Array.isArray(ownProfile.interestedIn) ? ownProfile.interestedIn : [])
      .map(normalizeGenderPreference)
      .filter(Boolean),
  )];
  const viewerGender = normalizeGenderCategory(ownProfile.gender);
  const viewerGenderPreference = viewerPreferences.length
    ? {
      $or: [
        { $in: ['everyone', viewerPreferences] },
        { $in: ['$_nearbyCandidateGender', viewerPreferences] },
      ],
    }
    : { $literal: true };

  return [
    {
      $addFields: {
        _nearbyCandidateGender: genderCategoryExpression('$gender'),
        _nearbyCandidatePreferences: {
          $map: {
            input: { $ifNull: ['$interestedIn', []] },
            as: 'preference',
            in: genderPreferenceExpression('$$preference'),
          },
        },
      },
    },
    {
      $match: {
        $expr: {
          $and: [
            viewerGenderPreference,
            {
              $or: [
                { $eq: [{ $size: '$_nearbyCandidatePreferences' }, 0] },
                { $in: ['everyone', '$_nearbyCandidatePreferences'] },
                { $in: [viewerGender, '$_nearbyCandidatePreferences'] },
              ],
            },
            { $lte: [{ $ifNull: ['$partnerAgeMin', 18] }, ownAge] },
            { $gte: [{ $ifNull: ['$partnerAgeMax', 100] }, ownAge] },
          ],
        },
      },
    },
  ];
}

function cacheResponse(key, value) {
  const entry = {
    ...value,
    expiresAt: Date.now() + responseCacheTtlMs,
    timeout: null,
  };
  entry.timeout = setTimeout(() => {
    if (responseCache.get(key) === entry) responseCache.delete(key);
  }, responseCacheTtlMs);
  if (typeof entry.timeout.unref === 'function') entry.timeout.unref();
  responseCache.set(key, entry);
  while (responseCache.size > responseCacheLimit) {
    const oldestKey = responseCache.keys().next().value;
    clearTimeout(responseCache.get(oldestKey).timeout);
    responseCache.delete(oldestKey);
  }
  return entry;
}

const getNearby = asyncHandler(async (req, res) => {
  const viewerId = req.user._id || req.user.id;
  const cacheKey = `${String(viewerId)}:${parseLimit(req.query.limit)}`;
  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.set('Cache-Control', 'private, no-store');
    return res.json({ items: cached.items, locationAvailable: cached.locationAvailable });
  }
  if (cached) {
    clearTimeout(cached.timeout);
    responseCache.delete(cacheKey);
  }

  const ownProfile = await Profile.findOne({ userId: viewerId })
    .select('birthDate gender interestedIn partnerAgeMin partnerAgeMax distanceKm country region city postalCode updatedAt +location +locationLatitude +locationLongitude +ipLocationLatitude +ipLocationLongitude +locationSource')
    .lean();
  if (!ownProfile) return res.status(409).json({ error: 'Complete your profile before viewing Nearby.' });

  let viewerCoordinates = readGeoJsonCoordinates(ownProfile.location);
  if (!viewerCoordinates) {
    const resolved = resolveProfileCoordinates(getLocationData(ownProfile));
    if (resolved) viewerCoordinates = await saveResolvedLocation(ownProfile, resolved);
  }
  if (!viewerCoordinates) {
    const result = cacheResponse(cacheKey, { items: [], locationAvailable: false });
    res.set('Cache-Control', 'private, no-store');
    return res.json({ items: result.items, locationAvailable: false });
  }

  const [seenIds, viewedIds, blockedByIds] = await Promise.all([
    Like.find({ userId: viewerId }).distinct('targetUserId'),
    ProfileView.find({ viewerUserId: viewerId }).distinct('viewedUserId'),
    User.find({ blockedUserIds: viewerId }).distinct('_id'),
  ]);
  const excludedIds = [
    viewerId,
    ...(Array.isArray(req.user.blockedUserIds) ? req.user.blockedUserIds : []),
    ...blockedByIds,
    ...seenIds,
    ...viewedIds,
  ];
  const now = new Date();
  const preferredMinimumAge = validAgePreference(ownProfile.partnerAgeMin, 18);
  const preferredMaximumAge = validAgePreference(ownProfile.partnerAgeMax, 100);
  const ownAge = ageAt(ownProfile.birthDate, now);
  if (ownAge === null || preferredMinimumAge > preferredMaximumAge) {
    return res.status(409).json({ error: 'Complete your age and dating preferences before viewing Nearby.' });
  }
  const profileFilter = {
    ...profileQuestionnaireFilter(),
    userId: { $nin: excludedIds },
    discoverable: true,
    birthDate: {
      $gt: subtractUtcYears(now, preferredMaximumAge + 1),
      $lte: subtractUtcYears(now, preferredMinimumAge),
    },
    $expr: {
      $and: [
        { $lte: [{ $ifNull: ['$partnerAgeMin', 18] }, ownAge] },
        { $gte: [{ $ifNull: ['$partnerAgeMax', 100] }, ownAge] },
      ],
    },
  };
  if (process.env.NODE_ENV === 'development') {
    profileFilter.$or = [{ faceVerifiedAt: { $ne: null } }, { localTestProfile: true }];
  } else {
    profileFilter.faceVerifiedAt = { $ne: null };
  }

  const preferenceStages = buildPreferenceStages(ownProfile, ownAge);
  await resolveMissingMemberLocations(profileFilter, preferenceStages, now);

  const maxDistanceKm = Number(ownProfile.distanceKm);
  const geoNear = {
    near: {
      type: 'Point',
      coordinates: [viewerCoordinates.longitude, viewerCoordinates.latitude],
    },
    distanceField: 'distanceMeters',
    spherical: true,
    key: 'location',
    query: profileFilter,
  };
  if (Number.isFinite(maxDistanceKm) && maxDistanceKm > 0 && maxDistanceKm < 500) {
    geoNear.maxDistance = maxDistanceKm * 1000;
  }
  const pipeline = [
    { $geoNear: geoNear },
    ...memberUserStages(now),
    ...preferenceStages,
    {
      $project: {
        _id: 0,
        userId: 1,
        name: '$user.name',
        photoUrl: 1,
        photoFileNames: 1,
        distanceMeters: 1,
      },
    },
    { $limit: parseLimit(req.query.limit) },
  ];
  const nearbyProfiles = await Profile.aggregate(pipeline);
  const items = nearbyProfiles.map((profile) => {
    const id = String(profile.userId);
    const photo = profilePhotoFields(id, profile).photoUrl;
    const distanceMeters = Number(profile.distanceMeters);
    if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
      throw new Error('Nearby returned an invalid geographic distance.');
    }
    return {
      id,
      name: profile.name,
      photoUrl: photo || null,
      isOnline: isUserOnline(req, id),
      distanceMi: Math.round(distanceMeters / 1609.344),
      distanceKm: Math.round(distanceMeters / 1000),
      distanceApproximate: true,
    };
  });
  const result = cacheResponse(cacheKey, { items, locationAvailable: true });
  res.set('Cache-Control', 'private, no-store');
  res.json({ items: result.items, locationAvailable: true });
});

module.exports = {
  ageAt,
  buildPreferenceStages,
  getNearby,
  parseLimit,
  resolveMissingMemberLocations,
};
