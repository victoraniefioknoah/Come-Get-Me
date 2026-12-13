const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { readFile } = require('node:fs/promises');
const { test } = require('node:test');
const AdminActivity = require('../models/admin_activity');
const Post = require('../models/post');
const Message = require('../models/message');
const Report = require('../models/report');
const User = require('../models/user');
const ModerationAction = require('../models/moderation_action');
const { login } = require('../controllers/auth_controller');
const {
  getReportedConversation,
  removeReportedContent,
} = require('../controllers/report_moderation_controller');
const { isReportReason, REPORT_REASON_VALUES } = require('../utils/report_reasons');

function queryResult(value) {
  return {
    select() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    lean: async () => value,
  };
}

test('report reasons cover member safety categories and keep existing report values valid', () => {
  for (const reason of [
    'sexual_content',
    'sexual_harassment',
    'bullying',
    'threats',
    'scam_impersonation',
    'spam',
    'other',
    'harassment',
    'inappropriate',
    'scam',
  ]) {
    assert.equal(isReportReason(reason), true);
    assert.ok(Report.schema.path('reason').enumValues.includes(reason));
  }
  assert.equal(isReportReason('unknown'), false);
  assert.deepEqual(REPORT_REASON_VALUES.slice(0, 7), [
    'sexual_content',
    'sexual_harassment',
    'bullying',
    'threats',
    'scam_impersonation',
    'spam',
    'other',
  ]);
});

test('private conversation review is report-bound and logs the reviewed message IDs', async (t) => {
  const originalReportFindById = Report.findById;
  const originalReportUpdateOne = Report.updateOne;
  const originalMessageFind = Message.find;
  const originalMessageCountDocuments = Message.countDocuments;
  const originalUserFind = User.find;
  const originalAdminActivityCreate = AdminActivity.create;
  const administratorId = new mongoose.Types.ObjectId();
  const reportId = new mongoose.Types.ObjectId();
  const matchId = new mongoose.Types.ObjectId();
  const senderId = new mongoose.Types.ObjectId();
  const recipientId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  const report = {
    _id: reportId,
    targetType: 'message',
    targetId: messageId,
    evidence: { matchId, senderId, recipientId },
  };
  let messageQuery;
  let accessLog;
  Report.findById = () => ({ select: async () => report });
  Report.updateOne = async () => ({ matchedCount: 1 });
  Message.find = (query) => {
    messageQuery = query;
    return queryResult([{
      _id: messageId,
      matchId,
      senderId,
      recipientId,
      kind: 'text',
      body: 'Reported message body',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      safetySignals: [],
    }]);
  };
  Message.countDocuments = async (query) => {
    assert.deepEqual(query, { matchId });
    return 1;
  };
  User.find = () => queryResult([
    { _id: senderId, name: 'Sender' },
    { _id: recipientId, name: 'Recipient' },
  ]);
  AdminActivity.create = async (entry) => {
    accessLog = entry;
    return entry;
  };
  t.after(() => {
    Report.findById = originalReportFindById;
    Report.updateOne = originalReportUpdateOne;
    Message.find = originalMessageFind;
    Message.countDocuments = originalMessageCountDocuments;
    User.find = originalUserFind;
    AdminActivity.create = originalAdminActivityCreate;
  });

  const response = {
    headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    json(payload) { this.payload = payload; return this; },
  };
  await getReportedConversation({
    params: { reportId: String(reportId) },
    query: { page: '1', limit: '1000' },
    user: { _id: administratorId },
    ip: '127.0.0.1',
  }, response, (error) => { throw error; });

  assert.deepEqual(messageQuery, { matchId });
  assert.equal(response.headers['Cache-Control'], 'no-store, private');
  assert.equal(response.payload.messages.length, 1);
  assert.equal(response.payload.messages[0].id, String(messageId));
  assert.equal(response.payload.messages[0].body, 'Reported message body');
  assert.equal(response.payload.messages[0].isReported, true);
  assert.equal(response.payload.limit, 50);
  assert.equal(accessLog.action, 'report.view.conversation');
  assert.equal(accessLog.resourceId, String(reportId));
  assert.deepEqual(accessLog.details.contextMessageIds, [String(messageId)]);
});

test('non-message reports cannot open private conversation review', async () => {
  const originalReportFindById = Report.findById;
  let messageLookupCount = 0;
  Report.findById = () => ({
    select: async () => ({
      _id: new mongoose.Types.ObjectId(),
      targetType: 'user',
    }),
  });
  const originalMessageFind = Message.find;
  Message.find = () => {
    messageLookupCount += 1;
    return queryResult([]);
  };
  try {
    const response = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.payload = payload; return this; },
    };
    await getReportedConversation({
      params: { reportId: new mongoose.Types.ObjectId().toString() },
      query: {},
      user: { _id: new mongoose.Types.ObjectId() },
    }, response, (error) => { throw error; });
    assert.equal(response.statusCode, 404);
    assert.equal(messageLookupCount, 0);
  } finally {
    Report.findById = originalReportFindById;
    Message.find = originalMessageFind;
  }
});

test('administrator private-message access is limited to authenticated report investigations', async () => {
  const projectRoot = require('node:path').join(__dirname, '..', '..');
  const [adminRoutes, adminPage, reportPage, appPage] = await Promise.all([
    readFile(require('node:path').join(projectRoot, 'backend', 'routes', 'admin_routes.js'), 'utf8'),
    readFile(require('node:path').join(projectRoot, 'frontend', 'admin', 'index.html'), 'utf8'),
    readFile(require('node:path').join(projectRoot, 'frontend', 'admin', 'reports.html'), 'utf8'),
    readFile(require('node:path').join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
  ]);
  assert.match(adminRoutes, /router\.use\(requireAuth, requireAdmin\)/);
  assert.match(adminRoutes, /router\.get\('\/reports\/:reportId\/conversation', reviewLimiter, getReportedConversation\)/);
  assert.doesNotMatch(adminRoutes, /router\.get\('\/messages(?:\/|')/);
  assert.doesNotMatch(adminPage, /data-admin-section="messages"|data-message-search/);
  assert.match(reportPage, /only the conversation linked to that case/i);
  assert.match(appPage, /href="\/pages\/appeal\.html"/);
  assert.match(appPage, /<strong>Safety decisions<\/strong>/);
});

test('a suspended member sign-in is directed to decisions and appeals', async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  const originalUserFindOne = User.findOne;
  const originalModerationExists = ModerationAction.exists;
  const userId = new mongoose.Types.ObjectId();
  process.env.JWT_SECRET = 'moderation-sign-in-test-secret';
  User.findOne = () => ({
    select: async () => ({
      _id: userId,
      id: String(userId),
      name: 'Member',
      email: 'member@example.test',
      emailVerified: true,
      isActive: true,
      deactivatedAt: null,
      suspendedUntil: new Date(Date.now() + 60_000),
      twoFactorEnabled: false,
      role: 'user',
      comparePassword: async () => true,
    }),
  });
  ModerationAction.exists = async () => false;
  t.after(() => {
    User.findOne = originalUserFindOne;
    ModerationAction.exists = originalModerationExists;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  const response = {
    cookieValue: null,
    cookie(name, value) { this.cookieValue = { name, value }; },
    json(payload) { this.payload = payload; },
  };
  await login({ body: { email: 'member@example.test', password: 'valid-password' } }, response, (error) => {
    throw error;
  });
  assert.equal(response.payload.appealOnly, true);
  assert.equal(response.cookieValue.name, 'session');
});

test('removing reported content soft-deletes the post and records the case action', async (t) => {
  const originalReportFindById = Report.findById;
  const originalReportUpdateOne = Report.updateOne;
  const originalPostUpdateOne = Post.updateOne;
  const originalStartSession = mongoose.startSession;
  const originalActivitySave = AdminActivity.prototype.save;
  const administratorId = new mongoose.Types.ObjectId();
  const reportId = new mongoose.Types.ObjectId();
  const postId = new mongoose.Types.ObjectId();
  let postUpdate;
  let reportUpdate;
  let activity;
  Report.findById = () => ({
    select: async () => ({ _id: reportId, targetType: 'post', targetId: postId, status: 'pending' }),
  });
  Report.updateOne = async (filter, update) => {
    reportUpdate = { filter, update };
    return { matchedCount: 1 };
  };
  Post.updateOne = async (filter, update) => {
    postUpdate = { filter, update };
    return { matchedCount: 1 };
  };
  mongoose.startSession = async () => ({
    withTransaction: async (callback) => callback(),
    endSession: async () => {},
  });
  AdminActivity.prototype.save = async function saveActivity() {
    activity = this;
    return this;
  };
  t.after(() => {
    Report.findById = originalReportFindById;
    Report.updateOne = originalReportUpdateOne;
    Post.updateOne = originalPostUpdateOne;
    mongoose.startSession = originalStartSession;
    AdminActivity.prototype.save = originalActivitySave;
  });

  const response = {
    headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    json(payload) { this.payload = payload; return this; },
  };
  await removeReportedContent({
    params: { reportId: String(reportId) },
    user: { _id: administratorId },
    ip: '127.0.0.1',
  }, response, (error) => { throw error; });

  assert.deepEqual(postUpdate.filter, { _id: postId, deletedAt: null });
  assert.ok(postUpdate.update.$set.deletedAt instanceof Date);
  assert.equal(reportUpdate.filter._id, reportId);
  assert.equal(reportUpdate.update.$set.status, 'actioned');
  assert.equal(activity.action, 'report.content.removed');
  assert.equal(activity.resourceId, String(postId));
  assert.equal(response.payload.removed, true);
});
