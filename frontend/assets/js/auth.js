// Handles the staged signup journey and keeps the existing login flow intact.
const authForm = document.querySelector('[data-auth-form]');

if (authForm?.dataset.authForm === 'register') {
  const steps = [...authForm.querySelectorAll('[data-signup-step]')];
  const progressMeta = document.querySelector('.signup-progress-meta span:last-child');
  const progress = document.querySelector('.signup-progress-track');
  const progressBar = progress && progress.querySelector('span');
  const backButton = authForm.querySelector('[data-signup-back]');
  const nextButton = authForm.querySelector('[data-signup-next]');
  const submitButton = authForm.querySelector('[data-signup-submit]');
  const successPanel = document.querySelector('[data-signup-success]');
  const startProfileButton = document.querySelector('[data-start-profile]');
  const message = authForm.querySelector('.form-message');
  const password = authForm.elements.password;
  const confirmPassword = authForm.elements.passwordConfirm;
  const passwordToggle = authForm.querySelector('[data-password-toggle]');
  const passwordRules = [...authForm.querySelectorAll('[data-password-rule]')];
  const genderOptionsToggle = authForm.querySelector('[data-gender-options-toggle]');
  const genderExtraOptions = [...authForm.querySelectorAll('.gender-extra')];
  const draftKey = 'signupDraft';
  let currentStep = 0;
  const birthDate = authForm.elements.birthDate;
  const birthDateDay = authForm.querySelector('[data-birth-date-part="day"]');
  const birthDateMonth = authForm.querySelector('[data-birth-date-part="month"]');
  const birthDateYear = authForm.querySelector('[data-birth-date-part="year"]');
  const birthDateError = authForm.querySelector('[data-birth-date-error]');
  const birthDateParts = [birthDateDay, birthDateMonth, birthDateYear];
  const countrySelect = authForm.elements.country;

  function addOptions(select, values) {
    values.forEach(([value, label]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      select.append(option);
    });
  }

  function selectedCountryName() {
    const option = countrySelect.selectedOptions[0];
    return option && option.value ? option.dataset.countryName || option.textContent.trim() : '';
  }

  function selectCountryByName(name) {
    if (typeof name !== 'string' || !name.trim()) return;
    const normalizedName = name.trim().toLocaleLowerCase('en');
    let option = [...countrySelect.options].find((item) => (
      item.dataset.countryName || item.textContent.trim()
    ).toLocaleLowerCase('en') === normalizedName);
    if (!option) {
      option = document.createElement('option');
      option.value = `legacy:${name.trim()}`;
      option.dataset.countryName = name.trim();
      option.textContent = name.trim();
      countrySelect.append(option);
    }
    countrySelect.value = option.value;
  }

  function syncBirthDate() {
    birthDateDay.setCustomValidity('');
    birthDateError.hidden = true;
    const day = Number(birthDateDay.value);
    const month = Number(birthDateMonth.value);
    const year = Number(birthDateYear.value);
    if (!day || !month || !year) {
      birthDate.value = '';
      return;
    }

    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
      birthDate.value = '';
      return;
    }
    birthDate.value = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    birthDateDay.setCustomValidity('');
    birthDateError.hidden = true;
  }

  function setBirthDateParts(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
    birthDateYear.value = match ? match[1] : '';
    birthDateMonth.value = match ? String(Number(match[2])) : '';
    birthDateDay.value = match ? String(Number(match[3])) : '';
    syncBirthDate();
  }

  // Keep the API's ISO date shape while displaying separate date selectors.
  addOptions(birthDateDay, Array.from({ length: 31 }, (_, index) => {
    const value = String(index + 1);
    return [value, value];
  }));
  addOptions(birthDateMonth, [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ].map((label, index) => [String(index + 1), label]));
  const currentYear = new Date().getUTCFullYear();
  addOptions(birthDateYear, Array.from({ length: 101 }, (_, index) => {
    const value = String(currentYear - index);
    return [value, value];
  }));
  const locationCountries = window.CGM_LOCATION_COUNTRIES || [];
  locationCountries.forEach(({ code, name }) => {
    const option = document.createElement('option');
    option.value = code;
    option.dataset.countryCode = code;
    option.dataset.countryName = name;
    option.textContent = name;
    countrySelect.append(option);
  });
  const countryDataUnavailable = !locationCountries.length;
  if (countryDataUnavailable) {
    message.textContent = 'We could not show the country options. Refresh the page or try again later.';
  }
  birthDateParts.forEach((part) => part.addEventListener('change', syncBirthDate));

  function getDraft() {
    return {
      name: authForm.elements.name.value.trim(),
      email: authForm.elements.email.value.trim(),
      gender: authForm.elements.gender.value,
      genderShown: authForm.elements.genderShown.checked,
      ethnicity: authForm.elements.ethnicity.value,
      birthDate: authForm.elements.birthDate.value,
      country: selectedCountryName(),
      region: authForm.elements.region.value.trim(),
      city: authForm.elements.city.value.trim(),
      postalCode: authForm.elements.postalCode.value.trim(),
      locationSuggestion: authForm.dataset.locationSuggestion || '',
      locationManual: authForm.dataset.locationManual || '',
      step: currentStep,
    };
  }

  function saveDraft() {
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(getDraft()));
    } catch {
      message.textContent = 'We could not save your progress. You can still continue.';
    }
  }

  function isUnchangedControl(control) {
    if (control instanceof HTMLSelectElement) {
      const option = [...control.options].find((item) => item.defaultSelected) || control.options[0];
      return control.value === (option ? option.value : '');
    }
    if (control.type === 'checkbox' || control.type === 'radio') {
      return control.checked === control.defaultChecked;
    }
    return control.value === control.defaultValue;
  }

  function restoreDraft() {
    try {
      const saved = sessionStorage.getItem(draftKey);
      if (!saved) return;
      const draft = JSON.parse(saved);
      for (const [name, value] of Object.entries(draft)) {
        if (name === 'locationSuggestion') {
          if (typeof value === 'string' && value) {
            authForm.dataset.locationSuggestion = value;
          }
          continue;
        }
        if (name === 'locationManual') {
          if (typeof value === 'string' && value) {
            authForm.dataset.locationManual = value;
          }
          continue;
        }
        const control = authForm.elements[name];
        if (!control || name === 'step' || name === 'genderShown') continue;
        if (name === 'gender' || !isUnchangedControl(control)) continue;
        if (name === 'country') {
          selectCountryByName(value);
          continue;
        }
        if (typeof value === 'string') control.value = value;
      }
      setBirthDateParts(authForm.elements.birthDate.value);
      if (authForm.elements.genderShown.checked === authForm.elements.genderShown.defaultChecked) {
        authForm.elements.genderShown.checked = draft.genderShown !== false;
      }
      if (!authForm.querySelector('[name="gender"]:checked')) {
        const gender = [...authForm.querySelectorAll('[name="gender"]')]
          .find((control) => control.value === draft.gender);
        if (gender) gender.checked = true;
      }
      currentStep = Number.isInteger(draft.step) ? Math.min(steps.length - 1, Math.max(0, draft.step)) : 0;
    } catch {
      sessionStorage.removeItem(draftKey);
      message.textContent = 'Your earlier signup draft could not be restored. Please continue from the beginning.';
    }
  }

  function showStep(index) {
    currentStep = index;
    steps.forEach((step, stepIndex) => {
      step.hidden = stepIndex !== currentStep;
    });
    const number = currentStep + 1;
    progressMeta.textContent = `Step ${number} of ${steps.length}`;
    progress.setAttribute('aria-valuenow', String(number));
    progress.setAttribute('aria-valuemax', String(steps.length));
    progressBar.style.width = `${(number / steps.length) * 100}%`;
    backButton.hidden = currentStep === 0;
    nextButton.hidden = currentStep === steps.length - 1;
    submitButton.hidden = currentStep !== steps.length - 1;
    message.textContent = currentStep === 5 && countryDataUnavailable
      ? 'Country suggestions are unavailable. You can continue and add your location later.'
      : '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.dispatchEvent(new CustomEvent('signup:step-shown', { detail: { step: currentStep } }));
  }

  function ageFromDate(value) {
    const [year, month, day] = value.split('-').map(Number);
    if (!year || !month || !day) return -1;
    const today = new Date();
    return today.getUTCFullYear() - year
      - (today.getUTCMonth() + 1 < month
        || (today.getUTCMonth() + 1 === month && today.getUTCDate() < day) ? 1 : 0);
  }

  function passwordChecks() {
    const emailName = authForm.elements.email.value.trim().toLowerCase().split('@')[0];
    const value = password.value;
    return {
      length: value.length >= 8 && value.length <= 50
        && new TextEncoder().encode(value).length <= 72,
      case: /[a-z]/.test(value) && /[A-Z]/.test(value),
      number: /\d/.test(value),
      symbol: /[^A-Za-z0-9\s]/.test(value) && !/\s/.test(value),
      email: emailName.length < 3 || !value.toLowerCase().includes(emailName),
    };
  }

  function updatePasswordRules() {
    const checks = passwordChecks();
    passwordRules.forEach((item) => {
      const passed = checks[item.dataset.passwordRule];
      item.classList.toggle('is-valid', passed);
      item.setAttribute('aria-label', `${passed ? 'Met' : 'Not met'}: ${item.textContent}`);
    });
    password.setCustomValidity(Object.values(checks).every(Boolean)
      ? ''
      : 'Choose a password that meets all the requirements.');
    confirmPassword.setCustomValidity(confirmPassword.value && confirmPassword.value !== password.value
      ? 'The passwords do not match.'
      : '');
  }

  function validateCurrentStep() {
    const step = steps[currentStep];
    if (currentStep === 4) {
      const age = ageFromDate(birthDate.value);
      const error = !birthDate.value
        ? 'Choose a valid day, month, and year.'
        : age < 18 || age > 100
          ? 'You need to be between 18 and 100 to join.'
          : '';
      if (error) {
        birthDateError.textContent = error;
        birthDateError.hidden = false;
        birthDateDay.setCustomValidity(error);
        const trigger = birthDateDay.parentElement.querySelector('.cgm-select-trigger');
        (trigger || birthDateDay).focus();
        return false;
      }
      birthDateDay.setCustomValidity('');
      birthDateError.hidden = true;
    }
    if (currentStep === 6) updatePasswordRules();
    const invalidControl = [...step.querySelectorAll('input, select, textarea')]
      .find((control) => !control.checkValidity());
    if (!invalidControl) return true;
    invalidControl.reportValidity();
    return false;
  }

  function setProfileDraft() {
    const draft = getDraft();
    try {
      sessionStorage.setItem('signupProfileDraft', JSON.stringify({
        gender: draft.gender,
        genderShown: draft.genderShown,
        ethnicity: draft.ethnicity,
        birthDate: draft.birthDate,
        country: draft.country,
        region: draft.region,
        city: draft.city,
        postalCode: draft.postalCode,
        locationSuggestion: draft.locationSuggestion,
        locationManual: draft.locationManual,
        onboardingStep: 2,
      }));
      sessionStorage.removeItem(draftKey);
    } catch {
      message.textContent = 'Your account is ready, but we could not save some profile answers. You can add them during setup.';
    }
  }

  authForm.addEventListener('input', () => {
    if (currentStep === 6) updatePasswordRules();
    saveDraft();
  });
  authForm.addEventListener('change', saveDraft);
  nextButton.addEventListener('click', () => {
    if (!validateCurrentStep()) return;
    showStep(currentStep + 1);
    saveDraft();
  });
  backButton.addEventListener('click', () => {
    if (currentStep > 0) showStep(currentStep - 1);
  });
  if (passwordToggle) {
    passwordToggle.addEventListener('click', () => {
      const reveal = password.type === 'password';
      password.type = reveal ? 'text' : 'password';
      confirmPassword.type = reveal ? 'text' : 'password';
      passwordToggle.textContent = reveal ? 'Hide' : 'Show';
      passwordToggle.setAttribute('aria-label', `${reveal ? 'Hide' : 'Show'} password`);
    });
  }
  if (genderOptionsToggle) {
    genderOptionsToggle.addEventListener('click', () => {
      const showAll = genderOptionsToggle.getAttribute('aria-expanded') === 'false';
      genderExtraOptions.forEach((option) => {
        option.hidden = !showAll;
      });
      genderOptionsToggle.setAttribute('aria-expanded', String(showAll));
      genderOptionsToggle.textContent = showAll ? 'Fewer options' : 'More options';
    });
  }

  authForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (currentStep !== steps.length - 1 || !validateCurrentStep()) return;
    const button = submitButton;
    message.textContent = '';
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          name: authForm.elements.name.value.trim(),
          email: authForm.elements.email.value.trim(),
          password: password.value,
          gender: authForm.elements.gender.value,
          genderShown: authForm.elements.genderShown.checked,
          ethnicity: authForm.elements.ethnicity.value,
          birthDate: authForm.elements.birthDate.value,
          country: selectedCountryName(),
          region: authForm.elements.region.value.trim(),
          city: authForm.elements.city.value.trim(),
          postalCode: authForm.elements.postalCode.value.trim(),
          termsAccepted: authForm.elements.termsAccepted.checked,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'We could not create your account.');
      setProfileDraft();
      authForm.hidden = true;
      document.querySelector('.signup-progress').hidden = true;
      document.querySelector('.auth-form-heading').hidden = true;
      successPanel.hidden = false;
    } catch (error) {
      message.textContent = error.message || 'We could not create your account. Please try again.';
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });

  if (startProfileButton) {
    startProfileButton.addEventListener('click', () => {
      window.location.assign('/pages/edit_profile.html?setup=1');
    });
  }

  restoreDraft();
  showStep(currentStep);
} else if (authForm) {
  // Sign-in uses the same server session and resumes incomplete profiles.
  const twoFactorDialog = document.querySelector('[data-two-factor-login-dialog]');
  const twoFactorForm = document.querySelector('[data-two-factor-login-form]');
  const twoFactorCode = window.CGMSixDigitCode.mount(twoFactorForm.querySelector('[data-code-input]'));
  const twoFactorMessage = document.querySelector('[data-two-factor-login-message]');
  let twoFactorChallengeId = '';

  async function continueAfterLogin() {
    const profileResponse = await fetch('/api/profiles/me', { credentials: 'same-origin' });
    if (profileResponse.status === 401) {
      throw new Error('Your sign-in could not be confirmed. Please try again.');
    }
    if (profileResponse.status === 404) {
      window.location.assign('/pages/edit_profile.html');
      return;
    }
    const profileResult = await profileResponse.json();
    if (!profileResponse.ok) {
      throw new Error(profileResult.error || 'We could not check your profile. Please try again.');
    }
    window.location.assign(profileResult.profile.onboardingComplete === false
      ? '/pages/edit_profile.html'
      : '/pages/app.html?section=meet_me');
  }

  authForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = authForm.querySelector('.form-message');
    const button = authForm.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(authForm).entries());

    if (!authForm.reportValidity()) return;
    message.textContent = '';
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(values),
      });
      const result = response.status === 204 ? {} : await response.json();
      if (!response.ok) throw new Error(result.error || 'We could not sign you in. Please try again.');
      if (result.appealOnly) {
        window.location.assign('/pages/appeal.html');
        return;
      }
      if (result.twoFactorRequired) {
        twoFactorChallengeId = result.challengeId;
        twoFactorCode.clear();
        twoFactorMessage.textContent = '';
        twoFactorDialog.showModal();
        twoFactorCode.focus();
        return;
      }
      await continueAfterLogin();
    } catch (error) {
      message.textContent = error.message || 'Something went wrong. Please try again.';
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });

  twoFactorForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!twoFactorChallengeId) return;
    if (!twoFactorCode.isComplete()) {
      twoFactorMessage.textContent = 'Enter all six digits from your email.';
      twoFactorCode.focus();
      return;
    }
    const button = twoFactorForm.querySelector('[data-two-factor-login-submit]');
    button.disabled = true;
    twoFactorMessage.textContent = '';
    try {
      const response = await fetch('/api/auth/two-factor/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          challengeId: twoFactorChallengeId,
          purpose: 'login',
          code: twoFactorCode.value,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'We could not verify that code.');
      twoFactorChallengeId = '';
      twoFactorDialog.close();
      if (payload.appealOnly) {
        window.location.assign('/pages/appeal.html');
        return;
      }
      await continueAfterLogin();
    } catch (error) {
      twoFactorMessage.textContent = error.message || 'We could not sign you in. Please try again.';
    } finally {
      button.disabled = false;
    }
  });

  twoFactorForm.querySelector('[data-two-factor-login-cancel]').addEventListener('click', () => {
    twoFactorChallengeId = '';
    twoFactorDialog.close();
  });
}
