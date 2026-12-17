// Keeps report reason values and their member-facing labels consistent.
const REPORT_REASON_VALUES = Object.freeze([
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
]);

const REPORT_REASON_LABELS = Object.freeze({
  sexual_content: 'Pornography or unsolicited nude images',
  sexual_harassment: 'Sexual harassment or unwanted sexual messages',
  bullying: 'Bullying or insults',
  threats: 'Threats',
  scam_impersonation: 'Scam, impersonation, or fake profile',
  spam: 'Spam or suspicious activity',
  other: 'Other community-guidelines concern',
  harassment: 'Harassment or abuse',
  inappropriate: 'Inappropriate content',
  scam: 'Scam or financial solicitation',
});

function isReportReason(value) {
  return typeof value === 'string' && REPORT_REASON_VALUES.includes(value);
}

module.exports = { REPORT_REASON_LABELS, REPORT_REASON_VALUES, isReportReason };
