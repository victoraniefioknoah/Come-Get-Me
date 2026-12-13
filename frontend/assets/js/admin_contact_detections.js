// Loads logged private-message contact-sharing records through the restricted admin API.
const detectionList = document.querySelector('[data-detection-list]');
const detectionStatus = document.querySelector('[data-detection-status]');
const filterButtons = document.querySelectorAll('[data-detection-filter]');
const searchInput = document.querySelector('[data-detection-search]');

let activeType = 'all';
let activePage = 1;
const pageSize = 25;

async function detectionRequest(url, options = {}) {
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
  if (response.status === 403) {
    throw new Error('This investigation log is restricted to authorized administrators.');
  }
  if (!response.ok) {
    throw new Error(result.error || 'Could not load contact detections.');
  }
  return result;
}

function appendText(parent, tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  parent.append(element);
  return element;
}

function formatPerson(person) {
  if (!person) return 'Unknown member';
  return person.email ? `${person.name} (${person.email})` : `${person.name} (${person.id || 'unknown'})`;
}

function renderDetections(detections) {
  detectionList.replaceChildren();
  if (!detections.length) {
    appendText(detectionList, 'p', 'admin-message-body', 'No contact-sharing detections match this view.');
    return;
  }

  detections.forEach((entry) => {
    const card = document.createElement('article');
    card.className = 'admin-message-card';

    const top = document.createElement('div');
    top.className = 'admin-message-top';
    const summaryValues = (entry.detections || []).map((item) => `${item.type.toUpperCase()}: ${item.value}`).join(' · ');
    appendText(top, 'h2', '', summaryValues || 'Detected contact');
    appendText(top, 'span', 'eyebrow', (entry.detectedTypes || []).join(', ') || 'contact');
    card.append(top);

    appendText(
      card,
      'p',
      'admin-message-meta',
      `From ${formatPerson(entry.sender)} → To ${formatPerson(entry.recipient)} · ${new Date(entry.createdAt).toLocaleString()}`,
    );
    appendText(
      card,
      'p',
      'admin-message-meta',
      `Message ID: ${entry.messageId} · Match ID: ${entry.matchId} · Kind: ${entry.messageKind || 'text'}`,
    );
    if (entry.messageExcerpt) {
      appendText(card, 'p', 'admin-message-body', entry.messageExcerpt);
    }

    detectionList.append(card);
  });
}

function updatePagination(page, total) {
  const pagination = document.querySelector('[data-detection-pagination]');
  if (!pagination) return;
  const totalPages = Math.max(1, Math.ceil((total || 0) / pageSize));
  const previousButton = pagination.querySelector('[data-page-previous]');
  const nextButton = pagination.querySelector('[data-page-next]');
  const label = pagination.querySelector('[data-page-label]');

  if (label) label.textContent = `Page ${page} of ${totalPages} (${total || 0} total)`;
  if (previousButton) {
    previousButton.disabled = page <= 1;
    previousButton.onclick = () => {
      if (page > 1) loadDetections(activeType, page - 1);
    };
  }
  if (nextButton) {
    nextButton.disabled = page >= totalPages;
    nextButton.onclick = () => {
      if (page < totalPages) loadDetections(activeType, page + 1);
    };
  }
}

async function loadDetections(type = activeType, page = activePage) {
  activeType = type;
  activePage = page;
  detectionStatus.textContent = 'Loading contact detections…';
  try {
    const params = new URLSearchParams({
      type,
      page: String(page),
      limit: String(pageSize),
    });
    const searchValue = searchInput ? searchInput.value.trim() : '';
    if (searchValue) params.set('search', searchValue);

    const data = await detectionRequest(`/api/admin/contact-detections?${params.toString()}`);
    renderDetections(data.detections || []);
    updatePagination(data.page || 1, data.total || 0);
    detectionStatus.textContent = `Showing ${(data.detections || []).length} of ${data.total || 0} logged detections.`;
  } catch (error) {
    detectionList.replaceChildren();
    detectionStatus.textContent = error.message;
  }
}

filterButtons.forEach((button) => {
  button.addEventListener('click', () => {
    filterButtons.forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
    loadDetections(button.dataset.detectionFilter || 'all', 1);
  });
});

if (searchInput) {
  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      loadDetections(activeType, 1);
    }, 250);
  });
}

loadDetections('all', 1);

if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
  let detectionRefreshTimer = null;
  window.AppRealtime.on('admin:contact-detection', () => {
    clearTimeout(detectionRefreshTimer);
    detectionRefreshTimer = setTimeout(() => {
      loadDetections(activeType, activePage);
    }, 250);
  });
}
