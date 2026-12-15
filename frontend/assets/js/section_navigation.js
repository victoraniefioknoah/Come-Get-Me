// Switches the signed-in dating workspace between discovery, community, and conversation views.
const sections = ['meet_me', 'feed', 'explore', 'interest', 'chat', 'notifications', 'help'];
const sectionContent = {
  meet_me: {
    label: 'Meet Me',
    description: 'Start with a genuine hello and see where a connection can lead.',
  },
  feed: {
    label: 'Feed',
    description: 'A place to share moments and discover what people are up to.',
  },
  explore: {
    label: 'Explore',
    description: 'Explore singles across places and cultures, guided by the interests that matter to you.',
  },
  interest: {
    label: 'Interested in Me',
    description: 'See who is interested and revisit the people you have liked.',
  },
  chat: {
    label: 'Messages',
    description: 'Keep the conversation going with your connections.',
  },
  notifications: {
    label: 'Notifications',
    description: '',
  },
  help: {
    label: 'Help',
    description: '',
  },
};

const sectionLinks = [...document.querySelectorAll('[data-section]')];
const appHeader = document.querySelector('.app-header');
const sectionTitle = document.querySelector('[data-section-title]');
const sectionDescription = document.querySelector('[data-section-description]');
const appHeading = document.querySelector('.app-heading');
const appBrand = document.querySelector('.app-brand');
const appBoostButton = document.querySelector('[data-app-boost]');
const appHeaderContext = document.querySelector('.app-header-context');
const appHeaderTitle = document.querySelector('[data-app-header-title]');
const appHeaderActions = document.querySelector('.app-header-actions');
const appPublicProfileMenu = document.querySelector('[data-public-profile-menu]');
const notificationToggle = document.querySelector('[data-notification-toggle]');
const profileBackButton = document.querySelector('[data-profile-back]');
const meetMeSection = document.querySelector('[data-meet-me-section]');
const feedSection = document.querySelector('[data-feed-section]');
const exploreSection = document.querySelector('[data-explore-section]');
const interestSection = document.querySelector('[data-interest-section]');
const chatSection = document.querySelector('[data-chat-section]');
const notificationSection = document.querySelector('[data-notification-section]');
const helpSection = document.querySelector('[data-help-section]');
const profileSection = document.querySelector('[data-profile-section]');
const accountSection = document.querySelector('[data-account-section]');
const phoneSettingsSection = document.querySelector('[data-phone-settings-section]');
const preferencesSection = document.querySelector('[data-preferences-section]');
const appSection = document.querySelector('[data-app-section]');
const mobileHeaderMedia = window.matchMedia('(max-width: 759px)');

function readSectionFromUrl() {
  const url = new URL(window.location.href);
  const requestedSection = url.searchParams.get('section');
  const section = sections.includes(requestedSection) ? requestedSection : 'meet_me';

  if (requestedSection !== section) {
    url.searchParams.set('section', section);
    window.history.replaceState({ section }, '', url);
  }

  return section;
}

function renderSection(section) {
  const content = sectionContent[section];
  const view = new URLSearchParams(window.location.search).get('view');
  const profileView = view === 'profile';
  const publicProfileView = profileView
    && Boolean(new URLSearchParams(window.location.search).get('profileId'));
  const accountView = view === 'account';
  const phoneSettingsView = view === 'phone';
  const preferencesView = view === 'preferences';
  const accountPageView = profileView || accountView || phoneSettingsView || preferencesView;
  const showPublicProfileMenu = publicProfileView && mobileHeaderMedia.matches;
  document.body.dataset.activeView = profileView ? 'profile'
    : phoneSettingsView ? 'phone' : preferencesView ? 'preferences' : accountView ? 'account' : 'section';
  sectionLinks.forEach((link) => {
    if (link.dataset.section === section) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
  sectionTitle.textContent = content.label;
  sectionDescription.textContent = content.description;
  appHeader.dataset.activeSection = section;
  appHeader.dataset.activeView = profileView ? 'profile'
    : accountView ? 'account'
      : phoneSettingsView ? 'phone' : preferencesView ? 'preferences' : 'section';
  appHeading.hidden = accountPageView || !['feed', 'notifications', 'help'].includes(section);
  appBrand.hidden = false;
  appHeaderContext.hidden = (accountPageView && !mobileHeaderMedia.matches)
    || (!accountPageView && (!mobileHeaderMedia.matches || section === 'meet_me'));
  appHeaderTitle.textContent = profileView ? (publicProfileView ? 'Profile' : 'My Profile')
    : phoneSettingsView ? 'Manage phone number'
      : preferencesView ? 'Preferences' : accountView ? 'Manage Account' : content.label;
  appHeaderTitle.hidden = (accountPageView && !mobileHeaderMedia.matches)
    || (!accountPageView && (!mobileHeaderMedia.matches || section === 'meet_me'));
  appBoostButton.hidden = showPublicProfileMenu
    || (accountPageView && !(profileView && mobileHeaderMedia.matches));
  appPublicProfileMenu.hidden = !showPublicProfileMenu;
  appPublicProfileMenu.querySelector('[data-public-profile-menu-toggle]').setAttribute('aria-expanded', 'false');
  appPublicProfileMenu.querySelector('[data-public-profile-menu-panel]').hidden = true;
  appHeaderActions.hidden = profileView && !mobileHeaderMedia.matches;
  notificationToggle.hidden = profileView && mobileHeaderMedia.matches;
  profileBackButton.hidden = !accountPageView && section !== 'help';
  meetMeSection.hidden = accountPageView || section !== 'meet_me';
  feedSection.hidden = accountPageView || section !== 'feed';
  exploreSection.hidden = accountPageView || section !== 'explore';
  interestSection.hidden = accountPageView || section !== 'interest';
  chatSection.hidden = accountPageView || section !== 'chat';
  if (accountPageView || section !== 'chat') {
    document.body.classList.remove('chat-conversation-open');
  }
  notificationSection.hidden = accountPageView || section !== 'notifications';
  helpSection.hidden = accountPageView || section !== 'help';
  profileSection.hidden = !profileView;
  accountSection.hidden = !accountView;
  phoneSettingsSection.hidden = !phoneSettingsView;
  preferencesSection.hidden = !preferencesView;
  appSection.dataset.activeSection = section;
  appSection.dataset.activeView = profileView ? 'profile'
    : phoneSettingsView ? 'phone' : preferencesView ? 'preferences' : accountView ? 'account' : 'section';
  appSection.setAttribute(
    'aria-labelledby',
    profileView ? 'profile-view-title'
      : phoneSettingsView ? 'phone-settings-title'
        : preferencesView ? 'preferences-title' : accountView ? 'manage-account-heading' : 'section-heading',
  );
  document.title = profileView ? `${publicProfileView ? 'Profile' : 'My Profile'} — Come & Get Me`
    : phoneSettingsView ? 'Manage phone number — Come & Get Me'
      : preferencesView ? 'Preferences — Come & Get Me'
        : accountView ? 'Manage Account — Come & Get Me' : `${content.label} — Come & Get Me`;
  profileBackButton.setAttribute(
    'aria-label',
    phoneSettingsView ? 'Back to Manage Account'
      : preferencesView ? 'Back to My Profile' : publicProfileView ? 'Back to Meet Me' : 'Back to the app',
  );
  if (section === 'help') profileBackButton.setAttribute('aria-label', 'Back');
  document.dispatchEvent(new CustomEvent('app:section-change', {
    detail: { section, view: profileView ? 'profile' : phoneSettingsView ? 'phone' : 'section' },
  }));
  document.dispatchEvent(new CustomEvent('app:profile-view', {
    detail: {
      active: profileView,
      profileId: publicProfileView ? new URLSearchParams(window.location.search).get('profileId') : '',
    },
  }));
  document.dispatchEvent(new CustomEvent('app:account-view', { detail: { active: accountView } }));
  document.dispatchEvent(new CustomEvent('app:phone-settings-view', { detail: { active: phoneSettingsView } }));
  document.dispatchEvent(new CustomEvent('app:preferences-view', { detail: { active: preferencesView } }));
}

function navigateToSection(section) {
  const currentSection = readSectionFromUrl();
  const url = new URL(window.location.href);
  if (section !== currentSection || url.searchParams.has('view')) {
    url.searchParams.set('section', section);
    url.searchParams.delete('view');
    url.searchParams.delete('profileId');
    if (section !== 'chat') url.searchParams.delete('match');
    window.history.pushState({ section }, '', url);
  }
  renderSection(section);
}

window.openPublicProfile = (profileId) => {
  if (typeof profileId !== 'string' || !profileId) return;
  const section = readSectionFromUrl();
  const url = new URL(window.location.href);
  url.searchParams.set('section', section);
  url.searchParams.set('view', 'profile');
  url.searchParams.set('profileId', profileId);
  url.searchParams.delete('profileTab');
  url.searchParams.delete('profileMode');
  window.history.pushState({ section, view: 'profile' }, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

window.openOwnProfile = () => {
  const section = readSectionFromUrl();
  const url = new URL(window.location.href);
  url.searchParams.set('view', 'profile');
  url.searchParams.delete('profileId');
  url.searchParams.delete('profileTab');
  url.searchParams.delete('profileMode');
  window.history.pushState({ section, view: 'profile' }, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

document.querySelector('.primary-navigation').addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest('a[data-section]');
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigateToSection(link.dataset.section);
});

window.addEventListener('popstate', () => renderSection(readSectionFromUrl()));
mobileHeaderMedia.addEventListener('change', () => renderSection(readSectionFromUrl()));
renderSection(readSectionFromUrl());

document.querySelectorAll('[data-profile-view]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    window.openOwnProfile();
  });
});

document.querySelectorAll('.profile-quick-links a[href*="profileMode=edit"]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    const section = readSectionFromUrl();
    const url = new URL(window.location.href);
    url.searchParams.set('section', section);
    url.searchParams.set('view', 'profile');
    url.searchParams.set('profileMode', 'edit');
    url.searchParams.delete('profileId');
    url.searchParams.delete('profileTab');
    window.history.pushState({ section, view: 'profile' }, '', url);
    renderSection(section);
  });
});

document.querySelectorAll('[data-account-view]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'account');
    url.searchParams.delete('profileId');
    url.searchParams.delete('profileMode');
    url.searchParams.delete('profileTab');
    window.history.pushState({ section: readSectionFromUrl(), view: 'account' }, '', url);
    renderSection(readSectionFromUrl());
  });
});

document.querySelectorAll('[data-phone-settings-view]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'phone');
    window.history.pushState({ section: readSectionFromUrl(), view: 'phone' }, '', url);
    renderSection(readSectionFromUrl());
  });
});

document.querySelectorAll('[data-preferences-view]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'preferences');
    window.history.pushState({ section: readSectionFromUrl(), view: 'preferences' }, '', url);
    renderSection(readSectionFromUrl());
  });
});

profileBackButton.addEventListener('click', () => {
  const currentSection = readSectionFromUrl();
  if (currentSection === 'help') {
    const previousUrl = document.referrer ? new URL(document.referrer) : null;
    const previousSection = previousUrl && previousUrl.pathname === '/pages/app.html'
      ? previousUrl.searchParams.get('section')
      : '';
    const canReturnToPreviousPage = previousUrl
      && previousUrl.origin === window.location.origin
      && window.history.length > 1
      && (previousUrl.pathname === '/pages/appeal.html'
        || (previousUrl.pathname === '/pages/app.html' && previousSection !== 'help'));
    if (canReturnToPreviousPage) {
      window.history.back();
      return;
    }
    navigateToSection('meet_me');
    return;
  }

  const url = new URL(window.location.href);
  const currentView = url.searchParams.get('view');
  if (currentView === 'phone') {
    url.searchParams.set('view', 'account');
    window.history.pushState({ section: readSectionFromUrl(), view: 'account' }, '', url);
  } else if (currentView === 'preferences') {
    url.searchParams.set('view', 'profile');
    window.history.pushState({ section: readSectionFromUrl(), view: 'profile' }, '', url);
  } else {
    url.searchParams.delete('view');
    url.searchParams.delete('profileId');
    url.searchParams.delete('profileMode');
    url.searchParams.delete('profileTab');
    window.history.pushState({ section: readSectionFromUrl() }, '', url);
  }
  renderSection(readSectionFromUrl());
});

const notificationList = document.querySelector('[data-notification-list]');
const notificationStatus = document.querySelector('[data-notification-status]');
const notificationDot = document.querySelector('[data-notification-dot]');
const notificationUnreadLabel = document.querySelector('[data-notification-unread-label]');
const notificationMarkAllButton = document.querySelector('[data-notification-mark-all]');
const notificationFilterButtons = document.querySelectorAll('[data-notification-filter]');
let notifications = [];
let activeNotificationFilter = 'all';

function updateUnreadIndicators(unreadCount) {
  const count = Number.isFinite(unreadCount)
    ? unreadCount
    : notifications.filter((item) => !item.readAt).length;
  notificationDot.hidden = count <= 0;
  notificationDot.textContent = count > 0 ? (count > 99 ? '99+' : String(count)) : '';
  if (notificationUnreadLabel) {
    notificationUnreadLabel.hidden = count <= 0;
    notificationUnreadLabel.textContent = `${count} new`;
  }
  if (notificationMarkAllButton) {
    notificationMarkAllButton.hidden = count <= 0;
  }
}

function createNotificationAvatar(actor) {
  return window.CGMImages.createAvatar(actor, 'notification-actor-avatar');
}

async function openNotificationTarget(notification, card, markButton) {
  if (!notification.readAt) {
    await markNotificationRead(notification, card, markButton);
  }
  if (notification.matchId) {
    const url = new URL(window.location.href);
    url.searchParams.set('section', 'chat');
    url.searchParams.delete('view');
    url.searchParams.set('match', notification.matchId);
    window.history.pushState({ section: 'chat' }, '', url);
    renderSection('chat');
    document.dispatchEvent(new CustomEvent('app:open-match-target', {
      detail: { matchId: notification.matchId },
    }));
  } else if (notification.postId) {
    const url = new URL(window.location.href);
    url.searchParams.set('section', 'feed');
    url.searchParams.delete('view');
    url.searchParams.set('post', notification.postId);
    if (notification.commentId) {
      url.searchParams.set('comment', notification.commentId);
    } else {
      url.searchParams.delete('comment');
    }
    if (notification.parentCommentId) {
      url.searchParams.set('parentComment', notification.parentCommentId);
    } else {
      url.searchParams.delete('parentComment');
    }
    window.history.pushState({ section: 'feed' }, '', url);
    renderSection('feed');
    document.dispatchEvent(new CustomEvent('app:open-notification-target', {
      detail: {
        postId: notification.postId,
        commentId: notification.commentId || '',
        parentCommentId: notification.parentCommentId || '',
      },
    }));
  }
}

async function loadNotifications(filter = activeNotificationFilter) {
  activeNotificationFilter = filter || 'all';
  notificationFilterButtons.forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.notificationFilter === activeNotificationFilter));
  });
  notificationStatus.textContent = 'Loading notifications…';
  try {
    const params = new URLSearchParams({ filter: activeNotificationFilter });
    const response = await fetch(`/api/notifications?${params.toString()}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (response.status === 401) {
      window.location.replace('/pages/login.html');
      return;
    }
    if (!response.ok) throw new Error('Notifications are temporarily unavailable.');
    const payload = await response.json();
    if (!Array.isArray(payload.notifications)) {
      throw new Error('Notifications are temporarily unavailable.');
    }
    notifications = payload.notifications;
    notificationList.replaceChildren();
    if (!notifications.length) {
      const empty = document.createElement('p');
      empty.className = 'notification-empty';
      empty.textContent = activeNotificationFilter === 'all'
        ? 'No notifications yet.'
        : `No ${activeNotificationFilter} notifications yet.`;
      notificationList.append(empty);
    } else {
      notifications.forEach((notification) => {
        const card = document.createElement('article');
        const hasTarget = Boolean(notification.postId || notification.matchId);
        card.className = `notification-card${notification.readAt ? ' is-read' : ''}${hasTarget ? ' is-clickable' : ''}`;
        if (notification.actor) {
          card.append(createNotificationAvatar(notification.actor));
        }
        const header = document.createElement('div');
        header.className = 'notification-card-header';
        const title = document.createElement('strong');
        title.textContent = notification.title;
        header.append(title);
        if (notification.actor && notification.actor.identityVerified) {
          window.CGMVerifiedBadge?.appendBadge(header, true);
        }
        const body = document.createElement('p');
        body.textContent = notification.body;
        const time = document.createElement('time');
        time.dateTime = notification.createdAt;
        const createdAt = new Date(notification.createdAt);
        time.textContent = Number.isNaN(createdAt.getTime())
          ? ''
          : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(createdAt);
        const content = document.createElement('div');
        content.className = 'notification-card-content';
        content.append(header, body, time);
        card.append(content);
        let markRead = null;
        if (!notification.readAt) {
          markRead = document.createElement('button');
          markRead.type = 'button';
          markRead.className = 'notification-mark-read';
          markRead.textContent = 'Mark as read';
          markRead.addEventListener('click', (event) => {
            event.stopPropagation();
            markNotificationRead(notification, card, markRead);
          });
          card.append(markRead);
        }
        if (hasTarget) {
          card.tabIndex = 0;
          card.setAttribute('role', 'button');
          card.addEventListener('click', () => openNotificationTarget(notification, card, markRead));
          card.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openNotificationTarget(notification, card, markRead);
            }
          });
        }
        notificationList.append(card);
      });
    }
    updateUnreadIndicators(payload.unreadCount);
    notificationStatus.textContent = '';
  } catch (error) {
    notificationList.replaceChildren();
    notificationStatus.textContent = error.message || 'Notifications are temporarily unavailable.';
  }
}

async function markNotificationRead(notification, card, button) {
  if (button) button.disabled = true;
  notificationStatus.textContent = '';
  try {
    const response = await fetch(`/api/notifications/${encodeURIComponent(notification.id)}/read`, {
      method: 'PATCH',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      window.location.replace('/pages/login.html');
      return;
    }
    if (!response.ok) throw new Error('We could not update this notification. Please try again.');
    const payload = await response.json();
    notification.readAt = payload.notification && payload.notification.readAt
      ? payload.notification.readAt
      : new Date().toISOString();
    if (card) card.classList.add('is-read');
    if (button) button.remove();
    updateUnreadIndicators(payload.unreadCount);
  } catch (error) {
    notificationStatus.textContent = error.message || 'We could not update this notification. Please try again.';
    if (button) button.disabled = false;
  }
}

async function markAllNotificationsRead() {
  if (!notificationMarkAllButton) return;
  notificationMarkAllButton.disabled = true;
  try {
    const response = await fetch('/api/notifications/read-all', {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      window.location.replace('/pages/login.html');
      return;
    }
    if (!response.ok) throw new Error('We could not mark notifications as read.');
    notifications.forEach((item) => {
      if (!item.readAt) item.readAt = new Date().toISOString();
    });
    notificationList.querySelectorAll('.notification-card').forEach((card) => card.classList.add('is-read'));
    notificationList.querySelectorAll('.notification-mark-read').forEach((btn) => btn.remove());
    updateUnreadIndicators(0);
  } catch (error) {
    notificationStatus.textContent = error.message || 'We could not mark notifications as read.';
  } finally {
    notificationMarkAllButton.disabled = false;
  }
}

notificationFilterButtons.forEach((btn) => {
  btn.addEventListener('click', () => loadNotifications(btn.dataset.notificationFilter || 'all'));
});
if (notificationMarkAllButton) {
  notificationMarkAllButton.addEventListener('click', markAllNotificationsRead);
}

notificationToggle.addEventListener('click', () => navigateToSection('notifications'));
loadNotifications();

async function applyPlatformSettings() {
  try {
    const response = await fetch('/api/platform/settings', { cache: 'no-store' });
    if (!response.ok) return;
    const payload = await response.json();
    const settings = payload.settings || {};
    const sectionSetting = {
      meet_me: settings.discoveryEnabled,
      feed: settings.feedEnabled,
      explore: settings.discoveryEnabled,
      interest: settings.discoveryEnabled,
      chat: settings.chatEnabled,
      notifications: true,
    };
    document.querySelectorAll('[data-section]').forEach((link) => {
      const enabled = sectionSetting[link.dataset.section] !== false;
      link.hidden = !enabled;
    });
  } catch {
    // Settings are advisory; existing routing remains available if this optional request fails.
  }
}
applyPlatformSettings();

function updateNavBadge(name, rawCount) {
  const badge = document.querySelector(`[data-nav-badge="${CSS.escape(name)}"]`);
  if (!badge) return;
  const count = Math.max(0, Number(rawCount) || 0);
  badge.textContent = count > 99 ? '99+' : String(count);
  badge.hidden = count < 1;
  badge.setAttribute('aria-label', count > 0 ? `${count} unread` : '');
}

async function loadBadgeCounts() {
  try {
    const response = await fetch('/api/notifications/badges', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) return;
    const payload = await response.json();
    updateNavBadge('chat', payload.chatUnreadCount);
    updateNavBadge('interest', payload.interestUnseenCount);
  } catch {
    // Keep existing badges if optional count fetch fails.
  }
}

window.CGMNavBadges = {
  updateNavBadge,
  loadBadgeCounts,
};

loadBadgeCounts();

if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
  window.AppRealtime.on('notification:created', () => {
    if (typeof loadNotifications === 'function') loadNotifications();
  });
  window.AppRealtime.on('badges:updated', (counts) => {
    if (!counts) return;
    if (counts.chatUnreadCount !== undefined) updateNavBadge('chat', counts.chatUnreadCount);
    if (counts.interestUnseenCount !== undefined) updateNavBadge('interest', counts.interestUnseenCount);
  });
  window.AppRealtime.on('platform:settings-updated', () => {
    applyPlatformSettings();
  });
}

