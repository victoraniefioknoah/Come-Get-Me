const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');

test('conversation loading uses the existing presence helper and hides internal errors from members', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [messagesScript, profileRoutes] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'messages.js'), 'utf8'),
    readFile(path.join(projectRoot, 'backend', 'routes', 'profile_routes.js'), 'utf8'),
  ]);

  assert.doesNotMatch(messagesScript, /syncPresencePrivacy/);
  assert.doesNotMatch(messagesScript, /showOnlineStatus|presence-toggle|Status hidden/);
  assert.match(messagesScript, /label\.textContent = match\.person\.online/);
  assert.doesNotMatch(profileRoutes, /\/me\/presence|updatePresencePrivacy/);
  assert.match(messagesScript, /console\.error\('Unable to load conversations\.', error\)/);
  assert.doesNotMatch(messagesScript, /data-chat-empty-copy'\]\)\.textContent = error\.message/);
  assert.match(messagesScript, /appendText\(conversationList, 'p', 'empty-conversations', 'We could not load your messages right now\. Please try again\.'/);
});
