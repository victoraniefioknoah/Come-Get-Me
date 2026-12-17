// Loads, validates, saves, and renders the authenticated profile setup journey.
import { createIdentityWizard } from './identity_wizard.mjs';
import { formatHeightImperial } from './profile_formatters.mjs';

const profileForm = document.querySelector('[data-profile-form]');

if (profileForm) {
  const profileMessage = profileForm.querySelector('[data-profile-message]');
  const steps = [...profileForm.querySelectorAll('[data-onboarding-step]')];
  const stepLabel = document.querySelector('[data-onboarding-step-label]');
  const progressBlock = document.querySelector('.onboarding-progress-block');
  const welcome = document.querySelector('[data-onboarding-welcome]');
  const welcomeStart = document.querySelector('[data-onboarding-welcome-start]');
  const completedPanel = document.querySelector('[data-profile-complete]');
  const completedStart = document.querySelector('[data-profile-complete-start]');
  const dashboardHeading = document.querySelector('.dashboard-heading');
  const focusedEditNav = document.querySelector('[data-focused-edit-nav]');
  const focusedEditBack = document.querySelector('[data-focused-edit-back]');
  const focusedEditCategory = document.querySelector('[data-focused-edit-category]');
  const progressTrack = document.querySelector('.onboarding-progress-track');
  const progressValue = document.querySelector('[data-onboarding-progress]');
  const title = document.querySelector('[data-onboarding-title]');
  const description = document.querySelector('[data-onboarding-description]');
  const backButton = profileForm.querySelector('[data-onboarding-back]');
  const nextButton = profileForm.querySelector('[data-onboarding-next]');
  const submitButton = profileForm.querySelector('[data-onboarding-submit]');
  const onboardingActions = profileForm.querySelector('.onboarding-actions');
  const photosInput = document.querySelector('[data-profile-photos]');
  const phoneVerificationPanel = profileForm.querySelector('[data-phone-verification]');
  const addPhotosButton = profileForm.querySelector('[data-open-photo-picker]');
  const photoPreviews = profileForm.querySelector('[data-photo-previews]');
  const photoOrderPreviews = profileForm.querySelector('[data-photo-order-previews]');
  const photoEditorDots = profileForm.querySelector('[data-photo-editor-dots]');
  const photoStatus = profileForm.querySelector('[data-photo-status]');
  const photoEditStatus = profileForm.querySelector('[data-photo-edit-status]');
  const photoOrderStatus = profileForm.querySelector('[data-photo-order-status]');
  const interestCount = profileForm.querySelector('[data-interest-count]');
  const interestChoices = profileForm.querySelector('[data-interest-choices]');
  const languageMoreButton = profileForm.querySelector('[data-language-more]');
  const languageMoreOptions = profileForm.querySelector('[data-language-more-options]');
  const customInterestInput = profileForm.querySelector('[data-custom-interest]');
  const addInterestButton = profileForm.querySelector('[data-add-interest]');
  const interestEntryMessage = profileForm.querySelector('[data-interest-entry-message]');
  const ageRangeLabel = profileForm.querySelector('[data-partner-age-range]');
  const ageRangeFill = profileForm.querySelector('[data-age-range-fill]');
  const distanceLabel = profileForm.querySelector('[data-distance-label]');
  const relationshipLengthLabel = profileForm.querySelector('[data-relationship-length-label]');
  const heightLabel = profileForm.querySelector('[data-height-label]');
  const siblingLabel = profileForm.querySelector('[data-sibling-label]');
  const review = profileForm.querySelector('[data-profile-review]');
  const arrayFields = new Set([
    'interestedIn', 'relationshipGoals', 'languages', 'interests', 'personalityTypes',
    'partnerQualities', 'relationshipPriorities',
  ]);
  const numericFields = new Set([
    'heightCm', 'partnerAgeMin', 'partnerAgeMax', 'distanceKm', 'longestRelationshipYears',
    'siblingCount',
  ]);
  // Keep the shared header as the single visible source of step guidance.
  const descriptions = [
    'Choose what feels right today. You can update your answers any time.',
    'Share only what you’re comfortable sharing. These details help people get a clearer picture of you.',
    'Share only what you’re comfortable sharing about your lifestyle and personality; these answers are optional.',
    'These questions are optional. Family answers stay private unless you choose to share them.',
    'Choose at least three favorites to help people find common ground.',
    'Share as much or as little as you like. Your answers help your profile sound like you.',
    'Share only what you’re comfortable sharing about work, education, and background. Details are optional; income and belief answers are private.',
    'Preferences are optional and can be changed any time. Choose the places, interests, and qualities that matter to you.',
    '',
    'Enter the SMS code we sent to verify your number.',
    'Add at least one clear, recent photo; photos help people recognize you.',
    'Crop or remove each photo, or add more before choosing their order.',
    'Tap a photo to edit it, drag to reorder, or use the arrows on a phone. Your first photo becomes your main profile photo.',
    "Your identity is protected. A quick video selfie and ID help confirm you're the real person behind your profile.",
    'Review what you’ve shared and choose your privacy and notification preferences.',
    'Be genuine, respect boundaries, and accept the Terms and Privacy Policy before continuing.',
  ];
  const phoneNumberStepIndex = 8;
  const phoneCodeStepIndex = 9;
  const firstPhotoStepIndex = 10;
  const identityStepIndex = 13;
  const partnerPreferencesStepIndex = 7;
  const communityPromiseStepIndex = 15;
  const profileProgressOffset = 3;
  const profileEditFocusSteps = {
    basics: 1,
    goals: 0,
    lifestyle: 2,
    family: 3,
    interests: 4,
    bio: 5,
    career: 6,
    partner: partnerPreferencesStepIndex,
    verification: identityStepIndex,
  };
  const photoStepIndexes = [firstPhotoStepIndex, firstPhotoStepIndex + 1, firstPhotoStepIndex + 2];
  let currentStep = 0;
  let profile = null;
  let account = null;
  let showPhotoNavigationToMembers = true;
  let profileLoaded = false;
  let uploadingPhotos = false;
  let focusedEditMode = false;
  let focusedEditDirty = false;
  let verificationState = {
    phoneEnabled: false,
    phoneVerified: false,
    faceEnabled: false,
    faceVerified: false,
    identityStatus: 'not_started',
    identityReason: '',
  };
  let identityWizard = null;
  const choiceFields = [];
  let autosaveTimer = null;
  let saveChain = Promise.resolve();
  let phoneTransitionInProgress = false;

  function hasProfilePhoto() {
    return Boolean(profile && (
      (Array.isArray(profile.photoUrls) && profile.photoUrls.length)
      || profile.photoUrl
    ));
  }

  function getPhotoLimit() {
    return profile && profile.photoLimit === 6 ? 6 : 3;
  }

  function setStep(index) {
    if ([phoneNumberStepIndex, phoneCodeStepIndex].includes(index) && verificationState.phoneVerified) {
      index = firstPhotoStepIndex;
    }
    if (index >= identityStepIndex && !hasProfilePhoto()) index = firstPhotoStepIndex;
    if (currentStep === identityStepIndex && index !== identityStepIndex && identityWizard) identityWizard.leave();
    if (index === identityStepIndex && currentStep !== identityStepIndex && identityWizard) identityWizard.enter();
    currentStep = index;
    phoneVerificationPanel.hidden = ![phoneNumberStepIndex, phoneCodeStepIndex].includes(currentStep);
    steps.forEach((step, stepIndex) => {
      step.hidden = stepIndex !== currentStep;
    });
    const number = currentStep + 1;
    stepLabel.textContent = `Step ${number} of ${steps.length}`;
    progressTrack.setAttribute('aria-valuenow', String(number));
    progressTrack.setAttribute('aria-valuemax', String(steps.length));
    progressValue.style.width = `${(number / steps.length) * 100}%`;
    const adminPhotoNavigation = account && account.role === 'admin';
    const hidePhotoNavigation = !adminPhotoNavigation && !showPhotoNavigationToMembers;
    const customNavigationStep = [
      identityStepIndex,
      phoneNumberStepIndex,
      phoneCodeStepIndex,
    ].includes(currentStep) || (currentStep === firstPhotoStepIndex && hidePhotoNavigation);
    onboardingActions.hidden = customNavigationStep;
    backButton.hidden = currentStep === 0
      || customNavigationStep
      || (currentStep === firstPhotoStepIndex + 1 && hidePhotoNavigation);
    nextButton.hidden = currentStep === steps.length - 1 || customNavigationStep;
    submitButton.hidden = currentStep !== steps.length - 1 || customNavigationStep;
    title.textContent = steps[currentStep].querySelector('legend').textContent;
    description.textContent = currentStep === firstPhotoStepIndex
      ? `Add at least one clear, recent photo (up to ${getPhotoLimit()}); photos help people recognize you.`
      : descriptions[currentStep];
    description.hidden = !descriptions[currentStep];
    profileMessage.textContent = '';
    refreshReview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function enhanceChoiceFields() {
    profileForm.querySelectorAll('select[data-choice-pills]').forEach((select) => {
      const previousLabel = select.previousElementSibling
        && select.previousElementSibling.matches('label, .choice-label')
        ? select.previousElementSibling
        : null;
      const sourceLabel = profileForm.querySelector(`label[for="${select.id}"]`)
        || select.closest('label')
        || previousLabel;
      const labelText = sourceLabel
        ? sourceLabel.textContent.replace(/\s+/g, ' ').trim()
        : 'Choose an option';
      const group = document.createElement('div');
      group.className = 'choice-grid choice-grid-single';
      group.setAttribute('role', 'radiogroup');
      group.setAttribute('aria-label', labelText);
      if (select.required) group.setAttribute('aria-required', 'true');
      const controls = [];
      const swatchType = select.dataset.choicePills;
      if (swatchType) group.classList.add(`choice-grid-${swatchType}`);

      [...select.options].forEach((option) => {
        if (!option.value && option.disabled) return;
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = `choice-${select.id}`;
        input.value = option.value;
        input.checked = option.value === select.value;
        input.disabled = option.disabled;
        input.dataset.choiceField = 'true';
        input.setAttribute('aria-label', option.textContent.trim());

        if (swatchType === 'eye' || swatchType === 'hair') {
          const swatch = document.createElement('span');
          const colorName = option.textContent.trim().toLowerCase()
            .replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '') || 'empty';
          swatch.className = `choice-swatch choice-swatch-${swatchType}-${colorName}`;
          swatch.setAttribute('aria-hidden', 'true');
          label.append(input, swatch, document.createTextNode(option.textContent.trim()));
        } else if (swatchType === 'birth-order' && option.value) {
          const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          icon.setAttribute('viewBox', '0 0 24 30');
          icon.setAttribute('aria-hidden', 'true');
          icon.classList.add('birth-order-icon');
          const head = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          head.setAttribute('cx', '12');
          head.setAttribute('cy', '5');
          head.setAttribute('r', '3');
          const body = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          body.setAttribute('d', 'M7 11h10l2 8h-4v9h-6v-9H5z');
          icon.append(head, body);
          label.append(input, icon, document.createTextNode(option.textContent.trim()));
        } else {
          label.append(input, document.createTextNode(option.textContent.trim()));
        }

        input.addEventListener('change', () => {
          if (!input.checked) return;
          select.value = input.value;
          handleAnswerChange({ target: select });
        });
        controls.push(input);
        group.append(label);
      });

      select.hidden = true;
      const wrapperLabel = select.closest('label');
      if (wrapperLabel) {
        wrapperLabel.hidden = true;
        wrapperLabel.insertAdjacentElement('afterend', group);
      } else {
        select.insertAdjacentElement('afterend', group);
      }
      choiceFields.push({ select, controls });
    });
  }

  function syncChoiceFields() {
    choiceFields.forEach(({ select, controls }) => {
      controls.forEach((control) => {
        control.checked = control.value === select.value;
      });
    });
  }

  function calculateAge(value) {
    const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
    if (!year || !month || !day) return -1;
    const today = new Date();
    let age = today.getUTCFullYear() - year;
    if (today.getUTCMonth() + 1 < month
      || (today.getUTCMonth() + 1 === month && today.getUTCDate() < day)) {
      age -= 1;
    }
    return age;
  }

  function getPartnerQualities(step) {
    const selected = [...step.querySelectorAll('[name="partnerQualities"]:checked')]
      .map((control) => control.value);
    const other = step.querySelector('[name="partnerQualitiesOther"]');
    const custom = other ? other.value.split(',') : [];
    const seen = new Set();
    return [...selected, ...custom]
      .map((quality) => quality.trim())
      .filter((quality) => {
        const key = quality.toLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  function validateStep(index) {
    const step = steps[index];
    const controls = [...step.querySelectorAll('input, textarea, select')];
    controls.forEach((control) => control.setCustomValidity(''));

    const missingChoice = [...step.querySelectorAll('select[data-choice-pills][required]')]
      .find((select) => !select.value);
    if (missingChoice) {
      const label = profileForm.querySelector(`label[for="${missingChoice.id}"]`)
        || missingChoice.previousElementSibling;
      const question = label
        ? label.textContent.replace(/\s+/g, ' ').replace(/\b(?:Required|Optional)\b/gi, '').trim().toLowerCase()
        : 'answer';
      profileMessage.textContent = `Choose ${question} before continuing.`;
      const choiceField = choiceFields.find((entry) => entry.select === missingChoice);
      if (choiceField && choiceField.controls[0]) choiceField.controls[0].focus();
      return false;
    }

    const relationshipGoals = step.querySelectorAll('[name="relationshipGoals"]:checked');
    if (step.querySelector('[name="relationshipGoals"]') && !relationshipGoals.length) {
      step.querySelector('[name="relationshipGoals"]').setCustomValidity('Choose at least one relationship goal.');
    }

    const interestedIn = step.querySelectorAll('[name="interestedIn"]:checked');
    if (step.querySelector('[name="interestedIn"]') && !interestedIn.length) {
      step.querySelector('[name="interestedIn"]').setCustomValidity('Choose who you would like to meet.');
    }

    const interests = [...step.querySelectorAll('[name="interests"]:checked')];
    if (interests.length > 10) {
      interests[10].setCustomValidity('Choose up to 10 interests.');
    } else if (step.querySelector('[name="interests"]') && interests.length < 3) {
      step.querySelector('[name="interests"]').setCustomValidity('Choose at least three interests.');
    }
    const siblingCount = step.querySelector('[name="siblingCount"]');
    if (siblingCount
      && siblingCount.dataset.touched !== 'true'
      && (!profile || profile.siblingCount == null)) {
      siblingCount.setCustomValidity('Choose your number of siblings before continuing.');
    }
    if (index === phoneCodeStepIndex && verificationState.phoneEnabled && !verificationState.phoneVerified) {
      profileMessage.textContent = 'Verify your phone number before adding profile photos.';
      const codeInput = step.querySelector('[data-phone-code-digit]');
      const numberInput = step.querySelector('[data-phone-local-number]');
      (codeInput && !step.querySelector('[data-phone-code-fields]').hidden ? codeInput : numberInput).focus();
      return false;
    }
    if (photoStepIndexes.includes(index) && !hasProfilePhoto()) {
      setPhotoStatus('Add at least one photo before continuing.');
      const addButton = index === firstPhotoStepIndex
        ? addPhotosButton
        : index === firstPhotoStepIndex + 2
          ? photoOrderPreviews.querySelector('[data-photo-action="add"]')
          : photoPreviews.querySelector('[data-photo-action="add"]');
      (addButton || addPhotosButton).focus();
      return false;
    }
    const qualities = step.querySelector('[name="partnerQualitiesOther"]');
    if (qualities && getPartnerQualities(step).some((value) => value.length > 40)) {
      qualities.setCustomValidity('Keep each quality to 40 characters or fewer.');
    } else if (qualities && getPartnerQualities(step).length > 5) {
      qualities.setCustomValidity('Choose up to 5 qualities.');
    }

    const minAge = step.querySelector('[name="partnerAgeMin"]');
    const maxAge = step.querySelector('[name="partnerAgeMax"]');
    if (minAge && maxAge && minAge.value && maxAge.value && Number(minAge.value) > Number(maxAge.value)) {
      maxAge.setCustomValidity('Choose an age range where the maximum is at least the minimum.');
    }

    if (index === communityPromiseStepIndex) {
      const terms = profileForm.querySelector('[name="termsAccepted"]');
      if (terms && !terms.checked) terms.setCustomValidity('Please accept the Terms and Privacy Policy to finish.');
      const pledge = profileForm.querySelector('[name="communityPledgeAccepted"]');
      if (pledge && !pledge.checked) pledge.setCustomValidity('Please accept the community promise to finish.');
    }

    const unansweredSelect = [...step.querySelectorAll('select[name]')]
      .find((select) => !select.value);
    const unansweredText = [...step.querySelectorAll('input[type="text"][name], textarea[name]')]
      .find((control) => control.name !== 'partnerQualitiesOther'
        && !control.value.trim());
    const unansweredGroup = [...arrayFields]
      .filter((field) => step.querySelector(`[name="${field}"]`))
      .find((field) => !step.querySelector(`[name="${field}"]:checked`));
    const unansweredRange = [...step.querySelectorAll('input[data-profile-range]')]
      .find((control) => control.dataset.touched !== 'true'
        && (!profile || profile[control.name] == null));
    if (unansweredSelect || unansweredText || unansweredGroup || unansweredRange) {
      profileMessage.textContent = 'Answer every question before continuing.';
      const missing = unansweredSelect || unansweredText || unansweredRange;
      if (missing) missing.focus();
      else if (unansweredGroup) {
        step.querySelector(`[name="${unansweredGroup}"]`).focus();
      }
      return false;
    }

    const invalidControl = controls.find((control) => !control.checkValidity());
    if (!invalidControl) return true;
    invalidControl.reportValidity();
    return false;
  }

  function updateLanguageOptionAvailability() {
    const languages = [...profileForm.querySelectorAll('[name="languages"]')];
    const none = languages.find((language) => language.hasAttribute('data-language-none'));
    const selectedCount = languages.filter((language) => language.checked && language !== none).length;
    languages.forEach((language) => {
      if (language !== none) language.disabled = selectedCount >= 12 && !language.checked;
    });
  }

  function handleAnswerChange(event) {
    const control = event.target;
    const step = control.closest('[data-onboarding-step]');
    if (control.closest('[data-phone-verification]')) return;
    if (control.type === 'file' || control.dataset.choiceField) return;
    if (focusedEditMode) {
      focusedEditDirty = true;
      profileMessage.textContent = 'Saving your change…';
    }
    if (control instanceof HTMLInputElement
      || control instanceof HTMLTextAreaElement
      || control instanceof HTMLSelectElement) {
      control.setCustomValidity('');
    }
    if (control.matches('select[required]')) profileMessage.textContent = '';
    if (control.name === 'partnerQualities' || control.name === 'partnerQualitiesOther') {
      const qualities = step.querySelector('[name="partnerQualitiesOther"]');
      const selectedCount = getPartnerQualities(step).length;
      if (control.name === 'partnerQualities' && control.checked && selectedCount > 5) {
        control.checked = false;
        profileMessage.textContent = 'Choose up to 5 qualities.';
      } else if (qualities && selectedCount > 5) {
        qualities.setCustomValidity('Choose up to 5 qualities.');
        profileMessage.textContent = 'Choose up to 5 qualities.';
      } else if (qualities && getPartnerQualities(step).some((value) => value.length > 40)) {
        qualities.setCustomValidity('Keep each quality to 40 characters or fewer.');
        profileMessage.textContent = 'Keep each quality to 40 characters or fewer.';
      } else {
        if (qualities) qualities.setCustomValidity('');
        profileMessage.textContent = '';
      }
    }
    if (control.name === 'interestedIn') {
      const preferences = [...profileForm.querySelectorAll('[name="interestedIn"]')];
      preferences.forEach((preference) => preference.setCustomValidity(''));
      if (control.checked) {
        preferences.forEach((preference) => {
          if (preference !== control
            && (control.value === 'Everyone' || preference.value === 'Everyone')) {
            preference.checked = false;
          }
        });
      }
    }
    if (control.name === 'languages' && control.type === 'checkbox') {
      const languages = [...profileForm.querySelectorAll('[name="languages"]')];
      const none = languages.find((language) => language.hasAttribute('data-language-none'));
      if (control === none && control.checked) {
        languages.filter((language) => language !== none).forEach((language) => {
          language.checked = false;
        });
      } else if (control.checked && none) {
        none.checked = false;
      }
      if (languages.filter((language) => language.checked && language !== none).length > 12) {
        control.checked = false;
        profileMessage.textContent = 'Choose up to 12 languages.';
        refreshReview();
        return;
      }
      profileMessage.textContent = '';
      updateLanguageOptionAvailability();
    }
    if (control.name === 'relationshipGoals' || control.name === 'interests') {
      profileForm.querySelectorAll(`[name="${control.name}"]`)
        .forEach((choice) => choice.setCustomValidity(''));
    }
    if (control.name === 'partnerAgeMin' || control.name === 'partnerAgeMax'
      || control.name === 'distanceKm') {
      updateRangeLabels(control.name);
    }
    if (control.dataset.profileRange) {
      control.dataset.touched = 'true';
      updateQuestionRangeLabels();
    }
    updateInterestCount();
    refreshReview();
    scheduleAutosave();
  }

  function buildStepPayload(index) {
    const step = steps[index];
    const payload = {};
    for (const field of arrayFields) {
      if (step.querySelector(`[name="${field}"]`)) {
        payload[field] = [...step.querySelectorAll(`[name="${field}"]:checked`)].map((input) => input.value);
        if (field === 'languages') {
          const textInput = step.querySelector(`[name="${field}"]`);
          payload[field] = textInput && textInput.type !== 'checkbox'
            ? textInput.value.split(',').map((item) => item.trim()).filter(Boolean)
            : payload[field];
        }
      }
    }
    if (step.querySelector('[name="partnerQualities"]')) {
      payload.partnerQualities = getPartnerQualities(step);
    }

    for (const control of step.querySelectorAll('[name]')) {
      const { name, type, value } = control;
      if (control.dataset.choiceField) continue;
      if (name === 'partnerQualitiesOther') continue;
      if (arrayFields.has(name) || name === 'termsAccepted'
        || name === 'communityPledgeAccepted' || type === 'file') continue;
      if (type === 'checkbox') {
        payload[name] = control.checked;
      } else if (numericFields.has(name)) {
        const noAgePreference = name.startsWith('partnerAge')
          && step.querySelector('[name="partnerAgeMin"]').value === '18'
          && step.querySelector('[name="partnerAgeMax"]').value === '100';
        payload[name] = value === '' || noAgePreference
          || (name === 'distanceKm' && value === '500')
          ? null
          : Number(value);
      } else if (name === 'hasChildren') {
        payload[name] = value === '' ? null : value === 'true' || value === 'allAdults';
        payload.childrenAllAdults = value === 'allAdults';
      } else {
        payload[name] = value.trim();
      }
    }
    return payload;
  }

  async function request(url, options = {}) {
    const response = await fetch(url, { credentials: 'same-origin', ...options });
    let result = {};
    try {
      result = await response.json();
    } catch {
      result = {};
    }
    if (response.status === 401) {
      window.location.replace('/pages/login.html');
      throw new Error('Please sign in again to continue.');
    }
    if (!response.ok) throw new Error(result.error || 'We could not save your profile.');
    return result;
  }

  async function postJson(url, payload) {
    return request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  function onIdentityStatusChange(nextState) {
    verificationState = nextState;
    document.dispatchEvent(new CustomEvent('phone-verification:status', { detail: nextState }));
    if (verificationState.phoneVerified
      && [phoneNumberStepIndex, phoneCodeStepIndex].includes(currentStep)) {
      setStep(firstPhotoStepIndex);
    }
    refreshReview();
  }

  function saveStep(index, progressNumber = index + profileProgressOffset, { keepalive = false } = {}) {
    const payload = buildStepPayload(index);
    payload.onboardingStep = progressNumber;
    saveChain = saveChain.catch(() => {}).then(async () => {
      const result = await request('/api/profiles/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive,
      });
      profile = result.profile;
      focusedEditDirty = false;
      if (focusedEditMode) profileMessage.textContent = 'Saved.';
      sessionStorage.removeItem('signupProfileDraft');
      refreshReview();
    });
    return saveChain;
  }

  function scheduleAutosave() {
    if (!profileLoaded) return;
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      autosaveTimer = null;
      saveStep(currentStep).catch((error) => {
        profileMessage.textContent = error.message || 'We could not save your profile.';
      });
    }, 650);
  }

  function flushPendingAutosave() {
    if (!profileLoaded || autosaveTimer === null) return;
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    saveStep(currentStep, currentStep + profileProgressOffset, { keepalive: true }).catch((error) => {
      console.warn('A profile change could not be saved while leaving the page:', error);
    });
  }

  async function moveForward() {
    if (uploadingPhotos) {
      setPhotoStatus('Please wait for your photos to finish uploading.');
      return;
    }
    if (!validateStep(currentStep)) return;
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    nextButton.disabled = true;
    try {
      await saveStep(currentStep, currentStep + profileProgressOffset + 1);
      setStep(currentStep + 1);
    } catch (error) {
      profileMessage.textContent = error.message || 'We could not save your answers. Please try again.';
    } finally {
      nextButton.disabled = false;
    }
  }

  async function moveBack() {
    if (currentStep === 0 || uploadingPhotos) return;
    const previousStep = currentStep - 1;
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    backButton.disabled = true;
    try {
      await saveStep(currentStep, previousStep + profileProgressOffset);
      setStep(previousStep);
    } catch (error) {
      profileMessage.textContent = error.message || 'We could not save your answers. Please try again.';
    } finally {
      backButton.disabled = false;
    }
  }

  async function advanceAfterPhone(nextIndex, progressNumber) {
    if (phoneTransitionInProgress) return;
    phoneTransitionInProgress = true;
    const previousStep = currentStep;
    let progressError = '';
    try {
      try {
        await saveStep(previousStep, progressNumber);
      } catch (error) {
        progressError = error.message || 'Your progress could not be saved. Please try again.';
      }
      setStep(nextIndex);
      if (progressError) profileMessage.textContent = progressError;
      if (nextIndex === phoneCodeStepIndex) {
        const codeInput = steps[nextIndex].querySelector('[data-phone-code-digit]');
        if (codeInput) codeInput.focus();
      }
    } finally {
      phoneTransitionInProgress = false;
    }
  }

  async function editPhoto(index) {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    try {
      await saveStep(currentStep, currentStep + profileProgressOffset - 1);
      setStep(firstPhotoStepIndex + 1);
      requestAnimationFrame(() => {
        const card = photoPreviews.querySelector(`[data-photo-index="${index}"]`);
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      });
    } catch (error) {
      profileMessage.textContent = error.message || 'We could not open that photo for editing.';
    }
  }

  function populateProfileFields(values = {}) {
    addSavedCustomInterests(values.interests);
    const savedQualities = Array.isArray(values.partnerQualities)
      ? values.partnerQualities.map((quality) => String(quality).trim()).filter(Boolean)
      : typeof values.partnerQualities === 'string'
        ? values.partnerQualities.split(',').map((quality) => quality.trim()).filter(Boolean)
        : [];
    const qualityOptions = new Set(
      [...profileForm.querySelectorAll('[name="partnerQualities"]')]
        .map((control) => control.value.toLowerCase()),
    );
    const otherQualities = profileForm.querySelector('[name="partnerQualitiesOther"]');
    if (otherQualities) {
      otherQualities.value = savedQualities
        .filter((quality) => !qualityOptions.has(quality.toLowerCase()))
        .join(', ');
    }
    for (const control of profileForm.querySelectorAll('[name]')) {
      if (control.dataset.choiceField) continue;
      const value = values[control.name];
      if (value === undefined || value === null) continue;
      if (control.dataset.profileRange) control.dataset.touched = 'true';
      if (control.type === 'checkbox') {
        if (arrayFields.has(control.name)) {
          const normalizedValues = Array.isArray(value)
            ? value.map((item) => String(item).trim().toLowerCase())
            : [];
          const aliases = control.name === 'interestedIn'
            ? { men: ['men', 'man', 'male'], women: ['women', 'woman', 'female'], everyone: ['everyone', 'all'] }
            : null;
          const matchingAliases = aliases && aliases[control.value.toLowerCase()];
          control.checked = matchingAliases
            ? matchingAliases.some((item) => normalizedValues.includes(item))
            : normalizedValues.includes(control.value.toLowerCase());
        } else if (control.name !== 'termsAccepted') {
          control.checked = Boolean(value);
        }
      } else if (control.name === 'hasChildren') {
        control.value = values.childrenAllAdults
          ? 'allAdults'
          : value === true ? 'true' : value === false ? 'false' : '';
      } else if (arrayFields.has(control.name)) {
        control.value = Array.isArray(value) ? value.join(', ') : value;
      } else {
        control.value = value;
      }
    }
    const savedLanguages = Array.isArray(values.languages) ? values.languages : [];
    const noneLanguage = profileForm.querySelector('[data-language-none]');
    if (noneLanguage && savedLanguages.length === 0) noneLanguage.checked = true;
    updateLanguageOptionAvailability();
    const hasAdditionalLanguage = profileForm.querySelector(
      '[data-language-more-options] [name="languages"]:checked',
    );
    if (hasAdditionalLanguage) {
      languageMoreOptions.hidden = false;
      languageMoreButton.setAttribute('aria-expanded', 'true');
      languageMoreButton.textContent = '− Fewer options';
    }
    updateInterestCount();
    updateRangeLabels();
    updateQuestionRangeLabels();
    syncChoiceFields();
  }

  function directStepChild(step, element) {
    let child = element;
    while (child && child.parentElement !== step) child = child.parentElement;
    return child;
  }

  function focusedFieldLabel(step, fieldName, controls) {
    const control = controls[0];
    const fieldLabel = [...step.querySelectorAll('label[for]')]
      .find((label) => label.htmlFor === control.id);
    const fieldRoot = directStepChild(step, control.closest('.choice-grid') || control);
    const choiceLabel = fieldRoot && fieldRoot.previousElementSibling
      && fieldRoot.previousElementSibling.classList.contains('choice-label')
      ? fieldRoot.previousElementSibling
      : null;
    const label = fieldLabel || choiceLabel;
    if (!label) return fieldName.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase());
    const copy = label.cloneNode(true);
    copy.querySelectorAll('.label-hint').forEach((hint) => hint.remove());
    return copy.textContent.replace(/\s+/g, ' ').trim();
  }

  function showFocusedField(stepIndex, fieldName, focusName, requestedCategory, requestedTitle) {
    const step = steps[stepIndex];
    if (!step || !fieldName) return false;
    const controls = [...step.querySelectorAll('[name]')]
      .filter((control) => control.name === fieldName && !control.dataset.choiceField);
    if (!controls.length) return false;

    const visibleRoots = new Set();
    const enhanced = choiceFields.find((entry) => entry.select.name === fieldName);
    const keep = (element) => {
      const root = element && directStepChild(step, element);
      if (root) visibleRoots.add(root);
    };
    controls.forEach((control) => {
      keep(control.closest('.choice-grid') || control.closest('label') || control);
      const label = [...step.querySelectorAll('label[for]')]
        .find((candidate) => candidate.htmlFor === control.id);
      keep(label || control.closest('label'));
    });

    if (enhanced) enhanced.controls.forEach((control) => keep(control.closest('label')));
    const firstControlRoot = directStepChild(
      step,
      controls[0].closest('.choice-grid') || controls[0].closest('label') || controls[0],
    );
    if (firstControlRoot && firstControlRoot.previousElementSibling
      && firstControlRoot.previousElementSibling.classList.contains('choice-label')) {
      keep(firstControlRoot.previousElementSibling);
    }

    if (fieldName === 'languages') {
      ['[data-language-more]', '[data-language-more-options]'].forEach((selector) => {
        const element = step.querySelector(selector);
        if (element) {
          keep(element);
          if (element.matches('[data-language-more-options]')) element.hidden = false;
        }
      });
    }
    if (fieldName === 'interests') {
      const customInterest = step.querySelector('[data-custom-interest]');
      if (customInterest) keep(customInterest.closest('.interest-entry'));
      keep(step.querySelector('[data-interest-entry-message]'));
    }

    [...step.children].forEach((child) => {
      if (child.tagName !== 'LEGEND') child.hidden = !visibleRoots.has(child);
    });
    step.classList.add('profile-focused-fieldset');

    const fieldLabel = requestedTitle || focusedFieldLabel(step, fieldName, controls);
    const categoryNames = {
      basics: 'Basics',
      goals: 'Looking for',
      lifestyle: 'Lifestyle',
      family: 'Family',
      interests: 'Interests',
      bio: 'Bio',
      career: 'Education and career',
      partner: 'Partner preferences',
    };
    focusedEditMode = true;
    document.body.classList.add('is-focused-profile-edit');
    focusedEditNav.hidden = false;
    focusedEditCategory.textContent = requestedCategory || categoryNames[focusName] || 'Profile';
    title.textContent = fieldLabel;
    description.hidden = true;
    document.title = `${fieldLabel} — Come & Get Me`;
    return true;
  }

  function updateRangeLabels(changedName) {
    const minAge = profileForm.querySelector('[name="partnerAgeMin"]');
    const maxAge = profileForm.querySelector('[name="partnerAgeMax"]');
    if (minAge && maxAge) {
      if (Number(minAge.value) > Number(maxAge.value)) {
        if (changedName === 'partnerAgeMin') maxAge.value = minAge.value;
        else minAge.value = maxAge.value;
      }
      const noAgePreference = minAge.value === '18' && maxAge.value === '100';
      ageRangeLabel.textContent = noAgePreference ? 'Any age' : `${minAge.value}–${maxAge.value}`;
      const ageMinimum = Number(minAge.min);
      const ageMaximum = Number(minAge.max);
      const span = ageMaximum - ageMinimum;
      const start = ((Number(minAge.value) - ageMinimum) / span) * 100;
      const end = ((Number(maxAge.value) - ageMinimum) / span) * 100;
      ageRangeFill.style.left = `${start}%`;
      ageRangeFill.style.right = `${100 - end}%`;
      minAge.setCustomValidity('');
      maxAge.setCustomValidity('');
    }

    const distance = profileForm.querySelector('[name="distanceKm"]');
    if (distance) distanceLabel.textContent = Number(distance.value) >= 500
      ? 'Anywhere'
      : `Within ${distance.value} km`;
  }

  profileForm.querySelectorAll('[data-age-range-slider] input[type="range"]').forEach((range) => {
    range.addEventListener('pointerdown', () => {
      profileForm.querySelectorAll('[data-age-range-slider] input[type="range"]')
        .forEach((input) => input.classList.toggle('is-active', input === range));
    });
    range.addEventListener('focus', () => range.classList.add('is-active'));
    range.addEventListener('blur', () => range.classList.remove('is-active'));
  });

  function updateQuestionRangeLabels() {
    const height = profileForm.querySelector('[name="heightCm"]');
    const relationshipLength = profileForm.querySelector('[name="longestRelationshipYears"]');
    const siblings = profileForm.querySelector('[name="siblingCount"]');
    relationshipLengthLabel.textContent = relationshipLength.dataset.touched === 'true'
      || (profile && profile.longestRelationshipYears != null)
      ? `${relationshipLength.value} ${Number(relationshipLength.value) === 1 ? 'year' : 'years'}`
      : 'Choose';
    heightLabel.textContent = height.dataset.touched === 'true' || (profile && profile.heightCm != null)
      ? formatHeightImperial(height.value)
      : 'Choose';
    siblingLabel.textContent = siblings.dataset.touched === 'true' || (profile && profile.siblingCount != null)
      ? `${siblings.value} ${Number(siblings.value) === 1 ? 'sibling' : 'siblings'}`
      : 'Choose';
  }

  function updateInterestCount() {
    if (!interestCount) return;
    const count = profileForm.querySelectorAll('[name="interests"]:checked').length;
    interestCount.textContent = `${count} selected`;
  }

  function addSavedCustomInterests(savedInterests = []) {
    const predefined = new Set(
      [...interestChoices.querySelectorAll('[name="interests"]')]
        .map((control) => control.value.toLowerCase()),
    );
    for (const interest of Array.isArray(savedInterests) ? savedInterests : []) {
      const value = String(interest).trim();
      if (value && !predefined.has(value.toLowerCase())) {
        addInterestChoice(value, false);
        predefined.add(value.toLowerCase());
      }
    }
  }

  function addInterestChoice(value, checked) {
    const label = document.createElement('label');
    label.className = 'custom-interest-choice';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'interests';
    checkbox.value = value;
    checkbox.checked = checked;
    label.append(checkbox, document.createTextNode(value));
    interestChoices.append(label);
  }

  function addCustomInterest() {
    const value = customInterestInput.value.trim();
    interestEntryMessage.textContent = '';
    if (!value) {
      interestEntryMessage.textContent = 'Enter an interest first.';
      customInterestInput.focus();
      return;
    }
    if (value.length > 30) {
      interestEntryMessage.textContent = 'Keep each interest to 30 characters or fewer.';
      customInterestInput.focus();
      return;
    }
    const options = [...interestChoices.querySelectorAll('[name="interests"]')];
    if (options.some((option) => option.value.toLowerCase() === value.toLowerCase())) {
      interestEntryMessage.textContent = 'That interest is already listed.';
      customInterestInput.focus();
      return;
    }
    if (profileForm.querySelectorAll('[name="interests"]:checked').length >= 10) {
      interestEntryMessage.textContent = 'Choose up to 10 interests.';
      customInterestInput.focus();
      return;
    }
    addInterestChoice(value, true);
    customInterestInput.value = '';
    updateInterestCount();
    refreshReview();
    scheduleAutosave();
  }

  // Keep the plan-limited photo carousel, editor controls, and order slots in sync.
  function renderPhotos() {
    photoPreviews.replaceChildren();
    photoOrderPreviews.replaceChildren();
    const urls = Array.isArray(profile && profile.photoUrls) ? [...profile.photoUrls] : [];
    const photoLimit = getPhotoLimit();
    if (!urls.length && profile && profile.photoUrl) urls.push(profile.photoUrl);
    urls.forEach((url, index) => {
      photoPreviews.append(createPhotoCard(url, index, urls.length, false));
      photoOrderPreviews.append(createPhotoCard(url, index, urls.length, true));
    });
    if (urls.length < photoLimit) {
      photoPreviews.append(createAddPhotoCard(false));
      for (let index = urls.length; index < photoLimit; index += 1) {
        photoOrderPreviews.append(createAddPhotoCard(true, index));
      }
    }
    renderPhotoDots(urls.length);
  }

  function createPhotoCard(url, index, count, orderOnly) {
    const card = document.createElement('figure');
    card.className = `profile-photo-card ${orderOnly ? 'photo-order-card' : 'photo-editor-card'}`;
    card.draggable = orderOnly;
    card.dataset.photoIndex = String(index);
    const image = document.createElement('img');
    window.CGMImages.setImageUrl(image, url, { userId: profile && profile.userId });
    image.alt = index === 0 ? 'Main profile photo' : `Profile photo ${index + 1}`;
    image.loading = 'lazy';
    if (orderOnly) {
      const editButton = document.createElement('button');
      editButton.type = 'button';
      editButton.className = 'photo-edit-image';
      editButton.dataset.photoAction = 'edit';
      editButton.dataset.photoIndex = String(index);
      editButton.setAttribute('aria-label', `Edit photo ${index + 1}`);
      editButton.append(image);
      card.append(editButton);
    } else {
      card.append(image);
    }
    const caption = document.createElement('figcaption');
    caption.textContent = index === 0 ? 'Main photo' : `Photo ${index + 1}`;
    card.append(caption);

    const controls = document.createElement('div');
    controls.className = 'profile-photo-controls';
    [['remove', 'Remove photo', false]].forEach(([action, label, disabled]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.photoAction = action;
      button.dataset.photoIndex = String(index);
      button.disabled = Boolean(disabled);
      if (action === 'remove') {
        button.className = 'photo-remove-button';
        button.textContent = '×';
      } else {
        button.className = 'photo-reorder-button';
        button.textContent = action === 'up' ? '↑' : '↓';
      }
      button.setAttribute('aria-label', `${label} ${index + 1}`);
      controls.append(button);
    });
    card.append(controls);
    if (orderOnly) {
      const reorderControls = document.createElement('div');
      reorderControls.className = 'photo-reorder-controls';
      [['up', 'Move photo up', index === 0], ['down', 'Move photo down', index === count - 1]]
        .forEach(([action, label, disabled]) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'photo-reorder-button';
          button.dataset.photoAction = action;
          button.dataset.photoIndex = String(index);
          button.disabled = Boolean(disabled);
          button.setAttribute('aria-label', `${label} ${index + 1}`);
          const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          icon.setAttribute('viewBox', '0 0 24 24');
          icon.setAttribute('aria-hidden', 'true');
          const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('d', action === 'up' ? 'm6 14 6-6 6 6' : 'm6 10 6 6 6-6');
          icon.append(path);
          button.append(icon);
          reorderControls.append(button);
        });
      card.append(reorderControls);
    }

    if (!orderOnly) {
      const crop = document.createElement('details');
      crop.className = 'profile-photo-crop';
      const cropSummary = document.createElement('summary');
      const cropIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      cropIcon.setAttribute('viewBox', '0 0 24 24');
      cropIcon.setAttribute('aria-hidden', 'true');
      const cropPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      cropPath.setAttribute('d', 'M7 3v14a2 2 0 0 0 2 2h12M3 7h14a2 2 0 0 1 2 2v12');
      cropIcon.append(cropPath);
      cropSummary.append(cropIcon, document.createTextNode('Crop'));
      crop.append(cropSummary);
      [
        ['zoom', 'Zoom', '1', '2', '0.05', '1'],
        ['x', 'Horizontal position', '0', '100', '1', '50'],
        ['y', 'Vertical position', '0', '100', '1', '50'],
      ].forEach(([name, label, min, max, step, value]) => {
        const inputLabel = document.createElement('label');
        inputLabel.textContent = label;
        const input = document.createElement('input');
        input.type = 'range';
        input.min = min;
        input.max = max;
        input.step = step;
        input.value = value;
        input.dataset.cropSetting = name;
        inputLabel.append(input);
        crop.append(inputLabel);
      });
      const cropButton = document.createElement('button');
      cropButton.type = 'button';
      cropButton.dataset.photoAction = 'crop';
      cropButton.dataset.photoIndex = String(index);
      cropButton.textContent = 'Apply crop';
      crop.append(cropButton);
      card.append(crop);
    } else {
      card.addEventListener('dragstart', (event) => {
        event.dataTransfer.setData('text/plain', String(index));
        event.dataTransfer.effectAllowed = 'move';
      });
      card.addEventListener('dragover', (event) => event.preventDefault());
      card.addEventListener('drop', (event) => {
        event.preventDefault();
        const from = Number(event.dataTransfer.getData('text/plain'));
        if (Number.isInteger(from) && from !== index) reorderPhotos(from, index);
      });
    }
    return card;
  }

  function createAddPhotoCard(orderOnly, slotIndex = null) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = orderOnly ? 'photo-order-add' : 'photo-add-more-card';
    button.dataset.photoAction = 'add';
    if (slotIndex !== null) button.dataset.photoSlot = String(slotIndex);
    button.setAttribute('aria-label', orderOnly ? `Add photo ${slotIndex + 1}` : 'Add more photos');
    const plus = document.createElement('span');
    plus.className = 'photo-add-icon';
    plus.setAttribute('aria-hidden', 'true');
    plus.textContent = '+';
    const label = document.createElement('span');
    label.textContent = orderOnly ? 'Add photo' : 'Add more photos';
    button.append(plus, label);
    if (!orderOnly) {
      const hint = document.createElement('span');
      hint.className = 'photo-add-hint';
      hint.textContent = `Up to ${getPhotoLimit()} photos`;
      button.append(hint);
    }
    return button;
  }

  function renderPhotoDots(count) {
    photoEditorDots.replaceChildren();
    for (let index = 0; index < count; index += 1) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'photo-editor-dot';
      dot.dataset.photoSlide = String(index);
      dot.setAttribute('aria-label', `Show photo ${index + 1}`);
      dot.addEventListener('click', () => {
        const card = photoPreviews.querySelector(`[data-photo-index="${index}"]`);
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      });
      photoEditorDots.append(dot);
    }
    updatePhotoDots();
  }

  function updatePhotoDots() {
    const cards = [...photoPreviews.querySelectorAll('.profile-photo-card')];
    if (!cards.length) return;
    const center = photoPreviews.getBoundingClientRect().left + photoPreviews.clientWidth / 2;
    let activeIndex = 0;
    let closestDistance = Infinity;
    cards.forEach((card, index) => {
      const bounds = card.getBoundingClientRect();
      const distance = Math.abs(bounds.left + bounds.width / 2 - center);
      if (distance < closestDistance) {
        closestDistance = distance;
        activeIndex = index;
      }
    });
    photoEditorDots.querySelectorAll('[data-photo-slide]').forEach((dot, index) => {
      if (index === activeIndex) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
  }

  function setPhotoStatus(message) {
    photoStatus.textContent = message;
    photoEditStatus.textContent = message;
    photoOrderStatus.textContent = message;
  }

  async function uploadPhotos() {
    const files = [...photosInput.files];
    if (!files.length) return;
    const photoLimit = getPhotoLimit();
    if (files.length > photoLimit || files.some((file) => file.size > 5 * 1024 * 1024
      || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))) {
      setPhotoStatus(`Choose up to ${photoLimit} JPG, PNG, or WebP photos, each no larger than 5 MB.`);
      photosInput.value = '';
      return;
    }
    const existingCount = (profile && profile.photoUrls && profile.photoUrls.length)
      || (profile && profile.photoUrl ? 1 : 0);
    if (existingCount + files.length > photoLimit) {
      const remaining = Math.max(0, photoLimit - existingCount);
      setPhotoStatus(`You can add ${remaining} more photo${remaining === 1 ? '' : 's'}.`);
      photosInput.value = '';
      return;
    }

    const body = new FormData();
    files.forEach((file) => body.append('photos', file));
    uploadingPhotos = true;
    setPhotoStatus('Uploading your photos…');
    photosInput.disabled = true;
    nextButton.disabled = true;
    try {
      const result = await request('/api/profiles/me/photos', { method: 'POST', body });
      profile = result.profile;
      renderPhotos();
      setPhotoStatus('Your photos are saved.');
      photosInput.value = '';
      if (currentStep === firstPhotoStepIndex) setStep(firstPhotoStepIndex + 1);
    } catch (error) {
      setPhotoStatus(error.message || 'We could not upload those photos.');
    } finally {
      uploadingPhotos = false;
      photosInput.disabled = false;
      nextButton.disabled = false;
    }
  }

  async function reorderPhotos(fromIndex, toIndex) {
    const count = profile && Array.isArray(profile.photoUrls) ? profile.photoUrls.length : 0;
    if (fromIndex < 0 || fromIndex >= count || toIndex < 0 || toIndex >= count) return;
    const order = Array.from({ length: count }, (_, index) => index);
    const [moved] = order.splice(fromIndex, 1);
    order.splice(toIndex, 0, moved);
    setPhotoStatus('Saving photo order…');
    try {
      const result = await request('/api/profiles/me/photos/order', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order }),
      });
      profile = result.profile;
      renderPhotos();
      setPhotoStatus('Photo order saved.');
    } catch (error) {
      setPhotoStatus(error.message || 'We could not reorder your photos.');
    }
  }

  async function removePhoto(index) {
    setPhotoStatus('Removing photo…');
    try {
      const result = await request(`/api/profiles/me/photos/${index}`, { method: 'DELETE' });
      profile = result.profile;
      renderPhotos();
      setPhotoStatus(result.warning || 'Photo removed.');
    } catch (error) {
      setPhotoStatus(error.message || 'We could not remove that photo.');
    }
  }

  async function cropPhoto(index, cropDetails, button) {
    const currentUrl = profile && profile.photoUrls && profile.photoUrls[index];
    if (!currentUrl) return;
    button.disabled = true;
    setPhotoStatus('Preparing your cropped photo…');
    let objectUrl = '';
    try {
      const imageResponse = await fetch(window.CGMImages.resolveImageUrl(currentUrl), { credentials: 'same-origin' });
      if (imageResponse.status === 401) {
        window.location.replace('/pages/login.html');
        return;
      }
      if (!imageResponse.ok) throw new Error('We could not load that photo to crop it.');
      const sourceBlob = await imageResponse.blob();
      objectUrl = URL.createObjectURL(sourceBlob);
      const image = new Image();
      image.src = objectUrl;
      await image.decode();
      const sourceSize = Math.min(image.naturalWidth, image.naturalHeight);
      const zoom = Number(cropDetails.querySelector('[data-crop-setting="zoom"]').value);
      const cropSize = sourceSize / zoom;
      const horizontal = Number(cropDetails.querySelector('[data-crop-setting="x"]').value) / 100;
      const vertical = Number(cropDetails.querySelector('[data-crop-setting="y"]').value) / 100;
      const sourceX = (image.naturalWidth - cropSize) * horizontal;
      const sourceY = (image.naturalHeight - cropSize) * vertical;
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 1024;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('We could not edit this photo here. Choose another photo or try again.');
      context.drawImage(image, sourceX, sourceY, cropSize, cropSize, 0, 0, 1024, 1024);
      const croppedBlob = await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('We could not prepare the cropped photo.'));
        }, 'image/jpeg', 0.9);
      });
      const formData = new FormData();
      formData.append('photo', new File([croppedBlob], `profile-crop-${index}.jpg`, { type: 'image/jpeg' }));
      const response = await fetch(`/api/profiles/me/photos/${index}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        body: formData,
      });
      const result = await response.json();
      if (response.status === 401) {
        window.location.replace('/pages/login.html');
        return;
      }
      if (!response.ok) throw new Error(result.error || 'We could not save the cropped photo.');
      profile = result.profile;
      renderPhotos();
      setPhotoStatus(result.warning || 'Your cropped photo is saved.');
    } catch (error) {
      setPhotoStatus(error.message || 'We could not crop that photo.');
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      button.disabled = false;
    }
  }

  function refreshReview() {
    if (!review) return;
    const values = { ...(profile || {}), ...buildStepPayload(partnerPreferencesStepIndex) };
    const sections = [
      ['About you', [
        ['Name', account && account.name],
        ['Age', values.birthDate ? calculateAge(values.birthDate) : ''],
        ['Gender', values.gender],
        ['City', values.city],
        ['Country', values.country],
        ['Background', values.ethnicity],
        ['Languages', values.languages],
        ['Height', values.heightCm ? formatHeightImperial(values.heightCm) : ''],
        ['Body type', values.bodyType],
        ['Eye color', values.eyeColor],
        ['Hair color', values.hairColor],
        ['Siblings', values.siblingCount == null ? '' : values.siblingCount],
        ['Birth order', values.birthOrder],
      ]],
      ['Looking for', [
        ['Intentions', values.relationshipGoals],
        ['Interested in', values.interestedIn],
        ['Relationship status', values.relationshipStatus],
      ]],
      ['Your story', [
        ['Headline', values.headline],
        ['About me', values.bio],
        ['A favorite topic', values.talkAbout],
        ['Interests', values.interests],
      ]],
      ['Your preferences', [
        ['Age range', values.partnerAgeMin || values.partnerAgeMax
          ? `${values.partnerAgeMin || 18}–${values.partnerAgeMax || 100}`
          : 'No preference'],
        ['Distance', values.distanceKm
          ? Number(values.distanceKm) >= 500 ? 'Anywhere' : `${values.distanceKm} km`
          : 'No preference'],
        ['Would date smokers', values.preferredSmoking],
        ['Would date someone with children', values.dateOthersWithChildren],
        ['What matters most in a partner', values.partnerQualities],
        ['Education', values.educationLevel],
        ['Occupation', values.occupation],
        ['Profile photos', profile && profile.photoUrls ? profile.photoUrls.length : 0],
        ['Face verification', verificationState.faceVerified ? 'Verified' : 'Not verified'],
      ]],
    ];
    review.replaceChildren();
    sections.forEach(([heading, items]) => {
      const section = document.createElement('section');
      const titleElement = document.createElement('h3');
      titleElement.textContent = heading;
      section.append(titleElement);
      const list = document.createElement('dl');
      items.forEach(([label, rawValue]) => {
        const value = Array.isArray(rawValue) ? rawValue.join(', ') : rawValue;
        if (value === undefined || value === null || value === '') return;
        const term = document.createElement('dt');
        term.textContent = label;
        const descriptionElement = document.createElement('dd');
        descriptionElement.textContent = String(value);
        list.append(term, descriptionElement);
      });
      section.append(list);
      review.append(section);
    });
  }

  async function loadProfile() {
    let draft = null;
    try {
      const savedDraft = sessionStorage.getItem('signupProfileDraft');
      if (savedDraft) draft = JSON.parse(savedDraft);
    } catch {
      sessionStorage.removeItem('signupProfileDraft');
      profileMessage.textContent = 'An older saved draft could not be restored.';
    }

    const profileResponse = await fetch('/api/profiles/me', { credentials: 'same-origin' });
    if (profileResponse.status === 401) {
      window.location.replace('/pages/login.html');
      return;
    }
    if (profileResponse.status !== 404 && !profileResponse.ok) {
      throw new Error('We could not load your profile. Please refresh to try again.');
    }
    if (profileResponse.ok) {
      const result = await profileResponse.json();
      profile = result.profile;
      const profileValues = { ...draft, ...profile };
      if ((!Array.isArray(profileValues.languages) || !profileValues.languages.length)
        && profileValues.secondLanguage
        && profileValues.secondLanguage !== 'None') {
        profileValues.languages = [profileValues.secondLanguage];
      }
      populateProfileFields(profileValues);
    } else {
      populateProfileFields(draft || {});
    }
    document.dispatchEvent(new CustomEvent('profile:loaded', {
      detail: { country: (profile && profile.country) || (draft && draft.country) || '' },
    }));

    const accountResponse = await fetch('/api/profiles/me/account', { credentials: 'same-origin' });
    if (!accountResponse.ok) {
      throw new Error('We could not load your account details. Please refresh to try again.');
    }
    const accountResult = await accountResponse.json();
    account = accountResult.user;
    try {
      const settingsResponse = await fetch('/api/platform/settings', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!settingsResponse.ok) throw new Error('Photo navigation settings could not be loaded.');
      const settingsResult = await settingsResponse.json();
      showPhotoNavigationToMembers = settingsResult.settings.showPhotoNavigationToMembers !== false;
    } catch (error) {
      console.warn('Photo navigation remains visible because its display setting could not be loaded.', error);
    }
    await identityWizard.refreshIdentityStatus();
    profileLoaded = true;
    renderPhotos();
    refreshReview();
    const storedStep = profile && profile.onboardingComplete === false
      ? Number(profile.onboardingStep) || 2
      : 2;
    const savedStep = storedStep;
    let resumeStep = Math.min(
      steps.length - 1,
      Math.max(0, savedStep - profileProgressOffset),
    );
    if (profile && profile.onboardingComplete === false
      && !['relationshipStatus', 'eyeColor', 'hairColor', 'bodyType'].every((field) => (
        typeof profile[field] === 'string' && profile[field].trim()
      ))
      && resumeStep > 1) resumeStep = 1;
    if (resumeStep === phoneCodeStepIndex && !verificationState.phoneVerified) {
      resumeStep = phoneNumberStepIndex;
    }
    const requestedFocus = new URLSearchParams(window.location.search).get('focus');
    const requestedField = new URLSearchParams(window.location.search).get('field');
    const requestedTitle = new URLSearchParams(window.location.search).get('title');
    const focusedStep = profileEditFocusSteps[requestedFocus];
    const initialStep = new URLSearchParams(window.location.search).get('resume') === '1'
      ? 0
      : requestedFocus === 'photos'
      ? verificationState.phoneEnabled && !verificationState.phoneVerified
        ? phoneNumberStepIndex
        : firstPhotoStepIndex
      : Number.isInteger(focusedStep) ? focusedStep : resumeStep;
    setStep(initialStep);
    const requestedCategory = new URLSearchParams(window.location.search).get('category');
    if (requestedField && !showFocusedField(
      initialStep,
      requestedField,
      requestedFocus,
      requestedCategory,
      requestedTitle,
    )) {
      throw new Error('That profile detail could not be opened for editing. Please return to your profile and try again.');
    }
    const showWelcome = new URLSearchParams(window.location.search).get('setup') === '1'
      && (!profile || (profile.onboardingComplete === false && savedStep <= 2));
    const showCompleted = new URLSearchParams(window.location.search).get('setup') === '1'
      && profile && profile.onboardingComplete === true;
    if (showWelcome) {
      progressBlock.hidden = true;
      dashboardHeading.hidden = true;
      profileForm.hidden = true;
      welcome.hidden = false;
    } else if (showCompleted) {
      progressBlock.hidden = true;
      dashboardHeading.hidden = true;
      profileForm.hidden = true;
      completedPanel.hidden = false;
    } else {
      profileForm.hidden = false;
      if (profile) sessionStorage.removeItem('signupProfileDraft');
    }
  }

  welcomeStart.addEventListener('click', () => {
    welcome.hidden = true;
    progressBlock.hidden = false;
    dashboardHeading.hidden = false;
    profileForm.hidden = false;
  });
  completedStart.addEventListener('click', () => {
    window.location.assign('/pages/app.html?section=meet_me');
  });
  backButton.addEventListener('click', moveBack);
  focusedEditBack.addEventListener('click', async (event) => {
    if (!focusedEditMode) return;
    event.preventDefault();
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    focusedEditBack.setAttribute('aria-busy', 'true');
    try {
      if (focusedEditDirty) await saveStep(currentStep);
      window.location.assign(focusedEditBack.href);
    } catch (error) {
      profileMessage.textContent = error.message || 'We could not save your change. Please try again.';
    } finally {
      focusedEditBack.removeAttribute('aria-busy');
    }
  });
  nextButton.addEventListener('click', () => moveForward(false));
  photosInput.addEventListener('change', uploadPhotos);
  addPhotosButton.addEventListener('click', () => photosInput.click());
  photoPreviews.addEventListener('scroll', () => requestAnimationFrame(updatePhotoDots), { passive: true });
  addInterestButton.addEventListener('click', addCustomInterest);
  customInterestInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addCustomInterest();
    }
  });
  function handlePhotoAction(event) {
    const button = event.target.closest('[data-photo-action]');
    if (!button) return;
    if (button.dataset.photoAction === 'add') {
      photosInput.click();
      return;
    }
    const index = Number(button.dataset.photoIndex);
    if (button.dataset.photoAction === 'remove') removePhoto(index);
    if (button.dataset.photoAction === 'up') reorderPhotos(index, index - 1);
    if (button.dataset.photoAction === 'down') reorderPhotos(index, index + 1);
    if (button.dataset.photoAction === 'crop') cropPhoto(index, button.closest('details'), button);
    if (button.dataset.photoAction === 'edit') editPhoto(index);
  }
  photoPreviews.addEventListener('click', handlePhotoAction);
  photoOrderPreviews.addEventListener('click', handlePhotoAction);

  enhanceChoiceFields();
  identityWizard = createIdentityWizard(profileForm, {
    request,
    onBackToProfile: moveBack,
    onContinue: () => moveForward(),
    onStatusChange: onIdentityStatusChange,
  });
  document.addEventListener('phone-verification:code-sent', () => {
    if (currentStep === phoneNumberStepIndex) {
      advanceAfterPhone(phoneCodeStepIndex, phoneCodeStepIndex + profileProgressOffset);
    }
  });
  document.addEventListener('phone-verification:verified', () => {
    verificationState.phoneVerified = true;
    refreshReview();
    if ([phoneNumberStepIndex, phoneCodeStepIndex].includes(currentStep)) {
      advanceAfterPhone(firstPhotoStepIndex, firstPhotoStepIndex + profileProgressOffset);
    }
  });
  document.addEventListener('phone-verification:change-number', () => {
    if (currentStep === phoneCodeStepIndex) setStep(phoneNumberStepIndex);
  });
  profileForm.querySelector('[data-phone-back-to-details]').addEventListener('click', moveBack);
  languageMoreButton.addEventListener('click', () => {
    const expanded = languageMoreButton.getAttribute('aria-expanded') === 'true';
    languageMoreOptions.hidden = expanded;
    languageMoreButton.setAttribute('aria-expanded', String(!expanded));
    languageMoreButton.textContent = expanded ? '+ More options' : '− Fewer options';
  });
  profileForm.addEventListener('input', handleAnswerChange);
  profileForm.addEventListener('change', handleAnswerChange);
  window.addEventListener('pagehide', flushPendingAutosave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingAutosave();
  });

  profileForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (currentStep !== steps.length - 1 || !validateStep(currentStep)) return;
    const terms = profileForm.querySelector('[name="termsAccepted"]');
    const pledge = profileForm.querySelector('[name="communityPledgeAccepted"]');
    if (!terms.checked || !pledge.checked) {
      setStep(communityPromiseStepIndex);
      validateStep(communityPromiseStepIndex);
      return;
    }
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    submitButton.disabled = true;
    profileMessage.textContent = '';
    try {
      await saveChain.catch(() => {});
      const result = await request('/api/profiles/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...buildStepPayload(currentStep),
          termsAccepted: Boolean(profileForm.querySelector('[name="termsAccepted"]').checked),
          communityPledgeAccepted: Boolean(profileForm.querySelector('[name="communityPledgeAccepted"]').checked),
          onboardingComplete: true,
        }),
      });
      profile = result.profile;
      sessionStorage.removeItem('signupProfileDraft');
      progressBlock.hidden = true;
      dashboardHeading.hidden = true;
      profileForm.hidden = true;
      completedPanel.hidden = false;
    } catch (error) {
      profileMessage.textContent = error.message || 'We could not finish your profile. Please try again.';
    } finally {
      submitButton.disabled = false;
    }
  });

  const logoutButton = document.querySelector('[data-logout]');
  if (logoutButton) {
    logoutButton.addEventListener('click', async () => {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    autosaveTimer = null;
      logoutButton.disabled = true;
      try {
        await saveStep(currentStep, currentStep + profileProgressOffset);
        await saveChain;
        const response = await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
        });
        if (!response.ok) throw new Error('We could not sign you out. Please try again.');
        window.CGMPageState?.clearTransientState();
        window.location.assign('/');
      } catch (error) {
        profileMessage.textContent = error.message || 'We could not save your progress before signing out.';
        logoutButton.disabled = false;
      }
    });
  }

  setStep(0);
  loadProfile().catch((error) => {
    profileLoaded = false;
    welcome.hidden = true;
    progressBlock.hidden = false;
    dashboardHeading.hidden = false;
    profileForm.hidden = false;
    profileMessage.textContent = error.message || 'We could not load your profile.';
  });
}
