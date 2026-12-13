// Shared phone number and email address detection for public profile blocking and private message logging.
const { findPhoneNumbersInText } = require('libphonenumber-js/max');

const PUBLIC_PROFILE_CONTACT_ERROR = 'Phone numbers and email addresses are not allowed in your public profile.';

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_CANDIDATE_PATTERN = /(?<![A-Za-z0-9_.])(?:\+?\d[\d\s().-]{5,}\d)(?![A-Za-z0-9_.])/g;
const ISO_DATE_PATTERN = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/;
const YEAR_RANGE_PATTERN = /^(?:19|20)\d{2}\s*[-–]\s*(?:19|20)\d{2}$/;
const DECIMAL_PATTERN = /^\d+\.\d+$/;

function isLikelyPhoneCandidate(rawCandidate) {
  const trimmed = rawCandidate.trim();
  if (!trimmed) return false;
  if (ISO_DATE_PATTERN.test(trimmed) || YEAR_RANGE_PATTERN.test(trimmed) || DECIMAL_PATTERN.test(trimmed)) {
    return false;
  }

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;

  // Reject single-dot/space-separated short numbers unless they have at least 10 digits or explicit phone formatting.
  if (trimmed.startsWith('+') || /^\(\d{2,4}\)/.test(trimmed)) {
    return true;
  }
  if (digits.length >= 10) {
    return true;
  }
  // 7-9 digits: require local leading 0 (e.g. 024123456) or standard phone grouping (e.g. 555-1234, 555 1234).
  if (/^0\d{6,8}$/.test(digits)) {
    return true;
  }
  return /^\d{3}[-.\s]\d{4}$/.test(trimmed) || /^\d{3}[-.\s]\d{3}[-.\s]\d{2,3}$/.test(trimmed);
}

function detectEmails(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const matches = text.match(EMAIL_PATTERN) || [];
  const seen = new Set();
  const emails = [];
  for (const match of matches) {
    const normalized = match.trim();
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      emails.push(normalized);
    }
  }
  return emails;
}

function detectPhones(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const seen = new Set();
  const phones = [];

  const addPhone = (rawValue) => {
    const trimmed = String(rawValue || '').trim();
    const digitKey = trimmed.replace(/\D/g, '');
    if (!digitKey || seen.has(digitKey)) return;
    seen.add(digitKey);
    phones.push(trimmed);
  };

  try {
    const libMatches = findPhoneNumbersInText(text);
    for (const entry of libMatches) {
      if (entry && entry.number && entry.number.number) {
        const slice = text.slice(entry.startsAt, entry.endsAt).trim();
        addPhone(slice || entry.number.number);
      }
    }
  } catch {
    // Fall back to pattern matching if libphonenumber encounters unexpected input.
  }

  const regexMatches = text.match(PHONE_CANDIDATE_PATTERN) || [];
  for (const candidate of regexMatches) {
    if (isLikelyPhoneCandidate(candidate)) {
      addPhone(candidate);
    }
  }

  return phones;
}

function detectContactInfo(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return {
      hasContactInfo: false,
      phones: [],
      emails: [],
      detections: [],
    };
  }

  const phones = detectPhones(text);
  const emails = detectEmails(text);
  const detections = [
    ...phones.map((value) => ({ type: 'phone', value })),
    ...emails.map((value) => ({ type: 'email', value })),
  ];

  return {
    hasContactInfo: detections.length > 0,
    phones,
    emails,
    detections,
  };
}

function findProfileContactViolations(payload, fields) {
  if (!payload || typeof payload !== 'object') {
    return { hasViolations: false, fields: [], detections: [] };
  }

  const violatingFields = [];
  const detections = [];

  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(payload, field)) continue;
    const rawValue = payload[field];
    const values = Array.isArray(rawValue)
      ? rawValue.filter((item) => typeof item === 'string')
      : typeof rawValue === 'string'
        ? [rawValue]
        : [];

    let fieldHasViolation = false;
    for (const value of values) {
      const result = detectContactInfo(value);
      if (result.hasContactInfo) {
        fieldHasViolation = true;
        for (const item of result.detections) {
          detections.push({ field, type: item.type, value: item.value });
        }
      }
    }
    if (fieldHasViolation) {
      violatingFields.push(field);
    }
  }

  return {
    hasViolations: violatingFields.length > 0,
    fields: violatingFields,
    detections,
  };
}

module.exports = {
  PUBLIC_PROFILE_CONTACT_ERROR,
  detectContactInfo,
  findProfileContactViolations,
};
