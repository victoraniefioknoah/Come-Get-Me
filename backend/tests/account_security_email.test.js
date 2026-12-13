const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildEmailTemplate } = require('../services/email_template');
const { buildAccountSecurityEmail } = require('../services/account_security_service');

test('security email includes branded HTML and plain text with expiry and safety guidance', () => {
  const content = buildAccountSecurityEmail('123456', 'enable_2fa');
  const email = buildEmailTemplate({
    ...content,
    siteOrigin: 'https://comegetme.example',
  });

  assert.equal(content.subject, 'Your Come & Get Me security code');
  assert.match(email.text, /turn on two-factor authentication/);
  assert.match(email.text, /123456/);
  assert.match(email.text, /expires in 10 minutes/);
  assert.match(email.text, /Help Center: https:\/\/comegetme\.example\/pages\/account-help\.html/);
  assert.match(email.html, /COME &amp; GET ME/);
  assert.match(email.html, /123456/);
  assert.match(email.html, /Never share it with anyone/);
  assert.match(email.html, /background:#fff0eb/);
  assert.match(email.html, /Safety &amp; Privacy/);
  assert.match(email.html, /Terms/);
  assert.match(email.html, /Contact Us/);
  assert.doesNotMatch(email.html, /plenty of fish|unsubscribe/i);
});

test('security email omits footer links when the configured site origin is invalid', () => {
  const content = buildAccountSecurityEmail('123456', 'login');
  const email = buildEmailTemplate({
    ...content,
    siteOrigin: 'javascript:alert(1)',
  });

  assert.doesNotMatch(email.html, /href=/);
  assert.match(email.html, /Come &amp; Get Me/);
  assert.match(email.text, /Thoughtful connections, at your pace/);
});
