// Loads and updates contact submissions through the authenticated admin API.
const inboxList = document.querySelector('[data-inbox-list]');
const inboxStatus = document.querySelector('[data-inbox-status]');
const filterButtons = document.querySelectorAll('[data-inbox-filter]');

async function inboxRequest(url, options = {}) {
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
  if (response.status === 403) throw new Error('This inbox is not available for this account.');
  if (!response.ok) throw new Error(result.error || 'The inbox request could not be completed.');
  return result;
}

function appendText(parent, tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  parent.append(element);
  return element;
}

function renderMessages(messages) {
  inboxList.replaceChildren();
  if (!messages.length) {
    appendText(inboxList, 'p', 'admin-message-body', 'There are no messages in this view.');
    return;
  }

  messages.forEach((message) => {
    const card = document.createElement('article');
    card.className = 'admin-message-card';
    const top = document.createElement('div');
    top.className = 'admin-message-top';
    appendText(top, 'h2', '', message.subject);
    appendText(top, 'span', 'eyebrow', message.status === 'new' ? 'New' : 'Reviewed');
    card.append(top);
    appendText(card, 'p', 'admin-message-meta',
      `${message.kind === 'feedback' ? 'Feedback' : 'Contact'} · ${message.name} · ${message.email} · ${new Date(message.createdAt).toLocaleString()}`);
    appendText(card, 'p', 'admin-message-body', message.message);
    if (message.status === 'new') {
      const button = appendText(card, 'button', 'button button-outline', 'Mark reviewed');
      button.type = 'button';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await inboxRequest(`/api/admin/contact-messages/${encodeURIComponent(message._id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'reviewed' }),
          });
          await loadMessages(activeFilter);
        } catch (error) {
          inboxStatus.textContent = error.message;
          button.disabled = false;
        }
      });
    }
    inboxList.append(card);
  });
}

let activeFilter = 'all';
let activePage = 1;
const pageSize = 25;

async function loadMessages(status = activeFilter, page = activePage) {
  activeFilter = status;
  activePage = page;
  inboxStatus.textContent = 'Loading messages…';
  try {
    const result = await inboxRequest(`/api/admin/contact-messages?status=${encodeURIComponent(status)}&page=${page}&limit=${pageSize}`);
    renderMessages(result.messages);
    const pagination = document.querySelector('[data-inbox-pagination]');
    const pageCount = Math.max(1, Math.ceil(result.total / result.limit));
    const previous = pagination.querySelector('[data-page-previous]');
    const next = pagination.querySelector('[data-page-next]');
    previous.disabled = result.page <= 1;
    next.disabled = result.page >= pageCount;
    pagination.querySelector('[data-page-label]').textContent = `Page ${result.page} of ${pageCount} · ${result.total} total`;
    previous.onclick = () => loadMessages(activeFilter, activePage - 1);
    next.onclick = () => loadMessages(activeFilter, activePage + 1);
    inboxStatus.textContent = `${result.total} message${result.total === 1 ? '' : 's'} available.`;
  } catch (error) {
    inboxList.replaceChildren();
    inboxStatus.textContent = error.message;
  }
}

filterButtons.forEach((button) => {
  button.addEventListener('click', () => {
    filterButtons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    loadMessages(button.dataset.inboxFilter, 1);
  });
});

loadMessages();

if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
  let inboxRefreshTimer = null;
  window.AppRealtime.on('admin:contact-message', () => {
    clearTimeout(inboxRefreshTimer);
    inboxRefreshTimer = setTimeout(() => {
      loadMessages(activeFilter, activePage);
    }, 250);
  });
}
