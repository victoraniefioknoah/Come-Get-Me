// Promotes one existing account to the first administrator through an operator-only command.
require('dotenv').config();

const mongoose = require('mongoose');
const User = require('../models/user');

const BOOTSTRAP_CLAIM_ID = 'first-admin';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function promoteFirstAdmin(email, {
  userModel = User,
  bootstrapCollection = mongoose.connection.collection('admin_bootstrap'),
  createdAt = new Date(),
} = {}) {
  if (typeof email !== 'string' || !EMAIL_PATTERN.test(email.trim())) {
    throw new Error('Provide a valid signup email with --email.');
  }
  const normalizedEmail = email.trim().toLowerCase();
  const account = await userModel.findOne({ email: normalizedEmail, isActive: true })
    .select('_id email role isActive');
  if (!account) throw new Error('No active account matches that email. Register through the website first.');
  if (account.role === 'admin') return { email: normalizedEmail, alreadyAdmin: true };

  const existingAdmins = await userModel.countDocuments({ role: 'admin' });
  if (existingAdmins) {
    throw new Error('An administrator already exists. This first-admin bootstrap can only run once.');
  }

  try {
    await bootstrapCollection.insertOne({
      _id: BOOTSTRAP_CLAIM_ID,
      email: normalizedEmail,
      createdAt,
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const claim = await bootstrapCollection.findOne({ _id: BOOTSTRAP_CLAIM_ID });
    if (!claim || claim.email !== normalizedEmail) {
      throw new Error('First-admin setup has already been claimed by another account.');
    }
  }

  const result = await userModel.updateOne(
    { _id: account._id, email: normalizedEmail, role: 'user', isActive: true },
    { $set: { role: 'admin' } },
  );
  if (result.modifiedCount !== 1) {
    throw new Error('The account changed during setup. Check its role before retrying.');
  }
  return { email: normalizedEmail, alreadyAdmin: false };
}

async function main(args) {
  const usage = 'Usage: npm run admin:bootstrap -- --email your-signup-email@example.com';
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
    console.log(usage);
    return;
  }
  const emailIndex = args.indexOf('--email');
  const email = emailIndex >= 0 ? args[emailIndex + 1] : '';
  if (args.length !== 2 || emailIndex !== 0 || !email) {
    throw new Error(usage);
  }
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI must be configured in .env.');

  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const result = await promoteFirstAdmin(email);
    console.log(result.alreadyAdmin
      ? 'This account already has administrator access.'
      : `Administrator access granted to ${result.email}. Sign in with its existing password.`);
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { promoteFirstAdmin };
