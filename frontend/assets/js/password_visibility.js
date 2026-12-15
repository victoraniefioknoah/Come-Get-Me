// Adds accessible visibility controls to password inputs that opt in with a paired button.
document.querySelectorAll('[data-password-toggle]').forEach((toggle) => {
  const input = document.getElementById(toggle.getAttribute('aria-controls'));
  if (!(input instanceof HTMLInputElement) || input.type !== 'password') return;

  const hiddenIcon = toggle.querySelector('[data-password-icon="hidden"]');
  const visibleIcon = toggle.querySelector('[data-password-icon="visible"]');
  if (!hiddenIcon || !visibleIcon) return;

  toggle.addEventListener('click', () => {
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    hiddenIcon.hidden = reveal;
    visibleIcon.hidden = !reveal;
    toggle.setAttribute(
      'aria-label',
      `${reveal ? 'Hide' : 'Show'} ${toggle.dataset.passwordLabel || 'password'}`,
    );
    toggle.setAttribute('aria-pressed', String(reveal));
  });
});
