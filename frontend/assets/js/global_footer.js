// Loads the shared footer after page content so every public route uses one layout.
(async function loadGlobalFooter() {
  if (!document.body) return;
  document.body.classList.add('has-global-footer');
  if (!document.querySelector('script[data-website-copy-loader]')) {
    const copyLoader = document.createElement('script');
    copyLoader.src = '/assets/js/website_copy_apply.js';
    copyLoader.dataset.websiteCopyLoader = 'true';
    document.head.append(copyLoader);
  }
  if (document.querySelector('body > .site-footer')) return;

  try {
    const response = await fetch('/assets/components/site-footer.html', {
      credentials: 'same-origin',
    });
    if (!response.ok) throw new Error(`Footer request failed (${response.status}).`);

    const template = document.createElement('template');
    template.innerHTML = await response.text();
    const footers = template.content.querySelectorAll('footer.site-footer');
    if (footers.length !== 1) throw new Error('Footer component must contain exactly one site footer.');

    const yearLabel = footers[0].querySelector('#year');
    if (yearLabel) yearLabel.textContent = String(new Date().getFullYear());
    document.body.append(footers[0]);
  } catch (error) {
    console.error('Unable to load the shared site footer:', error);
  }
})();
