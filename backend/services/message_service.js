// Shares persistence, safety signals, and socket serialization between message transports.
const ContactDetectionLog = require('../models/contact_detection_log');
const Message = require('../models/message');
const { detectContactInfo } = require('../utils/contact_detection');
const { emitToAdmin } = require('./realtime_service');
const { emitBadgeCounts } = require('./badge_counts_service');

const SUSPICIOUS_LINK_PATTERN = /(?:https?:\/\/|www\.)/gi;
const FINANCIAL_SOLICITATION_PATTERN = /\b(?:wire transfer|gift card|crypto(?:currency)? investment|send (?:me )?money|bank details|cash app|western union)\b/i;

async function getSafetySignals(senderId, matchId, body) {
  const signals = [];
  if (body.trim()) {
    const repeatCount = await Message.countDocuments({
      senderId,
      matchId,
      body: new RegExp(`^${escapeRegExp(body.trim())}$`, 'i'),
      createdAt: { $gte: new Date(Date.now() - 10 * 60 * 1000) },
    });
    if (repeatCount >= 2) signals.push('repeated_text');
  }
  if ((body.match(SUSPICIOUS_LINK_PATTERN) || []).length > 1) signals.push('suspicious_link');
  if (FINANCIAL_SOLICITATION_PATTERN.test(body)) signals.push('financial_solicitation');
  return signals;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function createMessage({
  matchId,
  senderId,
  recipientId,
  kind = 'text',
  body = '',
  media,
  callType,
  callStatus,
  callDurationSeconds,
  replyToMessage,
}) {
  const safetySignals = await getSafetySignals(senderId, matchId, body);
  const message = await Message.create({
    matchId,
    senderId,
    recipientId,
    kind,
    body,
    media,
    callType,
    callStatus,
    callDurationSeconds,
    replyToMessageId: replyToMessage ? replyToMessage._id : null,
    replyToKind: replyToMessage ? replyToMessage.kind : null,
    replyToBody: replyToMessage ? String(replyToMessage.body || '').slice(0, 160) : '',
    replyToSenderId: replyToMessage ? replyToMessage.senderId : null,
    safetySignals,
  });

  const contactDetection = detectContactInfo(body);
  if (contactDetection.hasContactInfo) {
    try {
      await ContactDetectionLog.create({
        messageId: message._id,
        matchId: message.matchId,
        senderId: message.senderId,
        recipientId: message.recipientId,
        messageKind: message.kind || kind,
        detections: contactDetection.detections,
        detectedTypes: [...new Set(contactDetection.detections.map((item) => item.type))],
        messageExcerpt: String(body || '').slice(0, 500),
      });
      emitToAdmin(null, 'admin:contact-detection', {
        messageId: String(message._id),
        matchId: String(message.matchId),
        senderId: String(message.senderId),
        recipientId: String(message.recipientId),
      });
    } catch (error) {
      // Never block or alter private message delivery if background contact logging fails.
      console.error('Failed to record private message contact detection.', error);
    }
  }

  return message;
}

function publicMessage(message, { includeReadAt = false } = {}) {
  const id = String(message._id || message.id);
  const matchId = String(message.matchId);
  const isDeleted = Boolean(message.deletedAt);
  return {
    id,
    matchId,
    senderId: String(message.senderId),
    recipientId: String(message.recipientId),
    kind: isDeleted ? 'deleted' : message.kind || 'text',
    body: isDeleted ? '' : message.body || '',
    media: !isDeleted && message.media
      ? {
        mimeType: message.media.mimeType,
        byteLength: message.media.byteLength,
        durationSeconds: message.media.durationSeconds,
        url: `/api/messages/${encodeURIComponent(matchId)}/${encodeURIComponent(id)}/media`,
      }
      : null,
    callType: message.callType || null,
    callStatus: message.callStatus || null,
    callDurationSeconds: message.callDurationSeconds || null,
    replyTo: message.replyToMessageId ? {
      id: String(message.replyToMessageId),
      kind: message.replyToKind || 'text',
      body: message.replyToBody || '',
      senderId: String(message.replyToSenderId || ''),
    } : null,
    pinnedAt: message.pinnedAt || null,
    pinnedBy: message.pinnedBy ? String(message.pinnedBy) : null,
    deliveredAt: message.deliveredAt || null,
    readAt: includeReadAt ? message.readAt || null : null,
    deletedAt: message.deletedAt || null,
    createdAt: message.createdAt,
  };
}

function emitMessage(io, message) {
  if (!io) return;
  io.to(`user:${String(message.recipientId)}`).emit('new-message', publicMessage(message));
  emitBadgeCounts(io, message.recipientId);
}

function getIceServers(userId, now = Date.now()) {
  const stunUrl = process.env.WEBRTC_STUN_URL || 'stun:stun.l.google.com:19302';
  const iceServers = [{ urls: stunUrl }];
  const turnUrl = process.env.WEBRTC_TURN_URL;
  const sharedSecret = process.env.WEBRTC_TURN_SHARED_SECRET;
  if (turnUrl && sharedSecret) {
    const expiresAt = Math.floor(now / 1000) + 60 * 60;
    const username = `${expiresAt}:${userId}`;
    const credential = require('node:crypto')
      .createHmac('sha1', sharedSecret)
      .update(username)
      .digest('base64');
    iceServers.push({ urls: turnUrl, username, credential });
  }
  return { iceServers, expiresInSeconds: 3600 };
}

module.exports = {
  createMessage,
  emitMessage,
  getIceServers,
  getSafetySignals,
  publicMessage,
};
