// Authenticates chat sockets and authorizes private delivery, presence, and call signaling.
const { randomUUID } = require('node:crypto');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const cookie = require('cookie');
const mongoose = require('mongoose');
const User = require('../models/user');
const Profile = require('../models/profile');
const Message = require('../models/message');
const { findAuthorizedMatch, findReplyTarget, otherParticipantId } = require('../controllers/message_controller');
const { createMessage, emitMessage, publicMessage } = require('../services/message_service');
const { isUserOnline, setIo } = require('../services/realtime_service');

const CALL_RING_TIMEOUT_MS = 35_000;

function createChatSocket(server) {
  const io = new Server(server, {
    cors: {
      origin: process.env.CLIENT_ORIGIN || false,
      credentials: true,
    },
  });
  setIo(io);

  io.use(async (socket, next) => {
    try {
      const cookies = cookie.parse(socket.handshake.headers.cookie || '');
      if (!cookies.session || !process.env.JWT_SECRET) {
        return next(new Error('Authentication required.'));
      }
      const session = jwt.verify(cookies.session, process.env.JWT_SECRET);
      const user = await User.findOne({ _id: session.sub, isActive: true }).select('_id role suspendedUntil');
      if (!user || isFuture(user.suspendedUntil)) return next(new Error('Authentication required.'));
      if (user.role !== 'admin') {
        const profile = await Profile.findOne({ userId: user._id }).select('onboardingComplete');
        if (!profile || profile.onboardingComplete !== true) {
          return next(new Error('Please finish setting up your profile to continue.'));
        }
      }
      socket.data.userId = session.sub;
      socket.data.role = user.role || 'user';
      next();
    } catch (error) {
      next(new Error('Authentication required.'));
    }
  });

  const activeCalls = new Map();
  const callByUser = new Map();
  const messageAttemptsByUser = new Map();
  const callAttemptsByUser = new Map();
  io.endCallsBetweenUsers = async (firstUserId, secondUserId) => {
    const firstCallId = callByUser.get(String(firstUserId));
    const secondCallId = callByUser.get(String(secondUserId));
    if (!firstCallId || firstCallId !== secondCallId) return false;
    const call = activeCalls.get(firstCallId);
    if (!call) return false;
    await finishCall(
      io,
      activeCalls,
      callByUser,
      call,
      call.status === 'connected' ? 'completed' : 'missed',
    );
    return true;
  };
  io.endCallsForUser = async (targetUserId) => {
    const callId = callByUser.get(String(targetUserId));
    const call = callId && activeCalls.get(callId);
    if (!call) return false;
    await finishCall(
      io,
      activeCalls,
      callByUser,
      call,
      call.status === 'connected' ? 'completed' : 'missed',
    );
    return true;
  };
  io.disconnectUser = (targetUserId) => {
    io.in(`user:${String(targetUserId)}`).disconnectSockets(true);
  };
  io.on('connection', (socket) => {
    const userId = String(socket.data.userId);
    const userRoom = `user:${userId}`;
    const wasOnline = isUserOnline(io, userId);
    socket.join(userRoom);
    if (socket.data.role === 'admin') {
      socket.join('admin');
    } else {
      socket.join('members');
    }
    if (!wasOnline && socket.data.role !== 'admin') {
      io.to('members').emit('member-presence', { userId, online: true });
    }
    const sentAt = rateLimitBucket(messageAttemptsByUser, userId);
    const callAttempts = rateLimitBucket(callAttemptsByUser, userId);
    let lastTypingAt = 0;

    socket.on('send-message', async (payload, acknowledge) => {
      const ack = safeAcknowledge(acknowledge);
      try {
        if (!withinRateLimit(sentAt, 30, 60_000)) {
          return ack({ error: 'You are sending messages too quickly. Please wait a moment.' });
        }
        sentAt.push(Date.now());
        if (!payload || !mongoose.isValidObjectId(payload.matchId) || typeof payload.body !== 'string') {
          return ack({ error: 'That message could not be sent.' });
        }
        const body = payload.body.trim();
        if (!body || body.length > 10000) {
          return ack({ error: 'Messages must be between 1 and 10000 characters.' });
        }
        const [activeUser, match] = await Promise.all([
          User.findOne({ _id: userId, isActive: true }).select('messagingRestrictedUntil suspendedUntil'),
          findAuthorizedMatch(payload.matchId, userId),
        ]);
        if (!activeUser) return ack({ error: 'Your account is no longer active.' });
        if (isFuture(activeUser.suspendedUntil)) return ack({ error: 'Your account is suspended.' });
        if (isFuture(activeUser.messagingRestrictedUntil)) {
          return ack({ error: `Messaging is temporarily restricted until ${activeUser.messagingRestrictedUntil.toISOString()}.` });
        }
        if (!match) return ack({ error: 'Conversation not found.' });
        const replyToMessage = await findReplyTarget(match._id, payload.replyToId, userId);
        const recipientId = String(otherParticipantId(match, userId));
        const message = await createMessage({
          matchId: match.id,
          senderId: userId,
          recipientId,
          body,
          replyToMessage,
        });
        emitMessage(io, message);
        ack({ message: publicMessage(message) });
      } catch (error) {
        console.error('Unable to deliver chat message:', error.message);
        ack({ error: error.statusCode === 400 ? error.message : 'The message could not be sent. Please try again.' });
      }
    });

    socket.on('message-delivered', async (payload, acknowledge) => {
      const ack = safeAcknowledge(acknowledge);
      try {
        if (!payload || !mongoose.isValidObjectId(payload.matchId)
          || !mongoose.isValidObjectId(payload.messageId)) {
          return ack({ error: 'That delivery receipt is not valid.' });
        }
        const match = await findAuthorizedMatch(payload.matchId, userId);
        if (!match) return ack({ error: 'Conversation not found.' });
        const message = await Message.findOneAndUpdate(
          {
            _id: payload.messageId,
            matchId: match._id,
            recipientId: userId,
            hiddenForUserIds: { $ne: userId },
            deletedAt: null,
            deliveredAt: null,
          },
          { $set: { deliveredAt: new Date() } },
          { new: true },
        );
        if (message) {
          io.to(`user:${String(message.senderId)}`).emit('message-delivery', {
            matchId: String(match._id),
            messageId: String(message._id),
            deliveredAt: message.deliveredAt,
          });
        }
        ack({ delivered: Boolean(message) });
      } catch (error) {
        console.error('Unable to record message delivery:', error.message);
        ack({ error: 'The delivery receipt could not be recorded.' });
      }
    });

    socket.on('feed:viewing', (payload) => {
      const postId = payload && mongoose.isValidObjectId(payload.postId) ? String(payload.postId) : '';
      socket.data.activePostId = postId;
    });

    socket.on('typing', async (payload) => {
      try {
        if (Date.now() - lastTypingAt < 200) return;
        lastTypingAt = Date.now();
        if (!payload || !mongoose.isValidObjectId(payload.matchId)
          || typeof payload.typing !== 'boolean') return;
        const match = await findAuthorizedMatch(payload.matchId, userId);
        if (!match) return;
        const sender = await User.findOne({ _id: userId, isActive: true })
          .select('messagingRestrictedUntil suspendedUntil');
        if (!sender || isFuture(sender.messagingRestrictedUntil) || isFuture(sender.suspendedUntil)) return;
        const recipientId = otherParticipantId(match, userId);
        io.to(`user:${String(recipientId)}`).emit('typing', {
          matchId: String(match._id),
          userId,
          typing: payload.typing,
        });
      } catch (error) {
        console.error('Unable to update typing state:', error.message);
      }
    });

    socket.on('get-presence', async (payload, acknowledge) => {
      const ack = safeAcknowledge(acknowledge);
      try {
        if (!payload || !mongoose.isValidObjectId(payload.matchId)) {
          return ack({ error: 'Conversation not found.' });
        }
        const match = await findAuthorizedMatch(payload.matchId, userId);
        if (!match) return ack({ error: 'Conversation not found.' });
        const otherId = String(otherParticipantId(match, userId));
        const otherUser = await User.findOne({ _id: otherId, isActive: true })
          .select('lastSeenAt');
        if (!otherUser) {
          return ack({ error: 'Presence is unavailable.' });
        }
        ack({
          online: isRoomOccupied(io, `user:${otherId}`),
          lastSeenAt: otherUser.lastSeenAt || null,
        });
      } catch (error) {
        console.error('Unable to retrieve conversation presence:', error.message);
        ack({ error: 'Presence is temporarily unavailable.' });
      }
    });

    socket.on('call:initiate', async (payload, acknowledge) => {
      const ack = safeAcknowledge(acknowledge);
      if (!withinRateLimit(callAttempts, 5, 60_000)) {
        return ack({ error: 'Too many calls. Please wait before trying again.', status: 'busy' });
      }
      callAttempts.push(Date.now());
      if (!payload || !mongoose.isValidObjectId(payload.matchId)
        || !['audio', 'video'].includes(payload.callType)) {
        return ack({ error: 'Choose a valid conversation and call type.' });
      }
      if (callByUser.has(userId)) {
        return ack({ error: 'You are already in a call.', status: 'busy' });
      }
      callByUser.set(userId, 'pending');
      try {
        const [caller, match] = await Promise.all([
          User.findOne({ _id: userId, isActive: true }).select('callingRestrictedUntil suspendedUntil'),
          findAuthorizedMatch(payload.matchId, userId),
        ]);
        if (!caller) {
          callByUser.delete(userId);
          return ack({ error: 'Your account is no longer active.' });
        }
        if (isFuture(caller.suspendedUntil)) {
          callByUser.delete(userId);
          return ack({ error: 'Your account is suspended.' });
        }
        if (isFuture(caller.callingRestrictedUntil)) {
          callByUser.delete(userId);
          return ack({ error: `Calling is temporarily restricted until ${caller.callingRestrictedUntil.toISOString()}.` });
        }
        if (!match) {
          callByUser.delete(userId);
          return ack({ error: 'Conversation not found.' });
        }
        const recipientId = String(otherParticipantId(match, userId));
        if (callByUser.has(recipientId)) {
          callByUser.delete(userId);
          return ack({ error: 'This member is busy or unavailable.', status: 'busy' });
        }
        if (!isRoomOccupied(io, `user:${recipientId}`)) {
          callByUser.delete(userId);
          return ack({ error: 'This member is offline. You can leave a message instead.', status: 'unavailable' });
        }
        const recipient = await User.findOne({ _id: recipientId, isActive: true })
          .select('callingRestrictedUntil suspendedUntil');
        if (!recipient || isFuture(recipient.callingRestrictedUntil) || isFuture(recipient.suspendedUntil)) {
          callByUser.delete(userId);
          return ack({ error: 'This member is unavailable for calls.', status: 'unavailable' });
        }

        const call = {
          id: randomUUID(),
          matchId: String(match._id),
          callerId: userId,
          recipientId,
          callType: payload.callType,
          callerSocketId: socket.id,
          recipientSocketId: null,
          status: 'ringing',
          createdAt: Date.now(),
          acceptedAt: null,
          timer: null,
        };
        callByUser.set(userId, call.id);
        callByUser.set(recipientId, call.id);
        activeCalls.set(call.id, call);
        call.timer = setTimeout(() => {
          finishCall(io, activeCalls, callByUser, call, 'missed')
            .catch((error) => console.error('Unable to save a missed-call record:', error.message));
        }, CALL_RING_TIMEOUT_MS);
        if (call.timer.unref) call.timer.unref();
        io.to(`user:${recipientId}`).emit('incoming-call', {
          callId: call.id,
          matchId: call.matchId,
          callType: call.callType,
          callerId: userId,
        });
        io.to(`user:${userId}`).emit('call:status', {
          callId: call.id,
          status: 'ringing',
          recipientId,
        });
        ack({ callId: call.id, status: 'ringing' });
      } catch (error) {
        callByUser.delete(userId);
        console.error('Unable to start a call:', error.message);
        ack({ error: 'The call could not be started. Please try again.' });
      }
    });

    socket.on('call:respond', async (payload, acknowledge) => {
      const ack = safeAcknowledge(acknowledge);
      const call = payload && activeCalls.get(payload.callId);
      if (!call || call.recipientId !== userId || call.status !== 'ringing') {
        return ack({ error: 'This call is no longer available.' });
      }
      if (payload.accept !== true) {
        try {
          await finishCall(io, activeCalls, callByUser, call, 'declined');
          return ack({ status: 'declined' });
        } catch (error) {
          console.error('Unable to save a declined-call record:', error.message);
          return ack({ error: 'The call ended, but its history could not be saved.' });
        }
      }
      try {
        const [callerMatch, recipient] = await Promise.all([
          findAuthorizedMatch(call.matchId, userId),
          User.findOne({ _id: userId, isActive: true }).select('callingRestrictedUntil suspendedUntil'),
        ]);
        if (!callerMatch || !recipient || isFuture(recipient.callingRestrictedUntil)
          || isFuture(recipient.suspendedUntil)) {
          await finishCall(io, activeCalls, callByUser, call, 'missed');
          return ack({ error: 'This call is no longer available.' });
        }
        clearTimeout(call.timer);
        call.status = 'connected';
        call.acceptedAt = Date.now();
        call.recipientSocketId = socket.id;
        io.to(call.callerSocketId).emit('call:accepted', {
          callId: call.id,
          matchId: call.matchId,
          callType: call.callType,
        });
        io.to(socket.id).emit('call:accepted', {
          callId: call.id,
          matchId: call.matchId,
          callType: call.callType,
        });
        io.to(`user:${call.recipientId}`).except(socket.id).emit('call:accepted-elsewhere', {
          callId: call.id,
        });
        ack({ status: 'accepted' });
      } catch (error) {
        console.error('Unable to accept a call:', error.message);
        await finishCall(io, activeCalls, callByUser, call, 'missed');
        ack({ error: 'This call is no longer available.' });
      }
    });

    socket.on('call:signal', async (payload, acknowledge) => {
      const ack = safeAcknowledge(acknowledge);
      try {
        const call = payload && activeCalls.get(payload.callId);
        const expectedSocketId = call && (userId === call.callerId
          ? call.callerSocketId
          : call.recipientSocketId);
        if (!call || call.status !== 'connected'
          || ![call.callerId, call.recipientId].includes(userId)
          || expectedSocketId !== socket.id
          || !['offer', 'answer', 'ice'].includes(payload.signalType)
          || !payload.signal
          || JSON.stringify(payload.signal).length > 256_000) {
          return ack({ error: 'This call signal is not valid.' });
        }
        const match = await findAuthorizedMatch(call.matchId, userId);
        if (!match) {
          await finishCall(io, activeCalls, callByUser, call, 'completed');
          return ack({ error: 'Conversation not found.' });
        }
        const targetId = userId === call.callerId ? call.recipientId : call.callerId;
        const [sender, recipient] = await Promise.all([
          User.findOne({ _id: userId, isActive: true }).select('callingRestrictedUntil suspendedUntil'),
          User.findOne({ _id: targetId, isActive: true }).select('callingRestrictedUntil suspendedUntil'),
        ]);
        if (!sender || !recipient || isFuture(sender.callingRestrictedUntil)
          || isFuture(recipient.callingRestrictedUntil) || isFuture(sender.suspendedUntil)
          || isFuture(recipient.suspendedUntil)) {
          await finishCall(io, activeCalls, callByUser, call, 'completed');
          return ack({ error: 'Calling is no longer available for this account.' });
        }
        io.to(`user:${targetId}`).emit('call:signal', {
          callId: call.id,
          signalType: payload.signalType,
          signal: payload.signal,
        });
        ack({ sent: true });
      } catch (error) {
        console.error('Unable to relay call signal:', error.message);
        ack({ error: 'Call signaling failed.' });
      }
    });

    socket.on('call:end', async (payload, acknowledge) => {
      const ack = safeAcknowledge(acknowledge);
      const call = payload && activeCalls.get(payload.callId);
      const expectedSocketId = call && (userId === call.callerId
        ? call.callerSocketId
        : call.recipientSocketId);
      if (!call || ![call.callerId, call.recipientId].includes(userId)
        || expectedSocketId !== socket.id) {
        return ack({ error: 'This call is no longer active.' });
      }
      try {
        await finishCall(
          io,
          activeCalls,
          callByUser,
          call,
          call.status === 'connected' ? 'completed' : 'missed',
        );
        ack({ ended: true });
      } catch (error) {
        console.error('Unable to save call history:', error.message);
        ack({ error: 'The call ended, but its history could not be saved.' });
      }
    });

    socket.on('disconnect', async () => {
      try {
        const callId = callByUser.get(userId);
        const call = callId && activeCalls.get(callId);
        if (call && (call.callerSocketId === socket.id || call.recipientSocketId === socket.id)) {
          await finishCall(
            io,
            activeCalls,
            callByUser,
            call,
            call.status === 'connected' ? 'completed' : 'missed',
          );
        }
        if (!isRoomOccupied(io, userRoom)) {
          if (socket.data.role !== 'admin') {
            io.to('members').emit('member-presence', { userId, online: false });
          }
          await User.updateOne({ _id: userId }, { $set: { lastSeenAt: new Date() } });
          messageAttemptsByUser.delete(userId);
          callAttemptsByUser.delete(userId);
        }
      } catch (error) {
        console.error('Unable to finish socket cleanup:', error.message);
      }
    });
  });

  return io;
}

function safeAcknowledge(acknowledge) {
  return typeof acknowledge === 'function' ? acknowledge : () => {};
}

function withinRateLimit(timestamps, limit, windowMs) {
  const now = Date.now();
  while (timestamps.length && timestamps[0] < now - windowMs) timestamps.shift();
  return timestamps.length < limit;
}

function rateLimitBucket(buckets, userId) {
  if (!buckets.has(userId)) buckets.set(userId, []);
  return buckets.get(userId);
}

function isFuture(value) {
  return value && new Date(value).getTime() > Date.now();
}

function isRoomOccupied(io, roomName) {
  const rooms = io && io.sockets && io.sockets.adapter && io.sockets.adapter.rooms;
  const room = rooms && rooms.get(roomName);
  return Boolean(room && room.size);
}

async function finishCall(io, activeCalls, callByUser, call, status) {
  if (!activeCalls.has(call.id)) return;
  clearTimeout(call.timer);
  activeCalls.delete(call.id);
  callByUser.delete(call.callerId);
  callByUser.delete(call.recipientId);
  const duration = call.acceptedAt
    ? Math.max(0, Math.floor((Date.now() - call.acceptedAt) / 1000))
    : 0;
  const endedEvent = {
    callId: call.id,
    matchId: call.matchId,
    status,
    durationSeconds: duration,
  };
  let historyError;
  try {
    if (status === 'completed' || status === 'missed' || status === 'declined') {
      const body = status === 'missed'
        ? `Missed ${call.callType} call`
        : status === 'declined'
          ? `Declined ${call.callType} call`
          : `${call.callType === 'audio' ? 'Audio' : 'Video'} call · ${formatDuration(duration)}`;
      const message = await createMessage({
        matchId: call.matchId,
        senderId: call.callerId,
        recipientId: call.recipientId,
        kind: 'call',
        body,
        callType: call.callType,
        callStatus: status,
        callDurationSeconds: duration,
      });
      const serialized = publicMessage(message);
      io.to(`user:${call.callerId}`).emit('new-message', serialized);
      io.to(`user:${call.recipientId}`).emit('new-message', serialized);
    }
  } catch (error) {
    historyError = error;
  } finally {
    io.to(`user:${call.callerId}`).emit('call:ended', {
      ...endedEvent,
      historySaved: !historyError,
    });
    io.to(`user:${call.recipientId}`).emit('call:ended', {
      ...endedEvent,
      historySaved: !historyError,
    });
  }
  if (historyError) throw historyError;
}

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

module.exports = {
  CALL_RING_TIMEOUT_MS,
  createChatSocket,
  finishCall,
  isRoomOccupied,
};
