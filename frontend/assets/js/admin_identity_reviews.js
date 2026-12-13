// Displays restricted evidence and advisory analysis for explicit, auditable admin decisions.
const reviewList = document.querySelector('[data-review-list]');
const reviewStatus = document.querySelector('[data-review-status]');
const refreshButton = document.querySelector('[data-refresh-reviews]');
const expireButton = document.querySelector('[data-expire-reviews]');
let pendingReviewPage = 1;
let historyReviewPage = 1;
const reviewPageSize = 25;
const documentLabels = {
  selfie: 'Camera selfie',
  face_video: 'Continuous face-verification recording',
  front: 'ID front',
  back: 'ID back',
  supportingOne: 'Supporting document 1',
  supportingTwo: 'Supporting document 2',
};
const documentTypeLabels = {
  national_id: 'National identity card',
  drivers_license: 'Driver’s license',
  passport: 'Passport',
  residence_permit: 'Residence permit',
  utility_bill: 'Utility bill',
  bank_statement: 'Bank statement',
  school_record: 'School record',
  employment_record: 'Employment record',
  government_letter: 'Government letter',
  birth_certificate: 'Birth certificate',
};
const rejectionReasons = [
  ['unclear_images', 'Images are unclear'],
  ['details_not_matching', 'Details do not match'],
  ['unsupported_documents', 'Documents are not accepted'],
  ['expired_documents', 'Documents are expired'],
];
const FACE_MOVEMENT_LABELS = {
  straight: 'Look straight',
  left: 'Turn left',
  right: 'Turn right',
  up: 'Look up',
  down: 'Look down',
};

async function adminRequest(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
  });
  let result = {};
  try {
    result = await response.json();
  } catch {
    result = {};
  }
  if (response.status === 401) {
    window.location.assign('/admin/login.html');
    throw new Error('Your session expired. Sign in again to continue.');
  }
  if (response.status === 403) throw new Error('This page is not available for this account.');
  if (!response.ok) throw new Error(result.error || 'The identity review request could not be completed.');
  return result;
}

function addText(parent, tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
}

function formatBirthDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Not provided'
    : date.toLocaleDateString(undefined, { timeZone: 'UTC' });
}

function addAnalysis(review, card) {
  const analysis = review.analysis || {};
  const section = document.createElement('section');
  section.className = 'identity-review-checks';
  addText(section, 'h3', '', 'Server-side analysis (advisory)');
  const duration = Number.isFinite(analysis.recordingDuration)
    ? ` Recording duration: ${analysis.recordingDuration.toFixed(1)} seconds.`
    : '';
  addText(section, 'p', '', `Movement sequence from server-decoded video frames: ${(analysis.movementSequence || 'unknown').replace(/_/g, ' ')}.${duration} Automated checks do not prove physical presence.`);
  addText(section, 'p', '', `Presentation-attack signal: ${(analysis.presentationAttackFinding || 'unknown').replace(/_/g, ' ')}. No model result is proof of liveness.`);
  const models = analysis.modelVersions || {};
  addText(section, 'p', '', `Models: face detection ${models.faceDetection || 'unavailable'}; face comparison ${models.faceComparison || 'unavailable'}; presentation attack ${models.presentationAttack || 'unavailable'}; OCR ${models.ocr || 'unavailable'}.`);

  const movementList = document.createElement('ol');
  movementList.className = 'identity-review-liveness-list';
  (analysis.movementChecks || []).forEach((check) => {
    const instruction = FACE_MOVEMENT_LABELS[check.step] || check.step;
    addText(
      movementList,
      'li',
      '',
      `${instruction}: ${check.result || 'unknown'}; server observed ${check.observedDirection || 'unclear'} (${check.faceCount || 0} face${check.faceCount === 1 ? '' : 's'}).`,
    );
  });
  section.append(movementList);

  const presentationList = document.createElement('ul');
  (analysis.presentationChecks || []).forEach((check, index) => {
    const label = check.evidenceKey === 'face_video'
      ? `Face video sample ${index}`
      : documentLabels[check.evidenceKey] || check.evidenceKey;
    addText(presentationList, 'li', '', `${label}: ${check.finding || 'uncertain'}.`);
  });
  section.append(presentationList);

  const documentList = document.createElement('ul');
  (analysis.documentChecks || []).forEach((check) => {
    const label = documentLabels[check.evidenceKey] || check.evidenceKey;
    const similarity = Number.isFinite(check.faceSimilarity)
      ? `; face similarity (not confidence): ${check.faceSimilarity.toFixed(3)}`
      : '';
    const ocrConfidence = Number.isFinite(check.ocrTextConfidence)
      ? `; OCR text confidence: ${Math.round(check.ocrTextConfidence)}`
      : '';
    const fields = `name ${check.nameMatch}; date of birth ${check.birthDateMatch}; portrait faces ${check.portraitFaceCount}; comparison ${check.faceComparison}${similarity}${ocrConfidence}`;
    addText(documentList, 'li', '', `${label}: ${check.ocrStatus}; ${fields}.`);
  });
  section.append(documentList);

  const findings = analysis.findings || [];
  addText(section, 'h4', '', 'Review findings');
  if (findings.length) {
    const list = document.createElement('ul');
    findings.forEach((finding) => {
      addText(list, 'li', '', `${finding.severity}: ${finding.description}`);
    });
    section.append(list);
  } else {
    addText(section, 'p', '', 'No additional automated findings were recorded.');
  }
  const ocrDetails = document.createElement('details');
  addText(ocrDetails, 'summary', '', 'View extracted document text');
  const ocrText = document.createElement('pre');
  ocrText.className = 'identity-review-ocr-text';
  ocrText.textContent = analysis.ocrText || 'No text was extracted.';
  ocrDetails.append(ocrText);
  section.append(ocrDetails);
  addText(section, 'p', 'identity-review-limitation', 'AI findings are not confirmed identity checks. OCR quality is not identity confidence; similarity is not a probability. A human reviewer must inspect the evidence and make the final decision.');
  card.append(section);
}

function buildReviewCard(review, history = false) {
  const card = document.createElement('article');
  card.className = 'identity-review-card';
  card.dataset.userId = review.userId;
  card.dataset.evidenceId = review.evidenceId;
  addText(card, 'h2', '', review.name || 'Member');
  const metadata = document.createElement('p');
  metadata.className = 'identity-review-meta';
  [
    review.email || '',
    `Date of birth: ${formatBirthDate(review.birthDate)}`,
    `Submitted: ${formatDate(review.submittedAt)}`,
    `Status: ${review.status === 'pending' ? 'Pending review' : review.status}`,
    review.method === 'identity_document'
      ? `Document: ${documentTypeLabels[review.documentType] || 'Identity document'}`
      : `Supporting documents: ${(review.supportingTypes || []).map((type) => documentTypeLabels[type] || 'Document').join(' and ')}`,
  ].filter(Boolean).forEach((value) => addText(metadata, 'span', '', value));
  card.append(metadata);

  const images = document.createElement('div');
  images.className = 'identity-review-images';
  (review.documentKeys || []).forEach((key) => {
    const figure = document.createElement('figure');
    figure.className = 'identity-review-image';
    const evidenceUrl = `/api/admin/identity-verifications/${encodeURIComponent(review.userId)}/${encodeURIComponent(review.evidenceId)}/documents/${encodeURIComponent(key)}`;
    if (key === 'face_video') {
      const video = document.createElement('video');
      video.controls = true;
      video.preload = 'metadata';
      video.playsInline = true;
      video.src = evidenceUrl;
      figure.append(video);
    } else {
      const image = document.createElement('img');
      image.alt = documentLabels[key] || 'Verification document';
      image.loading = 'lazy';
      image.referrerPolicy = 'no-referrer';
      image.src = evidenceUrl;
      figure.append(image);
    }
    addText(figure, 'figcaption', '', documentLabels[key] || 'Verification document');
    images.append(figure);
  });
  card.append(images);

  addAnalysis(review, card);

  if (history) {
    const outcome = review.review && review.review.reason
      ? review.review.reason.replace(/_/g, ' ')
      : review.status === 'expired' ? 'expired' : review.status;
    addText(card, 'p', 'identity-review-meta', `Reviewed: ${formatDate(review.review && review.review.reviewedAt)} · Outcome: ${outcome} · Reviewer: ${review.review && review.review.reviewerId ? review.review.reviewerId : 'Unknown'}`);
    return card;
  }

  const confirmations = document.createElement('div');
  confirmations.className = 'identity-review-confirmations';
  const documentCheck = makeCheck('I reviewed the document details and extracted text.');
  const selfieCheck = makeCheck('I visually compared the live face image with the ID portrait.');
  confirmations.append(documentCheck.label, selfieCheck.label);
  card.append(confirmations);
  const controls = document.createElement('div');
  controls.className = 'identity-review-decision';
  const reasonSelect = document.createElement('select');
  reasonSelect.setAttribute('aria-label', 'Reason if rejecting');
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Choose a rejection reason';
  reasonSelect.append(placeholder);
  rejectionReasons.forEach(([value, label]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    reasonSelect.append(option);
  });
  const approve = document.createElement('button');
  approve.type = 'button';
  approve.className = 'button button-dark';
  approve.textContent = 'Approve';
  approve.addEventListener('click', () => submitDecision(card, {
    decision: 'approve',
    confirmDocuments: documentCheck.input.checked,
    confirmSelfie: selfieCheck.input.checked,
  }));
  const reject = document.createElement('button');
  reject.type = 'button';
  reject.className = 'button button-outline';
  reject.textContent = 'Reject';
  reject.addEventListener('click', () => submitDecision(card, {
    decision: 'reject',
    reason: reasonSelect.value,
  }));
  controls.append(reasonSelect, approve, reject);
  card.append(controls);
  return card;
}

function makeCheck(text) {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'checkbox';
  label.append(input, document.createTextNode(text));
  return { input, label };
}

function updateReviewPagination(selector, page, total, onPage) {
  const pagination = document.querySelector(selector);
  const pageCount = Math.max(1, Math.ceil(total / reviewPageSize));
  const previous = pagination.querySelector('[data-page-previous]');
  const next = pagination.querySelector('[data-page-next]');
  previous.disabled = page <= 1;
  next.disabled = page >= pageCount;
  pagination.querySelector('[data-page-label]').textContent = `Page ${page} of ${pageCount} · ${total} total`;
  previous.onclick = () => onPage(page - 1);
  next.onclick = () => onPage(page + 1);
}

async function loadReviews(pendingPage = pendingReviewPage, historyPage = historyReviewPage) {
  pendingReviewPage = pendingPage;
  historyReviewPage = historyPage;
  refreshButton.disabled = true;
  reviewStatus.textContent = 'Loading pending reviews and recent decisions…';
  try {
    const result = await adminRequest(`/api/admin/identity-verifications?pendingPage=${pendingPage}&historyPage=${historyPage}`);
    reviewList.replaceChildren();
    result.reviews.forEach((review) => reviewList.append(buildReviewCard(review)));
    if (result.history.length) {
      addText(reviewList, 'h2', 'identity-review-history-heading', 'Recent decisions');
      result.history.forEach((review) => reviewList.append(buildReviewCard(review, true)));
    }
    updateReviewPagination('[data-identity-pending-pagination]', result.pendingPage, result.pendingTotal,
      (page) => loadReviews(page, historyReviewPage));
    updateReviewPagination('[data-identity-history-pagination]', result.historyPage, result.historyTotal,
      (page) => loadReviews(pendingReviewPage, page));
    reviewStatus.textContent = `${result.pendingTotal} pending submissions; ${result.historyTotal} retained decisions. Evidence is retained for up to 30 days.`;
    if (!result.pendingTotal) {
      addText(reviewList, 'p', 'identity-review-empty', 'The review queue is clear.');
    }
  } catch (error) {
    reviewList.replaceChildren();
    reviewStatus.textContent = error.message || 'The review queue could not be loaded.';
  } finally {
    refreshButton.disabled = false;
  }
}

async function submitDecision(card, payload) {
  const buttons = card.querySelectorAll('button');
  buttons.forEach((button) => { button.disabled = true; });
  reviewStatus.textContent = 'Saving the review decision…';
  try {
    await adminRequest(`/api/admin/identity-verifications/${encodeURIComponent(card.dataset.userId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    reviewStatus.textContent = payload.decision === 'approve'
      ? 'Approved. The decision and encrypted evidence are retained in review history for up to 30 days.'
      : 'Rejected. The reason and encrypted evidence are retained in review history for up to 30 days.';
    await loadReviews();
  } catch (error) {
    reviewStatus.textContent = error.message || 'The review decision could not be saved.';
    buttons.forEach((button) => { button.disabled = false; });
  }
}

async function expireOverdueReviews() {
  expireButton.disabled = true;
  reviewStatus.textContent = 'Marking submissions older than 30 days as expired…';
  try {
    await adminRequest('/api/admin/identity-verifications/expire', { method: 'POST' });
    reviewStatus.textContent = 'Overdue submissions have been marked expired. Their encrypted evidence remains available until its retention expiry.';
    await loadReviews();
  } catch (error) {
    reviewStatus.textContent = error.message || 'Overdue submissions could not be expired.';
  } finally {
    expireButton.disabled = false;
  }
}

refreshButton.addEventListener('click', loadReviews);
expireButton.addEventListener('click', expireOverdueReviews);
loadReviews();

if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
  let reviewRefreshTimer = null;
  window.AppRealtime.on('admin:identity-review', () => {
    clearTimeout(reviewRefreshTimer);
    reviewRefreshTimer = setTimeout(() => {
      loadReviews();
    }, 250);
  });
}
