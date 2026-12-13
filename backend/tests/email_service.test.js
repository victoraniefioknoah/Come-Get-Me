const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  buildEmailMessage,
  getEmailTransportSettings,
} = require('../services/email_service');

test('Gmail transport uses an App Password and defaults the sender to the Gmail account', () => {
  const settings = getEmailTransportSettings({
    GMAIL_USER: ' member@gmail.com ',
    GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop',
  });

  assert.equal(settings.transportOptions.service, 'gmail');
  assert.deepEqual(settings.transportOptions.auth, {
    user: 'member@gmail.com',
    pass: 'abcdefghijklmnop',
  });
  assert.equal(settings.from, '"Come & Get Me" <member@gmail.com>');
  assert.equal(settings.transportOptions.connectionTimeout, 10000);
});

test('Gmail transport accepts an explicitly configured send-as address', () => {
  const settings = getEmailTransportSettings({
    GMAIL_USER: 'member@gmail.com',
    GMAIL_APP_PASSWORD: 'abcdefghijklmnop',
    GMAIL_FROM: '"Come & Get Me" <notifications@gmail.com>',
  });

  assert.equal(settings.from, '"Come & Get Me" <notifications@gmail.com>');
});

test('incomplete Gmail credentials fail clearly instead of falling back to SMTP', () => {
  assert.throws(
    () => getEmailTransportSettings({
      GMAIL_USER: 'member@gmail.com',
      SMTP_HOST: 'smtp.example.com',
      SMTP_FROM: 'mail@example.com',
    }),
    (error) => error.statusCode === 503 && error.code === 'EMAIL_NOT_CONFIGURED',
  );
});

test('shared email transport preserves existing SMTP configuration support', () => {
  const settings = getEmailTransportSettings({
    SMTP_HOST: 'smtp.example.com',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_USER: 'mailer',
    SMTP_PASS: 'secret',
    SMTP_FROM: 'Come & Get Me <mail@example.com>',
  });

  assert.equal(settings.transportOptions.host, 'smtp.example.com');
  assert.equal(settings.transportOptions.port, 587);
  assert.deepEqual(settings.transportOptions.auth, { user: 'mailer', pass: 'secret' });
  assert.equal(settings.from, 'Come & Get Me <mail@example.com>');
});

test('shared Gmail mailer wraps any message content in the general email template', () => {
  const message = buildEmailMessage({
    to: 'member@example.com',
    subject: 'A new message',
    title: 'You have a new message',
    preheader: 'A member sent you a message.',
    bodyHtml: '<p>Sign in to read your message.</p>',
    bodyText: 'Sign in to read your message.',
    siteOrigin: 'https://comegetme.example',
  });

  assert.equal(message.to, 'member@example.com');
  assert.equal(message.subject, 'A new message');
  assert.match(message.html, /You have a new message/);
  assert.match(message.html, /A member sent you a message/);
  assert.match(message.html, /Come &amp; Get Me/);
  assert.match(message.text, /Sign in to read your message/);
  assert.match(message.text, /Help Center/);
});

test('shared mailer requires recipient and subject', () => {
  const message = {
    title: 'An update',
    bodyHtml: '<p>Details</p>',
    bodyText: 'Details',
  };

  assert.throws(() => buildEmailMessage(message), /recipient is required/);
  assert.throws(
    () => buildEmailMessage({ ...message, to: 'member@example.com' }),
    /subject is required/,
  );
});
