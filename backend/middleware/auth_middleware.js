// Resolves signed sessions and keeps member and restricted-page access separate.
const jwt = require('jsonwebtoken');
const User = require('../models/user');
const Profile = require('../models/profile');
const { hasSubmittedIdentity, missingProfileAnswers } = require('../utils/profile_completion');

function authenticationError(message) {
  const error = new Error(message);
  error.name = 'AuthenticationError';
  return error;
}

async function getAuthenticatedUser(req, allowSuspended = false) {
  const token = req.cookies.session;
  if (!token) throw authenticationError('Please sign in to continue.');

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      throw authenticationError('Your session has expired. Please sign in again.');
    }
    throw error;
  }

  const user = await User.findOne({
    _id: payload.sub,
    ...(allowSuspended ? {} : { isActive: true }),
  }).select('+membershipPlan');
  if (!user || (!allowSuspended && !user.isActive)) {
    throw authenticationError('Your session is no longer valid.');
  }
  if (!allowSuspended && user.suspendedUntil && new Date(user.suspendedUntil).getTime() > Date.now()) {
    const error = authenticationError(`Your account is suspended until ${new Date(user.suspendedUntil).toISOString()}. You can appeal this decision.`);
    error.name = 'AccountSuspendedError';
    throw error;
  }
  return user;
}

async function requireAuth(req, res, next) {
  try {
    req.user = await getAuthenticatedUser(req);
    next();
  } catch (error) {
    if (error.name === 'AccountSuspendedError') {
      return res.status(403).json({ error: error.message, appealUrl: '/pages/appeal.html' });
    }
    if (error.name === 'AuthenticationError') {
      return res.status(401).json({ error: error.message });
    }
    next(error);
  }
}

async function requirePageAuth(req, res, next) {
  try {
    req.user = await getAuthenticatedUser(req);
    next();
  } catch (error) {
    if (error.name === 'AccountSuspendedError') {
      return res.redirect('/pages/appeal.html');
    }
    if (error.name === 'AuthenticationError') {
      return res.redirect('/pages/login.html');
    }
    next(error);
  }
}

async function requireAdminPage(req, res, next) {
  try {
    req.user = await getAuthenticatedUser(req);
    if (req.user.role !== 'admin') return res.redirect('/admin/login.html');
    next();
  } catch (error) {
    if (error.name === 'AccountSuspendedError') {
      return res.redirect('/pages/appeal.html');
    }
    if (error.name === 'AuthenticationError') {
      return res.redirect('/admin/login.html');
    }
    next(error);
  }
}

async function getProfileSetupRedirect(userId) {
  const profile = await Profile.findOne({ userId });
  if (!profile || profile.onboardingComplete !== true || missingProfileAnswers(profile).length
    || !Array.isArray(profile.photoFileNames) || !profile.photoFileNames.length) {
    return '/pages/edit_profile.html?setup=1&resume=1';
  }
  if (!hasSubmittedIdentity(profile)) return '/pages/edit_profile.html?focus=verification';
  return '';
}

async function requireCompleteProfile(req, res, next) {
  try {
    const redirectUrl = await getProfileSetupRedirect(req.user.id);
    if (redirectUrl) return res.redirect(redirectUrl);
    next();
  } catch (error) {
    next(error);
  }
}

async function requireCompleteProfileApi(req, res, next) {
  try {
    const redirectUrl = await getProfileSetupRedirect(req.user.id);
    if (redirectUrl) {
      return res.status(403).json({
        error: 'Finish every profile question and submit identity verification to continue.',
        redirectUrl,
      });
    }
    next();
  } catch (error) {
    next(error);
  }
}

async function requireAppealAuth(req, res, next) {
  try {
    req.user = await getAuthenticatedUser(req, true);
    next();
  } catch (error) {
    if (error.name === 'AuthenticationError') {
      return res.status(401).json({ error: error.message });
    }
    next(error);
  }
}

module.exports = {
  requireAdminPage,
  requireAppealAuth,
  requireAuth,
  requireCompleteProfile,
  requireCompleteProfileApi,
  requirePageAuth,
};
