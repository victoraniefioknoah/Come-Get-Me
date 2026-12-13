// Reveals restricted sign-in after the requested rapid logo gesture without granting access.
const LOGO_GESTURE_KEY = 'cgm:logo-entry';
const LOGO_GESTURE_WINDOW_MS = 2500;
const brandLinks = document.querySelectorAll('.site-header .brand, .auth-header .brand, .dashboard-header .brand');
let memoryGesture = { count: 0, lastClickAt: 0 };

function readLogoGesture() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(LOGO_GESTURE_KEY) || '{}');
    if (Number.isInteger(saved.count) && Number.isFinite(saved.lastClickAt)) {
      memoryGesture = saved;
    }
  } catch {
    return memoryGesture;
  }
  return memoryGesture;
}

brandLinks.forEach((brand) => {
  brand.addEventListener('click', (event) => {
    const now = Date.now();
    const previous = readLogoGesture();
    const count = now - previous.lastClickAt <= LOGO_GESTURE_WINDOW_MS
      ? previous.count + 1
      : 1;
    memoryGesture = { count, lastClickAt: now };
    if (count >= 5) {
      event.preventDefault();
      try {
        sessionStorage.removeItem(LOGO_GESTURE_KEY);
      } catch {
        memoryGesture = { count: 0, lastClickAt: 0 };
      }
      window.location.assign('/admin/login.html');
      return;
    }
    try {
      sessionStorage.setItem(LOGO_GESTURE_KEY, JSON.stringify(memoryGesture));
    } catch {
      memoryGesture = { count, lastClickAt: now };
    }
    if (location.pathname === '/' || location.pathname === '/index.html') {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
});
