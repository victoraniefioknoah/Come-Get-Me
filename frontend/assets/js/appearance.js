// Follows the device's light or dark appearance preference.
(() => {
  const root = document.documentElement;
  const darkPreference = window.matchMedia('(prefers-color-scheme: dark)');

  function applyPreference() {
    const theme = darkPreference.matches ? 'dark' : 'light';
    root.dataset.appearance = 'system';
    root.dataset.theme = theme;
    let themeColor = document.querySelector('meta[name="theme-color"]');
    if (!themeColor) {
      themeColor = document.createElement('meta');
      themeColor.name = 'theme-color';
      document.head.append(themeColor);
    }
    themeColor.content = theme === 'dark' ? '#0B0F1A' : '#F3F5FA';
  }

  applyPreference();

  if (typeof darkPreference.addEventListener === 'function') {
    darkPreference.addEventListener('change', applyPreference);
  } else if (typeof darkPreference.addListener === 'function') {
    darkPreference.addListener(applyPreference);
  }
})();
