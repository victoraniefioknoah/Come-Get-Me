const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const mongoose = require('mongoose');
const Message = require('../models/message');
const Match = require('../models/match');
const Profile = require('../models/profile');
const Report = require('../models/report');
const User = require('../models/user');
const {
  canViewReadReceipts,
  deleteMessage,
  emitReadReceipt,
  findReplyTarget,
  setMessagePinned,
} = require('../controllers/message_controller');
const { publicMessage } = require('../services/message_service');
const { getMemberPresence, messageSummaryForViewer } = require('../controllers/match_controller');
const { getMessageMediaType } = require('../services/message_media_storage');

test('both chat views include searchable conversations and the reference-style controls', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, messagesPage, styles, sectionStyles, messagesScript, messageRoutes, messageController] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'pages', 'messages.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'dashboard.css'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'messages.js'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'routes', 'message_routes.js'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'controllers', 'message_controller.js'), 'utf8'),
  ]);

  for (const page of [appPage, messagesPage]) {
    assert.match(page, /<button type="button" data-close-report>Cancel<\/button><button type="submit">Report<\/button>/);
    assert.doesNotMatch(page, /<button type="submit">Send report<\/button>/);
    assert.match(page, /data-conversation-search placeholder="Search conversations/);
    assert.match(page, /accept="image\/jpeg,image\/png,image\/webp,video\/mp4,video\/webm"/);
    assert.match(page, /data-conversation-search-toggle aria-label="Search conversations" aria-expanded="false"/);
    assert.match(page, /data-start-video-call aria-label="Start video call"/);
    assert.match(page, /data-start-audio-call aria-label="Start audio call"/);
    assert.match(page, /data-chat-more-toggle aria-label="More conversation options"/);
    assert.match(page, /Your matches can see when you're online and when you were last active/);
    assert.match(page, /data-chat-back aria-label="Back to conversations"/);
    assert.doesNotMatch(page, /data-chat-emoji-picker|data-emoji-toggle/);
    for (const label of ['View profile', 'Mute notifications', 'Search conversation', 'Clear chat', 'Delete conversation', 'Report', 'Block']) {
      assert.match(page, new RegExp(`<span>${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</span>`));
    }
    assert.match(page, /<circle cx="12" cy="5" r="1\.5"><\/circle><circle cx="12" cy="12" r="1\.5"><\/circle><circle cx="12" cy="19" r="1\.5"><\/circle>/);
  }

  assert.match(styles, /\.chat-layout \{ height: min\(72vh, 720px\)/);
  assert.match(styles, /grid-template-columns: minmax\(320px, 35%\) minmax\(0, 1fr\)/);
  assert.match(sectionStyles, /grid-template-columns: minmax\(320px, 35%\) minmax\(0, 1fr\)/);
  assert.match(styles, /\.chat-layout\.mobile-chat-open \.conversation-list \{ display: none; \}/);
  assert.match(styles, /\.chat-layout:not\(\.mobile-chat-open\) \.conversation-panel \{ display: none; \}/);
  assert.match(styles, /\.chat-person \{[^}]*display: flex; flex-direction: column; justify-content: center;[^}]*transform: translateY\(3px\);/);
  assert.match(styles, /\.chat-header h2 \{ margin: 0;/);
  assert.match(styles, /\.chat-person > span \{ display: block;/);
  assert.match(sectionStyles, /\.chat-header h2 \{ margin: 0;/);
  assert.match(styles, /\.conversation-list-heading\.is-search-expanded \.conversation-search \{ width: 100%; height: 44px; \}/);
  assert.match(sectionStyles, /@media \(max-width: 600px\)[\s\S]*?grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(styles, /\.chat-day-divider/);
  assert.match(styles, /\.chat-report-dialog form>div \[data-close-report\] \{ margin-right: auto; \}/);
  assert.match(messagesScript, /visibleMatches\.filter\(\(match\) =>/);
  assert.match(messagesScript, /includes\(searchTerm\)/);
  assert.match(messagesScript, /conversationSearchToggle\.addEventListener\('click'/);
  assert.match(messagesScript, /event\.key === 'Escape' && conversationSearchHeading\.classList\.contains\('is-search-expanded'\)/);
  assert.match(messagesScript, /menuButton\.matches\('\[data-chat-search\]'\)/);
  assert.match(messagesScript, /chatLayout\.classList\.toggle\('mobile-chat-open', open\)/);
  assert.match(messagesScript, /chatBackButton\.addEventListener\('click'/);
  assert.match(messagesScript, /chatMessages\.append\(divider\)/);
  assert.match(messagesScript, /bubble\.append\(createMessageTimestamp\(message\.createdAt\)\)/);
  assert.match(messagesScript, /function createMessageTimestamp\(createdAt\)/);
  assert.match(messagesScript, /appendText\(bubble, 'p', 'chat-deleted-message', 'Message removed'\);\s*bubble\.append\(createMessageTimestamp\(message\.createdAt\)\)/);
  assert.match(messagesScript, /content\.append\(bubble, meta\)/);
  assert.match(messagesScript, /bubble\.closest\('\.chat-message-row'\)\?\.querySelector\('\[data-delivery-status\]'\)/);
  assert.match(messagesScript, /delivery\.dataset\.messageId = message\.id/);
  assert.match(messagesScript, /chat-message-row\.mine \[data-delivery-status\]/);
  assert.match(messagesScript, /currentUserId = String\(accountResult\.user\.id \|\| accountResult\.user\._id \|\| ''\)/);
  assert.match(messagesScript, /event\.pointerType === 'touch' \|\| event\.pointerType === 'pen'/);
  assert.match(messagesScript, /chatMessages\.addEventListener\('contextmenu'/);
  assert.match(messagesScript, /gesture\.deltaX <= -72/);
  assert.match(messagesScript, /menuAction\('Reply'/);
  assert.match(messagesScript, /menuAction\(message\.pinnedAt \? 'Unpin' : 'Pin'/);
  assert.match(messagesScript, /menuAction\('Info'/);
  assert.match(messagesScript, /menuAction\('Delete for me'/);
  assert.match(messagesScript, /Delete for everyone/);
  assert.match(messagesScript, /Date\.now\(\) - new Date\(message\.createdAt\)\.getTime\(\) <= 15 \* 60 \* 1000/);
  assert.match(messagesScript, /\{ disabled: !canDeleteForEveryone \}/);
  assert.doesNotMatch(messagesScript, /Available for 15 minutes after sending|message-context-action-description/);
  assert.doesNotMatch(messagesScript, /button\.title = title/);
  assert.match(messagesScript, /applyDeletedMessage\(deletedMessage\)/);
  assert.match(messagesScript, /canViewReadReceipts = accountResult\.user\.role === 'admin'/);
  assert.match(messagesScript, /function deliveryLabel\(message\) \{\s*if \(message\.readAt && canViewReadReceipts\) return 'Read';\s*if \(message\.deliveredAt\) return 'Delivered';\s*return 'Sent';\s*\}/);
  assert.match(messagesScript, /element\.textContent = label/);
  assert.match(styles, /\.chat-message-content \{ min-width: 0; width: fit-content; max-width: min\(78%, 560px\); display: flex; flex-direction: column; \}/);
  assert.match(styles, /\.chat-message-meta \{[^}]*justify-content: flex-end/);
  assert.match(styles, /\.chat-delivery-status \{ display: block;[^}]*letter-spacing: normal/);
  assert.match(messageController, /function messageForViewer\(message, user\)/);
  assert.match(messageController, /await emitReadReceipt/);
  assert.doesNotMatch(messagesScript, /chat-message-actions/);
  assert.match(messagesScript, /socket\.on\('message-pinned'/);
  assert.match(messagesScript, /replyToId/);
  assert.match(messageRoutes, /router\.patch\('\/:matchId\/:messageId\/pin', messageLimiter, setMessagePinned\)/);
  assert.match(messageController, /String\(message\.senderId\) !== String\(req\.user\.id\)/);
});

test('message schema and serialization preserve reply, pin, and supported video metadata', async () => {
  const senderId = new mongoose.Types.ObjectId();
  const message = new Message({
    matchId: new mongoose.Types.ObjectId(),
    senderId,
    recipientId: new mongoose.Types.ObjectId(),
    kind: 'video',
    media: {
      fileName: `${'a'.repeat(36)}.mp4`,
      mimeType: 'video/mp4',
      byteLength: 100,
    },
    replyToMessageId: new mongoose.Types.ObjectId(),
    replyToKind: 'audio',
    replyToBody: 'Original voice note',
    replyToSenderId: senderId,
    pinnedAt: new Date('2026-01-01T00:00:00Z'),
    pinnedBy: senderId,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  });

  await message.validate();
  const serialized = publicMessage(message);
  const withReceipt = publicMessage({ ...message.toObject(), readAt: new Date() }, { includeReadAt: true });
  const hiddenReceipt = publicMessage({ ...message.toObject(), readAt: new Date() });
  assert.equal(serialized.kind, 'video');
  assert.equal(serialized.replyTo.kind, 'audio');
  assert.equal(serialized.replyTo.body, 'Original voice note');
  assert.ok(serialized.pinnedAt);
  assert.equal(serialized.pinnedBy, String(senderId));
  assert.ok(withReceipt.readAt);
  assert.equal(hiddenReceipt.readAt, null);
});

test('read receipts are visible to Premium members and admins only', () => {
  assert.equal(canViewReadReceipts({ membershipPlan: 'free', role: 'user' }), false);
  assert.equal(canViewReadReceipts({ membershipPlan: 'premium', role: 'user' }), true);
  assert.equal(canViewReadReceipts({ membershipPlan: 'free', role: 'admin' }), true);
  const message = { senderId: 'sender', readAt: '2026-01-01T00:00:00Z' };
  assert.equal(messageSummaryForViewer(message, { id: 'sender', membershipPlan: 'free' }).readAt, null);
  assert.equal(messageSummaryForViewer(message, { id: 'sender', membershipPlan: 'premium' }).readAt, message.readAt);
});

test('member presence remains visible even if an old hidden-status value exists', () => {
  const lastSeenAt = new Date('2026-12-12T12:00:00Z');
  const io = { sockets: { adapter: { rooms: new Map([['user:member', new Set(['socket'])]]) } } };
  assert.deepEqual(
    getMemberPresence({ _id: 'member', showOnlineStatus: false, lastSeenAt }, io),
    { online: true, lastSeenAt },
  );
  assert.deepEqual(
    getMemberPresence({ _id: 'member', showOnlineStatus: false, lastSeenAt }, null),
    { online: false, lastSeenAt },
  );
});

test('read receipt events are sent only to Premium members or admins', async () => {
  const originalFindById = User.findById;
  const senderId = new mongoose.Types.ObjectId();
  const readerId = new mongoose.Types.ObjectId();
  const match = { _id: new mongoose.Types.ObjectId(), userA: senderId, userB: readerId };
  const eventNames = [];
  const io = {
    to(room) {
      return {
        emit(eventName) { eventNames.push({ room, eventName }); },
      };
    },
  };
  try {
    User.findById = () => ({ select: async () => ({ membershipPlan: 'free', role: 'user' }) });
    await emitReadReceipt(io, match, String(readerId), new Date());
    assert.deepEqual(eventNames, []);
    User.findById = () => ({ select: async () => ({ membershipPlan: 'premium', role: 'user' }) });
    await emitReadReceipt(io, match, String(readerId), new Date());
  } finally {
    User.findById = originalFindById;
  }
  assert.deepEqual(eventNames, [{ room: `user:${String(senderId)}`, eventName: 'message-read' }]);
});

test('reply targets must be visible messages from the same conversation', async () => {
  const originalFindOne = Message.findOne;
  const matchId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  let query;
  Message.findOne = async (value) => {
    query = value;
    return { _id: messageId, kind: 'image' };
  };
  try {
    assert.equal(await findReplyTarget(matchId, messageId, userId).then((value) => value.kind), 'image');
    assert.equal(String(query.matchId), String(matchId));
    assert.deepEqual(query.hiddenForUserIds, { $ne: userId });
    assert.equal(query.deletedAt, null);
    await assert.rejects(findReplyTarget(matchId, 'invalid', userId), { statusCode: 400 });
  } finally {
    Message.findOne = originalFindOne;
  }
});

test('pin updates are broadcast to both participants in the authorized match', async () => {
  const originals = {
    findMatch: Match.findOne,
    findUser: User.exists,
    findProfile: Profile.exists,
    updateMessage: Message.findOneAndUpdate,
  };
  const matchId = new mongoose.Types.ObjectId();
  const senderId = new mongoose.Types.ObjectId();
  const recipientId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  const pinnedAt = new Date();
  const events = [];
  const pinnedMessage = {
    _id: messageId,
    matchId,
    senderId,
    recipientId,
    kind: 'text',
    body: 'Important',
    createdAt: new Date(),
    pinnedAt,
    pinnedBy: senderId,
  };
  Match.findOne = async () => ({ _id: matchId, userA: senderId, userB: recipientId });
  User.exists = async (query) => !query.blockedUserIds;
  Profile.exists = async () => true;
  Message.findOneAndUpdate = async () => pinnedMessage;
  const req = {
    params: { matchId: String(matchId), messageId: String(messageId) },
    body: { pinned: true },
    user: { id: String(senderId), _id: senderId },
    app: {
      get: () => ({
        to(room) {
          return {
            emit(event, message) { events.push({ room, event, message }); },
          };
        },
      }),
    },
  };
  let responseBody;
  const res = { json(body) { responseBody = body; return body; } };
  try {
    await setMessagePinned(req, res, (error) => { throw error; });
  } finally {
    Match.findOne = originals.findMatch;
    User.exists = originals.findUser;
    Profile.exists = originals.findProfile;
    Message.findOneAndUpdate = originals.updateMessage;
  }
  assert.equal(responseBody.message.pinnedAt.toISOString(), pinnedAt.toISOString());
  assert.deepEqual(events.map(({ room, event }) => [room, event]), [
    [`user:${String(senderId)}`, 'message-pinned'],
    [`user:${String(recipientId)}`, 'message-pinned'],
  ]);
});

test('delete for everyone redacts quoted text and synchronizes reply previews', async () => {
  const originals = {
    findMatch: Match.findOne,
    findUser: User.exists,
    findProfile: Profile.exists,
    findMessage: Message.findOne,
    updateMessage: Message.findOneAndUpdate,
    updateReplies: Message.updateMany,
    findReport: Report.exists,
  };
  const matchId = new mongoose.Types.ObjectId();
  const senderId = new mongoose.Types.ObjectId();
  const recipientId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  const message = {
    _id: messageId,
    matchId,
    senderId,
    recipientId,
    kind: 'text',
    body: 'Private quoted text',
    createdAt: new Date(),
    media: null,
  };
  const events = [];
  let replyUpdate;
  Match.findOne = async () => ({ _id: matchId, userA: senderId, userB: recipientId });
  User.exists = async (query) => !query.blockedUserIds;
  Profile.exists = async () => true;
  Message.findOne = () => ({ select: async () => message });
  Message.findOneAndUpdate = async () => ({ ...message, body: '', deletedAt: new Date() });
  Message.updateMany = async (filter, update) => { replyUpdate = { filter, update }; };
  Report.exists = async () => false;
  const req = {
    params: { matchId: String(matchId), messageId: String(messageId) },
    query: { scope: 'everyone' },
    user: { id: String(senderId), _id: senderId },
    app: {
      get: () => ({
        to(room) {
          return {
            emit(event, payload) { events.push({ room, event, payload }); },
          };
        },
      }),
    },
  };
  let responseStatus;
  const res = {
    status(status) { responseStatus = status; return this; },
    end() {},
  };
  try {
    await deleteMessage(req, res, (error) => { throw error; });
  } finally {
    Match.findOne = originals.findMatch;
    User.exists = originals.findUser;
    Profile.exists = originals.findProfile;
    Message.findOne = originals.findMessage;
    Message.findOneAndUpdate = originals.updateMessage;
    Message.updateMany = originals.updateReplies;
    Report.exists = originals.findReport;
  }
  assert.equal(responseStatus, 204);
  assert.equal(String(replyUpdate.filter.replyToMessageId), String(messageId));
  assert.deepEqual(replyUpdate.update.$set, {
    replyToKind: 'deleted',
    replyToBody: '',
    replyToSenderId: null,
  });
  assert.deepEqual(events.filter(({ event }) => event === 'message-reply-target-deleted')
    .map(({ room }) => room), [
    `user:${String(senderId)}`,
    `user:${String(recipientId)}`,
  ]);
});

test('delete for me hides only the current participant copy', async () => {
  const originals = {
    findMatch: Match.findOne,
    findUser: User.exists,
    findProfile: Profile.exists,
    findMessage: Message.findOne,
    hideMessage: Message.updateOne,
  };
  const matchId = new mongoose.Types.ObjectId();
  const senderId = new mongoose.Types.ObjectId();
  const recipientId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  let hiddenUpdate;
  Match.findOne = async () => ({ _id: matchId, userA: senderId, userB: recipientId });
  User.exists = async (query) => !query.blockedUserIds;
  Profile.exists = async () => true;
  Message.findOne = () => ({
    select: async () => ({ _id: messageId, matchId, senderId, recipientId }),
  });
  Message.updateOne = async (filter, update) => { hiddenUpdate = { filter, update }; };
  const req = {
    params: { matchId: String(matchId), messageId: String(messageId) },
    query: { scope: 'me' },
    user: { id: String(recipientId), _id: recipientId },
  };
  let responseStatus;
  const res = {
    status(status) { responseStatus = status; return this; },
    end() {},
  };
  try {
    await deleteMessage(req, res, (error) => { throw error; });
  } finally {
    Match.findOne = originals.findMatch;
    User.exists = originals.findUser;
    Profile.exists = originals.findProfile;
    Message.findOne = originals.findMessage;
    Message.updateOne = originals.hideMessage;
  }
  assert.equal(responseStatus, 204);
  assert.equal(String(hiddenUpdate.filter._id), String(messageId));
  assert.deepEqual(hiddenUpdate.update.$addToSet.hiddenForUserIds, recipientId);
  assert.equal(hiddenUpdate.update.$set, undefined);
});

test('message attachments accept MP4 and WebM video signatures', () => {
  const mp4 = Buffer.alloc(12);
  mp4.write('ftyp', 4, 'ascii');
  const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
  assert.equal(getMessageMediaType({ mimetype: 'video/mp4', buffer: mp4 }), 'video/mp4');
  assert.equal(getMessageMediaType({ mimetype: 'video/webm', buffer: webm }), 'video/webm');
});
