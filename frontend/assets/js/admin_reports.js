// Restricts staff review to reported evidence and records investigation actions.
const reportList = document.querySelector('[data-report-list]');
const reportStatus = document.querySelector('[data-report-status]');
const reportFilters = document.querySelectorAll('[data-report-filter]');
const reportTypeFilter = document.querySelector('[data-report-type]');
const investigationPanel = document.querySelector('[data-investigation-panel]');
let activeReportFilter = 'pending';
let activeReportPage = 1;
const reportPageSize = 25;

async function reportRequest(url, options = {}) {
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
  if (response.status === 403) throw new Error('The safety tools are not available for this account.');
  if (!response.ok) throw new Error(result.error || 'The safety request could not be completed.');
  return result;
}

function appendReportText(parent, tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  parent.append(element);
  return element;
}

function targetAccountId(target) {
  if (target.type === 'user') return target.id;
  if (target.type === 'message') return target.senderId;
  return target.authorId;
}

function reportTargetDescription(target) {
  if (target.unavailable) return `${target.type} target is no longer available (${target.id}).`;
  if (target.type === 'post') {
    return `Post by account ${target.authorId}${target.deleted ? ' · deleted' : ''}${target.hasImage ? ' · includes an image' : ''}`;
  }
  if (target.type === 'comment') return `Comment by account ${target.authorId}${target.deleted ? ' · deleted' : ''}`;
  if (target.type === 'message') {
    return `Reported ${target.kind} from account ${target.senderId} in the conversation linked to this report.`;
  }
  return `Account: ${target.name}${target.active ? '' : ' · inactive'}`;
}

function appendReportedMedia(parent, target) {
  if (target.type === 'post') {
    const imageUrls = Array.isArray(target.mediaUrls) && target.mediaUrls.length
      ? target.mediaUrls
      : target.mediaUrl ? [target.mediaUrl] : [];
    if (!imageUrls.length) return;
    const gallery = document.createElement('div');
    gallery.className = 'admin-reported-gallery';
    imageUrls.forEach((imageUrl, index) => {
      const image = document.createElement('img');
      image.className = 'admin-reported-image';
      window.CGMImages.setImageUrl(image, imageUrl);
      image.alt = `Photo ${index + 1} of ${imageUrls.length} attached to the reported post`;
      image.loading = 'lazy';
      gallery.append(image);
    });
    parent.append(gallery);
    return;
  }
  if (!target.mediaUrl) return;
  if (target.kind === 'image' && target.mediaMimeType && target.mediaMimeType.startsWith('image/')) {
    const image = document.createElement('img');
    image.className = 'admin-reported-image';
    window.CGMImages.setImageUrl(image, target.mediaUrl);
    image.alt = 'Image attached to the reported message';
    image.loading = 'lazy';
    parent.append(image);
  } else if (target.kind === 'audio' && target.mediaMimeType && target.mediaMimeType.startsWith('audio/')) {
    const audio = document.createElement('audio');
    audio.controls = true;
    audio.preload = 'none';
    audio.src = target.mediaUrl;
    audio.setAttribute('aria-label', 'Voice note attached to the reported message');
    parent.append(audio);
  } else if (target.kind === 'video' && target.mediaMimeType && target.mediaMimeType.startsWith('video/')) {
    const video = document.createElement('video');
    video.className = 'admin-reported-video';
    video.controls = true;
    video.preload = 'none';
    video.src = target.mediaUrl;
    video.setAttribute('aria-label', 'Video attached to the reported message');
    parent.append(video);
  }
}

function reportReasonLabel(reason) {
  const labels = {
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
  };
  return labels[reason] || reason;
}

function renderConversationMessages(parent, conversation, onPageChange) {
  appendReportText(parent, 'h3', '', 'Conversation linked to this report');
  appendReportText(parent, 'p', 'admin-message-meta',
    'Only the conversation connected to this report is shown. Every page and attachment access is recorded.');
  conversation.messages.forEach((message) => {
    const entry = document.createElement('article');
    entry.className = 'admin-message-card';
    appendReportText(
      entry,
      'h4',
      '',
      `${message.isReported ? 'Reported message' : message.senderName} · ${new Date(message.createdAt).toLocaleString()}`,
    );
    appendReportText(entry, 'p', 'admin-message-meta', message.kind);
    if (message.body) appendReportText(entry, 'p', 'admin-message-body', message.body);
    if (message.media && message.media.url) {
      if (typeof message.media.mimeType === 'string' && message.media.mimeType.startsWith('image/')) {
        const image = document.createElement('img');
        image.className = 'admin-reported-image';
        window.CGMImages.setImageUrl(image, message.media.url);
        image.alt = 'Image from the reported conversation';
        image.loading = 'lazy';
        entry.append(image);
      } else if (typeof message.media.mimeType === 'string' && message.media.mimeType.startsWith('audio/')) {
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.preload = 'none';
        audio.src = message.media.url;
        entry.append(audio);
      } else if (typeof message.media.mimeType === 'string' && message.media.mimeType.startsWith('video/')) {
        const video = document.createElement('video');
        video.className = 'admin-reported-video';
        video.controls = true;
        video.preload = 'none';
        video.src = message.media.url;
        entry.append(video);
      }
    }
    if (message.safetySignals && message.safetySignals.length) {
      appendReportText(entry, 'p', 'admin-safety-signal',
        `Automated review signals only (not proof): ${message.safetySignals.join(', ')}`);
    }
    parent.append(entry);
  });
  const pagination = document.createElement('div');
  pagination.className = 'admin-pagination';
  const previous = appendReportText(pagination, 'button', 'button button-outline', 'Previous');
  previous.type = 'button';
  previous.disabled = conversation.page <= 1;
  previous.addEventListener('click', () => onPageChange(conversation.page - 1));
  appendReportText(pagination, 'span', '', `Page ${conversation.page} of ${Math.max(1, Math.ceil(conversation.total / conversation.limit))}`);
  const next = appendReportText(pagination, 'button', 'button button-outline', 'Next');
  next.type = 'button';
  next.disabled = conversation.page * conversation.limit >= conversation.total;
  next.addEventListener('click', () => onPageChange(conversation.page + 1));
  parent.append(pagination);
}

function renderConversationReview(parent, report) {
  if (report.target.type !== 'message') return;
  const button = appendReportText(parent, 'button', 'button button-outline', 'Review reported conversation');
  button.type = 'button';
  const panel = document.createElement('section');
  panel.className = 'admin-safety-investigation';
  panel.hidden = true;
  parent.append(panel);
  let loadedPage = 0;
  async function loadConversationPage(page) {
    button.disabled = true;
    panel.hidden = false;
    panel.textContent = 'Loading reported conversation…';
    try {
      const result = await reportRequest(
        `/api/admin/reports/${encodeURIComponent(report.id)}/conversation?page=${page}&limit=50`,
      );
      panel.replaceChildren();
      renderConversationMessages(panel, result, loadConversationPage);
      loadedPage = result.page;
    } catch (error) {
      panel.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }
  button.addEventListener('click', async () => {
    if (!panel.hidden) {
      panel.hidden = true;
      return;
    }
    if (loadedPage) {
      panel.hidden = false;
      return;
    }
    await loadConversationPage(1);
  });
}

function renderRemoveContent(parent, report) {
  if (!['post', 'comment', 'message'].includes(report.target.type)
    || report.target.deleted || report.status === 'dismissed') return;
  const button = appendReportText(parent, 'button', 'button button-outline', 'Remove reported content');
  button.type = 'button';
  button.addEventListener('click', async () => {
    if (!window.confirm('Remove this item from member view? The report evidence will be retained for review.')) return;
    button.disabled = true;
    try {
      await reportRequest(`/api/admin/reports/${encodeURIComponent(report.id)}/remove-content`, {
        method: 'POST',
      });
      await loadReports(activeReportFilter);
      reportStatus.textContent = 'Reported content removed from member view.';
    } catch (error) {
      reportStatus.textContent = error.message;
      button.disabled = false;
    }
  });
}

function renderAccessHistory(parent, report) {
  const details = document.createElement('details');
  const summary = appendReportText(details, 'summary', '', 'Evidence access log');
  summary.setAttribute('aria-label', 'Show administrator access history');
  const entries = Array.isArray(report.accessHistory) ? report.accessHistory : [];
  if (!entries.length) {
    appendReportText(details, 'p', 'admin-message-meta', 'No previous evidence access is recorded.');
  } else {
    const list = document.createElement('ul');
    entries.forEach((entry) => {
      appendReportText(
        list,
        'li',
        '',
        `${entry.action} · administrator ${entry.administratorId} · ${new Date(entry.accessedAt).toLocaleString()}`,
      );
    });
    details.append(list);
  }
  parent.append(details);
}

function renderActionForm(parent, report, userId) {
  if (!userId || report.status === 'dismissed' || report.moderationActionId) return;
  const form = document.createElement('form');
  form.className = 'admin-moderation-action';
  appendReportText(form, 'h3', '', 'Record a human decision');
  const actionLabel = appendReportText(form, 'label', '', 'Action');
  const actionSelect = document.createElement('select');
  actionSelect.name = 'actionType';
  [
    ['warning', 'Issue a warning'],
    ['restrict_messaging', 'Restrict messaging temporarily'],
    ['restrict_calls', 'Restrict calls temporarily'],
    ['suspend', 'Suspend account temporarily'],
    ['ban', 'Permanently disable account'],
  ].forEach(([value, label]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    actionSelect.append(option);
  });
  actionLabel.append(actionSelect);

  const durationLabel = appendReportText(form, 'label', '', 'Duration (hours, maximum 720)');
  const duration = document.createElement('input');
  duration.type = 'number';
  duration.name = 'durationHours';
  duration.min = '1';
  duration.max = '720';
  duration.value = '24';
  durationLabel.append(duration);

  const reasonLabel = appendReportText(form, 'label', '', 'Reason for this decision (required)');
  const reason = document.createElement('textarea');
  reason.name = 'reason';
  reason.minLength = 10;
  reason.maxLength = 1000;
  reason.required = true;
  reason.rows = 3;
  reasonLabel.append(reason);

  const permanentLabel = document.createElement('label');
  const permanent = document.createElement('input');
  permanent.type = 'checkbox';
  permanent.name = 'confirmPermanent';
  permanentLabel.append(permanent, document.createTextNode(' I confirm this permanent account action.'));
  form.append(permanentLabel);
  const submit = appendReportText(form, 'button', 'button button-outline', 'Apply decision');
  submit.type = 'submit';
  const feedback = appendReportText(form, 'p', 'admin-message-meta', '');

  function syncActionFields() {
    const temporary = ['restrict_messaging', 'restrict_calls', 'suspend'].includes(actionSelect.value);
    durationLabel.hidden = !temporary;
    permanentLabel.hidden = actionSelect.value !== 'ban';
    permanent.required = actionSelect.value === 'ban';
  }
  actionSelect.addEventListener('change', syncActionFields);
  syncActionFields();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const result = await reportRequest(`/api/admin/users/${encodeURIComponent(userId)}/moderation-actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType: actionSelect.value,
          durationHours: Number(duration.value),
          reason: reason.value,
          confirmPermanent: permanent.checked,
          reportId: report.id,
        }),
      });
      feedback.textContent = result.realtimeCleanup === false
        ? 'Decision recorded, but an active realtime session could not be closed. Review server logs.'
        : 'Decision recorded and account controls updated.';
      report.moderationActionId = result.action.id;
      form.remove();
      await loadReports(activeReportFilter);
    } catch (error) {
      feedback.textContent = error.message;
      submit.disabled = false;
    }
  });
  parent.append(form);
}

function renderReports(reports) {
  reportList.replaceChildren();
  if (!reports.length) {
    appendReportText(reportList, 'p', 'admin-message-body', 'There are no reports in this view.');
    return;
  }
  reports.forEach((report) => {
    const card = document.createElement('article');
    card.className = 'admin-message-card';
    const top = document.createElement('div');
    top.className = 'admin-message-top';
    appendReportText(top, 'h2', '', `${report.target.type} report · ${reportReasonLabel(report.reason)}`);
    appendReportText(top, 'span', 'eyebrow', report.status);
    card.append(top);
    appendReportText(card, 'p', 'admin-message-meta',
      `Reported by ${report.reporter.name} · ${new Date(report.createdAt).toLocaleString()}`);
    appendReportText(card, 'p', 'admin-message-meta', reportTargetDescription(report.target));
    if (report.target.type === 'user' && !report.target.unavailable) {
      const memberLink = appendReportText(card, 'a', 'button button-outline', 'Review profile and photos');
      memberLink.href = `/admin/index.html?section=members&memberId=${encodeURIComponent(report.target.id)}`;
      memberLink.target = '_top';
    }
    if (report.target.content) appendReportText(card, 'p', 'admin-message-body', report.target.content);
    appendReportedMedia(card, report.target);
    if (report.details) appendReportText(card, 'p', 'admin-message-body', report.details);
    if (report.target.safetySignals && report.target.safetySignals.length) {
      appendReportText(
        card,
        'p',
        'admin-safety-signal',
        `Automated review signals only (not proof): ${report.target.safetySignals.join(', ')}`,
      );
    }
    if (report.target.type === 'message') {
      renderAccessHistory(card, report);
      renderConversationReview(card, report);
    }
    renderRemoveContent(card, report);
    const subjectId = targetAccountId(report.target);
    if (subjectId && !report.target.unavailable) {
      const investigate = appendReportText(card, 'button', 'button button-outline', 'Review account safety history');
      investigate.type = 'button';
      investigate.addEventListener('click', () => loadUserSafety(subjectId, report.id));
      renderActionForm(card, report, subjectId);
    }
    if (report.status === 'pending') {
      const actions = document.createElement('div');
      actions.className = 'resource-actions';
      [
        ['reviewed', 'Mark reviewed'],
        ['dismissed', 'Dismiss report'],
      ].forEach(([status, label]) => {
        const button = appendReportText(actions, 'button', 'button button-outline', label);
        button.type = 'button';
        button.addEventListener('click', async () => {
          button.disabled = true;
          try {
            await reportRequest(`/api/admin/reports/${encodeURIComponent(report.id)}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status }),
            });
            await loadReports(activeReportFilter);
          } catch (error) {
            reportStatus.textContent = error.message;
            button.disabled = false;
          }
        });
      });
      card.append(actions);
    }
    reportList.append(card);
  });
}

function renderUserSafety(data, reportId) {
  investigationPanel.replaceChildren();
  investigationPanel.hidden = false;
  appendReportText(investigationPanel, 'h2', '', `Safety history · ${data.user.name}`);
  appendReportText(investigationPanel, 'p', 'admin-message-meta',
    `Account ${data.user.id} · ${data.user.active ? 'active' : 'disabled'} · joined ${new Date(data.user.createdAt).toLocaleDateString()}`);
  appendReportText(investigationPanel, 'p', 'admin-message-meta',
    `${data.counts.userReports} profile reports · ${data.counts.messageReports} message reports · ${data.counts.postReports} post reports · ${data.counts.commentReports} comment reports · ${data.counts.flaggedMessages} automated signals`);
  appendReportText(investigationPanel, 'h3', '', 'Report history');
  if (!data.reports.length) {
    appendReportText(investigationPanel, 'p', 'admin-message-body', 'No previous reports are recorded for this account.');
  } else {
    data.reports.forEach((report) => {
      const reportEntry = document.createElement('article');
      reportEntry.className = 'admin-message-card';
      appendReportText(
        reportEntry,
        'h4',
        '',
        `${report.targetType} · ${reportReasonLabel(report.reason)} · ${report.status}`,
      );
      appendReportText(reportEntry, 'p', 'admin-message-meta', new Date(report.createdAt).toLocaleString());
      if (report.details) appendReportText(reportEntry, 'p', 'admin-message-body', report.details);
      investigationPanel.append(reportEntry);
    });
  }
  const actionsHeading = appendReportText(investigationPanel, 'h3', '', 'Moderation history and appeals');
  if (!data.actions.length) appendReportText(investigationPanel, 'p', 'admin-message-body', 'No previous moderation actions.');
  data.actions.forEach((action) => {
    const entry = document.createElement('article');
    entry.className = 'admin-message-card';
    appendReportText(entry, 'h4', '', `${action.actionType.replace(/_/g, ' ')} · ${action.status}`);
    appendReportText(entry, 'p', 'admin-message-body', action.reason);
    appendReportText(entry, 'p', 'admin-message-meta',
      `By administrator ${action.administratorId} · ${new Date(action.createdAt).toLocaleString()}${action.expiresAt ? ` · until ${new Date(action.expiresAt).toLocaleString()}` : ''}`);
    if (action.appeal && action.appeal.status !== 'not_submitted') {
      appendReportText(entry, 'p', 'admin-message-body', `Appeal (${action.appeal.status}): ${action.appeal.message}`);
    }
    if (action.appeal && action.appeal.status === 'pending') {
      const appealResponse = document.createElement('textarea');
      appealResponse.placeholder = 'Write a reasoned response (10–1000 characters).';
      appealResponse.minLength = 10;
      appealResponse.maxLength = 1000;
      appealResponse.rows = 3;
      entry.append(appealResponse);
      ['accepted', 'declined'].forEach((decision) => {
        const button = appendReportText(entry, 'button', 'button button-outline', `Appeal ${decision}`);
        button.type = 'button';
        button.addEventListener('click', async () => {
          button.disabled = true;
          try {
            await reportRequest(`/api/admin/moderation-actions/${encodeURIComponent(action.id)}/appeal`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ decision, response: appealResponse.value }),
            });
            await loadUserSafety(data.user.id, reportId);
          } catch (error) {
            reportStatus.textContent = error.message;
            button.disabled = false;
          }
        });
      });
    }
    if (action.status === 'active'
      && (!action.appeal || action.appeal.status !== 'pending')
      && ['restrict_messaging', 'restrict_calls', 'suspend', 'ban'].includes(action.actionType)) {
      const reasonLabel = appendReportText(entry, 'label', '', 'Reason for reinstating this account (10–1000 characters).');
      const reason = document.createElement('textarea');
      reason.minLength = 10;
      reason.maxLength = 1000;
      reason.required = true;
      reason.rows = 3;
      reasonLabel.append(reason);
      const reinstate = appendReportText(entry, 'button', 'button button-outline', 'Reinstate account');
      reinstate.type = 'button';
      reinstate.addEventListener('click', async () => {
        if (!reason.reportValidity()) return;
        reinstate.disabled = true;
        try {
          await reportRequest(`/api/admin/moderation-actions/${encodeURIComponent(action.id)}/reinstate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: reason.value }),
          });
          await loadUserSafety(data.user.id, reportId);
        } catch (error) {
          reportStatus.textContent = error.message;
          reinstate.disabled = false;
        }
      });
    }
    investigationPanel.append(entry);
  });
  actionsHeading.scrollIntoView({ block: 'nearest' });
}

async function loadUserSafety(userId, reportId) {
  investigationPanel.hidden = false;
  investigationPanel.textContent = 'Loading account safety history…';
  try {
    const result = await reportRequest(
      `/api/admin/users/${encodeURIComponent(userId)}/safety?reportId=${encodeURIComponent(reportId)}`,
    );
    renderUserSafety(result, reportId);
  } catch (error) {
    investigationPanel.textContent = error.message;
  }
}

async function loadReports(status = activeReportFilter, page = activeReportPage) {
  activeReportFilter = status;
  activeReportPage = page;
  reportStatus.textContent = 'Loading reports…';
  const targetType = reportTypeFilter.value;
  try {
    const result = await reportRequest(
      `/api/admin/reports?status=${encodeURIComponent(status)}&targetType=${encodeURIComponent(targetType)}&page=${page}&limit=${reportPageSize}`,
    );
    renderReports(result.reports);
    const pagination = document.querySelector('[data-report-pagination]');
    const pageCount = Math.max(1, Math.ceil(result.total / result.limit));
    const previous = pagination.querySelector('[data-page-previous]');
    const next = pagination.querySelector('[data-page-next]');
    previous.disabled = result.page <= 1;
    next.disabled = result.page >= pageCount;
    pagination.querySelector('[data-page-label]').textContent = `Page ${result.page} of ${pageCount} · ${result.total} total`;
    previous.onclick = () => loadReports(activeReportFilter, activeReportPage - 1);
    next.onclick = () => loadReports(activeReportFilter, activeReportPage + 1);
    reportStatus.textContent = `${result.total} report${result.total === 1 ? '' : 's'} available.`;
  } catch (error) {
    reportList.replaceChildren();
    reportStatus.textContent = error.message;
  }
}

reportFilters.forEach((button) => {
  button.addEventListener('click', () => {
    reportFilters.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    loadReports(button.dataset.reportFilter, 1);
  });
});
reportTypeFilter.addEventListener('change', () => loadReports(activeReportFilter, 1));
loadReports();

if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
  let reportRefreshTimer = null;
  window.AppRealtime.on('admin:report-updated', () => {
    clearTimeout(reportRefreshTimer);
    reportRefreshTimer = setTimeout(() => {
      loadReports(activeReportFilter, activeReportPage);
    }, 250);
  });
}
