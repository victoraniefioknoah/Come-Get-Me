// Adds the shared administration navigation to standalone review tools.
const moduleLinks = [
  { label: 'Overview', href: '/admin/index.html' },
  { label: 'Members', href: '/admin/index.html?section=members' },
  { label: 'Posts & comments', href: '/admin/index.html?section=content' },
  { label: 'Matches & interests', href: '/admin/index.html?section=relationships' },
  { label: 'Support inbox', href: '/admin/index.html?section=support' },
  { label: 'Identity reviews', href: '/admin/identity-reviews.html' },
  { label: 'Safety reports', href: '/admin/reports.html' },
  { label: 'Contact inbox', href: '/admin/contact-inbox.html' },
  { label: 'Notifications', href: '/admin/index.html?section=notifications' },
  { label: 'Platform settings', href: '/admin/index.html?section=settings' },
  { label: 'Activity log', href: '/admin/index.html?section=activity' },
  { label: 'View website', href: '/' },
];

const moduleSidebar = document.createElement('aside');
moduleSidebar.className = 'admin-module-sidebar';
moduleSidebar.setAttribute('aria-label', 'Administration');

const moduleBrand = document.createElement('a');
moduleBrand.className = 'brand';
moduleBrand.href = '/admin/index.html';
moduleBrand.textContent = 'Come & Get Me · Admin';
moduleSidebar.append(moduleBrand);

const moduleNav = document.createElement('nav');
moduleNav.className = 'admin-module-nav';
moduleNav.setAttribute('aria-label', 'Admin sections');
moduleLinks.forEach(({ label, href }) => {
  const link = document.createElement('a');
  link.href = href;
  link.textContent = label;
  if (new URL(href, window.location.origin).pathname === window.location.pathname
    && new URL(href, window.location.origin).search === window.location.search) {
    link.classList.add('active');
    link.setAttribute('aria-current', 'page');
  }
  moduleNav.append(link);
});
moduleSidebar.append(moduleNav);

const moduleLogout = document.createElement('button');
moduleLogout.type = 'button';
moduleLogout.className = 'admin-logout';
moduleLogout.textContent = 'Sign out';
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
