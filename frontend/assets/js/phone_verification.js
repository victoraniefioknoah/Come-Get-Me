// Uses the saved or selected country for the existing SMS verification endpoints.
(() => {
  const panel = document.querySelector('[data-phone-verification]');
  const locationData = window.CGM_LOCATION_DATA;
  const countries = window.CGM_LOCATION_COUNTRIES || [];
  const smsNumberTypes = new Set(['MOBILE', 'FIXED_LINE_OR_MOBILE']);
  if (!panel || !locationData) return;

  const countrySelect = panel.querySelector('[data-phone-country]');
  const callingCodeInput = panel.querySelector('[data-phone-calling-code]');
  const localNumberInput = panel.querySelector('[data-phone-local-number]');
  const codeFields = panel.querySelector('[data-phone-code-fields]');
  const phoneCode = window.CGMSixDigitCode.mount(codeFields, { onChange: updateButtons });
  const sendButton = panel.querySelector('[data-phone-send]');
  const confirmButton = panel.querySelector('[data-phone-confirm]');
  const retryCountryButton = panel.querySelector('[data-phone-country-retry]');
  const statuses = [...panel.querySelectorAll('[data-phone-status]')];
  const changeNumberButton = panel.querySelector('[data-phone-change-number]');
  let phoneVerificationEnabled = false;
  let phoneVerified = false;
  let phoneCodeLength = 0;
  let phoneResendAfterSeconds = 0;
  let resendCooldownTimer = null;
  const sendButtonLabel = sendButton.textContent.trim();
  let manuallySelectedCountry = false;
  let phoneDetailsEdited = false;
  let callingCodeRequest = 0;
  let callingCodeController = null;
  let countryMetadata = new Map();
  let countryMetadataLoaded = false;
  let pendingNumber = '';
  let pendingCountryCode = '';

  function phoneLibrary() {
    return window.libphonenumber || null;
  }

  function validatePhoneNumber() {
    const library = phoneLibrary();
    if (!library || !countrySelect.value) return { status: 'unavailable', parsed: null };
    const raw = localNumberInput.value.trim();
    if (!raw) return { status: 'empty', parsed: null };
    const parsed = library.parsePhoneNumberFromString(raw, countrySelect.value);
    if (!parsed) return { status: 'invalid', parsed: null };
    if (parsed.country !== countrySelect.value) return { status: 'country-mismatch', parsed };

    const lengthResult = typeof library.validatePhoneNumberLength === 'function'
      ? library.validatePhoneNumberLength(raw, countrySelect.value)
      : null;
    if (lengthResult === 'TOO_SHORT') return { status: 'incomplete', parsed };
    if (lengthResult || !parsed.isPossible() || !parsed.isValid()) {
      return { status: 'invalid', parsed };
    }

    const type = typeof parsed.getType === 'function' ? parsed.getType() : undefined;
    if (type && !smsNumberTypes.has(type)) return { status: 'unsupported', parsed, type };
    return { status: 'valid', parsed, type };
  }

  function updatePhoneStatus() {
    if (phoneVerified) {
      setStatus('Your phone number is verified.');
      return;
    }
    if (!phoneVerificationEnabled) {
      setStatus('Phone verification is not available right now. Please try again later.');
      return;
    }
    if (!countrySelect.value) {
      setStatus('Choose your country to continue.');
      return;
    }
    if (!callingCodeInput.value) return;

    const validation = validatePhoneNumber();
    const hasInput = Boolean(localNumberInput.value.trim());
    if (hasInput && validation.status !== 'valid') {
      localNumberInput.setAttribute('aria-invalid', 'true');
    } else {
      localNumberInput.removeAttribute('aria-invalid');
    }
    if (validation.status === 'valid' && phoneResendAfterSeconds > 0) {
      setStatus(`You can request another code in ${phoneResendAfterSeconds} seconds.`);
      return;
    }
    const messages = {
      unavailable: 'Phone verification is not available right now. Please try again later.',
      empty: 'Enter your mobile number to receive a code.',
      incomplete: 'Please check your phone number.',
      invalid: 'This number is not valid for the selected country.',
      'country-mismatch': 'This number does not match the selected country.',
      unsupported: 'Use a mobile number that can receive text messages.',
      valid: '',
    };
    setStatus(messages[validation.status]);
  }

  function setStatus(message) {
    statuses.forEach((status) => { status.textContent = message; });
  }

  function clearVerificationCode() {
    phoneCode.clear();
  }

  function updateButtons() {
    const validation = validatePhoneNumber();
    const codeLength = phoneCodeLength || 6;
    sendButton.textContent = phoneResendAfterSeconds > 0
      ? `Resend code in ${phoneResendAfterSeconds}s`
      : sendButtonLabel;
    sendButton.disabled = phoneVerified || !phoneVerificationEnabled
      || phoneResendAfterSeconds > 0 || !callingCodeInput.value || validation.status !== 'valid';
    confirmButton.disabled = phoneVerified || !phoneVerificationEnabled
      || !phoneCode.isComplete(codeLength);
    if (phoneVerified) {
      countrySelect.disabled = true;
      callingCodeInput.disabled = true;
      localNumberInput.disabled = true;
      sendButton.hidden = true;
      codeFields.hidden = true;
    } else if (panel.hasAttribute('data-phone-settings-panel')) {
      countrySelect.disabled = false;
      callingCodeInput.disabled = false;
      localNumberInput.disabled = false;
      sendButton.hidden = false;
    }
  }

  function setResendCooldown(seconds) {
    const parsedSeconds = Number(seconds);
    phoneResendAfterSeconds = Number.isFinite(parsedSeconds)
      ? Math.max(0, Math.ceil(parsedSeconds))
      : 0;
    if (resendCooldownTimer) window.clearInterval(resendCooldownTimer);
    resendCooldownTimer = null;
    if (phoneResendAfterSeconds > 0) {
      resendCooldownTimer = window.setInterval(() => {
        phoneResendAfterSeconds = Math.max(0, phoneResendAfterSeconds - 1);
        updateButtons();
        updatePhoneStatus();
        if (phoneResendAfterSeconds === 0) {
          window.clearInterval(resendCooldownTimer);
          resendCooldownTimer = null;
        }
      }, 1000);
    }
    updateButtons();
    updatePhoneStatus();
  }

  function countryFor(value) {
    const normalized = locationData.normalize(value);
    return countries.find((country) => (
      country.code === String(value || '').trim().toUpperCase()
      || locationData.normalize(country.name) === normalized
    ));
  }

  function updateCountryLabels() {
    Array.from(countrySelect.options).forEach((option) => {
      if (!option.value) return;
      const country = countries.find((entry) => entry.code === option.value);
      if (!country) return;
      const metadata = countryMetadata.get(option.value);
      const callingCode = metadata && locationData.normalizeCallingCode(metadata.callingCode);
      option.textContent = `${country.name}${callingCode ? ` (${callingCode})` : ''}`;
    });
    countrySelect.dispatchEvent(new CustomEvent('cgm:options-updated'));
  }

  async function loadCountryMetadata() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch('/api/locations/countries', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.items)) {
        throw new Error(result.error || 'We could not show the calling codes. Please try again.');
      }
      countryMetadata = new Map(result.items.map((country) => [country.code, country]));
      countryMetadataLoaded = true;
      updateCountryLabels();
    } catch (error) {
      setStatus(error.name === 'AbortError'
        ? 'We could not show the calling codes right now. You can still select a country or try again.'
        : error.message || 'We could not show the calling codes. Please try again.');
    } finally {
      clearTimeout(timeout);
    }
  }

  function formatLocalNumber() {
    const library = phoneLibrary();
    const countryCode = countrySelect.value;
    if (!library || !countryCode) return;
    const input = localNumberInput.value;
    const caret = localNumberInput.selectionStart;
    const digitsBeforeCaret = input.slice(0, caret == null ? input.length : caret).replace(/\D/g, '').length;
    const formatted = new library.AsYouType(countryCode).input(input);
    localNumberInput.value = formatted;
    let position = 0;
    let digitsSeen = 0;
    while (position < formatted.length && digitsSeen < digitsBeforeCaret) {
      if (/\d/.test(formatted[position])) digitsSeen += 1;
      position += 1;
    }
    localNumberInput.setSelectionRange(position, position);
  }

  async function loadCallingCode(countryCode) {
    const requestId = ++callingCodeRequest;
    if (callingCodeController) callingCodeController.abort();
    callingCodeController = null;
    callingCodeInput.value = '';
    retryCountryButton.hidden = true;
    pendingNumber = '';
    pendingCountryCode = '';
    clearVerificationCode();
    codeFields.hidden = true;
    updateButtons();

    if (!countryCode) {
      updatePhoneStatus();
      return;
    }

    const controller = new AbortController();
    callingCodeController = controller;
    const timeout = setTimeout(() => controller.abort(), 6000);
    setStatus('Preparing your country…');
    try {
      const response = await fetch(
        `/api/locations/regions?country=${encodeURIComponent(countryCode)}`,
        { credentials: 'same-origin', signal: controller.signal },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'We could not find a calling code for that country.');
      if (requestId !== callingCodeRequest || countrySelect.value !== countryCode) return;
      const callingCode = locationData.normalizeCallingCode(result.callingCode);
      if (!callingCode) throw new Error('We could not find a calling code for that country.');
      locationData.updateCallingCode(callingCodeInput, callingCode);
      retryCountryButton.hidden = true;
    } catch (error) {
      if (requestId !== callingCodeRequest) return;
      callingCodeInput.value = '';
      retryCountryButton.hidden = false;
      setStatus(error.name === 'AbortError'
        ? 'We could not prepare this country. Please try again.'
        : 'We could not prepare this country. Please try again.');
    } finally {
      clearTimeout(timeout);
      if (callingCodeController === controller) callingCodeController = null;
      updateButtons();
      updatePhoneStatus();
    }
  }

  function syncFromProfileCountry(value) {
    if (manuallySelectedCountry || phoneDetailsEdited) return;
    const country = countryFor(value);
    countrySelect.value = country ? country.code : '';
    if (country) {
      loadCallingCode(country.code);
    } else {
      countrySelect.value = '';
      updateButtons();
      updatePhoneStatus();
    }
  }

  function invalidatePendingCode() {
    if (!pendingNumber) return;
    pendingNumber = '';
    pendingCountryCode = '';
    clearVerificationCode();
    codeFields.hidden = true;
    setStatus('Country or phone number changed. Send a new verification code.');
  }

  async function postVerification(path, payload) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let response;
    try {
      response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (error) {
      throw new Error(error.name === 'AbortError'
        ? 'That took too long. Please try again.'
        : "We couldn't send your code. Please try again.");
    } finally {
      clearTimeout(timeout);
    }
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error('We could not complete verification right now. Please try again.');
    }
    if (!result || typeof result !== 'object') {
      throw new Error('We could not complete verification right now. Please try again.');
    }
    if (!response.ok) {
      if (response.status === 429) {
        const error = new Error(result.error || 'Too many attempts. Please wait before trying again.');
        if (path.endsWith('/start')) {
          error.retryAfterSeconds = Number(result.retryAfterSeconds)
            || Number(response.headers.get('Retry-After'))
            || 30;
        }
        throw error;
      }
      if (response.status === 503) {
        throw new Error('Phone verification is not available right now. Please try again later.');
      }
      throw new Error(result.error || 'We could not complete verification. Please try again.');
    }
    return result;
  }

  countries.forEach(({ code, name }) => {
    const option = document.createElement('option');
    option.value = code;
    option.dataset.countryCode = code;
    option.textContent = name;
    countrySelect.append(option);
  });

  document.addEventListener('cgm:select-ready', (event) => {
    if (event.target === countrySelect && countryMetadataLoaded) updateCountryLabels();
  });
  countrySelect.addEventListener('change', () => {
    manuallySelectedCountry = true;
    phoneDetailsEdited = true;
    formatLocalNumber();
    loadCallingCode(countrySelect.value);
  });
  localNumberInput.addEventListener('input', () => {
    phoneDetailsEdited = true;
    invalidatePendingCode();
    formatLocalNumber();
    updateButtons();
    updatePhoneStatus();
  });
  retryCountryButton.addEventListener('click', () => loadCallingCode(countrySelect.value));

  sendButton.addEventListener('click', async () => {
    const validation = validatePhoneNumber();
    const parsed = validation.status === 'valid' ? validation.parsed : null;
    if (!parsed) {
      updatePhoneStatus();
      localNumberInput.focus();
      return;
    }
    localNumberInput.removeAttribute('aria-invalid');
    const phoneNumber = parsed.number;
    sendButton.disabled = true;
    setStatus('Sending your verification code…');
    try {
      const result = await postVerification('/api/profiles/me/phone-verification/start', {
        countryCode: countrySelect.value,
        phoneNumber,
      });
      if (!result || result.sent !== true) {
        throw new Error('We could not send a code. Please try again later.');
      }
      pendingNumber = phoneNumber;
      pendingCountryCode = countrySelect.value;
      clearVerificationCode();
      codeFields.hidden = false;
      setResendCooldown(30);
      setStatus(`A verification code is on its way to ${phoneNumber}.`);
      document.dispatchEvent(new CustomEvent('phone-verification:code-sent'));
    } catch (error) {
      if (error.retryAfterSeconds) setResendCooldown(error.retryAfterSeconds);
      setStatus(error.message || 'We could not send a code. Please try again later.');
    } finally {
      updateButtons();
    }
  });

  confirmButton.addEventListener('click', async () => {
    if (!pendingNumber || !pendingCountryCode) {
      setStatus('Send a new verification code before continuing.');
      return;
    }
    const currentValidation = validatePhoneNumber();
    const currentNumber = currentValidation.status === 'valid' ? currentValidation.parsed : null;
    if (!currentNumber || currentNumber.number !== pendingNumber
      || countrySelect.value !== pendingCountryCode) {
      invalidatePendingCode();
      return;
    }
    confirmButton.disabled = true;
    setStatus('Checking your verification code…');
    try {
      const result = await postVerification('/api/profiles/me/phone-verification/check', {
        countryCode: pendingCountryCode,
        phoneNumber: pendingNumber,
        code: phoneCode.value.trim(),
      });
      if (!result || result.verified !== true) {
        throw new Error('That code could not be verified. Please try again.');
      }
      phoneVerified = true;
      pendingNumber = '';
      pendingCountryCode = '';
      clearVerificationCode();
      setStatus('Your phone number is verified.');
      updateButtons();
      document.dispatchEvent(new CustomEvent('phone-verification:verified'));
    } catch (error) {
      setStatus(error.message || 'That code could not be verified. Please try again.');
      confirmButton.disabled = false;
    }
  });

  document.addEventListener('profile:loaded', (event) => {
    syncFromProfileCountry(event.detail && event.detail.country);
  });
  changeNumberButton.addEventListener('click', () => {
    pendingNumber = '';
    pendingCountryCode = '';
    clearVerificationCode();
    codeFields.hidden = true;
    setStatus('Enter your phone number to request a new verification code.');
    document.dispatchEvent(new CustomEvent('phone-verification:change-number'));
  });
  document.addEventListener('phone-verification:allow-change', () => {
    if (!panel.hasAttribute('data-phone-settings-panel')) return;
    phoneVerified = false;
    manuallySelectedCountry = false;
    phoneDetailsEdited = false;
    countrySelect.disabled = false;
    callingCodeInput.disabled = false;
    localNumberInput.disabled = false;
    sendButton.hidden = false;
    codeFields.hidden = true;
    pendingNumber = '';
    pendingCountryCode = '';
    clearVerificationCode();
    setStatus('Choose your country and enter your mobile number.');
    updateButtons();
  });
  document.addEventListener('phone-verification:status', (event) => {
    const verification = event.detail || {};
    phoneVerificationEnabled = Boolean(verification.phoneEnabled);
    phoneVerified = Boolean(verification.phoneVerified);
    phoneCodeLength = Number(verification.phoneCodeLength) || 0;
    setResendCooldown(verification.phoneResendAfterSeconds || 0);
    updateButtons();
    updatePhoneStatus();
  });

  window.addEventListener('pagehide', () => {
    if (callingCodeController) callingCodeController.abort();
    if (resendCooldownTimer) window.clearInterval(resendCooldownTimer);
  }, { once: true });

  loadCountryMetadata();
  updateButtons();
  setStatus('Loading your saved country…');
})();
