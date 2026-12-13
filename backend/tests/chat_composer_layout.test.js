const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');

test('photo and voice controls sit in the message composer in both chat views', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const [appPage, messagesPage, styles, messagesScript] = await Promise.all([
    readFile(path.join(projectRoot, 'frontend', 'pages', 'app.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'pages', 'messages.html'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'dashboard.css'), 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'messages.js'), 'utf8'),
  ]);

  for (const page of [appPage, messagesPage]) {
    const formStart = page.indexOf('<form class="chat-form"');
    const formEnd = page.indexOf('</form>', formStart);
    const composer = page.slice(formStart, formEnd);
    const messageField = composer.indexOf('<textarea');
    const photoButton = composer.indexOf('data-pick-image');
    const voiceButton = composer.indexOf('data-record-voice');

    assert.ok(formStart >= 0 && formEnd > formStart);
    assert.ok(photoButton >= 0 && photoButton < messageField);
    assert.ok(voiceButton > messageField);
    const photoIcon = composer.slice(photoButton, messageField);
    assert.match(photoIcon, /<rect x="3" y="3" width="18" height="18" rx="3"><\/rect><circle cx="8\.5" cy="8\.5" r="1\.5"><\/circle><path d="m21 15-5-5L5 21"><\/path>/);
    assert.doesNotMatch(photoIcon, /M4 7\.5h3/);
    assert.match(composer, /data-chat-media-input[^>]*\smultiple\b/);
    assert.match(composer.slice(voiceButton), /<svg/);
    assert.match(composer, /<textarea[^>]*name="body"[^>]*>/);
    assert.doesNotMatch(composer.match(/<textarea[^>]*>/)[0], /\srequired(?:\s|>)/);
    assert.match(composer, /<button class="chat-send-button" type="submit"[^>]*hidden>/);
    for (const control of ['data-voice-recording', 'data-record-cancel', 'data-record-timer', 'data-recording-waveform', 'data-record-pause', 'data-record-send']) {
      assert.ok(composer.includes(control), `composer is missing ${control}`);
    }
  }

  assert.match(styles, /\.chat-form \.chat-composer-tool \{[^}]*flex: 0 0 40px/);
  for (const page of [appPage, messagesPage]) {
    assert.match(page, /data-image-preview-gallery/);
  }
  assert.match(styles, /\.chat-form textarea \{[^}]*padding: 14px 48px 4px; resize: none; font-size: 11px; line-height: 16px;/);
  const sectionStyles = await readFile(path.join(projectRoot, 'frontend', 'assets', 'css', 'sections.css'), 'utf8');
  assert.match(sectionStyles, /\.chat-form textarea \{ min-height: 44px; padding: 14px 48px 4px; resize: none; font-size: 11px; line-height: 16px;/);
  assert.match(messagesScript, /recordButton\.setAttribute\('aria-label', 'Stop recording'\)/);
  assert.match(messagesScript, /recorder\.pause\(\)/);
  assert.match(messagesScript, /createVoicePlayer\(message\)/);
  assert.doesNotMatch(messagesScript, /audio\.controls = true/);
  assert.match(messagesScript, /const hasContent = Boolean\(messageInput\.value\.trim\(\) \|\| pendingMediaFiles\.length\)/);
  assert.match(messagesScript, /sendMessageButton\.hidden = !hasContent/);
  assert.match(messagesScript, /recordButton\.hidden = hasContent/);
  assert.match(messagesScript, /if \(pendingMediaFiles\.length\) \{\s*sendPreviewedImage\(\);\s*return;/);
  assert.match(messagesScript, /if \(files\.length > 5\)/);
  assert.match(messagesScript, /Each will be sent as a separate message\./);
  assert.match(messagesScript, /data-remove-pending-image/);
  assert.match(messagesScript, /uploadNextPhoto\(\);/);
  assert.match(messagesScript, /messageInput\.addEventListener\('keydown'/);
  assert.match(messagesScript, /event\.shiftKey/);
  assert.match(messagesScript, /if \(composerSubmissionPending\) return/);
});
