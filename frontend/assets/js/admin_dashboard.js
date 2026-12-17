// Operates the comprehensive protected admin console against existing MongoDB-backed APIs.
const statusElement = document.querySelector('[data-admin-status]');
const titleElement = document.querySelector('[data-admin-title]');
const sectionTitles = {
  dashboard: 'Platform overview',
  members: 'Member management',
  content: 'Posts and comments',
  relationships: 'Matches and interests',
  support: 'Support inbox',
  identity: 'Identity reviews',
  reports: 'Safety reports',
  contactDetections: 'Private contact detections',
  notifications: 'Notifications',
  settings: 'Platform settings',
  websiteCopy: 'Website content',
  activity: 'Administrative activity',
};
const adminPages = {
  members: 1,
  posts: 1,
  comments: 1,
  support: 1,
  matches: 1,
  likes: 1,
  views: 1,
  notifications: 1,
  activity: 1,
};
let currentAdminSection = 'dashboard';

async function adminRequest(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
  });
  let payload = {};
  try { payload = await response.json(); } catch { payload = {}; }
  if (response.status === 401) {
    window.location.assign('/admin/login.html');
    throw new Error('Administrator session expired.');
  }
  if (response.status === 403) throw new Error('Administrator access is required.');
  if (!response.ok) throw new Error(payload.error || 'The admin request could not be completed.');
  return payload;
}

function text(parent, tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value == null ? '' : String(value);
  parent.append(element);
  return element;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
}

function updatePagination(selector, page, total, limit, loadPage) {
  const pagination = document.querySelector(selector);
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const previous = pagination.querySelector('[data-page-previous]');
  const next = pagination.querySelector('[data-page-next]');
  previous.disabled = page <= 1;
  next.disabled = page >= pageCount;
  pagination.querySelector('[data-page-label]').textContent = `Page ${page} of ${pageCount} · ${total} total`;
  previous.onclick = () => loadPage(page - 1);
  next.onclick = () => loadPage(page + 1);
}

function setSectionStatus(section, message) {
  if (currentAdminSection === section) statusElement.textContent = message;
}

function showSection(name) {
  currentAdminSection = name;
  document.querySelectorAll('[data-admin-section]').forEach((button) => {
    button.classList.toggle('active', button.dataset.adminSection === name);
  });
  document.querySelectorAll('[data-admin-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.adminPanel !== name;
  });
  titleElement.textContent = sectionTitles[name] || 'Administration';
  setAdminMenuOpen(false);
  const loaders = {
    dashboard: loadDashboard,
    members: loadMembers,
    content: () => { loadPosts(); loadComments(); },
    relationships: loadRelationships,
    support: loadSupport,
    notifications: () => { loadNotificationHistory(); loadSettings(); },
    settings: loadSettings,
    websiteCopy: loadWebsiteCopy,
    activity: loadActivity,
  };
  if (loaders[name]) loaders[name]();
}

const adminSidebar = document.querySelector('.admin-sidebar');
const adminMenuToggle = document.querySelector('[data-admin-menu-toggle]');
const adminMenuClose = document.querySelector('[data-admin-menu-close]');
const adminMenuBackdrop = document.querySelector('[data-admin-menu-backdrop]');
const adminMain = document.querySelector('.admin-main');
const adminMobileHeader = document.querySelector('.admin-mobile-header');
const adminShell = document.querySelector('.admin-shell');
const adminSidebarCollapse = document.querySelector('[data-admin-sidebar-collapse]');
const mobileMenuQuery = window.matchMedia('(max-width: 1024px)');
const adminSidebarPreferenceKey = 'come-get-me-admin-sidebar-collapsed';
document.querySelectorAll('.admin-nav button').forEach((button) => {
  button.title = button.textContent.trim();
});
let previousMenuFocus = null;
let previousBodyOverflow = '';

function setAdminSidebarCollapsed(collapsed, persist = true) {
  if (!adminShell || !adminSidebarCollapse) return;
  const isCollapsed = Boolean(collapsed);
  adminShell.dataset.sidebarCollapsed = String(isCollapsed);
  adminSidebarCollapse.setAttribute('aria-expanded', String(!isCollapsed));
  adminSidebarCollapse.setAttribute('aria-label', isCollapsed ? 'Expand administration sidebar' : 'Collapse administration sidebar');
  adminSidebarCollapse.title = isCollapsed ? 'Expand sidebar' : 'Collapse sidebar';
  if (persist) {
    try { window.localStorage.setItem(adminSidebarPreferenceKey, String(isCollapsed)); } catch { /* Storage can be unavailable in private contexts. */ }
  }
}

try {
  setAdminSidebarCollapsed(window.localStorage.getItem(adminSidebarPreferenceKey) === 'true', false);
} catch {
  setAdminSidebarCollapsed(false, false);
}
adminSidebarCollapse?.addEventListener('click', () => {
  setAdminSidebarCollapsed(adminShell.dataset.sidebarCollapsed !== 'true');
});

function setAdminMenuOpen(open) {
  if (!adminSidebar || !adminMenuToggle) return;
  const isOpen = Boolean(open) && mobileMenuQuery.matches;
  const wasOpen = adminSidebar.dataset.menuOpen === 'true';
  adminSidebar.dataset.menuOpen = String(isOpen);
  adminMenuToggle.setAttribute('aria-expanded', String(isOpen));
  adminMenuToggle.setAttribute('aria-label', 'Open administration menu');
  adminMenuBackdrop.hidden = !isOpen;
  adminMobileHeader.inert = isOpen;
  adminMain.inert = isOpen;
  adminSidebar.inert = !isOpen && mobileMenuQuery.matches;

  if (isOpen) {
    if (!wasOpen) {
      previousMenuFocus = document.activeElement;
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    adminSidebar.setAttribute('role', 'dialog');
    adminSidebar.setAttribute('aria-modal', 'true');
    adminSidebar.focus({ preventScroll: true });
  } else {
    adminSidebar.removeAttribute('role');
    adminSidebar.removeAttribute('aria-modal');
    document.body.style.overflow = previousBodyOverflow;
    if (wasOpen && previousMenuFocus && typeof previousMenuFocus.focus === 'function') {
      previousMenuFocus.focus({ preventScroll: true });
    }
    previousMenuFocus = null;
  }
}

adminMenuToggle.addEventListener('click', () => setAdminMenuOpen(true));
adminMenuClose.addEventListener('click', () => setAdminMenuOpen(false));
adminMenuBackdrop.addEventListener('click', () => setAdminMenuOpen(false));

adminSidebar.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab') return;
  const focusable = [...adminSidebar.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter((element) => !element.hidden);
  if (!focusable.length) {
    event.preventDefault();
    adminSidebar.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && (document.activeElement === first || document.activeElement === adminSidebar)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && adminSidebar.dataset.menuOpen === 'true') setAdminMenuOpen(false);
});

function syncAdminMenuForViewport() {
  setAdminMenuOpen(false);
  if (!mobileMenuQuery.matches) {
    adminSidebar.inert = false;
    adminMain.inert = false;
  } else {
    adminSidebar.inert = true;
  }
}
mobileMenuQuery.addEventListener('change', syncAdminMenuForViewport);
syncAdminMenuForViewport();

async function loadDashboard() {
  statusElement.textContent = 'Loading platform overview…';
  try {
    const data = await adminRequest('/api/admin/dashboard');
    const labels = {
      users: 'Members', activeUsers: 'Active members', admins: 'Administrators',
      posts: 'Posts', comments: 'Comments', matches: 'Matches', likes: 'Likes',
      messages: 'Messages', reports: 'Reports', pendingReports: 'Pending reports',
      identityPending: 'Identity reviews', contactNew: 'New support messages',
      notifications: 'Notifications',
    };
    const stats = document.querySelector('[data-admin-stats]');
    stats.replaceChildren();
    Object.entries(labels).forEach(([key, label]) => {
      if (data.stats[key] === undefined) return;
      const card = document.createElement('article');
      card.className = 'admin-stat';
      text(card, 'span', '', label);
      text(card, 'strong', '', data.stats[key]);
      stats.append(card);
    });
    const recent = document.querySelector('[data-admin-recent]');
    recent.replaceChildren();
    data.activity.administrators.forEach((item) => {
      const row = document.createElement('tr');
      [formatDate(item.createdAt), item.administrator ? item.administrator.name : 'System', item.action,
        `${item.resourceType}${item.resourceId ? ` · ${item.resourceId}` : ''}`].forEach((value) => text(row, 'td', '', value));
      recent.append(row);
    });
    statusElement.textContent = `${data.activity.recentUsers} new members, ${data.activity.recentPosts} posts, and ${data.activity.recentMessages} messages in the last 7 days.`;
  } catch (error) {
    statusElement.textContent = error.message;
  }
}

async function loadMembers(page = adminPages.members) {
  adminPages.members = page;
  const search = document.querySelector('[data-member-search]').value.trim();
  const status = document.querySelector('[data-member-status]').value;
  statusElement.textContent = 'Loading members…';
  try {
    const data = await adminRequest(`/api/admin/members?q=${encodeURIComponent(search)}&status=${encodeURIComponent(status)}&page=${page}&limit=100`);
    const body = document.querySelector('[data-member-list]');
    body.replaceChildren();
    data.members.forEach((member) => {
      const row = document.createElement('tr');
      const identity = text(row, 'td', '', `${member.name}\n${member.email}`);
      identity.style.whiteSpace = 'pre-line';
      text(row, 'td', '', member.role);
      text(row, 'td', '', member.suspendedUntil && new Date(member.suspendedUntil) > new Date()
        ? `Suspended until ${formatDate(member.suspendedUntil)}`
        : member.active ? 'Active' : 'Inactive');
      const profile = member.profile || {};
      text(row, 'td', '', [profile.city, profile.region, profile.country].filter(Boolean).join(', ') || 'Not set');
      text(row, 'td', '', profile.identityVerificationStatus || 'not_started');
      text(row, 'td', '', formatDate(member.createdAt));
      const actions = document.createElement('td');
      const button = text(actions, 'button', 'button button-outline', 'Manage');
      button.type = 'button';
      button.addEventListener('click', () => loadMember(member.id, true));
      row.append(actions);
      body.append(row);
    });
    updatePagination('[data-member-pagination]', data.page, data.total, data.limit, loadMembers);
    statusElement.textContent = `${data.total} member${data.total === 1 ? '' : 's'} found.`;
  } catch (error) {
    statusElement.textContent = error.message;
  }
}

async function loadMember(memberId, scrollToDetails = false) {
  statusElement.textContent = 'Loading member details…';
  try {
    const data = await adminRequest(`/api/admin/members/${encodeURIComponent(memberId)}`);
    const detail = document.querySelector('[data-member-detail]');
    detail.hidden = false;
    detail.replaceChildren();
    text(detail, 'h2', '', data.member.name);
    text(detail, 'p', '', [
      data.member.email,
      data.member.phoneNumber ? `${data.member.phoneNumber}${data.member.phoneVerifiedAt ? ' · phone verified' : ' · phone unverified'}` : 'No phone number',
      data.member.role,
      data.member.active ? 'active' : 'inactive',
    ].join(' · '));
    text(detail, 'p', 'admin-message-meta', [
      `Email ${data.member.emailVerified ? 'verified' : 'unverified'}`,
      `Last active ${formatDate(data.member.lastSeenAt)}`,
      data.member.messagingRestrictedUntil ? `Messaging restricted until ${formatDate(data.member.messagingRestrictedUntil)}` : '',
      data.member.callingRestrictedUntil ? `Calling restricted until ${formatDate(data.member.callingRestrictedUntil)}` : '',
      `Blocked member IDs: ${(data.member.blockedUserIds || []).join(', ') || 'None'}`,
    ].filter(Boolean).join(' · '));
    const summary = document.createElement('div');
    summary.className = 'admin-detail-grid';
    [['Reports', data.summary.reports], ['Matches', data.summary.matches], ['Posts', data.summary.posts],
      ['Likes', data.summary.likes], ['Profile views', data.summary.profileViews]].forEach(([label, value]) => {
      const card = document.createElement('article');
      text(card, 'span', '', label);
      text(card, 'strong', '', value);
      summary.append(card);
    });
    detail.append(summary);

    const profile = data.profile || {};
    if (Array.isArray(profile.photoFileNames) && profile.photoFileNames.length) {
      const gallery = document.createElement('div');
      gallery.className = 'admin-profile-gallery';
      profile.photoFileNames.forEach((fileName, photoIndex) => {
        if (!fileName) return;
        const figure = document.createElement('figure');
        const image = document.createElement('img');
        image.className = 'admin-profile-photo';
        window.CGMImages.setImageUrl(
          image,
          `/api/admin/members/${encodeURIComponent(memberId)}/photos/${photoIndex}`,
        );
        image.alt = `Profile photo ${photoIndex + 1} for ${data.member.name}`;
        image.loading = 'lazy';
        figure.append(image);
        text(figure, 'figcaption', '', `Photo ${photoIndex + 1}`);
        const removePhoto = text(figure, 'button', 'button button-outline', 'Remove photo');
        removePhoto.type = 'button';
        removePhoto.addEventListener('click', async () => {
          if (!window.confirm(`Remove photo ${photoIndex + 1} from this member’s profile?`)) return;
          removePhoto.disabled = true;
          try {
            await adminRequest(
              `/api/admin/members/${encodeURIComponent(memberId)}/photos/${photoIndex}`,
              { method: 'DELETE' },
            );
            statusElement.textContent = 'Profile photo removed.';
            await loadMember(memberId);
          } catch (error) {
            statusElement.textContent = error.message;
            removePhoto.disabled = false;
          }
        });
        gallery.append(figure);
      });
      text(detail, 'h3', '', 'Profile photos');
      detail.append(gallery);
    }

    const fields = document.createElement('details');
    const fieldSummary = text(fields, 'summary', '', 'View all profile details');
    fieldSummary.tabIndex = 0;
    const profileFields = document.createElement('dl');
    profileFields.className = 'admin-profile-fields';
    const omittedFields = new Set([
      '_id', '__v', 'userId', 'photoFileNames', 'photoUrl',
      'createdAt', 'updatedAt', 'identityVerificationConsentAt', 'identityVerificationReviewedBy',
    ]);
    Object.entries(profile).forEach(([key, value]) => {
      if (omittedFields.has(key)) return;
      const displayValue = Array.isArray(value)
        ? value.join(', ') || 'None'
        : value instanceof Date
          ? formatDate(value)
          : value === null || value === ''
            ? 'Not provided'
            : typeof value === 'object'
              ? JSON.stringify(value)
              : String(value);
      const term = text(profileFields, 'dt', '', key.replace(/([A-Z])/g, ' $1'));
      term.textContent = term.textContent.trim();
      text(profileFields, 'dd', '', displayValue);
    });
    fields.append(profileFields);
    detail.append(fields);

    const profileForm = document.createElement('form');
    profileForm.className = 'admin-form';
    text(profileForm, 'h3', '', 'Profile administration');
    [
      ['headline', 'Headline', 'text', profile.headline || ''],
      ['bio', 'Bio', 'textarea', profile.bio || ''],
      ['country', 'Country', 'text', profile.country || ''],
      ['region', 'Region', 'text', profile.region || ''],
      ['city', 'City', 'text', profile.city || ''],
    ].forEach(([name, labelText, type, value]) => {
      const label = document.createElement('label');
      text(label, 'span', '', labelText);
      const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
      input.name = name;
      if (type !== 'textarea') input.type = type;
      input.value = value;
      if (type === 'textarea') input.rows = 4;
      label.append(input);
      profileForm.append(label);
    });
    const saveProfile = text(profileForm, 'button', 'button button-dark', 'Save profile');
    saveProfile.type = 'submit';
    detail.append(profileForm);
    profileForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      saveProfile.disabled = true;
      try {
        const values = Object.fromEntries(new FormData(profileForm).entries());
        await adminRequest(`/api/admin/members/${encodeURIComponent(memberId)}/profile`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        statusElement.textContent = 'Profile updated.';
        await loadMember(memberId);
      } catch (error) {
        statusElement.textContent = error.message;
        saveProfile.disabled = false;
      }
    });

    const actions = document.createElement('div');
    actions.className = 'admin-detail-actions';
    const restore = text(actions, 'button', 'button button-outline', data.member.active ? 'Restore account' : 'Activate account');
    restore.type = 'button';
    restore.addEventListener('click', async () => {
      try {
        await adminRequest(`/api/admin/members/${encodeURIComponent(memberId)}/restore`, { method: 'POST' });
        statusElement.textContent = 'Account restored.';
        await loadMembers();
        await loadMember(memberId);
      } catch (error) { statusElement.textContent = error.message; }
    });
    if (data.member.role !== 'admin') {
      const suspend = text(actions, 'button', 'button button-outline', 'Suspend 24 hours');
      suspend.type = 'button';
      suspend.addEventListener('click', async () => {
        const reason = window.prompt('Reason for the suspension (10–1000 characters)');
        if (!reason) return;
        try {
          await adminRequest(`/api/admin/members/${encodeURIComponent(memberId)}/suspend`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ durationHours: 24, reason }),
          });
          statusElement.textContent = 'Member suspended.';
          await loadMembers();
          await loadMember(memberId);
        } catch (error) { statusElement.textContent = error.message; }
      });
    }
    detail.append(actions);
    if (Array.isArray(data.moderation) && data.moderation.length) {
      const history = document.createElement('details');
      text(history, 'summary', '', `Moderation history (${data.moderation.length})`);
      data.moderation.forEach((entry) => {
        const item = document.createElement('article');
        text(item, 'p', '', `${entry.action} · ${entry.status || 'recorded'} · ${formatDate(entry.createdAt)}`);
        text(item, 'p', '', entry.reason || 'No reason recorded');
        history.append(item);
      });
      detail.append(history);
    }
    if (scrollToDetails) detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    statusElement.textContent = error.message;
  }
}

async function loadPosts(page = adminPages.posts) {
  adminPages.posts = page;
  const q = document.querySelector('[data-post-search]').value.trim();
  const includeDeleted = document.querySelector('[data-post-deleted]').checked;
  try {
    const data = await adminRequest(`/api/admin/posts?q=${encodeURIComponent(q)}&includeDeleted=${includeDeleted}&page=${page}&limit=25`);
    const body = document.querySelector('[data-post-list]');
    body.replaceChildren();
    data.posts.forEach((post) => {
      const row = document.createElement('tr');
      text(row, 'td', '', post.author ? `${post.author.name}\n${post.author.email}` : 'Unavailable');
      const copy = text(row, 'td', '', post.deleted ? '[Deleted] ' : '');
      copy.append(document.createTextNode(post.content || (post.hasImage ? '[Image post]' : '[Empty post]')));
      const imageUrls = Array.isArray(post.imageUrls) && post.imageUrls.length
        ? post.imageUrls
        : post.imageUrl ? [post.imageUrl] : [];
      imageUrls.forEach((imageUrl, index) => {
        const image = document.createElement('img');
        image.className = 'admin-post-image';
        window.CGMImages.setImageUrl(image, imageUrl);
        image.alt = `Post attachment ${index + 1} of ${imageUrls.length}`;
        image.loading = 'lazy';
        copy.append(image);
      });
      text(row, 'td', '', `${post.likeCount} likes · ${post.commentCount} comments`);
      text(row, 'td', '', formatDate(post.createdAt));
      const actions = document.createElement('td');
      const edit = text(actions, 'button', 'button button-outline', post.deleted ? 'Restore' : 'Delete');
      edit.type = 'button';
      edit.addEventListener('click', async () => {
        try {
          await adminRequest(`/api/admin/posts/${encodeURIComponent(post.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deleted: !post.deleted }),
          });
          await loadPosts();
          statusElement.textContent = post.deleted ? 'Post restored.' : 'Post deleted.';
        } catch (error) { statusElement.textContent = error.message; }
      });
      row.append(actions);
      body.append(row);
    });
    updatePagination('[data-post-pagination]', data.page, data.total, data.limit, loadPosts);
  } catch (error) { statusElement.textContent = error.message; }
}

async function loadComments(page = adminPages.comments) {
  adminPages.comments = page;
  const q = document.querySelector('[data-comment-search]').value.trim();
  const includeDeleted = document.querySelector('[data-comment-deleted]').checked;
  try {
    const data = await adminRequest(`/api/admin/comments?q=${encodeURIComponent(q)}&includeDeleted=${includeDeleted}&page=${page}&limit=25`);
    const body = document.querySelector('[data-comment-list]');
    body.replaceChildren();
    data.comments.forEach((comment) => {
      const row = document.createElement('tr');
      text(row, 'td', '', comment.author ? comment.author.name : 'Unavailable');
      const copy = text(row, 'td', '', comment.deleted ? '[Deleted] ' : '');
      copy.append(document.createTextNode(comment.content));
      text(row, 'td', '', comment.postId);
      text(row, 'td', '', formatDate(comment.createdAt));
      const actions = document.createElement('td');
      const toggle = text(actions, 'button', 'button button-outline', comment.deleted ? 'Restore' : 'Delete');
      toggle.type = 'button';
      toggle.addEventListener('click', async () => {
        try {
          await adminRequest(`/api/admin/comments/${encodeURIComponent(comment.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deleted: !comment.deleted }),
          });
          await loadComments();
        } catch (error) { statusElement.textContent = error.message; }
      });
      row.append(actions);
      body.append(row);
    });
    updatePagination('[data-comment-pagination]', data.page, data.total, data.limit, loadComments);
  } catch (error) { statusElement.textContent = error.message; }
}

async function loadRelationships() {
  setSectionStatus('relationships', 'Loading relationships…');
  try {
    const [matches, likes, views, dashboard] = await Promise.all([
      adminRequest(`/api/admin/matches?page=${adminPages.matches}&limit=100`),
      adminRequest(`/api/admin/likes?page=${adminPages.likes}&limit=100`),
      adminRequest(`/api/admin/profile-views?page=${adminPages.views}&limit=100`),
      adminRequest('/api/admin/dashboard'),
    ]);
    const matchBody = document.querySelector('[data-match-list]');
    matchBody.replaceChildren();
    matches.matches.forEach((match) => {
      const row = document.createElement('tr');
      text(row, 'td', '', match.id);
      text(row, 'td', '', match.members.map((member) => member.name).join(' · '));
      text(row, 'td', '', formatDate(match.matchedAt));
      const safetyCell = text(row, 'td', '', '');
      const reportLink = text(safetyCell, 'a', 'button button-outline', 'Review reports');
      reportLink.href = '/admin/reports.html';
      matchBody.append(row);
    });
    updatePagination('[data-match-pagination]', matches.page, matches.total, matches.limit, (page) => {
      adminPages.matches = page;
      loadRelationships();
    });
    const likeBody = document.querySelector('[data-like-list]');
    likeBody.replaceChildren();
    likes.likes.forEach((like) => {
      const row = document.createElement('tr');
      text(row, 'td', '', like.from ? like.from.name : 'Unavailable');
      text(row, 'td', '', like.action);
      text(row, 'td', '', like.to ? like.to.name : 'Unavailable');
      text(row, 'td', '', formatDate(like.createdAt));
      likeBody.append(row);
    });
    updatePagination('[data-like-pagination]', likes.page, likes.total, likes.limit, (page) => {
      adminPages.likes = page;
      loadRelationships();
    });
    const viewBody = document.querySelector('[data-view-list]');
    viewBody.replaceChildren();
    views.views.forEach((view) => {
      const row = document.createElement('tr');
      text(row, 'td', '', view.viewer ? view.viewer.name : 'Unavailable');
      text(row, 'td', '', view.viewed ? view.viewed.name : 'Unavailable');
      text(row, 'td', '', formatDate(view.lastViewedAt));
      viewBody.append(row);
    });
    updatePagination('[data-view-pagination]', views.page, views.total, views.limit, (page) => {
      adminPages.views = page;
      loadRelationships();
    });
    const stats = document.querySelector('[data-relationship-stats]');
    stats.replaceChildren();
    [['Matches', dashboard.stats.matches], ['Likes', dashboard.stats.likes], ['Messages', dashboard.stats.messages], ['Profile views', views.total]]
      .forEach(([label, value]) => {
        const card = document.createElement('article');
        card.className = 'admin-stat';
        text(card, 'span', '', label);
        text(card, 'strong', '', value);
        stats.append(card);
      });
  } catch (error) { setSectionStatus('relationships', error.message); }
}

async function loadSupport(page = adminPages.support) {
  adminPages.support = page;
  const status = document.querySelector('[data-support-status]').value;
  try {
    const data = await adminRequest(`/api/admin/contact-messages?status=${encodeURIComponent(status)}&page=${page}&limit=100`);
    const list = document.querySelector('[data-support-list]');
    list.replaceChildren();
    data.messages.forEach((item) => {
      const card = document.createElement('article');
      text(card, 'h2', '', item.subject);
      text(card, 'p', '', `${item.kind} · ${item.name} · ${item.email} · ${formatDate(item.createdAt)}`);
      text(card, 'p', '', item.message);
      if (item.status === 'new') {
        const button = text(card, 'button', 'button button-outline', 'Mark reviewed');
        button.type = 'button';
        button.addEventListener('click', async () => {
          await adminRequest(`/api/admin/contact-messages/${encodeURIComponent(item._id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'reviewed' }),
          });
          await loadSupport();
        });
      }
      list.append(card);
    });
    updatePagination('[data-support-pagination]', data.page, data.total, data.limit, loadSupport);
  } catch (error) { statusElement.textContent = error.message; }
}

async function loadSettings() {
  try {
    const data = await adminRequest('/api/admin/settings');
    const form = document.querySelector('[data-settings-form]');
    ['registrationEnabled', 'discoveryEnabled', 'feedEnabled', 'chatEnabled', 'soundEffectsEnabled'].forEach((name) => {
      form.elements[name].checked = Boolean(data.settings[name]);
    });
    form.elements.showPhotoNavigationToMembers.checked = data.settings.showPhotoNavigationToMembers !== false;
    form.elements.maintenanceMessage.value = data.settings.maintenanceMessage || '';
  } catch (error) { statusElement.textContent = error.message; }
}

async function loadWebsiteCopy() {
  const copyStatus = document.querySelector('[data-website-copy-status]');
  copyStatus.textContent = 'Loading website text…';
  try {
    const [catalog, saved] = await Promise.all([
      adminRequest('/api/admin/website-copy/sources'),
      adminRequest('/api/admin/website-copy'),
    ]);
    const entries = new Map();
    catalog.pages.forEach(({ url, source }) => {
      const sourceDocument = new DOMParser().parseFromString(source, 'text/html');
      const pageEntries = window.CGMWebsiteCopyCore.collectDomCopy(sourceDocument.documentElement, url);
      pageEntries.forEach((entry, key) => {
        const existing = entries.get(key);
        if (!existing) entries.set(key, entry);
        else entry.contexts.forEach((context) => existing.contexts.add(context));
      });
    });
    catalog.scripts.forEach(({ url, source }) => {
      window.CGMWebsiteCopyCore.collectScriptCopy(entries, source, url);
    });
    catalog.serverMessages.forEach((entry) => {
      const existing = entries.get(entry.source);
      if (!existing) entries.set(entry.source, { source: entry.source, contexts: new Set(entry.contexts) });
      else entry.contexts.forEach((context) => existing.contexts.add(context));
    });
    const overrides = new Map((saved.overrides || []).map((entry) => [entry.source, entry.value]));
    const fields = document.querySelector('[data-website-copy-fields]');
    fields.replaceChildren();
    window.CGMWebsiteCopyCore.catalogItems(entries).forEach((entry) => {
      const card = document.createElement('article');
      card.className = 'admin-copy-entry';
      card.dataset.searchText = `${entry.source} ${entry.contexts.join(' ')}`.toLowerCase();
      text(card, 'p', 'admin-copy-source', entry.source);
      text(card, 'p', 'admin-copy-context', entry.contexts.join(' · '));
      const label = text(card, 'label', 'admin-copy-label', 'Replacement text');
      const input = document.createElement('textarea');
      input.rows = entry.source.length > 100 ? 4 : 2;
      input.maxLength = 1000;
      input.value = overrides.has(entry.source) ? overrides.get(entry.source) : entry.source;
      input.dataset.copySource = entry.source;
      label.append(input);
      const reset = text(card, 'button', 'button button-outline admin-copy-reset', 'Reset');
      reset.type = 'button';
      reset.addEventListener('click', () => { input.value = entry.source; });
      fields.append(card);
    });
    copyStatus.textContent = `${entries.size} website text entries are ready to edit.`;
  } catch (error) {
    copyStatus.textContent = error.message || 'Website text could not be loaded.';
  }
}

async function loadNotificationHistory(page = adminPages.notifications) {
  adminPages.notifications = page;
  try {
    const data = await adminRequest(`/api/admin/notifications?page=${page}&limit=100`);
    const body = document.querySelector('[data-notification-list]');
    body.replaceChildren();
    data.notifications.forEach((item) => {
      const row = document.createElement('tr');
      const content = text(row, 'td', '', item.title);
      text(content, 'p', 'admin-message-content', item.body);
      text(row, 'td', '', `${item.audience}${item.recipientUserId ? ` · ${item.recipientUserId}` : ''}`);
      text(row, 'td', '', item.type);
      text(row, 'td', '', `${item.expiresAt ? `Expires ${formatDate(item.expiresAt)}` : 'No expiry'}${item.readAt ? ` · Read ${formatDate(item.readAt)}` : ''}`);
      text(row, 'td', '', formatDate(item.createdAt));
      body.append(row);
    });
    updatePagination('[data-notification-pagination]', data.page, data.total, data.limit, loadNotificationHistory);
  } catch (error) { statusElement.textContent = error.message; }
}

async function loadActivity(page = adminPages.activity) {
  adminPages.activity = page;
  setSectionStatus('activity', 'Loading administrative activity…');
  try {
    const data = await adminRequest(`/api/admin/activity?page=${page}&limit=200`);
    const body = document.querySelector('[data-activity-list]');
    body.replaceChildren();
    data.activity.forEach((item) => {
      const row = document.createElement('tr');
      text(row, 'td', '', formatDate(item.createdAt));
      text(row, 'td', '', item.administrator ? item.administrator.name : 'System');
      text(row, 'td', '', item.action);
      text(row, 'td', '', `${item.resourceType}${item.resourceId ? ` · ${item.resourceId}` : ''}`);
      text(row, 'td', '', item.ipAddress || 'Local');
      text(row, 'td', '', JSON.stringify(item.details || {}));
      body.append(row);
    });
    updatePagination('[data-activity-pagination]', data.page, data.total, data.limit, loadActivity);
    setSectionStatus('activity', `${data.total} administrative actions available.`);
  } catch (error) { setSectionStatus('activity', error.message); }
}

document.querySelectorAll('[data-admin-section]').forEach((button) => {
  button.addEventListener('click', () => showSection(button.dataset.adminSection));
});

document.querySelector('[data-member-search]').addEventListener('input', () => {
  window.clearTimeout(window.adminMemberSearchTimer);
  window.adminMemberSearchTimer = window.setTimeout(() => loadMembers(1), 300);
});
document.querySelector('[data-member-status]').addEventListener('change', () => loadMembers(1));
document.querySelector('[data-post-search]').addEventListener('input', () => {
  window.clearTimeout(window.adminPostSearchTimer);
  window.adminPostSearchTimer = window.setTimeout(() => loadPosts(1), 300);
});
document.querySelector('[data-post-deleted]').addEventListener('change', () => loadPosts(1));
document.querySelector('[data-comment-search]').addEventListener('input', () => {
  window.clearTimeout(window.adminCommentSearchTimer);
  window.adminCommentSearchTimer = window.setTimeout(() => loadComments(1), 300);
});
document.querySelector('[data-comment-deleted]').addEventListener('change', () => loadComments(1));
document.querySelector('[data-support-status]').addEventListener('change', () => loadSupport(1));

document.querySelector('[data-notification-audience]').addEventListener('change', (event) => {
  document.querySelector('[data-selected-recipients]').hidden = event.target.value !== 'selected';
});
document.querySelector('[data-notification-form]').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  data.title = String(data.title || '').trim();
  data.body = String(data.body || '').trim();
  data.recipientUserIds = String(data.recipientUserIds || '')
    .split(/\s+/).map((value) => value.trim()).filter(Boolean);
  if (data.expiresAt) data.expiresAt = new Date(data.expiresAt).toISOString();
  else delete data.expiresAt;
  try {
    const result = await adminRequest('/api/admin/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    statusElement.textContent = `Notification created for ${result.created} member${result.created === 1 ? '' : 's'}.`;
    form.reset();
    document.querySelector('[data-selected-recipients]').hidden = true;
    await loadNotificationHistory();
  } catch (error) {
    statusElement.textContent = error.message;
  }
});

const websiteCopyForm = document.querySelector('[data-website-copy-form]');
const websiteCopyFields = document.querySelector('[data-website-copy-fields]');
const websiteCopySearch = document.querySelector('[data-website-copy-search]');
websiteCopySearch.addEventListener('input', () => {
  const query = websiteCopySearch.value.trim().toLowerCase();
  websiteCopyFields.querySelectorAll('.admin-copy-entry').forEach((entry) => {
    entry.hidden = query && !entry.dataset.searchText.includes(query);
  });
});
document.querySelector('[data-website-copy-reset-all]').addEventListener('click', () => {
  websiteCopyFields.querySelectorAll('textarea[data-copy-source]').forEach((input) => {
    input.value = input.dataset.copySource;
  });
});
websiteCopyForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const copyStatus = document.querySelector('[data-website-copy-status]');
  const overrides = [...websiteCopyFields.querySelectorAll('textarea[data-copy-source]')]
    .map((input) => ({ source: input.dataset.copySource, value: input.value }))
    .filter((entry) => entry.source !== entry.value);
  try {
    const result = await adminRequest('/api/admin/website-copy', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ overrides }),
    });
    copyStatus.textContent = `Saved ${result.saved} website text change${result.saved === 1 ? '' : 's'}.`;
  } catch (error) {
    copyStatus.textContent = error.message || 'Website text could not be saved.';
  }
});

document.querySelector('[data-settings-form]').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = {
    registrationEnabled: form.elements.registrationEnabled.checked,
    discoveryEnabled: form.elements.discoveryEnabled.checked,
    feedEnabled: form.elements.feedEnabled.checked,
    chatEnabled: form.elements.chatEnabled.checked,
    soundEffectsEnabled: form.elements.soundEffectsEnabled.checked,
    showPhotoNavigationToMembers: form.elements.showPhotoNavigationToMembers.checked,
    maintenanceMessage: form.elements.maintenanceMessage.value,
  };
  try {
    const result = await adminRequest('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (window.CGMSoundEffects) {
      window.CGMSoundEffects.setGlobalEnabled(result.settings.soundEffectsEnabled);
    }
    statusElement.textContent = 'Platform settings saved.';
  } catch (error) {
    statusElement.textContent = error.message;
  }
});

document.querySelectorAll('[data-admin-logout]').forEach((button) => {
  button.addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    window.CGMPageState?.clearTransientState();
    window.location.assign('/admin/login.html');
  });
});

const requestedSection = new URLSearchParams(window.location.search).get('section');
const targetSection = requestedSection === 'onboardingCopy' ? 'websiteCopy' : requestedSection;
showSection(Object.prototype.hasOwnProperty.call(sectionTitles, targetSection)
  ? targetSection
  : 'dashboard');
const requestedMember = new URLSearchParams(window.location.search).get('memberId');
if (targetSection === 'members' && requestedMember) loadMember(requestedMember);

if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
  let adminRefreshTimer = null;
  const refreshActiveAdminSection = () => {
    clearTimeout(adminRefreshTimer);
    adminRefreshTimer = setTimeout(() => {
      if (currentAdminSection === 'dashboard') loadDashboard();
      else if (currentAdminSection === 'members') loadMembers(adminPages.members);
      else if (currentAdminSection === 'support') loadSupport(adminPages.support);
      else if (currentAdminSection === 'content') { loadPosts(); loadComments(); }
      else if (currentAdminSection === 'relationships') loadRelationships();
      else if (currentAdminSection === 'notifications') loadNotificationHistory(adminPages.notifications);
      else if (currentAdminSection === 'settings') loadSettings();
      else if (currentAdminSection === 'websiteCopy') loadWebsiteCopy();
      else if (currentAdminSection === 'activity') loadActivity(adminPages.activity);
    }, 250);
  };
  ['admin:contact-detection', 'admin:report-updated', 'admin:contact-message', 'admin:identity-review', 'admin:member-updated', 'feed:updated', 'platform:settings-updated']
    .forEach((eventName) => window.AppRealtime.on(eventName, refreshActiveAdminSection));
}
