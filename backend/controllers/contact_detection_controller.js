// Serves logged private-message contact detections strictly to authorized administrators.
const mongoose = require('mongoose');
const ContactDetectionLog = require('../models/contact_detection_log');
const User = require('../models/user');
const { asyncHandler } = require('../utils/helpers');

const VALID_TYPES = new Set(['all', 'phone', 'email']);

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const listContactDetections = asyncHandler(async (req, res) => {
  const type = typeof req.query.type === 'string' && req.query.type.trim()
    ? req.query.type.trim().toLowerCase()
    : 'all';
  if (!VALID_TYPES.has(type)) {
    return res.status(400).json({ error: 'Choose a valid contact detection type.' });
  }

  const parsedPage = Number.parseInt(req.query.page, 10);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const parsedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 25;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const filter = {};
  if (type !== 'all') {
    filter.detectedTypes = type;
  }

  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    const matchingUsers = await User.find({
      $or: [{ name: pattern }, { email: pattern }],
    }).select('_id').limit(50).lean();
    const matchingUserIds = matchingUsers.map((user) => user._id);

    const orClauses = [
      { 'detections.value': pattern },
      { messageExcerpt: pattern },
    ];
    if (matchingUserIds.length) {
      orClauses.push({ senderId: { $in: matchingUserIds } });
      orClauses.push({ recipientId: { $in: matchingUserIds } });
    }
    if (mongoose.isValidObjectId(search)) {
      const objectId = new mongoose.Types.ObjectId(search);
      orClauses.push({ messageId: objectId }, { matchId: objectId }, { senderId: objectId }, { recipientId: objectId });
    }
    filter.$or = orClauses;
  }

  const [logs, total] = await Promise.all([
    ContactDetectionLog.find(filter)
      .select('messageId matchId senderId recipientId messageKind detections detectedTypes messageExcerpt createdAt')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ContactDetectionLog.countDocuments(filter),
  ]);

  const userIdSet = new Set();
  for (const log of logs) {
    if (log.senderId) userIdSet.add(String(log.senderId));
    if (log.recipientId) userIdSet.add(String(log.recipientId));
  }
  const users = userIdSet.size
    ? await User.find({ _id: { $in: [...userIdSet] } }).select('name email').lean()
    : [];
  const userMap = new Map(users.map((user) => [String(user._id), user]));

  const formatUser = (userId) => {
    const id = userId ? String(userId) : '';
    const user = userMap.get(id);
    return {
      id,
      name: user ? user.name : 'Unknown member',
      email: user ? user.email : '',
    };
  };

  const detections = logs.map((log) => ({
    id: String(log._id),
    messageId: String(log.messageId),
    matchId: String(log.matchId),
    sender: formatUser(log.senderId),
    recipient: formatUser(log.recipientId),
    messageKind: log.messageKind || 'text',
    detections: Array.isArray(log.detections) ? log.detections : [],
    detectedTypes: Array.isArray(log.detectedTypes) ? log.detectedTypes : [],
    messageExcerpt: log.messageExcerpt || '',
    createdAt: log.createdAt,
  }));

  res.set('Cache-Control', 'no-store');
  res.json({ detections, page, limit, total });
});

module.exports = {
  listContactDetections,
};
