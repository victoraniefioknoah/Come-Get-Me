// Sends and verifies short-lived email codes for account security.
const crypto = require('node:crypto');
const AccountSecurityChallenge = require('../models/account_security_challenge');
const { sendEmail } = require('./email_service');

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function buildAccountSecurityEmail(code, purpose) {
  const action = {
    login: 'sign in to your account',
    admin_login: 'sign in to your account',
    enable_2fa: 'turn on two-factor authentication',
    disable_2fa: 'turn off two-factor authentication',
  }[purpose] || 'secure your account';
  const subject = 'Your Come & Get Me security code';
  const bodyText = [
    `Use this one-time code to ${action}:`,
    '',
    code,
    '',
    'This code expires in 10 minutes. Never share it with anyone.',
    'If you did not request this code, you can ignore this email. No changes will be made.',
  ].join('\n');
  return {
    subject: 'Your Come & Get Me security code',
    title: 'Your security code',
    preheader: `Use this one-time code to ${action}.`,
    bodyHtml: `<p style="margin:0 0 16px;text-align:center;color:#6d7180;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:400;line-height:1.6;">Use this one-time code to ${action}.</p>
        <div style="padding:16px 12px;border:1px solid #e2e5ef;border-radius:12px;background:#F3F5FA;text-align:center;color:#29231f;font-family:Arial,Helvetica,sans-serif;font-size:28px;font-weight:700;line-height:1.2;letter-spacing:6px;">${code}</div>
        <p style="margin:16px 0 0;text-align:center;color:#6d7180;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:400;line-height:1.6;">This code expires in <strong>10 minutes</strong>. Never share it with anyone.</p>
        <p style="margin:12px 0 0;text-align:center;color:#6d7180;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:400;line-height:1.6;">If you didn’t request this code, you can ignore this email. No changes will be made.</p>`,
    bodyText,
    footerNote: 'This is an account security email. You’ll receive it when a security action requires a code.',
  };
}

function hashCode(userId, purpose, code) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is required to protect account security codes.');
  return crypto.createHmac('sha256', secret).update(`${userId}:${purpose}:${code}`).digest('hex');
}

async function sendAccountSecurityCode(user, purpose) {
  if (!user || typeof user.email !== 'string' || !user.email) {
    const error = new Error('Add an email address before using email security codes.');
    error.statusCode = 409;
    throw error;
  }
  const code = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);
  await AccountSecurityChallenge.deleteMany({ userId: user._id, purpose, usedAt: null });
  const challenge = await AccountSecurityChallenge.create({
    userId: user._id,
    purpose,
    codeHash: hashCode(user._id, purpose, code),
    attemptsRemaining: MAX_ATTEMPTS,
    expiresAt,
  });
  try {
    await sendEmail({
      to: user.email,
      ...buildAccountSecurityEmail(code, purpose),
    });
  } catch (cause) {
    await AccountSecurityChallenge.deleteOne({ _id: challenge._id });
    if (cause.code === 'EMAIL_NOT_CONFIGURED') throw cause;
    console.error('Unable to deliver an account security code:', cause.message);
    const error = new Error('We could not send an email code. Check your email settings and try again.');
    error.statusCode = 503;
    throw error;
  }
  return { challengeId: String(challenge._id), expiresAt };
}

async function verifyAccountSecurityCode({ userId, challengeId, purpose, code }) {
  if (!/^[a-f\d]{24}$/i.test(String(challengeId || '')) || !/^\d{6}$/.test(String(code || ''))) {
    const error = new Error('Enter the six-digit code from your email.');
    error.statusCode = 400;
    throw error;
  }
  const challengeFilter = {
    _id: challengeId,
    purpose,
    usedAt: null,
    expiresAt: { $gt: new Date() },
    attemptsRemaining: { $gt: 0 },
  };
  if (userId) challengeFilter.userId = userId;
  const challenge = await AccountSecurityChallenge.findOne(challengeFilter).select('+codeHash');
  const challengeUserId = challenge && challenge.userId;
  if (!challenge) {
    const error = new Error('That code has expired or is no longer available. Request a new one.');
    error.statusCode = 400;
    throw error;
  }
  const actualHash = Buffer.from(hashCode(challengeUserId, purpose, code), 'hex');
  const expectedHash = Buffer.from(challenge.codeHash, 'hex');
  const valid = actualHash.length === expectedHash.length
    && crypto.timingSafeEqual(actualHash, expectedHash);
  if (!valid) {
    await AccountSecurityChallenge.updateOne(
      { _id: challenge._id, attemptsRemaining: challenge.attemptsRemaining },
      { $inc: { attemptsRemaining: -1 } },
    );
    const error = new Error('That code is incorrect. Check it and try again.');
    error.statusCode = 400;
    throw error;
  }
  const consumed = await AccountSecurityChallenge.updateOne(
    { _id: challenge._id, usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
  );
  if (consumed.modifiedCount !== 1) {
    const error = new Error('That code has already been used. Request a new one.');
    error.statusCode = 409;
    throw error;
  }
  return challenge;
}

async function issueLoginCode(user, purpose) {
  return sendAccountSecurityCode(user, purpose);
}

module.exports = {
  buildAccountSecurityEmail,
  issueLoginCode,
  sendAccountSecurityCode,
  verifyAccountSecurityCode,
};
