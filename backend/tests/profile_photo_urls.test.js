const assert = require('node:assert/strict');
const { test } = require('node:test');
const { publicProfilePhotoUrls } = require('../utils/profile_photo_urls');

test('public photo URLs expose every photo index without exposing stored filenames', () => {
  const urls = publicProfilePhotoUrls('member/id', ['private-one.jpg', 'private-two.webp']);

  assert.deepEqual(urls, [
    '/api/profiles/member%2Fid/photos/0',
    '/api/profiles/member%2Fid/photos/1',
  ]);
  assert.equal(urls.some((url) => url.includes('private-')), false);
});

test('public photo URL serialization handles profiles without photos', () => {
  assert.deepEqual(publicProfilePhotoUrls('member', []), []);
  assert.deepEqual(publicProfilePhotoUrls('member', null), []);
});
