// Uses the role-restricted session endpoint before opening the private review page.
const adminAuthForm = document.querySelector('[data-admin-auth-form]');

if (adminAuthForm) {
  const twoFactorDialog = document.querySelector('[data-two-factor-admin-dialog]');
  const twoFactorForm = document.querySelector('[data-two-factor-admin-form]');
  const twoFactorCode = window.CGMSixDigitCode.mount(twoFactorForm.querySelector('[data-code-input]'));
  const twoFactorMessage = document.querySelector('[data-two-factor-admin-message]');
  let challengeId = '';

  adminAuthForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = adminAuthForm.querySelector('.form-message');
    const button = adminAuthForm.querySelector('button[type="submit"]');
    if (!adminAuthForm.reportValidity()) return;

    message.textContent = '';
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch('/api/auth/admin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(Object.fromEntries(new FormData(adminAuthForm).entries())),
      });
      let result = {};
      try {
        result = await response.json();
      } catch {
        result = {};
      }
      if (!response.ok) throw new Error(result.error || 'We could not sign you in. Please try again.');
      if (result.twoFactorRequired) {
        challengeId = result.challengeId;
        twoFactorCode.clear();
        twoFactorMessage.textContent = '';
        twoFactorDialog.showModal();
        twoFactorCode.focus();
        return;
      }
      window.location.assign('/admin/index.html');
    } catch (error) {
      message.textContent = error.message || 'We could not sign you in. Please try again.';
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });

  twoFactorForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!challengeId) return;
    if (!twoFactorCode.isComplete()) {
      twoFactorMessage.textContent = 'Enter all six digits from your email.';
      twoFactorCode.focus();
      return;
    }
    const button = twoFactorForm.querySelector('[data-two-factor-admin-submit]');
    button.disabled = true;
    twoFactorMessage.textContent = '';
    try {
      const response = await fetch('/api/auth/two-factor/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          challengeId,
          purpose: 'admin_login',
          code: twoFactorCode.value,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'We could not verify that code.');
      challengeId = '';
      window.location.assign('/admin/index.html');
    } catch (error) {
      twoFactorMessage.textContent = error.message || 'We could not sign you in. Please try again.';
    } finally {
      button.disabled = false;
    }
  });

  twoFactorForm.querySelector('[data-two-factor-admin-cancel]').addEventListener('click', () => {
    challengeId = '';
    twoFactorDialog.close();
  });
}
