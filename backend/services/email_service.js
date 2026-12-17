// Sends account and platform email through the configured mail provider.
const nodemailer = require('nodemailer');
const { buildEmailTemplate } = require('./email_template');

function unavailableEmailError() {
  const error = new Error('Email delivery is not available yet. Configure Gmail or SMTP settings first.');
  error.statusCode = 503;
  error.code = 'EMAIL_NOT_CONFIGURED';
  return error;
}

function getEmailTransportSettings(env = process.env) {
  const gmailUser = typeof env.GMAIL_USER === 'string' ? env.GMAIL_USER.trim() : '';
  const gmailAppPasswordRaw = typeof env.GMAIL_APP_PASSWORD === 'string'
    ? env.GMAIL_APP_PASSWORD.trim()
    : '';
  const gmailAppPassword = gmailAppPasswordRaw.replace(/\s/g, '');
  if (gmailUser || gmailAppPasswordRaw) {
    if (!gmailUser || !gmailAppPassword) throw unavailableEmailError();
    return {
      transportOptions: {
        service: 'gmail',
        auth: { user: gmailUser, pass: gmailAppPassword },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 10000,
      },
      from: env.GMAIL_FROM && env.GMAIL_FROM.trim()
        ? env.GMAIL_FROM.trim()
        : `"Come & Get Me" <${gmailUser}>`,
    };
  }

  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM } = env;
  const port = Number(SMTP_PORT || 587);
  if (!SMTP_HOST || !SMTP_FROM || !Number.isInteger(port) || port < 1 || port > 65535
    || Boolean(SMTP_USER) !== Boolean(SMTP_PASS)) {
    throw unavailableEmailError();
  }
  return {
    transportOptions: {
      host: SMTP_HOST,
      port,
      secure: SMTP_SECURE === 'true' || port === 465,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
      ...(SMTP_USER ? { auth: { user: SMTP_USER, pass: SMTP_PASS } } : {}),
    },
    from: SMTP_FROM,
  };
}

function createEmailTransport() {
  const { transportOptions, from } = getEmailTransportSettings();
  return { transport: nodemailer.createTransport(transportOptions), from };
}

function buildEmailMessage({
  to,
  subject,
  ...templateOptions
}) {
  if (typeof to !== 'string' || !to.trim()) {
    throw new TypeError('An email recipient is required.');
  }
  if (typeof subject !== 'string' || !subject.trim()) {
    throw new TypeError('An email subject is required.');
  }

  return {
    to: to.trim(),
    subject: subject.trim(),
    ...buildEmailTemplate(templateOptions),
  };
}

async function sendEmail(options) {
  const message = buildEmailMessage(options);
  const { transport, from } = createEmailTransport();
  return transport.sendMail({ from, ...message });
}

module.exports = {
  buildEmailMessage,
  getEmailTransportSettings,
  sendEmail,
};
