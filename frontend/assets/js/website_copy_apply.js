// Loads saved website text overrides and applies them to the current page.
(async function applyWebsiteCopy() {
  const response = await fetch('/api/website-copy', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Website copy is unavailable.');
  const payload = await response.json();

  if (!window.CGMWebsiteCopyCore) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/assets/js/website_copy_core.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Website copy could not be applied.'));
      document.head.append(script);
    });
  }
  window.CGMWebsiteCopyCore.applyOverrides(
    document.documentElement,
    Array.isArray(payload.overrides) ? payload.overrides : [],
  );
}()).catch((error) => {
  console.error('Unable to apply saved website text:', error);
});
