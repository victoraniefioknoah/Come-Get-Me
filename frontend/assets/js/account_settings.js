// Loads and updates the member's account settings in the app workspace.
(() => {
  const section = document.querySelector('[data-account-section]');
  if (!section) return;

  const status = section.querySelector('[data-account-status]');
  const planLabel = section.querySelector('[data-account-plan]');
  const discoverableToggle = section.querySelector('[data-account-discoverable]');
  const benefits = section.querySelector('[data-premium-benefits]');
  const firstContactStatus = section.querySelector('[data-first-contact-status]');
  const twoFactorStatus = section.querySelector('[data-two-factor-status]');
  const phoneStatus = section.querySelector('[data-account-phone-status]');
  const contactDialog = section.querySelector('[data-contact-settings-dialog]');
  const contactForm = section.querySelector('[data-contact-settings-form]');
  const contactStatus = section.querySelector('[data-contact-settings-status]');
  const twoFactorDialog = section.querySelector('[data-two-factor-dialog]');
  const twoFactorForm = section.querySelector('[data-two-factor-form]');
  const twoFactorCode = window.CGMSixDigitCode.mount(twoFactorForm.querySelector('[data-code-input]'));
  const twoFactorStatusMessage = section.querySelector('[data-two-factor-dialog-status]');
  const twoFactorCodeLabel = section.querySelector('[data-two-factor-code-label]');
  const twoFactorSendButton = section.querySelector('[data-two-factor-send]');
  const twoFactorConfirmButton = section.querySelector('[data-two-factor-confirm]');
  const accountActionDialog = section.querySelector('[data-account-action-dialog]');
  const accountActionForm = section.querySelector('[data-account-action-form]');
  const accountActionStatus = section.querySelector('[data-account-action-status]');
  const accountActionPassword = accountActionForm.elements.password;
  const accountActionPasswordToggle = accountActionForm.querySelector('[data-password-toggle]');
  const appVersionLabel = section.querySelector('[data-app-version]');
  const appVersionValue = section.querySelector('[data-app-version-value]');
  const emailPreferenceFields = [
    'emailMatchNotifications',
    'emailMessageNotifications',
    'emailActivityUpdates',
    'emailMarketing',
  ];
  let account = null;
  let loading = false;
  let twoFactorChallengeId = '';
  let twoFactorAction = 'enable';
  let accountAction = '';
  let appVersionLoaded = false;

  async function request(url, options = {}) {
    const response = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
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
    if (!response.ok) throw new Error(payload.error || 'We could not update your account. Please try again.');
    return payload;
  }

  async function loadAccount() {
    if (loading) return;
    loading = true;
    setStatus('Loading account settings…');
    try {
      const payload = await request('/api/profiles/me/account', { cache: 'no-store' });
      if (!payload.user || !payload.settings) throw new Error('We could not load your account settings.');
      account = payload;
      renderAccount();
      setStatus('');
    } catch (error) {
      setStatus(error.message || 'We could not load your account settings. Please try again.', true);
    } finally {
      loading = false;
    }
  }

  async function loadAppVersion() {
    if (appVersionLoaded) return;
    appVersionLoaded = true;
    try {
      const response = await fetch('/api/public/app-info', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`App version request failed with status ${response.status}.`);
      const payload = await response.json();
      if (!payload || typeof payload.version !== 'string' || !payload.version.trim()) {
        throw new Error('The app version response was invalid.');
      }
      appVersionValue.textContent = payload.version.trim();
      appVersionLabel.hidden = false;
    } catch (error) {
      console.error('Unable to load the app version:', error);
      appVersionLabel.textContent = 'App version unavailable';
      appVersionLabel.hidden = false;
    }
  }

  function renderAccount() {
    const isPremium = account.user.membershipPlan === 'premium';
    planLabel.textContent = isPremium ? 'Premium' : 'Free';
    benefits.hidden = !isPremium;
    firstContactStatus.textContent = isPremium ? 'Unlimited' : 'Included with Premium';
    discoverableToggle.checked = account.settings.discoverable === false;
    twoFactorStatus.textContent = account.user.twoFactorEnabled
      ? 'On · Email'
      : 'Off · Email';
    phoneStatus.textContent = account.user.phoneVerified
      ? `Verified${account.user.phoneNumber ? ` · ${maskPhone(account.user.phoneNumber)}` : ''}`
      : 'Add and verify your phone number';
  }

  function maskPhone(value) {
    const digits = String(value).replace(/\D/g, '');
    return digits ? `•••• ${digits.slice(-4)}` : '';
  }

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  }

  async function saveProfileSettings(changes) {
    return request('/api/profiles/me', {
      method: 'PUT',
      body: JSON.stringify(changes),
    });
  }

  discoverableToggle.addEventListener('change', async () => {
    if (!account) return;
    discoverableToggle.disabled = true;
    setStatus('');
    try {
      const nextDiscoverable = !discoverableToggle.checked;
      await saveProfileSettings({ discoverable: nextDiscoverable });
      account.settings.discoverable = nextDiscoverable;
      setStatus('');
    } catch (error) {
      discoverableToggle.checked = account.settings.discoverable === false;
      setStatus(error.message || 'We could not update profile visibility. Please try again.', true);
    } finally {
      discoverableToggle.disabled = false;
    }
  });

  const enablePushBtn = section.querySelector('[data-enable-browser-push]');
  const browserPushStatusEl = section.querySelector('[data-browser-push-status]');
  const pushPrefFields = ['postReactions', 'comments', 'commentLikes', 'replies', 'mentions'];
  const feedEmailPrefFields = ['postReactionsDigest', 'comments', 'commentLikesDigest', 'replies', 'mentions'];

  function syncBrowserPushLabel() {
    if (!browserPushStatusEl) return;
    if (!window.CGMPushNotifications || !window.CGMPushNotifications.isSupported()) {
      browserPushStatusEl.textContent = 'Not supported in this browser.';
      if (enablePushBtn) enablePushBtn.disabled = true;
      return;
    }
    const perm = window.Notification.permission;
    browserPushStatusEl.textContent = perm === 'granted'
      ? 'Browser notifications are enabled.'
      : perm === 'denied'
        ? 'Blocked in browser settings.'
        : 'Off until you enable browser alerts.';
  }

  if (enablePushBtn) {
    enablePushBtn.addEventListener('click', async () => {
      if (!window.CGMPushNotifications) return;
      enablePushBtn.disabled = true;
      const result = await window.CGMPushNotifications.enableBrowserNotifications();
      if (browserPushStatusEl) browserPushStatusEl.textContent = result.message;
      enablePushBtn.disabled = false;
    });
  }

  section.querySelector('[data-contact-settings-open]').addEventListener('click', async () => {
    if (!account) return;
    emailPreferenceFields.forEach((field) => {
      contactForm.elements[field].checked = account.settings[field];
    });
    contactForm.elements.inAppNotifications.checked = account.settings.inAppNotifications;
    const prefs = account.settings.notificationPreferences || {};
    const push = prefs.push || {};
    const email = prefs.email || {};
    pushPrefFields.forEach((field) => {
      if (contactForm.elements[`push_${field}`]) contactForm.elements[`push_${field}`].checked = push[field] !== false;
    });
    feedEmailPrefFields.forEach((field) => {
      if (contactForm.elements[`email_${field}`]) contactForm.elements[`email_${field}`].checked = Boolean(email[field]);
    });
    syncBrowserPushLabel();
    contactStatus.textContent = '';
    contactDialog.showModal();
    try {
      const payload = await request('/api/notifications/preferences', { cache: 'no-store' });
      if (payload && payload.preferences) {
        account.settings.notificationPreferences = payload.preferences;
        pushPrefFields.forEach((field) => {
          if (contactForm.elements[`push_${field}`]) contactForm.elements[`push_${field}`].checked = Boolean(payload.preferences.push?.[field]);
        });
        feedEmailPrefFields.forEach((field) => {
          if (contactForm.elements[`email_${field}`]) contactForm.elements[`email_${field}`].checked = Boolean(payload.preferences.email?.[field]);
        });
      }
    } catch {
      // Keep cached preferences if refresh fails.
    }
  });

  section.querySelector('[data-contact-settings-cancel]').addEventListener('click', () => contactDialog.close());
  contactForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = contactForm.querySelector('[type="submit"]');
    submit.disabled = true;
    contactStatus.textContent = '';
    try {
      const changes = {
        emailMatchNotifications: contactForm.elements.emailMatchNotifications.checked,
        emailMessageNotifications: contactForm.elements.emailMessageNotifications.checked,
        emailActivityUpdates: contactForm.elements.emailActivityUpdates.checked,
        emailMarketing: contactForm.elements.emailMarketing.checked,
        inAppNotifications: contactForm.elements.inAppNotifications.checked,
      };
      changes.emailNotifications = changes.emailMatchNotifications
        || changes.emailMessageNotifications
        || changes.emailActivityUpdates;
      const push = {};
      const email = {};
      pushPrefFields.forEach((field) => {
        if (contactForm.elements[`push_${field}`]) push[field] = Boolean(contactForm.elements[`push_${field}`].checked);
      });
      feedEmailPrefFields.forEach((field) => {
        if (contactForm.elements[`email_${field}`]) email[field] = Boolean(contactForm.elements[`email_${field}`].checked);
      });
      await Promise.all([
        saveProfileSettings(changes),
        request('/api/notifications/preferences', {
          method: 'PUT',
          body: JSON.stringify({ push, email }),
        }),
      ]);
      Object.assign(account.settings, changes, { notificationPreferences: { push, email } });
      contactDialog.close();
    } catch (error) {
      contactStatus.textContent = error.message || 'We could not save your contact settings. Please try again.';
    } finally {
      submit.disabled = false;
    }
  });

  section.querySelector('[data-account-two-factor]').addEventListener('click', () => {
    if (!account) return;
    twoFactorAction = account.user.twoFactorEnabled ? 'disable' : 'enable';
    twoFactorChallengeId = '';
    twoFactorStatusMessage.textContent = '';
    twoFactorCode.clear();
    twoFactorCodeLabel.hidden = true;
    twoFactorConfirmButton.hidden = true;
    twoFactorSendButton.hidden = false;
    section.querySelector('[data-two-factor-dialog-copy]').textContent =
      `We’ll email a one-time code to ${account.user.email} to ${twoFactorAction === 'enable' ? 'turn on' : 'turn off'} two-factor authentication.`;
    twoFactorDialog.showModal();
  });

  twoFactorSendButton.addEventListener('click', async () => {
    twoFactorSendButton.disabled = true;
    twoFactorStatusMessage.textContent = '';
    try {
      const payload = await request('/api/profiles/me/account/two-factor/start', {
        method: 'POST',
        body: JSON.stringify({ action: twoFactorAction }),
      });
      twoFactorChallengeId = payload.challengeId;
      twoFactorCodeLabel.hidden = false;
      twoFactorConfirmButton.hidden = false;
      twoFactorStatusMessage.textContent = 'A code was sent to your email.';
      twoFactorCode.focus();
    } catch (error) {
      twoFactorStatusMessage.textContent = error.message || 'We could not send a code. Please try again.';
    } finally {
      twoFactorSendButton.disabled = false;
    }
  });

  section.querySelector('[data-two-factor-cancel]').addEventListener('click', () => twoFactorDialog.close());
  twoFactorForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!twoFactorChallengeId) return;
    if (!twoFactorCode.isComplete()) {
      twoFactorStatusMessage.textContent = 'Enter all six digits from your email.';
      twoFactorCode.focus();
      return;
    }
    twoFactorConfirmButton.disabled = true;
    twoFactorStatusMessage.textContent = '';
    try {
      await request('/api/profiles/me/account/two-factor/verify', {
        method: 'POST',
        body: JSON.stringify({
          challengeId: twoFactorChallengeId,
          action: twoFactorAction,
          code: twoFactorCode.value,
        }),
      });
      account.user.twoFactorEnabled = twoFactorAction === 'enable';
      renderAccount();
      twoFactorDialog.close();
      setStatus(`Two-factor authentication is ${twoFactorAction === 'enable' ? 'on' : 'off'}.`);
    } catch (error) {
      twoFactorStatusMessage.textContent = error.message || 'That code could not be verified. Please try again.';
    } finally {
      twoFactorConfirmButton.disabled = false;
    }
  });

  section.querySelector('[data-account-logout]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    setStatus('');
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
      if (!response.ok) throw new Error('We could not sign you out. Please try again.');
      window.CGMPageState?.clearTransientState();
      window.location.assign('/');
    } catch (error) {
      setStatus(error.message || 'We could not sign you out. Please try again.', true);
      button.disabled = false;
    }
  });

  section.querySelector('[data-account-delete-open]').addEventListener('click', () => openAccountAction('delete'));
  section.querySelector('[data-account-deactivate]').addEventListener('click', () => openAccountAction('deactivate'));
  section.querySelector('[data-account-action-cancel]').addEventListener('click', () => accountActionDialog.close());
  accountActionDialog.addEventListener('close', () => {
    accountActionPassword.type = 'password';
    accountActionPasswordToggle.querySelector('[data-password-icon="hidden"]').hidden = false;
    accountActionPasswordToggle.querySelector('[data-password-icon="visible"]').hidden = true;
    accountActionPasswordToggle.setAttribute('aria-label', 'Show account password');
    accountActionPasswordToggle.setAttribute('aria-pressed', 'false');
  });

  function openAccountAction(action) {
    accountAction = action;
    const deleting = action === 'delete';
    section.querySelector('[data-account-action-title]').textContent = deleting
      ? 'Delete your account?'
      : 'Deactivate your account?';
    section.querySelector('[data-account-action-copy]').textContent = deleting
      ? 'This permanently deletes your account and associated profile data. This can’t be undone.'
      : 'Your profile will be hidden until you sign in again. Your account data will be kept.';
    section.querySelector('[data-account-password-label]').hidden = false;
    accountActionPassword.required = true;
    accountActionPassword.value = '';
    accountActionStatus.textContent = '';
    section.querySelector('[data-account-action-confirm]').textContent = deleting ? 'Delete account' : 'Deactivate';
    accountActionDialog.showModal();
  }

  accountActionForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = section.querySelector('[data-account-action-confirm]');
    button.disabled = true;
    accountActionStatus.textContent = '';
    try {
      if (accountAction === 'delete') {
        await request('/api/profiles/me/account', {
          method: 'DELETE',
          body: JSON.stringify({ password: accountActionForm.elements.password.value }),
        });
      } else {
        await request('/api/profiles/me/account/deactivate', {
          method: 'POST',
          body: JSON.stringify({ password: accountActionForm.elements.password.value }),
        });
      }
      accountActionStatus.textContent = 'Your account has been updated.';
      window.CGMPageState?.clearTransientState();
      window.location.assign('/');
    } catch (error) {
      accountActionStatus.textContent = error.message || 'We could not update your account. Please try again.';
      button.disabled = false;
    }
  });

  let loaded = false;
  document.addEventListener('app:account-view', (event) => {
    if (!event.detail.active) return;
    loadAppVersion();
    if (loaded) return;
    loaded = true;
    loadAccount();
  });
  document.addEventListener('phone-settings:updated', (event) => {
    if (!account || !event.detail) return;
    account.user.phoneNumber = event.detail.phoneNumber;
    account.user.phoneVerified = event.detail.phoneVerified;
    renderAccount();
  });
  if (new URLSearchParams(window.location.search).get('view') === 'account') {
    loaded = true;
    loadAccount();
    loadAppVersion();
  }

  if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
    let accountRefreshTimer = null;
    const refreshAccountLive = () => {
      if (!loaded) return;
      clearTimeout(accountRefreshTimer);
      accountRefreshTimer = setTimeout(() => {
        loadAccount();
      }, 300);
    };
    window.AppRealtime.on('profile:updated', refreshAccountLive);
    window.AppRealtime.on('account:updated', refreshAccountLive);
  }
})();
