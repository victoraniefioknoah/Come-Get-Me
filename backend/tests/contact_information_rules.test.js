const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const mongoose = require('mongoose');
const { test } = require('node:test');

const ContactDetectionLog = require('../models/contact_detection_log');
const Message = require('../models/message');
const Profile = require('../models/profile');
const User = require('../models/user');
const { saveMyProfile } = require('../controllers/profile_controller');
const { listContactDetections } = require('../controllers/contact_detection_controller');
const { createMessage, publicMessage } = require('../services/message_service');
const { requireAdmin } = require('../middleware/admin_middleware');
const {
  PUBLIC_PROFILE_CONTACT_ERROR,
  detectContactInfo,
  findProfileContactViolations,
} = require('../utils/contact_detection');

function createMockResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    set(name, value) {
      this.headers[name.toLowerCase()] = value;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function queryChain(value) {
  return {
    select() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    lean: async () => value,
  };
}

test('detectContactInfo detects phone numbers and email addresses without flagging normal profile numbers', () => {
  const mixed = detectContactInfo('Reach me at 0241234567 or alice.mensah+chat@example.com!');
  assert.equal(mixed.hasContactInfo, true);
  assert.deepEqual(mixed.phones, ['0241234567']);
  assert.deepEqual(mixed.emails, ['alice.mensah+chat@example.com']);

  const international = detectContactInfo('WhatsApp: +233 24 555 0199 or (555) 234-5678');
  assert.equal(international.hasContactInfo, true);
  assert.equal(international.phones.length, 2);

  const safeText = detectContactInfo('I am 28 years old, 180 cm tall, lived in Accra 2020-2025, zip 12345, born 1998-04-12.');
  assert.equal(safeText.hasContactInfo, false);
  assert.deepEqual(safeText.detections, []);
});

test('findProfileContactViolations checks string and array public profile fields', () => {
  const result = findProfileContactViolations(
    {
      bio: 'Coffee lover',
      talkAbout: 'Text me on 024-555-0199',
      interests: ['Hiking', 'mail@example.org'],
    },
    ['bio', 'talkAbout', 'interests'],
  );

  assert.equal(result.hasViolations, true);
  assert.deepEqual(result.fields, ['talkAbout', 'interests']);
  assert.equal(result.detections.length, 2);
});

test('saveMyProfile rejects phone numbers or emails in public profile text fields without saving', async (t) => {
  const originalFindOne = Profile.findOne;
  const originalFindOneAndUpdate = Profile.findOneAndUpdate;
  let updateCalled = false;

  t.after(() => {
    Profile.findOne = originalFindOne;
    Profile.findOneAndUpdate = originalFindOneAndUpdate;
  });

  Profile.findOne = () => ({ select: async () => ({ onboardingComplete: true }) });
  Profile.findOneAndUpdate = async () => {
    updateCalled = true;
    return {};
  };

  const userId = new mongoose.Types.ObjectId();
  for (const [field, value] of [
    ['bio', 'Contact me on WhatsApp: 0241234567'],
    ['headline', 'Email me at test.user@example.com'],
    ['talkAbout', 'My number is +1 (555) 890-1234'],
    ['personalityDescription', 'Reach out: hello@dating.co.uk'],
    ['interests', ['Travel', '0249876543']],
  ]) {
    const req = {
      user: { id: String(userId), _id: userId, name: 'Member', email: 'member@example.com' },
      body: { [field]: value },
    };
    const res = createMockResponse();
    await saveMyProfile(req, res, (err) => {
      if (err) throw err;
    });

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, PUBLIC_PROFILE_CONTACT_ERROR);
    assert.ok(res.body.fields.includes(field));
    assert.equal(updateCalled, false);
  }
});

test('profile schema accepts biographies longer than the old form limit', async () => {
  const bio = 'A member can write a long profile note in their own words. '.repeat(20);
  const profile = new Profile({
    userId: new mongoose.Types.ObjectId(),
    bio,
  });

  assert.ok(bio.length > 500);
  assert.equal(Profile.schema.path('bio').options.maxlength, undefined);
  await profile.validate();
  assert.equal(profile.bio, bio.trim());
});

test('createMessage delivers private messages unmodified and logs detected contacts in background', async (t) => {
  const originalCountDocuments = Message.countDocuments;
  const originalMessageCreate = Message.create;
  const originalLogCreate = ContactDetectionLog.create;

  t.after(() => {
    Message.countDocuments = originalCountDocuments;
    Message.create = originalMessageCreate;
    ContactDetectionLog.create = originalLogCreate;
  });

  const matchId = new mongoose.Types.ObjectId();
  const senderId = new mongoose.Types.ObjectId();
  const recipientId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  const rawBody = 'Sure, my WhatsApp is 0241234567 and email is kofi@example.com.';
  const loggedEntries = [];

  Message.countDocuments = async () => 0;
  Message.create = async (doc) => ({
    _id: messageId,
    ...doc,
    createdAt: new Date('2026-12-13T10:00:00.000Z'),
  });
  ContactDetectionLog.create = async (entry) => {
    loggedEntries.push(entry);
    return entry;
  };

  const saved = await createMessage({
    matchId,
    senderId,
    recipientId,
    body: rawBody,
  });

  assert.equal(saved.body, rawBody);
  assert.equal(publicMessage(saved).body, rawBody);
  assert.equal(loggedEntries.length, 1);
  assert.equal(String(loggedEntries[0].messageId), String(messageId));
  assert.equal(String(loggedEntries[0].senderId), String(senderId));
  assert.equal(String(loggedEntries[0].recipientId), String(recipientId));
  assert.deepEqual(loggedEntries[0].detectedTypes, ['phone', 'email']);
  assert.deepEqual(loggedEntries[0].detections, [
    { type: 'phone', value: '0241234567' },
    { type: 'email', value: 'kofi@example.com' },
  ]);
});

test('createMessage still delivers private messages when contact detection logging fails', async (t) => {
  const originalCountDocuments = Message.countDocuments;
  const originalMessageCreate = Message.create;
  const originalLogCreate = ContactDetectionLog.create;
  const originalConsoleError = console.error;

  t.after(() => {
    Message.countDocuments = originalCountDocuments;
    Message.create = originalMessageCreate;
    ContactDetectionLog.create = originalLogCreate;
    console.error = originalConsoleError;
  });

  Message.countDocuments = async () => 0;
  Message.create = async (doc) => ({
    _id: new mongoose.Types.ObjectId(),
    ...doc,
    createdAt: new Date('2026-12-13T10:05:00.000Z'),
  });
  ContactDetectionLog.create = async () => {
    throw new Error('Log write failed');
  };
  console.error = () => {};

  const saved = await createMessage({
    matchId: new mongoose.Types.ObjectId(),
    senderId: new mongoose.Types.ObjectId(),
    recipientId: new mongoose.Types.ObjectId(),
    body: 'Call me at +1 555 234 5678',
  });

  assert.equal(saved.body, 'Call me at +1 555 234 5678');
});

test('createMessage does not log when private message has no phone or email', async (t) => {
  const originalCountDocuments = Message.countDocuments;
  const originalMessageCreate = Message.create;
  const originalLogCreate = ContactDetectionLog.create;

  t.after(() => {
    Message.countDocuments = originalCountDocuments;
    Message.create = originalMessageCreate;
    ContactDetectionLog.create = originalLogCreate;
  });

  let logCalled = false;
  Message.countDocuments = async () => 0;
  Message.create = async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc });
  ContactDetectionLog.create = async () => {
    logCalled = true;
  };

  await createMessage({
    matchId: new mongoose.Types.ObjectId(),
    senderId: new mongoose.Types.ObjectId(),
    recipientId: new mongoose.Types.ObjectId(),
    body: 'Hey! Would you like to grab coffee on Saturday?',
  });

  assert.equal(logCalled, false);
});

test('admin contact-detections endpoint is restricted to admins and returns logged records', async (t) => {
  const originalFind = ContactDetectionLog.find;
  const originalCountDocuments = ContactDetectionLog.countDocuments;
  const originalUserFind = User.find;

  t.after(() => {
    ContactDetectionLog.find = originalFind;
    ContactDetectionLog.countDocuments = originalCountDocuments;
    User.find = originalUserFind;
  });

  const nonAdminRes = createMockResponse();
  let nextCalled = false;
  requireAdmin({ user: { role: 'user' } }, nonAdminRes, () => {
    nextCalled = true;
  });
  assert.equal(nonAdminRes.statusCode, 403);
  assert.equal(nextCalled, false);

  const senderId = new mongoose.Types.ObjectId();
  const recipientId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  const matchId = new mongoose.Types.ObjectId();
  const logId = new mongoose.Types.ObjectId();

  ContactDetectionLog.find = (filter) => {
    assert.equal(filter.detectedTypes, 'phone');
    return queryChain([{
      _id: logId,
      messageId,
      matchId,
      senderId,
      recipientId,
      messageKind: 'text',
      detections: [{ type: 'phone', value: '0241234567' }],
      detectedTypes: ['phone'],
      messageExcerpt: 'Text me 0241234567',
      createdAt: new Date('2026-12-13T11:00:00.000Z'),
    }]);
  };
  ContactDetectionLog.countDocuments = async () => 1;
  User.find = () => queryChain([
    { _id: senderId, name: 'Ama', email: 'ama@example.com' },
    { _id: recipientId, name: 'Kojo', email: 'kojo@example.com' },
  ]);

  const adminReq = {
    user: { role: 'admin' },
    query: { type: 'phone', page: '1', limit: '25' },
  };
  const adminRes = createMockResponse();
  await listContactDetections(adminReq, adminRes, (err) => {
    if (err) throw err;
  });

  assert.equal(adminRes.statusCode, 200);
  assert.equal(adminRes.body.total, 1);
  assert.equal(adminRes.body.detections[0].sender.name, 'Ama');
  assert.equal(adminRes.body.detections[0].recipient.name, 'Kojo');
  assert.equal(adminRes.body.detections[0].detections[0].value, '0241234567');
});

test('admin UI exposes the restricted contact-detections investigation panel', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [adminIndex, detectionsPage, adminRoutes] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'admin', 'index.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'admin', 'contact-detections.html'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'routes', 'admin_routes.js'), 'utf8'),
  ]);

  assert.match(adminIndex, /data-admin-section="contactDetections"/);
  assert.match(adminIndex, /src="\/admin\/contact-detections\.html"/);
  assert.match(detectionsPage, /admin_contact_detections\.js/);
  assert.match(adminRoutes, /router\.use\(requireAuth, requireAdmin\)/);
  assert.match(adminRoutes, /router\.get\('\/contact-detections', listContactDetections\)/);
});
