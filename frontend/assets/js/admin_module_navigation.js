// Adds the shared administration navigation to standalone review tools.
const moduleGroups = [
  {
    label: 'Workspace',
    links: [
      { label: 'Overview', href: '/admin/index.html', icon: 'dashboard' },
      { label: 'Members', href: '/admin/index.html?section=members', icon: 'members' },
      { label: 'Posts & comments', href: '/admin/index.html?section=content', icon: 'content' },
      { label: 'Matches & interests', href: '/admin/index.html?section=relationships', icon: 'heart' },
      { label: 'Support inbox', href: '/admin/index.html?section=support', icon: 'inbox' },
      { label: 'Contact inbox', href: '/admin/contact-inbox.html', icon: 'inbox' },
    ],
  },
  {
    label: 'Trust & safety',
    links: [
      { label: 'Identity reviews', href: '/admin/identity-reviews.html', icon: 'shield' },
      { label: 'Safety reports', href: '/admin/reports.html', icon: 'alert' },
      { label: 'Contact detections', href: '/admin/contact-detections.html', icon: 'list' },
    ],
  },
  {
    label: 'Platform',
    links: [
      { label: 'Notifications', href: '/admin/index.html?section=notifications', icon: 'bell' },
      { label: 'Platform settings', href: '/admin/index.html?section=settings', icon: 'settings' },
      { label: 'Website content', href: '/admin/index.html?section=websiteCopy', icon: 'content' },
      { label: 'Activity log', href: '/admin/index.html?section=activity', icon: 'activity' },
      { label: 'View website', href: '/', icon: 'external' },
    ],
  },
];
const moduleIcons = {
  dashboard: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="5" rx="2"/><rect x="13" y="10" width="8" height="11" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/>',
  members: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5.5a3.5 3.5 0 0 1 0 6.8M18 15a5 5 0 0 1 3.5 5"/>',
  content: '<path d="M5 3.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5Z"/><path d="M7.5 8h9m-9 4h9m-9 4h5"/>',
  heart: '<path d="M12 20s-8.5-4.8-8.5-11A4.5 4.5 0 0 1 12 6.4 4.5 4.5 0 0 1 20.5 9c0 6.2-8.5 11-8.5 11Z"/>',
  inbox: '<path d="M4 5.5h16v12H9l-5 3v-15Z"/><path d="M8 9h8m-8 4h5"/>',
  shield: '<path d="M12 3 20 6v5c0 5-3.4 8.3-8 10-4.6-1.7-8-5-8-10V6l8-3Z"/><path d="m8.5 12 2.2 2.2 4.8-5"/>',
  alert: '<path d="M12 3 22 20.5H2L12 3Z"/><path d="M12 9v5m0 3h.01"/>',
  list: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8m-8 4h8m-8 4h4"/>',
  bell: '<path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.3 1-1.5 2.6-1.6-.6a8 8 0 0 1-1.5.9l-.3 1.7h-3l-.3-1.7a8 8 0 0 1-1.5-.9l-1.6.6-1.5-2.6 1.3-1a7 7 0 0 1 0-1.8l-1.3-1 1.5-2.6 1.6.6a8 8 0 0 1 1.5-.9l.3-1.7h3l.3 1.7a8 8 0 0 1 1.5.9l1.6-.6 1.5 2.6-1.3 1a7 7 0 0 1-.1 1.7Z"/>',
  activity: '<path d="M4 19.5h16M6 16V9m6 7V4m6 12v-5"/>',
  external: '<path d="M14 4h6v6m0-6-9 9"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>',
};

const moduleSidebar = document.createElement('aside');
moduleSidebar.className = 'admin-module-sidebar';
moduleSidebar.setAttribute('aria-label', 'Administration');
const mobileModuleMenuQuery = window.matchMedia('(max-width: 1024px)');
const moduleSidebarPreferenceKey = 'come-get-me-admin-sidebar-collapsed';

const moduleBrand = document.createElement('a');
moduleBrand.className = 'brand';
moduleBrand.href = '/admin/index.html';
moduleBrand.setAttribute('aria-label', 'Come & Get Me administration');
const moduleBrandMark = document.createElement('span');
moduleBrandMark.className = 'brand-mark';
moduleBrandMark.append(document.createTextNode('c'));
const moduleBrandAmpersand = document.createElement('span');
moduleBrandAmpersand.textContent = '&';
moduleBrandMark.append(moduleBrandAmpersand, document.createTextNode('g'));
const moduleBrandName = document.createElement('span');
moduleBrandName.textContent = 'Come & Get Me · Admin';
moduleBrand.append(moduleBrandMark, moduleBrandName);
moduleSidebar.append(moduleBrand);

const moduleSidebarCollapse = document.createElement('button');
moduleSidebarCollapse.type = 'button';
moduleSidebarCollapse.className = 'admin-module-sidebar-collapse';
moduleSidebarCollapse.setAttribute('aria-expanded', 'true');
moduleSidebarCollapse.setAttribute('aria-label', 'Collapse administration sidebar');
moduleSidebarCollapse.title = 'Collapse sidebar';
moduleSidebarCollapse.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6"></path></svg>';
moduleSidebar.append(moduleSidebarCollapse);

const moduleNav = document.createElement('nav');
moduleNav.className = 'admin-module-nav';
moduleNav.setAttribute('aria-label', 'Admin sections');
moduleGroups.forEach(({ label, links }) => {
  const group = document.createElement('div');
  group.className = 'admin-module-nav-group';
  const heading = document.createElement('span');
  heading.className = 'admin-module-nav-heading';
  heading.textContent = label;
  group.append(heading);
  links.forEach(({ label: linkLabel, href, icon }) => {
    const link = document.createElement('a');
    link.href = href;
    link.title = linkLabel;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = moduleIcons[icon];
    const text = document.createElement('span');
    text.textContent = linkLabel;
    link.append(svg, text);
    if (new URL(href, window.location.origin).pathname === window.location.pathname
      && new URL(href, window.location.origin).search === window.location.search) {
      link.classList.add('active');
      link.setAttribute('aria-current', 'page');
    }
    group.append(link);
  });
  moduleNav.append(group);
});
moduleSidebar.append(moduleNav);

const moduleLogout = document.createElement('button');
moduleLogout.type = 'button';
moduleLogout.className = 'admin-logout';
moduleLogout.title = 'Sign out';
const moduleLogoutText = document.createElement('span');
moduleLogoutText.textContent = 'Sign out';
moduleLogout.append(moduleLogoutText);
moduleSidebar.append(moduleLogout);

const moduleStatus = document.createElement('p');
moduleStatus.dataset.adminModuleStatus = '';
moduleStatus.setAttribute('role', 'status');
moduleStatus.setAttribute('aria-live', 'polite');
moduleSidebar.append(moduleStatus);

document.body.classList.add('admin-module-shell');
const isEmbeddedModule = window.self !== window.top;
if (isEmbeddedModule) document.body.classList.add('admin-module-embedded');
else document.body.prepend(moduleSidebar);

function setModuleSidebarCollapsed(collapsed, persist = true) {
  if (isEmbeddedModule) return;
  const isCollapsed = Boolean(collapsed);
  document.body.dataset.sidebarCollapsed = String(isCollapsed);
  moduleSidebarCollapse.setAttribute('aria-expanded', String(!isCollapsed));
  moduleSidebarCollapse.setAttribute(
    'aria-label',
    isCollapsed ? 'Expand administration sidebar' : 'Collapse administration sidebar',
  );
  moduleSidebarCollapse.title = isCollapsed ? 'Expand sidebar' : 'Collapse sidebar';
  if (persist) {
    try {
      window.localStorage.setItem(moduleSidebarPreferenceKey, String(isCollapsed));
    } catch {
      // Storage can be unavailable in private contexts.
    }
  }
}

if (!isEmbeddedModule) {
  try {
    setModuleSidebarCollapsed(window.localStorage.getItem(moduleSidebarPreferenceKey) === 'true', false);
  } catch {
    setModuleSidebarCollapsed(false, false);
  }
  moduleSidebarCollapse.addEventListener('click', () => {
    setModuleSidebarCollapsed(document.body.dataset.sidebarCollapsed !== 'true');
  });
} else {
  moduleSidebarCollapse.hidden = true;
}

if (!isEmbeddedModule && mobileModuleMenuQuery.matches) {
  const activeLink = moduleNav.querySelector('[aria-current="page"]');
  if (activeLink) activeLink.scrollIntoView({ block: 'nearest', inline: 'center' });
}

moduleLogout.addEventListener('click', async () => {
  moduleLogout.disabled = true;
  moduleStatus.textContent = '';
  try {
    const response = await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (!response.ok) throw new Error('Sign out failed. Please try again.');
    window.CGMPageState?.clearTransientState();
    window.location.assign('/admin/login.html');
  } catch (error) {
    moduleStatus.textContent = error.message || 'Sign out failed. Please try again.';
    moduleLogout.disabled = false;
  }
});
