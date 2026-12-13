// Validates public contact submissions and serves messages only to authorized admins.
const mongoose = require('mongoose');
const ContactMessage = require('../models/contact_message');
const { asyncHandler } = require('../utils/helpers');
const { emitToAdmin } = require('../services/realtime_service');

const MESSAGE_KINDS = new Set(['contact', 'feedback']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const submitContactMessage = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const kind = body.kind;

  if (typeof body.website === 'string' && body.website.trim()) {
    return res.status(400).json({ error: 'The submission could not be accepted.' });
  }
  if (!MESSAGE_KINDS.has(kind)) {
    return res.status(400).json({ error: 'Choose a valid message type.' });
  }
  if (!name || name.length > 80) {
    return res.status(400).json({ error: 'Enter a name of 1 to 80 characters.' });
  }
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  if (!subject || subject.length > 120) {
    return res.status(400).json({ error: 'Enter a subject of 1 to 120 characters.' });
  }
  if (!message || message.length > 3000) {
    return res.status(400).json({ error: 'Enter a message of 1 to 3000 characters.' });
  }

  const submission = await ContactMessage.create({ kind, name, email, subject, message });
  emitToAdmin(req, 'admin:contact-message', { reference: String(submission._id) });
  res.status(201).json({
    message: 'Your message has been received.',
    reference: String(submission._id),
  });
});

const listContactMessages = asyncHandler(async (req, res) => {
  const status = req.query.status || 'all';
  if (!['all', 'new', 'reviewed'].includes(status)) {
    return res.status(400).json({ error: 'Choose a valid inbox status.' });
  }
  const parsedPage = Number.parseInt(req.query.page, 10);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const parsedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 25;
  const filter = status === 'all' ? {} : { status };
  const [messages, total] = await Promise.all([
    ContactMessage.find(filter)
      .select('kind name email subject message status createdAt reviewedAt')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ContactMessage.countDocuments(filter),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({ messages, page, limit, total });
});

const markContactMessageReviewed = asyncHandler(async (req, res) => {
  if (!req.body || req.body.status !== 'reviewed') {
    return res.status(400).json({ error: 'A reviewed status is required.' });
  }
  if (!mongoose.isValidObjectId(req.params.messageId)) {
    return res.status(400).json({ error: 'The message identifier is invalid.' });
  }
  const reviewerId = req.user && (req.user.id || req.user._id);
  const message = await ContactMessage.findByIdAndUpdate(
    req.params.messageId,
    { $set: { status: 'reviewed', reviewedAt: new Date(), reviewedBy: reviewerId } },
    { returnDocument: 'after', runValidators: true },
  ).select('kind name email subject message status createdAt reviewedAt');
  if (!message) return res.status(404).json({ error: 'The message was not found.' });
  emitToAdmin(req, 'admin:contact-message', { messageId: String(message._id) });
  res.set('Cache-Control', 'no-store');
  res.json({ message });
});

module.exports = {
  listContactMessages,
  markContactMessageReviewed,
  submitContactMessage,
};
