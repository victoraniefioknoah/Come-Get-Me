// Marks only local development accounts with @example.test email addresses as verified test accounts.
require('dotenv').config();

const mongoose = require('mongoose');
const User = require('../models/user');
const Profile = require('../models/profile');
const { isLocalMongoUri } = require('../services/local_admin_service');

const TEST_ACCOUNT_PASSWORD = process.env.TEST_ACCOUNT_PASSWORD || 'CgmTest!2026';

async function verifyLocalTestAccounts({
  nodeEnv = process.env.NODE_ENV,
  mongoUri = process.env.MONGODB_URI,
  password = TEST_ACCOUNT_PASSWORD,
  userModel = User,
  profileModel = Profile,
} = {}) {
  if (nodeEnv === 'production') {
    throw new Error('Local test accounts cannot be modified in production.');
  }
  if (!isLocalMongoUri(mongoUri)) {
    throw new Error('Local test accounts can only be modified against a local MongoDB URI.');
  }
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('TEST_ACCOUNT_PASSWORD must contain at least 8 characters.');
  }

  const accounts = await userModel.find({
    role: 'user',
    email: /@example\.test$/i,
  }).select('_id email name');

  const now = new Date();
  for (const account of accounts) {
    const withPassword = await userModel.findById(account._id).select('+password');
    withPassword.emailVerified = true;
    withPassword.password = password;
    await withPassword.save();

    await profileModel.findOneAndUpdate(
      { userId: account._id },
      {
        $set: {
          identityVerificationStatus: 'approved',
          identityVerificationConsentAt: now,
          identityVerificationSubmittedAt: now,
          identityVerificationReviewedAt: now,
          identityVerificationReason: '',
          faceVerifiedAt: now,
          localTestProfile: true,
        },
      },
      { upsert: true, setDefaultsOnInsert: true, returnDocument: 'after' },
    );
  }

  return { count: accounts.length, password };
}

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI must be configured in .env.');
  }
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const result = await verifyLocalTestAccounts();
    console.log(`Verified ${result.count} local test accounts.`);
    console.log(`Test account password: ${result.password}`);
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { verifyLocalTestAccounts };
