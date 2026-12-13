const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildEmailButton, buildEmailTemplate } = require('../services/email_template');

test('email template renders reusable content with branded footer and plain-text links', () => {
  const email = buildEmailTemplate({
    title: 'A new update',
    preheader: 'There is a new update for your account.',
    bodyHtml: '<p>Your account has a new update.</p>',
    bodyText: 'Your account has a new update.',
    siteOrigin: 'https://comegetme.example',
  });

  assert.match(email.html, /A new update/);
  assert.match(email.html, /There is a new update for your account/);
  assert.match(email.html, /Your account has a new update/);
  assert.match(email.html, /background:#fff0eb/);
  assert.match(email.html, /Help Center/);
  assert.match(email.text, /Your account has a new update/);
  assert.match(email.text, /Help Center: https:\/\/comegetme\.example\/pages\/account-help\.html/);
  assert.match(email.text, /You are receiving this email from Come & Get Me/);
});

test('email template escapes text fields and rejects missing content', () => {
  const email = buildEmailTemplate({
    title: '<script>title</script>',
    preheader: '<unsafe>',
    bodyHtml: '<p>Trusted template content.</p>',
    bodyText: 'Plain text content.',
    footerNote: '<unsafe footer>',
    siteOrigin: 'javascript:alert(1)',
  });

  assert.match(email.html, /&lt;script&gt;title&lt;\/script&gt;/);
  assert.match(email.html, /&lt;unsafe&gt;/);
  assert.doesNotMatch(email.html, /href=/);
  assert.throws(() => buildEmailTemplate({ title: 'Missing content' }), TypeError);
});

test('email template enforces single font family, centered layout, responsive styles, and consistent button', () => {
  const buttonHtml = buildEmailButton({ label: 'Review account', url: 'https://comegetme.example/app' });
  const email = buildEmailTemplate({
    title: 'Consistency check',
    bodyHtml: `<p>Body copy.</p>${buttonHtml}`,
    bodyText: 'Body copy.',
    siteOrigin: 'https://comegetme.example',
  });

  assert.doesNotMatch(email.html, /Georgia,serif/);
  assert.match(email.html, /max-width:560px;margin:0 auto/);
  assert.match(email.html, /@media only screen and \(max-width: 600px\)/);
  assert.match(email.html, /overflow-wrap: anywhere/);
  assert.match(email.html, /height:44px;line-height:44px/);
});
