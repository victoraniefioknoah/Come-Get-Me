// Issues signed cookie sessions and keeps account-only data out of public profiles.
const jwt = require('jsonwebtoken');
const User = require('../models/user');
const ModerationAction = require('../models/moderation_action');
const Profile = require('../models/profile');
const PlatformSetting = require('../models/platform_setting');
const { asyncHandler } = require('../utils/helpers');
const { issueLoginCode, verifyAccountSecurityCode } = require('../services/account_security_service');
const {
  locationFields,
  resolveProfileCoordinates,
} = require('../services/geonames_location_service');

const sessionCookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/',
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

function createSession(userId) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is required to create a session.');
  return jwt.sign({ sub: userId }, secret, { expiresIn: '7d' });
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
  };
}

const register = asyncHandler(async (req, res) => {
    const settings = await PlatformSetting.findOne({ key: 'default' }).select('registrationEnabled').lean();
    if (settings && settings.registrationEnabled === false) {
      return res.status(403).json({ error: 'New member registration is temporarily disabled.' });
    }
    const { name, email, password } = req.body;
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.exists({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ error: 'An account with that email already exists.' });
    }

    let user;
    try {
      user = await User.create({
        name: name.trim(),
        email: normalizedEmail,
        password,
        termsAcceptedAt: new Date(),
      });
    } catch (error) {
      if (error.code === 11000) {
        const duplicateField = Object.keys(error.keyPattern || {})[0];
        if (duplicateField === 'email') {
          return res.status(409).json({ error: 'An account with that email already exists.' });
        }
      }
      throw error;
    }
    try {
      const profileData = {
        userId: user._id,
        gender: req.body.gender,
        genderShown: req.body.genderShown !== false,
        ethnicity: typeof req.body.ethnicity === 'string' ? req.body.ethnicity.trim() : '',
        birthDate: new Date(`${req.body.birthDate}T00:00:00.000Z`),
        country: typeof req.body.country === 'string' ? req.body.country.trim() : '',
        region: typeof req.body.region === 'string' ? req.body.region.trim() : '',
        city: typeof req.body.city === 'string' ? req.body.city.trim() : '',
        postalCode: typeof req.body.postalCode === 'string' ? req.body.postalCode.trim() : '',
        onboardingComplete: false,
        onboardingStep: 2,
      };
      let coordinates;
      try {
        coordinates = resolveProfileCoordinates(profileData);
      } catch (error) {
        console.error('Unable to resolve the registration location:', error.message);
      }
      await Profile.create({
        ...profileData,
        ...(coordinates ? locationFields(coordinates) : {}),
      });
    } catch (error) {
      try {
        await User.deleteOne({ _id: user._id });
      } catch (cleanupError) {
        console.error('Unable to remove an account after profile setup failed:', cleanupError.message);
      }
      throw error;
    }
    res.cookie('session', createSession(user.id), sessionCookie);
    res.status(201).json({ user: publicUser(user) });
});

async function authenticate(req, res, adminOnly = false) {
  const email = req.body.email.trim().toLowerCase();
  const user = await User.findOne({ email }).select('+password +moderationDisabledByActionId');
  const passwordMatches = user ? await user.comparePassword(req.body.password) : false;
  const appealOnly = user ? await requiresAppealOnlyAccess(user) : false;
  if (!passwordMatches
    || (!user.isActive && !user.deactivatedAt && !appealOnly)
    || (adminOnly && (user.role !== 'admin' || appealOnly))) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }

  if (user.twoFactorEnabled) {
    let challenge;
    try {
      challenge = await issueLoginCode(user, adminOnly ? 'admin_login' : 'login');
    } catch (error) {
      if (error.statusCode === 503) {
        return res.status(503).json({ error: 'We could not send a sign-in code right now. Please try again later.' });
      }
      throw error;
    }
    res.set('Cache-Control', 'no-store');
    return res.status(202).json({
      twoFactorRequired: true,
      challengeId: challenge.challengeId,
      appealOnly,
    });
  }

  if (!user.isActive && user.deactivatedAt) {
    user.isActive = true;
    user.deactivatedAt = null;
    await user.save();
  }
  res.cookie('session', createSession(user.id), sessionCookie);
  res.json({ user: publicUser(user), appealOnly });
}

const login = asyncHandler((req, res) => authenticate(req, res));
const adminLogin = asyncHandler((req, res) => authenticate(req, res, true));

const verifyLoginTwoFactor = asyncHandler(async (req, res) => {
  const purpose = req.body && req.body.purpose;
  if (!['login', 'admin_login'].includes(purpose)) {
    return res.status(400).json({ error: 'That sign-in code request is not valid.' });
  }
  const challenge = await verifyAccountSecurityCode({
    userId: undefined,
    challengeId: req.body.challengeId,
    purpose,
    code: req.body.code,
  });
  const user = await User.findById(challenge.userId).select('+moderationDisabledByActionId');
  const appealOnly = user ? await requiresAppealOnlyAccess(user) : false;
  if (!user
    || (!user.isActive && !user.deactivatedAt && !appealOnly)
    || (purpose === 'admin_login' && (user.role !== 'admin' || appealOnly))) {
    return res.status(401).json({ error: 'That sign-in request is no longer available.' });
  }
  if (!user.isActive && user.deactivatedAt) {
    user.isActive = true;
    user.deactivatedAt = null;
    await user.save();
  }
  res.cookie('session', createSession(user.id), sessionCookie);
  res.json({ user: publicUser(user), appealOnly });
});

async function requiresAppealOnlyAccess(user) {
  if (!user) return false;
  if (user.suspendedUntil && new Date(user.suspendedUntil).getTime() > Date.now()) return true;
  if (user.isActive || !user.moderationDisabledByActionId) return false;
  return Boolean(await ModerationAction.exists({
    _id: user.moderationDisabledByActionId,
    targetUserId: user._id,
    actionType: 'ban',
    status: 'active',
  }));
}

function logout(req, res) {
  res.clearCookie('session', { ...sessionCookie, maxAge: undefined });
  res.status(204).end();
}

const currentUser = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.user.id, isActive: true });
  if (!user) return res.status(401).json({ error: 'Your session is no longer valid.' });
  res.json({ user: publicUser(user) });
});

module.exports = {
  register,
  login,
  adminLogin,
  verifyLoginTwoFactor,
  logout,
  currentUser,
};
