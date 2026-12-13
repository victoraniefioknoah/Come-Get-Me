// Manages a member's verified phone number separately from profile and email settings.
(() => {
  const section = document.querySelector('[data-phone-settings-section]');
  if (!section) return;

  const openButton = section.querySelector('[data-phone-settings-open]');
  const formWrap = section.querySelector('[data-phone-settings-form-wrap]');
  const currentStatus = section.querySelector('[data-phone-settings-status]');
  const currentNumber = section.querySelector('[data-phone-settings-number]');
  const feedback = section.querySelector('[data-phone-settings-feedback]');
  const panel = section.querySelector('[data-phone-settings-panel]');
  const countrySelect = panel.querySelector('[data-phone-country]');
  const countryControl = panel.querySelector('.cgm-select-trigger') || countrySelect;
  const localNumberInput = panel.querySelector('[data-phone-local-number]');
  let account = null;
  let verification = null;
  let loading = false;
  let loaded = false;

  function render() {
    const phoneVerified = Boolean(account && account.phoneVerified && account.phoneNumber);
    currentStatus.textContent = phoneVerified ? 'Verified' : 'No verified phone number';
    currentStatus.classList.toggle('is-verified', phoneVerified);
    currentNumber.textContent = phoneVerified ? account.phoneNumber : '';
    openButton.textContent = phoneVerified ? 'Change phone number' : 'Add phone number';
    openButton.disabled = !account;
  }

  async function getPayload(url) {
    const response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    let payload = {};
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }
    if (response.status === 401) {
      window.location.replace('/pages/login.html');
      throw new Error('Please sign in again to continue.');
    }
    if (!response.ok) throw new Error(payload.error || 'We could not load your phone settings.');
    return payload;
  }

  async function loadSettings() {
    if (loading) return;
    loading = true;
    feedback.textContent = 'Loading phone settings…';
    openButton.disabled = true;
    try {
      const [accountPayload, verificationPayload] = await Promise.all([
        getPayload('/api/profiles/me/account'),
        getPayload('/api/profiles/me/verification'),
      ]);
      if (!accountPayload.user || !verificationPayload
        || typeof verificationPayload.phoneEnabled !== 'boolean') {
        throw new Error('We could not load your phone settings.');
      }
      account = accountPayload.user;
      verification = verificationPayload;
      render();
      feedback.textContent = verification.phoneEnabled
        ? ''
        : 'Phone verification is not available right now. Please try again later.';
      document.dispatchEvent(new CustomEvent('phone-verification:status', {
        detail: verification,
      }));
      loaded = true;
    } catch (error) {
      feedback.textContent = error.message || 'We could not load your phone settings. Please try again.';
    } finally {
      loading = false;
      openButton.disabled = !account;
    }
  }

  openButton.addEventListener('click', () => {
    if (!account) return;
    feedback.textContent = '';
    formWrap.hidden = false;
    openButton.hidden = true;
    document.dispatchEvent(new CustomEvent('phone-verification:allow-change'));
    countryControl.focus();
  });

  document.addEventListener('phone-verification:change-number', () => {
    formWrap.hidden = true;
    openButton.hidden = false;
    feedback.textContent = '';
    openButton.focus();
    if (verification) {
      document.dispatchEvent(new CustomEvent('phone-verification:status', {
        detail: {
          ...verification,
          phoneVerified: Boolean(account && account.phoneVerified),
        },
      }));
    }
  });

  document.addEventListener('phone-verification:verified', () => {
    const library = window.libphonenumber || null;
    const parsed = library && library.parsePhoneNumberFromString(
      localNumberInput.value,
      countrySelect.value,
    );
    if (!parsed || !parsed.isValid()) {
      feedback.textContent = 'Your number was verified, but we could not update this screen. Refresh to see the saved number.';
      return;
    }
    account.phoneNumber = parsed.number;
    account.phoneVerified = true;
    render();
    formWrap.hidden = true;
    openButton.hidden = false;
    openButton.focus();
    feedback.textContent = '';
    document.dispatchEvent(new CustomEvent('phone-settings:updated', {
      detail: { phoneNumber: account.phoneNumber, phoneVerified: true },
    }));
    if (verification) {
      verification.phoneVerified = true;
      verification.phoneResendAfterSeconds = 0;
      document.dispatchEvent(new CustomEvent('phone-verification:status', {
        detail: verification,
      }));
    }
  });

  document.addEventListener('app:phone-settings-view', (event) => {
    if (event.detail.active && !loaded) loadSettings();
  });
  if (new URLSearchParams(window.location.search).get('view') === 'phone') {
    loadSettings();
  }
})();
