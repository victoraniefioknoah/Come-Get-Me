// Owns authenticated profile persistence, photo lifecycle, and privacy-aware profile access.
const mongoose = require('mongoose');
const { createReadStream } = require('node:fs');
const Profile = require('../models/profile');
const ProfileView = require('../models/profile_view');
const Report = require('../models/report');
const User = require('../models/user');
const {
  removeProfileImage,
  resolveProfileImagePath,
  storeProfileImage,
} = require('../services/local_image_storage');
const { asyncHandler, isIdentityAndPhotoVerified } = require('../utils/helpers');
const { canAddProfilePhotos, getProfilePhotoLimit } = require('../utils/profile_photo_limits');
const { publicProfilePhotoUrls } = require('../utils/profile_photo_urls');
const { isPhoneVerificationConfigured } = require('../services/identity_verification_service');
const { LocationLookupError, geocodeCityLocation } = require('../services/location_service');
const { isReportReason } = require('../utils/report_reasons');
const {
  PUBLIC_PROFILE_CONTACT_ERROR,
  findProfileContactViolations,
} = require('../utils/contact_detection');
const { emitToAdmin, emitToMembers, emitToUser } = require('../services/realtime_service');
const { emitBadgeCounts } = require('../services/badge_counts_service');

const profileFields = [
  'birthDate', 'gender', 'genderShown', 'ethnicity', 'interestedIn', 'relationshipGoals', 'relationshipStatus',
  'country', 'region', 'city', 'postalCode', 'countryOfOrigin', 'languages', 'heightCm', 'bodyType', 'eyeColor', 'hairColor',
  'smoking', 'drinking', 'exercise', 'hasChildren', 'childrenAllAdults', 'wantsChildren', 'pets', 'longestRelationshipYears',
  'preferredSmoking', 'dateOthersWithChildren', 'drugUse', 'vehicleOwnership', 'parentsMaritalStatus',
  'siblingCount', 'birthOrder', 'interests', 'personalityTypes',
  'headline', 'bio', 'talkAbout', 'personalityDescription', 'socialPreference', 'romantic',
  'goingOutPreference', 'whatMakesHappy', 'idealWeekend', 'partnerAgeMin', 'partnerAgeMax',
  'distanceKm', 'partnerQualities', 'partnerPersonality', 'relationshipPriorities',
  'educationLevel', 'occupation', 'industry', 'incomeBracket', 'religion',
  'secondLanguage', 'discoverable',
  'emailNotifications', 'emailMatchNotifications', 'emailMessageNotifications',
  'emailActivityUpdates', 'emailMarketing', 'inAppNotifications', 'onboardingStep',
];
const emailPreferenceFields = [
  'emailNotifications', 'emailMatchNotifications', 'emailMessageNotifications',
  'emailActivityUpdates', 'emailMarketing',
];
const publicProfileTextFields = [
  'gender', 'ethnicity', 'interestedIn', 'relationshipGoals', 'relationshipStatus',
  'country', 'region', 'city', 'countryOfOrigin', 'languages', 'bodyType', 'eyeColor', 'hairColor',
  'smoking', 'drinking', 'exercise', 'wantsChildren', 'pets',
  'preferredSmoking', 'dateOthersWithChildren', 'drugUse', 'vehicleOwnership', 'parentsMaritalStatus',
  'birthOrder', 'interests', 'personalityTypes',
  'headline', 'bio', 'talkAbout', 'personalityDescription', 'socialPreference', 'romantic',
  'goingOutPreference', 'whatMakesHappy', 'idealWeekend',
  'partnerQualities', 'partnerPersonality', 'relationshipPriorities',
  'educationLevel', 'occupation', 'industry', 'incomeBracket', 'religion',
  'secondLanguage',
];

const getMyProfile = asyncHandler(async (req, res) => {
  const profile = await Profile.findOne({ userId: req.user.id });
  if (!profile) return res.status(404).json({ error: 'Complete your profile to start discovering people.' });
  res.set('Cache-Control', 'no-store, private');
  res.json({ profile: serializeOwnProfile(profile, req.user) });
});

const reportUser = asyncHandler(async (req, res) => {
  const targetUserId = toObjectId(req.params.targetUserId);
  if (!targetUserId || targetUserId.equals(req.user._id)) {
    return res.status(400).json({ error: 'Choose another valid member to report.' });
  }
  const targetExists = await User.exists({ _id: targetUserId, isActive: true });
  if (!targetExists) return res.status(404).json({ error: 'That member is not available.' });
  const reason = req.body && req.body.reason;
  if (!isReportReason(reason)) {
    return res.status(400).json({ error: 'Choose a reason for your report.' });
  }
  const details = typeof req.body.details === 'string' ? req.body.details.trim() : '';
  if (details.length > 500) return res.status(400).json({ error: 'Report details must be 500 characters or fewer.' });
  try {
    const report = await Report.create({
      reporterUserId: req.user._id,
      targetType: 'user',
      targetId: targetUserId,
      reason,
      details,
    });
    emitToAdmin(req, 'admin:report-updated', { reportId: String(report._id), targetType: 'user' });
    res.status(201).json({ reported: true, reportId: String(report._id) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'You have already reported this member.' });
    throw error;
  }
});

const saveMyProfile = asyncHandler(async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Profile answers must be sent as an object.' });
  }
  const existing = await Profile.findOne({ userId: req.user.id })
    .select('onboardingComplete relationshipGoals interestedIn interests relationshipStatus eyeColor hairColor bodyType siblingCount birthOrder emailNotifications emailMatchNotifications emailMessageNotifications emailActivityUpdates emailMarketing city region country distanceKm +locationLatitude +locationLongitude');
  const updates = {};
  for (const field of profileFields) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) updates[field] = req.body[field];
  }
  const contactViolation = findProfileContactViolations(updates, publicProfileTextFields);
  if (contactViolation.hasViolations) {
    return res.status(400).json({
      error: PUBLIC_PROFILE_CONTACT_ERROR,
      fields: contactViolation.fields,
    });
  }
  for (const field of emailPreferenceFields) {
    if (Object.prototype.hasOwnProperty.call(req.body, field) && typeof req.body[field] !== 'boolean') {
      return res.status(400).json({ error: 'Email preferences must be selected or cleared.' });
    }
  }
  const activityEmailFields = [
    'emailMatchNotifications',
    'emailMessageNotifications',
    'emailActivityUpdates',
  ];
  const hasSpecificEmailPreference = activityEmailFields.concat('emailMarketing')
    .some((field) => Object.prototype.hasOwnProperty.call(req.body, field));
  if (hasSpecificEmailPreference) {
    updates.emailNotifications = activityEmailFields.some((field) => {
      if (Object.prototype.hasOwnProperty.call(updates, field)) return updates[field];
      return existing && typeof existing[field] === 'boolean'
        ? existing[field]
        : Boolean(existing && existing.emailNotifications);
    });
  } else if (Object.prototype.hasOwnProperty.call(updates, 'emailNotifications')) {
    activityEmailFields.forEach((field) => {
      updates[field] = updates.emailNotifications;
    });
  }
  if (Object.prototype.hasOwnProperty.call(req.body, 'partnerQualities')) {
    const qualities = req.body.partnerQualities;
    if (!Array.isArray(qualities) || qualities.some((quality) => typeof quality !== 'string')) {
      return res.status(400).json({ error: 'Choose up to 5 partner qualities.' });
    }
    const cleanedQualities = qualities.map((quality) => quality.trim()).filter(Boolean);
    if (cleanedQualities.length > 5 || cleanedQualities.some((quality) => quality.length > 40)) {
      return res.status(400).json({ error: 'Choose up to 5 partner qualities, each 40 characters or fewer.' });
    }
    updates.partnerQualities = [...new Map(
      cleanedQualities.map((quality) => [quality.toLowerCase(), quality]),
    ).values()];
  }
  const requestedStep = Number(req.body.onboardingStep);
  const requiredMatchingFields = [
    ['relationshipGoals', 'at least one relationship goal', 4, 1],
    ['interestedIn', 'who you would like to meet', 4, 1],
    ['relationshipStatus', 'your marital status', 5],
    ['eyeColor', 'your eye color', 5],
    ['hairColor', 'your hair color', 5],
    ['bodyType', 'your body type', 5],
    ['siblingCount', 'your number of siblings', 7],
    ['birthOrder', 'your birth order', 7],
    ['interests', 'at least three interests', 8, 3],
  ];
  const missingMatchingField = requiredMatchingFields.find(([field, , requiredStep, minimumCount = 1]) => {
    const value = Object.prototype.hasOwnProperty.call(updates, field)
      ? updates[field]
      : existing && existing[field];
    const hasAnswer = Array.isArray(value)
      ? value.filter((item) => typeof item === 'string' && item.trim()).length >= minimumCount
      : typeof value === 'number'
        ? Number.isFinite(value) && value >= 0
        : typeof value === 'string' && value.trim().length > 0;
    return requestedStep >= requiredStep && !hasAnswer;
  });
  if ((!existing || existing.onboardingComplete !== true)
    && Number.isInteger(requestedStep)
    && missingMatchingField) {
    return res.status(400).json({ error: `Choose ${missingMatchingField[1]} before continuing.` });
  }
  if (req.body.onboardingComplete === true) {
    if (req.body.termsAccepted !== true) {
      return res.status(400).json({ error: 'Accept the Terms and Privacy Policy before finishing your profile.' });
    }
    if (req.body.communityPledgeAccepted !== true) {
      return res.status(400).json({ error: 'Accept the community promise before finishing your profile.' });
    }
    if ((!existing || existing.onboardingComplete !== true) && isPhoneVerificationConfigured()) {
      const user = await User.findById(req.user.id).select('+phoneVerifiedAt');
      if (!user || !user.phoneVerifiedAt) {
        return res.status(400).json({ error: 'Verify your phone number before finishing your profile.' });
      }
    }
    const profileData = {
      ...(await Profile.findOne({ userId: req.user.id }))?.toObject(),
      ...updates,
    };
    if (!isCoreProfileComplete(profileData)) {
      return res.status(400).json({ error: 'Add your birthday, gender, city, who you would like to meet, marital status, eye color, hair color, and body type before finishing.' });
    }
    if ((!existing || existing.onboardingComplete !== true) && !hasRequiredMatchmakingAnswers(profileData)) {
      return res.status(400).json({ error: 'Add relationship goals, birth order, number of siblings, and at least three interests before finishing.' });
    }
    if (!Array.isArray(profileData.photoFileNames) || !profileData.photoFileNames.length) {
      return res.status(400).json({ error: 'Add at least one profile photo before finishing.' });
    }
    const minAge = Number(profileData.partnerAgeMin);
    const maxAge = Number(profileData.partnerAgeMax);
    if (profileData.partnerAgeMin != null && profileData.partnerAgeMax != null
      && Number.isFinite(minAge) && Number.isFinite(maxAge) && minAge > maxAge) {
      return res.status(400).json({ error: 'Your preferred minimum age cannot be higher than your maximum age.' });
    }
    updates.onboardingComplete = true;
    updates.onboardingStep = 18;
    updates.termsAcceptedAt = new Date();
    updates.communityPledgeAcceptedAt = new Date();
  } else if (!existing) {
    updates.onboardingComplete = false;
  }
  const hasLocationUpdate = ['city', 'region', 'country']
    .some((field) => Object.prototype.hasOwnProperty.call(req.body, field));
  const hasDistanceUpdate = Object.prototype.hasOwnProperty.call(req.body, 'distanceKm');
  let locationEstimateAvailable;
  let clearLocationCoordinates = false;
  if (hasLocationUpdate || hasDistanceUpdate) {
    const savedDistance = Object.prototype.hasOwnProperty.call(updates, 'distanceKm')
      ? Number(updates.distanceKm)
      : existing && existing.distanceKm;
    const distanceIsLimited = Number.isFinite(savedDistance) && savedDistance > 0 && savedDistance < 500;
    if (!distanceIsLimited) {
      locationEstimateAvailable = true;
      clearLocationCoordinates = true;
    } else {
      const locationChanged = ['city', 'region', 'country'].some((field) => (
        Object.prototype.hasOwnProperty.call(updates, field)
        && String(updates[field] || '').trim() !== String(existing && existing[field] || '').trim()
      ));
      const hasSavedCoordinates = Number.isFinite(existing && existing.locationLatitude)
        && Number.isFinite(existing && existing.locationLongitude);
      if (locationChanged || !hasSavedCoordinates) {
        const locationText = (field) => (
          typeof updates[field] === 'string'
            ? updates[field].trim()
            : typeof (existing && existing[field]) === 'string'
              ? existing[field].trim()
              : ''
        );
        let coordinates = null;
        try {
          coordinates = await geocodeCityLocation(
            locationText('city'),
            locationText('region'),
            locationText('country'),
          );
        } catch (error) {
          if (!(error instanceof LocationLookupError)) throw error;
        }
        locationEstimateAvailable = Boolean(coordinates);
        if (coordinates) {
          updates.locationLatitude = coordinates.latitude;
          updates.locationLongitude = coordinates.longitude;
        } else {
          clearLocationCoordinates = true;
        }
      } else {
        locationEstimateAvailable = true;
      }
    }
  }
  const update = { $set: { ...updates, userId: req.user.id } };
  if (clearLocationCoordinates) {
    update.$unset = { locationLatitude: 1, locationLongitude: 1 };
  }
  const profile = await Profile.findOneAndUpdate(
    { userId: req.user.id },
    update,
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  emitToUser(req, req.user.id, 'profile:updated', { userId: String(req.user.id) });
  emitToMembers(req, 'profile:updated', { userId: String(req.user.id) });
  emitToAdmin(req, 'admin:member-updated', { userId: String(req.user.id) });
  res.json({
    profile: serializeOwnProfile(profile, req.user),
    ...(locationEstimateAvailable === undefined ? {} : { locationEstimateAvailable }),
  });
});

const uploadProfilePhotos = asyncHandler(async (req, res) => {
  const files = Array.isArray(req.files) ? req.files : [];
  if (!files.length) return res.status(400).json({ error: 'Choose at least one photo to upload.' });

  const existing = await Profile.findOne({ userId: req.user.id });
  const previousFiles = existing ? existing.photoFileNames : [];
  const photoLimit = getProfilePhotoLimit(req.user);
  if (!canAddProfilePhotos(req.user, previousFiles.length, files.length)) {
    return res.status(400).json({ error: `You can add up to ${photoLimit} profile photos.` });
  }

  const storedFiles = [];
  try {
    for (const file of files) storedFiles.push(await storeProfileImage(file));
    const photoFileNames = [...previousFiles, ...storedFiles];
    const photoUrl = existing && previousFiles.length
      ? existing.photoUrl
      : `/api/profiles/${req.user.id}/photos/0`;
    const updates = {
      photoFileNames,
      photoUrl,
      userId: req.user.id,
    };
    if (!existing) {
      updates.onboardingComplete = false;
      updates.onboardingStep = 14;
    } else if (existing.onboardingComplete === false) {
      updates.onboardingStep = Math.max(existing.onboardingStep || 0, 14);
    }

    const profile = await Profile.findOneAndUpdate(
      { userId: req.user.id },
      { $set: updates },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
    emitToUser(req, req.user.id, 'profile:updated', { userId: String(req.user.id), photoUpdated: true });
    emitToMembers(req, 'profile:updated', { userId: String(req.user.id), photoUpdated: true });
    emitToAdmin(req, 'admin:member-updated', { userId: String(req.user.id) });
    return res.status(201).json({ profile: serializeOwnProfile(profile, req.user) });
  } catch (error) {
    for (const fileName of storedFiles) {
      try {
        await removeProfileImage(fileName);
      } catch (cleanupError) {
        console.error('Unable to remove an unused profile photo:', cleanupError.message);
      }
    }
    throw error;
  }
});

const reorderProfilePhotos = asyncHandler(async (req, res) => {
  const profile = await Profile.findOne({ userId: req.user.id });
  if (!profile) return res.status(404).json({ error: 'Your profile is not available.' });
  const order = req.body && req.body.order;
  const photoCount = profile.photoFileNames.length;
  if (!Array.isArray(order) || order.length !== photoCount
    || order.some((index) => !Number.isInteger(index) || index < 0 || index >= photoCount)
    || new Set(order).size !== photoCount) {
    return res.status(400).json({ error: 'Choose a valid order for your saved photos.' });
  }
  const photoFileNames = order.map((index) => profile.photoFileNames[index]);
  const updated = await Profile.findOneAndUpdate(
    { _id: profile._id, userId: req.user.id, photoFileNames: profile.photoFileNames },
    {
      $set: {
        photoFileNames,
        photoUrl: photoFileNames.length ? `/api/profiles/${req.user.id}/photos/0` : '',
      },
    },
    { new: true, runValidators: true },
  );
  if (!updated) return res.status(409).json({ error: 'Your photos changed. Refresh and try again.' });
  emitToUser(req, req.user.id, 'profile:updated', { userId: String(req.user.id), photoUpdated: true });
  emitToMembers(req, 'profile:updated', { userId: String(req.user.id), photoUpdated: true });
  emitToAdmin(req, 'admin:member-updated', { userId: String(req.user.id) });
  res.json({ profile: serializeOwnProfile(updated, req.user) });
});

const removeProfilePhoto = asyncHandler(async (req, res) => {
  const photoIndex = parsePhotoIndex(req.params.photoIndex);
  if (photoIndex === null) return res.status(404).json({ error: 'That profile photo is not available.' });
  const profile = await Profile.findOne({ userId: req.user.id });
  if (!profile || !profile.photoFileNames[photoIndex]) {
    return res.status(404).json({ error: 'That profile photo is not available.' });
  }
  const oldFileName = profile.photoFileNames[photoIndex];
  const photoFileNames = [...profile.photoFileNames];
  photoFileNames.splice(photoIndex, 1);
  const updated = await Profile.findOneAndUpdate(
    { _id: profile._id, userId: req.user.id, photoFileNames: profile.photoFileNames },
    {
      $set: {
        photoFileNames,
        photoUrl: photoFileNames.length ? `/api/profiles/${req.user.id}/photos/0` : '',
      },
    },
    { new: true, runValidators: true },
  );
  if (!updated) return res.status(409).json({ error: 'Your photos changed. Refresh and try again.' });
  let warning = '';
  try {
    await removeProfileImage(oldFileName);
  } catch (error) {
    console.error('Unable to remove a deleted profile photo:', error.message);
    warning = 'The photo was removed from your profile, but its stored file needs cleanup.';
  }
  emitToUser(req, req.user.id, 'profile:updated', { userId: String(req.user.id), photoUpdated: true });
  emitToMembers(req, 'profile:updated', { userId: String(req.user.id), photoUpdated: true });
  emitToAdmin(req, 'admin:member-updated', { userId: String(req.user.id) });
  res.json({ profile: serializeOwnProfile(updated, req.user), warning });
});

const replaceProfilePhoto = asyncHandler(async (req, res) => {
  const photoIndex = parsePhotoIndex(req.params.photoIndex);
  if (photoIndex === null || !req.file) {
    return res.status(400).json({ error: 'Choose a valid photo to crop.' });
  }
  const profile = await Profile.findOne({ userId: req.user.id });
  if (!profile || !profile.photoFileNames[photoIndex]) {
    return res.status(404).json({ error: 'That profile photo is not available.' });
  }
  const newFileName = await storeProfileImage(req.file);
  const photoFileNames = [...profile.photoFileNames];
  const oldFileName = photoFileNames[photoIndex];
  photoFileNames[photoIndex] = newFileName;
  let updated;
  try {
    updated = await Profile.findOneAndUpdate(
      { _id: profile._id, userId: req.user.id, photoFileNames: profile.photoFileNames },
      {
        $set: {
          photoFileNames,
          photoUrl: `/api/profiles/${req.user.id}/photos/0`,
        },
      },
      { new: true, runValidators: true },
    );
    if (!updated) throw new Error('Your profile changed before the photo could be updated.');
  } catch (error) {
    await removeProfileImage(newFileName);
    throw error;
  }
  let warning = '';
  try {
    await removeProfileImage(oldFileName);
  } catch (error) {
    console.error('Unable to remove a replaced profile photo:', error.message);
    warning = 'Your cropped photo was saved, but its previous file needs cleanup.';
  }
  emitToUser(req, req.user.id, 'profile:updated', { userId: String(req.user.id), photoUpdated: true });
  emitToMembers(req, 'profile:updated', { userId: String(req.user.id), photoUpdated: true });
  emitToAdmin(req, 'admin:member-updated', { userId: String(req.user.id) });
  res.json({ profile: serializeOwnProfile(updated, req.user), warning });
});

const serveProfilePhoto = asyncHandler(async (req, res, next) => {
  const targetUserId = toObjectId(req.params.targetUserId);
  const photoIndex = Number(req.params.photoIndex);
  if (!targetUserId || !/^\d+$/.test(req.params.photoIndex) || !Number.isInteger(photoIndex) || photoIndex > 5) {
    return res.status(404).json({ error: 'That profile photo is not available.' });
  }

  const isOwnProfile = targetUserId.equals(req.user._id);
  if (!isOwnProfile) {
    const viewerProfile = await Profile.findOne({ userId: req.user.id }).select('onboardingComplete');
    if (!viewerProfile || viewerProfile.onboardingComplete !== true) {
      return res.status(403).json({ error: 'Please finish setting up your profile to continue.' });
    }
  }
  const [profile, targetUser, targetBlockedViewer] = await Promise.all([
    Profile.findOne({ userId: targetUserId }),
    User.exists({ _id: targetUserId, isActive: true }),
    isOwnProfile ? false : User.exists({ _id: targetUserId, blockedUserIds: req.user._id }),
  ]);
  const viewerBlockedTarget = (req.user.blockedUserIds || [])
    .some((blockedId) => String(blockedId) === String(targetUserId));
  if (!profile || !targetUser || (!isOwnProfile && (
    profile.discoverable === false || !profile.faceVerifiedAt || viewerBlockedTarget || targetBlockedViewer
  ))) {
    return res.status(404).json({ error: 'That profile photo is not available.' });
  }

  const fileName = profile.photoFileNames[photoIndex];
  if (!fileName) return res.status(404).json({ error: 'That profile photo is not available.' });
  const imagePath = resolveProfileImagePath(fileName);
  const contentType = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[fileName.split('.').pop()];
  res.set({
    'Cache-Control': 'private, no-store',
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
  });
  const stream = createReadStream(imagePath);
  stream.on('error', (error) => {
    if (error.code === 'ENOENT') {
      if (!res.headersSent) res.status(404).end();
      return;
    }
    next(error);
  });
  stream.pipe(res);
});

const recordProfileView = asyncHandler(async (req, res) => {
  const targetUserId = toObjectId(req.params.targetUserId);
  if (!targetUserId || targetUserId.equals(req.user._id)) {
    return res.status(400).json({ error: 'Choose another valid profile to view.' });
  }

  const viewerBlockedTarget = (req.user.blockedUserIds || [])
    .some((blockedId) => String(blockedId) === String(targetUserId));
  const [profile, targetUser, targetBlockedViewer] = await Promise.all([
    Profile.exists({
      userId: targetUserId,
      discoverable: { $ne: false },
      faceVerifiedAt: { $ne: null },
    }),
    User.exists({ _id: targetUserId, isActive: true }),
    User.exists({ _id: targetUserId, blockedUserIds: req.user._id }),
  ]);
  if (!profile || !targetUser || viewerBlockedTarget || targetBlockedViewer) {
    return res.status(404).json({ error: 'That profile is not available.' });
  }

  const view = { viewerUserId: req.user._id, viewedUserId: targetUserId };
  try {
    await ProfileView.findOneAndUpdate(
      view,
      { $set: { lastViewedAt: new Date(), seenAt: null }, $setOnInsert: view },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    await ProfileView.updateOne(view, { $set: { lastViewedAt: new Date(), seenAt: null } });
  }

  emitToUser(req, targetUserId, 'interest:updated', {
    type: 'view',
    fromUserId: String(req.user._id),
  });
  emitBadgeCounts(req, targetUserId);
  res.status(204).end();
});

const blockUser = asyncHandler(async (req, res) => {
  const targetUserId = toObjectId(req.params.targetUserId);
  if (!targetUserId || targetUserId.equals(req.user._id)) {
    return res.status(400).json({ error: 'Choose another valid account to block.' });
  }
  const target = await User.exists({ _id: targetUserId, isActive: true });
  if (!target) return res.status(404).json({ error: 'That account is not available.' });
  await User.updateOne(
    { _id: req.user._id },
    { $addToSet: { blockedUserIds: targetUserId } },
  );
  const io = req.app && req.app.get('io');
  let callHistorySaved = true;
  if (io) {
    if (typeof io.endCallsBetweenUsers === 'function') {
      try {
        await io.endCallsBetweenUsers(String(req.user._id), String(targetUserId));
      } catch (error) {
        callHistorySaved = false;
        console.error('Unable to save call history after a member was blocked:', error.message);
      }
    }
    const blockEvent = { userId: String(targetUserId), blockedBy: String(req.user._id) };
    io.to(`user:${String(targetUserId)}`).emit('conversation-blocked', blockEvent);
    io.to(`user:${String(req.user._id)}`).emit('conversation-blocked', blockEvent);
  }
  res.json({ blocked: true, callHistorySaved });
});

const unblockUser = asyncHandler(async (req, res) => {
  const targetUserId = toObjectId(req.params.targetUserId);
  if (!targetUserId || targetUserId.equals(req.user._id)) {
    return res.status(400).json({ error: 'Choose another valid account to unblock.' });
  }
  await User.updateOne(
    { _id: req.user._id },
    { $pull: { blockedUserIds: targetUserId } },
  );
  res.json({ blocked: false });
});

function toObjectId(value) {
  return mongoose.isValidObjectId(value) ? new mongoose.Types.ObjectId(value) : null;
}

function parsePhotoIndex(value) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const index = Number(value);
  return Number.isSafeInteger(index) && index >= 0 && index < 6 ? index : null;
}

function isCoreProfileComplete(profile) {
  const birthDate = new Date(profile.birthDate);
  if (!Number.isFinite(birthDate.getTime()) || birthDate > new Date()) return false;
  const today = new Date();
  const age = today.getUTCFullYear() - birthDate.getUTCFullYear()
    - (today.getUTCMonth() < birthDate.getUTCMonth()
      || (today.getUTCMonth() === birthDate.getUTCMonth() && today.getUTCDate() < birthDate.getUTCDate()) ? 1 : 0);
  return age >= 18 && age <= 100
    && typeof profile.gender === 'string'
    && profile.gender.trim().length > 0
    && typeof profile.relationshipStatus === 'string'
    && profile.relationshipStatus.trim().length > 0
    && typeof profile.eyeColor === 'string'
    && profile.eyeColor.trim().length > 0
    && typeof profile.hairColor === 'string'
    && profile.hairColor.trim().length > 0
    && typeof profile.bodyType === 'string'
    && profile.bodyType.trim().length > 0
    && Array.isArray(profile.interestedIn)
    && profile.interestedIn.some((value) => typeof value === 'string' && value.trim().length > 0)
    && typeof profile.city === 'string'
    && profile.city.trim().length > 0;
}

function hasRequiredMatchmakingAnswers(profile) {
  return Array.isArray(profile.relationshipGoals)
    && profile.relationshipGoals.some((value) => typeof value === 'string' && value.trim())
    && Number.isFinite(profile.siblingCount)
    && profile.siblingCount >= 0
    && typeof profile.birthOrder === 'string'
    && profile.birthOrder.trim().length > 0
    && Array.isArray(profile.interestedIn)
    && profile.interestedIn.some((value) => typeof value === 'string' && value.trim())
    && Array.isArray(profile.interests)
    && profile.interests.filter((value) => typeof value === 'string' && value.trim()).length >= 3;
}

function serializeOwnProfile(profile, user) {
  const serialized = profile.toObject();
  serialized.photoLimit = getProfilePhotoLimit(user);
  serialized.photoUrls = publicProfilePhotoUrls(serialized.userId, serialized.photoFileNames);
  if (serialized.photoUrls.length) serialized.photoUrl = serialized.photoUrls[0];
  serialized.identityVerified = isIdentityAndPhotoVerified(serialized);
  delete serialized.photoFileNames;
  return serialized;
}

module.exports = {
  blockUser,
  getMyProfile,
  recordProfileView,
  reportUser,
  removeProfilePhoto,
  reorderProfilePhotos,
  replaceProfilePhoto,
  saveMyProfile,
  serveProfilePhoto,
  uploadProfilePhotos,
  unblockUser,
};
