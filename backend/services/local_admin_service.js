// Seeds developer credentials only when the configured MongoDB host is local.
const User = require('../models/user');

const LOCAL_MONGO_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isLocalMongoUri(uri) {
  try {
    return LOCAL_MONGO_HOSTS.has(new URL(uri).hostname);
  } catch {
    return false;
  }
}

async function ensureLocalDevelopmentAdmin({
  nodeEnv = process.env.NODE_ENV,
  mongoUri = process.env.MONGODB_URI,
  email = process.env.LOCAL_ADMIN_EMAIL,
  password = process.env.LOCAL_ADMIN_PASSWORD,
  userModel = User,
  logger = console,
} = {}) {
  if (nodeEnv === 'production' || !isLocalMongoUri(mongoUri)) return false;
  if (!email && !password) return false;
  if (typeof email !== 'string' || !EMAIL_PATTERN.test(email.trim())) {
    throw new Error('LOCAL_ADMIN_EMAIL must be a valid email address.');
  }
  if (typeof password !== 'string' || password.length < 20) {
    throw new Error('LOCAL_ADMIN_PASSWORD must contain at least 20 characters.');
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existing = await userModel.findOne({ email: normalizedEmail }).select('+password');
  if (existing && existing.role !== 'admin') {
    throw new Error('LOCAL_ADMIN_EMAIL belongs to a member account. Choose a separate local admin email.');
  }
  if (existing && !existing.isActive) {
    throw new Error('The configured local administrator account is inactive.');
  }

  if (!existing) {
    await userModel.create({
      name: 'Local Administrator',
      email: normalizedEmail,
      password,
      role: 'admin',
      emailVerified: true,
    });
  } else {
    const matchesConfiguredPassword = await existing.comparePassword(password);
    if (!matchesConfiguredPassword) {
      existing.password = password;
      await existing.save();
    }
  }

  logger.info(`Local administrator is ready: ${normalizedEmail}`);
  return true;
}

module.exports = { ensureLocalDevelopmentAdmin, isLocalMongoUri };
