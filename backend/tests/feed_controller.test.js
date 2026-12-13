const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const mongoose = require('mongoose');
const Comment = require('../models/comment');
const Match = require('../models/match');
const Post = require('../models/post');
const PostLike = require('../models/post_like');
const Profile = require('../models/profile');
const User = require('../models/user');
const feedController = require('../controllers/feed_controller');
const {
  getPostImageFileName,
  getPostImageFileNames,
  getUploadedPostImages,
  MAX_POST_IMAGES,
} = require('../utils/post_images');

const originalMethods = new Map();
const viewerId = new mongoose.Types.ObjectId();
const authorId = new mongoose.Types.ObjectId();
const postId = new mongoose.Types.ObjectId();
const createdAt = new Date('2025-01-01T12:00:00.000Z');

function override(object, method, implementation) {
  if (!originalMethods.has(`${object.modelName || object.constructor.name}.${method}`)) {
    originalMethods.set(`${object.modelName || object.constructor.name}.${method}`, {
      object,
      method,
      implementation: object[method],
    });
  }
  object[method] = implementation;
}

function queryResult(value) {
  return {
    select() { return this; },
    lean: async () => value,
  };
}

function installDefaultModels() {
  override(User, 'find', () => ({ distinct: async () => [] }));
  override(Match, 'find', () => queryResult([]));
  override(Profile, 'findOne', () => queryResult({ interests: ['music'] }));
  override(Post, 'aggregate', async () => []);
  override(PostLike, 'aggregate', async () => []);
  override(Comment, 'aggregate', async () => []);
}

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

async function call(handler, req) {
  const res = createResponse();
  await handler(req, res, (error) => {
    throw error;
  });
  return res;
}

function requestForFeed(mode = 'for-you') {
  return {
    query: { mode, limit: '10' },
    user: { _id: viewerId, blockedUserIds: [] },
  };
}

afterEach(() => {
  originalMethods.forEach(({ object, method, implementation }) => {
    object[method] = implementation;
  });
  originalMethods.clear();
});

test('new posts default to all members', async () => {
  installDefaultModels();
  let created;
  override(Post, 'create', async (values) => {
    created = values;
    return { ...values, _id: postId, createdAt, updatedAt: createdAt };
  });
  override(Profile, 'findOne', () => queryResult({ photoUrl: '', city: '' }));

  const res = await call(feedController.createPost, {
    body: { content: 'A new moment' },
    file: null,
    user: { _id: viewerId, name: 'Jordan', blockedUserIds: [] },
  });

  assert.equal(res.statusCode, 201);
  assert.equal(created.audience, 'all');
  assert.equal(res.body.post.audience, 'all');
});

test('For you ranks posts and returns the latest visible comment preview', async () => {
  installDefaultModels();
  let pipeline;
  override(Post, 'aggregate', async (value) => {
    pipeline = value;
    return [{
      _id: postId,
      authorId,
      authorName: 'Taylor',
      authorCity: 'New York',
      content: 'A thoughtful post',
      audience: 'all',
      imageFileNames: ['one.jpg', 'two.png', 'three.webp', 'four.jpg'],
      createdAt,
    }];
  });
  override(Comment, 'aggregate', async () => [{
    _id: postId,
    count: 1,
    latestComment: {
      id: 'comment-id',
      author: { id: String(authorId), name: 'Taylor', photoUrl: '', identityVerified: false },
      content: 'Lovely thought',
      createdAt,
    },
  }]);

  const res = await call(feedController.listFeed, requestForFeed());
  const stages = pipeline.map((stage) => stage.$sort).filter(Boolean);

  assert.deepEqual(stages.at(-1), { rankScore: -1, createdAt: -1, _id: -1 });
  assert.equal(res.body.posts[0].latestComment.content, 'Lovely thought');
  assert.equal(res.body.posts[0].author.city, 'New York');
  assert.equal(res.body.posts[0].imageUrls.length, 4);
  assert.equal(res.body.posts[0].imageUrl, res.body.posts[0].imageUrls[0]);
});

test('Recent stays chronological while audience filtering includes only public, own, and matched posts', async () => {
  installDefaultModels();
  const matchedId = new mongoose.Types.ObjectId();
  override(Match, 'find', () => queryResult([{ userA: viewerId, userB: matchedId }]));
  let pipeline;
  override(Post, 'aggregate', async (value) => {
    pipeline = value;
    return [];
  });

  const res = await call(feedController.listFeed, requestForFeed('recent'));
  const matchStage = pipeline.find((stage) => stage.$match).$match;
  const audienceOptions = matchStage.$and[0].$or;
  const sortStage = pipeline.find((stage) => stage.$sort).$sort;

  assert.equal(res.statusCode, 200);
  assert.deepEqual(sortStage, { createdAt: -1, _id: -1 });
  assert.ok(audienceOptions.some((option) => option.audience && option.audience.$in.includes('all')));
  assert.ok(audienceOptions.some((option) => String(option.authorUserId) === String(viewerId)));
  assert.ok(audienceOptions.some((option) => option.audience === 'matches'
    && String(option.authorUserId.$in[0]) === String(matchedId)));
  assert.ok(!audienceOptions.some((option) => option.audience === 'private'));
});

test('post image helpers keep old single-image posts compatible and cap new galleries at five', () => {
  const uploaded = Array.from({ length: 4 }, (_, index) => ({ originalname: `photo-${index}.jpg` }));
  assert.deepEqual(getPostImageFileNames({ imageFileName: 'legacy.jpg' }), ['legacy.jpg']);
  assert.equal(getPostImageFileName({ imageFileNames: ['one.jpg', 'two.jpg'] }, '1'), 'two.jpg');
  assert.equal(getPostImageFileName({ imageFileNames: ['one.jpg'] }, '8'), '');
  assert.deepEqual(getUploadedPostImages({ files: { images: uploaded } }), uploaded);
  assert.equal(MAX_POST_IMAGES, 5);
});

test('post creation rejects more than five photos without saving a post', async () => {
  installDefaultModels();
  const res = await call(feedController.createPost, {
    body: { content: 'A new moment' },
    files: { images: Array.from({ length: 6 }, () => ({})) },
    user: { _id: viewerId, name: 'Jordan', blockedUserIds: [] },
  });

  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /up to five photos/);
});

test('post schema accepts five photos and rejects a sixth', async () => {
  const valid = new Post({
    authorUserId: viewerId,
    imageFileNames: ['one.jpg', 'two.jpg', 'three.jpg', 'four.jpg', 'five.jpg'],
  });
  const invalid = new Post({
    authorUserId: viewerId,
    imageFileNames: ['one.jpg', 'two.jpg', 'three.jpg', 'four.jpg', 'five.jpg', 'six.jpg'],
  });

  await assert.doesNotReject(valid.validate());
  await assert.rejects(invalid.validate(), (error) => (
    error.errors.imageFileNames.kind === 'user defined'
  ));
});
