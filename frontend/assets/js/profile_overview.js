// Loads the signed-in member's saved profile for editing and public-preview tabs.
(() => {
  const section = document.querySelector('[data-profile-section]');
  if (!section) return;
  const FREE_PROFILE_PHOTO_LIMIT = 3;
  const TOTAL_PROFILE_PHOTO_SLOTS = 6;

  const editContent = section.querySelector('[data-profile-edit-content]');
  const previewPanel = section.querySelector('[data-profile-preview-panel]');
  const editPanel = section.querySelector('[data-profile-edit-panel]');
  const profileTabs = section.querySelector('.profile-view-tabs');
  const profileTitle = section.querySelector('#profile-view-title');
  const publicProfileMenu = document.querySelector('[data-public-profile-menu]');
  const sectionHeading = document.querySelector('[data-section-title]');
  const tabs = [...section.querySelectorAll('[data-profile-tab]')];
  const status = section.querySelector('[data-profile-status]');
  const publicStatus = section.querySelector('[data-public-profile-status]');
  const addPhotoLink = section.querySelector('[data-profile-add-photo]');
  const addPhotosShortcut = section.querySelector('[data-profile-home-add-photos]');
  const homePhoto = section.querySelector('[data-profile-home-photo]');
  const homeName = section.querySelector('[data-profile-home-name]');
  const homeVerification = section.querySelector('[data-profile-home-verification]');
  const homeVerificationMark = section.querySelector('[data-profile-home-verification-mark]');
  const photoManager = document.querySelector('[data-profile-photo-manager]');
  const photoManagerClose = photoManager && photoManager.querySelector('[data-photo-manager-close]');
  const photoManagerSavedHeading = photoManager && photoManager.querySelector('[data-photo-manager-saved-heading]');
  const photoManagerSaved = photoManager && photoManager.querySelector('[data-photo-manager-saved]');
  const photoManagerEmpty = photoManager && photoManager.querySelector('[data-photo-manager-empty]');
  const photoManagerInput = photoManager && photoManager.querySelector('[data-photo-manager-input]');
  const photoManagerLimit = photoManager && photoManager.querySelector('[data-photo-manager-limit]');
  const photoManagerStatus = photoManager && photoManager.querySelector('[data-photo-manager-status]');
  const photoManagerChoose = photoManager && photoManager.querySelector('[data-photo-manager-choose]');
  const photoManagerSave = photoManager && photoManager.querySelector('[data-photo-manager-save]');
  const logoutButton = section.querySelector('[data-profile-logout]');
  const placeholderPhoto = '/assets/images/profile_placeholder.svg';
  let biographyControls = [];
  let loading = false;
  let currentProfile = null;
  let currentUser = null;
  let membershipPlan = 'free';
  let photoManagerOrder = null;
  let requestedPhotoSlot = null;
  let photoPreviewUrls = [];
  let photoManagerBusy = false;

  function calculateAge(value) {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    const today = new Date();
    let age = today.getUTCFullYear() - date.getUTCFullYear();
    if (today.getUTCMonth() < date.getUTCMonth()
      || (today.getUTCMonth() === date.getUTCMonth() && today.getUTCDate() < date.getUTCDate())) {
      age -= 1;
    }
    return age >= 18 && age <= 100 ? String(age) : '';
  }

  function formatHeight(value) {
    const centimeters = Number(value);
    if (!Number.isFinite(centimeters) || centimeters <= 0) return '';
    const totalInches = Math.round(centimeters / 2.54);
    return `${Math.floor(totalInches / 12)}' ${totalInches % 12}" (${Math.round(centimeters)} cm)`;
  }

  function formatHasChildren(profile) {
    if (profile.childrenAllAdults === true) return 'All kids are over 18';
    if (profile.hasChildren === true) return 'Yes';
    if (profile.hasChildren === false) return 'No';
    return '';
  }

  function formatWantsChildren(value) {
    if (value === 'Yes') return 'Wants kids';
    if (value === 'No') return 'Does not want kids';
    return value || '';
  }

  function formatRelationshipLength(value) {
    const years = Number(value);
    if (!Number.isFinite(years) || years <= 0) return '';
    if (years > 10) return 'Over 10 years';
    return `${years} ${years === 1 ? 'year' : 'years'}`;
  }

  function formatBirthOrder(profile) {
    const birthOrder = String(profile.birthOrder || '').trim();
    if (!birthOrder) return '';
    if (birthOrder === 'Only child') return "I'm an only child";
    const descriptors = {
      Oldest: 'the oldest',
      Second: 'the second',
      Middle: 'in the middle',
      Youngest: 'the youngest',
    };
    const descriptor = descriptors[birthOrder] || birthOrder.toLowerCase();
    const siblingCount = Number(profile.siblingCount);
    if (Number.isInteger(siblingCount) && siblingCount > 0) {
      return `I'm ${descriptor} of ${siblingCount + 1} kids`;
    }
    return `I'm ${descriptor}`;
  }

  function formatDatePreference(value, { no, yes }) {
    if (!value) return '';
    if (value === 'No') return no;
    if (value === 'Yes') return yes;
    return value;
  }

  function zodiacSign(value) {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    if ((month === 12 && day >= 22) || (month === 1 && day <= 19)) return 'Capricorn';
    if ((month === 1 && day >= 20) || (month === 2 && day <= 18)) return 'Aquarius';
    if ((month === 2 && day >= 19) || (month === 3 && day <= 20)) return 'Pisces';
    if ((month === 3 && day >= 21) || (month === 4 && day <= 19)) return 'Aries';
    if ((month === 4 && day >= 20) || (month === 5 && day <= 20)) return 'Taurus';
    if ((month === 5 && day >= 21) || (month === 6 && day <= 20)) return 'Gemini';
    if ((month === 6 && day >= 21) || (month === 7 && day <= 22)) return 'Cancer';
    if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) return 'Leo';
    if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) return 'Virgo';
    if ((month === 9 && day >= 23) || (month === 10 && day <= 22)) return 'Libra';
    if ((month === 10 && day >= 23) || (month === 11 && day <= 21)) return 'Scorpio';
    return 'Sagittarius';
  }

  function list(value) {
    if (!Array.isArray(value)) return [];
    return value.map((item) => String(item || '').trim()).filter(Boolean);
  }

  function appendValue(container, label, value) {
    const values = Array.isArray(value) ? list(value) : [String(value || '').trim()].filter(Boolean);
    if (!values.length) return false;

    const row = document.createElement('div');
    row.className = 'profile-detail-row';
    const term = document.createElement('h4');
    term.textContent = label;
    row.append(term);
    if (values.length > 1 || Array.isArray(value)) {
      const chips = document.createElement('div');
      chips.className = 'profile-detail-chips';
      values.forEach((item) => {
        const chip = document.createElement('span');
        chip.textContent = item;
        chips.append(chip);
      });
      row.append(chips);
    } else {
      const description = document.createElement('p');
      description.textContent = values[0];
      row.append(description);
    }
    container.append(row);
    return true;
  }

  function profileSections(profile) {
    const location = [profile.city, profile.region].filter((value) => (
      typeof value === 'string' && value.trim()
    )).map((value) => value.trim()).join(', ');
    const hasAgePreference = (profile.partnerAgeMin != null && profile.partnerAgeMin !== '')
      || (profile.partnerAgeMax != null && profile.partnerAgeMax !== '');
    const ageRange = hasAgePreference
      ? `${Number(profile.partnerAgeMin) || 18}–${Number(profile.partnerAgeMax) || 100}`
      : '';
    const years = Number(profile.longestRelationshipYears);
    const siblings = Number(profile.siblingCount);
    return [
      {
        title: 'Basics',
        fields: [
          ['Age', calculateAge(profile.birthDate)],
          ['Location', location],
          ['Height', formatHeight(profile.heightCm)],
          ['Gender', profile.genderShown === false ? '' : profile.gender],
          ['Relationship status', profile.relationshipStatus],
          ['Ethnicity', profile.ethnicity],
          ['Body type', profile.bodyType],
          ['Eye color', profile.eyeColor],
          ['Hair color', profile.hairColor],
          ['Languages', profile.languages],
          ['Country of origin', profile.countryOfOrigin],
          ['Siblings', profile.siblingCount != null && Number.isFinite(siblings) && siblings >= 0 ? String(siblings) : ''],
          ['Birth order', profile.birthOrder],
        ],
      },
      {
        title: 'About me',
        fields: [
          ['About me', profile.bio],
          ['A favorite topic', profile.talkAbout],
          ['My personality', profile.personalityDescription],
          ['What makes me happy', profile.whatMakesHappy],
          ['My ideal weekend', profile.idealWeekend],
          ['Social style', profile.socialPreference],
          ['Romantic side', profile.romantic],
          ['Going out or staying in', profile.goingOutPreference],
        ],
      },
      {
        title: 'Looking for',
        fields: [
          ['Relationship goals', profile.relationshipGoals],
          ['Interested in', profile.interestedIn],
          ['Preferred age range', ageRange],
          ['What I value in a partner', profile.partnerQualities],
          ['Relationship priorities', profile.relationshipPriorities],
          ['Partner personality', profile.partnerPersonality],
        ],
      },
      {
        title: 'Lifestyle',
        fields: [
          ['Exercise', profile.exercise],
          ['Pets', profile.pets],
          ['Want children', profile.wantsChildren],
          ['Vehicle ownership', profile.vehicleOwnership],
          ['Longest relationship', Number.isFinite(years) && years > 0 ? `${years} years` : ''],
        ],
      },
      {
        title: 'Interests',
        fields: [
          ['Things I enjoy', profile.interests],
          ['Personality types', profile.personalityTypes],
        ],
      },
      {
        title: 'Education and career',
        fields: [
          ['Education', profile.educationLevel],
          ['Occupation', profile.occupation],
          ['Industry', profile.industry],
        ],
      },
    ];
  }

  function appendPhotoGallery(container, profile) {
    const gallery = document.createElement('div');
    gallery.className = 'profile-preview-photos';
    gallery.setAttribute('aria-label', 'Profile photos');
    const photos = Array.isArray(profile.photoUrls) ? profile.photoUrls.filter(Boolean) : [];
    if (!photos.length && profile.photoUrl) photos.push(profile.photoUrl);
    const photoSources = photos.length ? photos : [placeholderPhoto];

    photoSources.forEach((source, index) => {
      const card = document.createElement('figure');
      card.className = `profile-preview-photo${source === placeholderPhoto ? ' is-placeholder' : ''}`;
      const photoButton = document.createElement('button');
      photoButton.className = 'profile-preview-photo-button';
      photoButton.type = 'button';
      photoButton.disabled = source === placeholderPhoto;
      photoButton.setAttribute('aria-label', `View profile photo ${index + 1} full size`);
      const image = document.createElement('img');
      image.alt = source === placeholderPhoto ? 'No profile photo added' : `Profile photo ${index + 1}`;
      image.loading = 'lazy';
      window.CGMImages.setImageUrl(image, source, {
        userId: profile.userId,
        fallback: placeholderPhoto,
        onError: () => {
          card.classList.add('is-placeholder');
          photoButton.disabled = true;
        },
      });
      photoButton.append(image);
      photoButton.addEventListener('click', () => {
        window.CGMProfilePhotoViewer.open(photoSources, index);
      });
      card.append(photoButton);
      gallery.append(card);
    });
    container.append(gallery);
  }

  function appendPreviewFact(container, label, value, icon) {
    if (!value) return false;
    const fact = document.createElement('div');
    fact.className = 'profile-preview-fact';
    fact.setAttribute('aria-label', `${label}: ${value}`);
    fact.append(createProfileIcon(icon, 'profile-preview-fact-icon'));
    const text = document.createElement('span');
    text.textContent = value;
    fact.append(text);
    container.append(fact);
    return true;
  }

  function appendPreviewRow(container, label, value, icon) {
    const values = Array.isArray(value) ? list(value) : [String(value || '').trim()].filter(Boolean);
    if (!values.length) return false;
    const row = document.createElement('div');
    row.className = 'profile-preview-row';
    row.setAttribute('aria-label', `${label}: ${values.join(', ')}`);
    row.append(createProfileIcon(icon, 'profile-preview-row-icon'));
    const content = document.createElement('span');
    content.className = 'profile-preview-row-value';
    content.textContent = values.join(', ');
    row.append(content);
    container.append(row);
    return true;
  }

  function appendPreviewChips(container, values, className) {
    const items = list(values);
    if (!items.length) return false;
    const chips = document.createElement('div');
    chips.className = className;
    items.forEach((item) => {
      const chip = document.createElement('span');
      chip.textContent = item;
      chips.append(chip);
    });
    container.append(chips);
    return true;
  }

  function appendBioAttribute(container, label, value, suffix, icon) {
    const textValue = String(value || '').trim();
    if (!textValue) return false;
    const attribute = document.createElement('div');
    attribute.className = 'profile-preview-bio-attribute';
    attribute.setAttribute('aria-label', `${label}: ${textValue}`);
    attribute.append(createProfileIcon(icon, 'profile-preview-bio-icon'));
    const text = document.createElement('span');
    text.textContent = `${textValue} ${suffix}`;
    attribute.append(text);
    container.append(attribute);
    return true;
  }

  function appendLifestyleValue(container, label, value, icon) {
    const textValue = String(value || '').trim();
    if (!textValue) return false;
    const item = document.createElement('div');
    item.className = 'profile-preview-lifestyle-value';
    item.setAttribute('aria-label', `${label}: ${textValue}`);
    item.append(createProfileIcon(icon, 'profile-preview-lifestyle-icon'));
    const text = document.createElement('span');
    text.textContent = textValue;
    item.append(text);
    container.append(item);
    return true;
  }

  function formatPetTag(value) {
    const pets = String(value || '').trim();
    if (!pets) return '';
    if (pets.toLowerCase() === 'no') return 'No pets';
    if (pets.toLowerCase() === 'cat and dog') return 'Have a cat and dog';
    if (pets.toLowerCase() === 'other') return 'Have other pets';
    if (pets.toLowerCase() === 'birds') return 'Have birds';
    return `Have a ${pets.toLowerCase()}`;
  }

  function formatPersonalityTag(value) {
    const personality = String(value || '').trim();
    if (!personality) return '';
    if (personality.toLowerCase() === 'adventurer') return "I'm an adventurer";
    return personality;
  }

  function buildLifestyleTags(profile) {
    const tags = [];
    if (list(profile.personalityTypes).some((value) => value.toLowerCase() === 'ambitious')) {
      tags.push("I'm ambitious");
    }
    if (profile.childrenAllAdults === true) tags.push('Kids are over 18');
    else if (profile.hasChildren === false) tags.push("Don't have kids");
    else if (profile.hasChildren === true) tags.push('Have kids');
    if (profile.wantsChildren === 'Yes') tags.push('I want kids');
    else if (profile.wantsChildren === 'No') tags.push("I don't want kids");
    else if (profile.wantsChildren === 'Undecided') tags.push('Undecided about kids');
    return tags;
  }

  function buildMoreAboutTags(profile) {
    const tags = [zodiacSign(profile.birthDate), formatPetTag(profile.pets)];
    tags.push(...list(profile.personalityTypes)
      .filter((value) => value.toLowerCase() !== 'ambitious')
      .map(formatPersonalityTag));
    if (profile.vehicleOwnership === 'Yes') tags.push('I own a car');
    else if (profile.vehicleOwnership === 'No') tags.push('No car');
    const secondLanguage = String(profile.secondLanguage || '').trim()
      || list(profile.languages)[1] || '';
    if (secondLanguage && secondLanguage !== 'None') tags.push(`I speak ${secondLanguage}`);
    const relationshipLength = formatRelationshipLength(profile.longestRelationshipYears);
    if (relationshipLength) tags.push(`Longest relationship: ${relationshipLength}`);
    if (profile.exercise) tags.push(`Exercise: ${profile.exercise}`);
    return tags.filter(Boolean);
  }

  function createSiblingIllustration() {
    const illustration = document.createElement('div');
    illustration.className = 'profile-preview-sibling-illustration';
    illustration.setAttribute('aria-hidden', 'true');
    [
      { color: '#e98c83', filled: true },
      { color: '#aeb0b6', filled: false },
    ].forEach(({ color, filled }) => {
      const person = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      person.setAttribute('viewBox', '0 0 24 52');
      person.classList.add('profile-preview-sibling-person');
      const head = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      head.setAttribute('cx', '12');
      head.setAttribute('cy', '7');
      head.setAttribute('r', '5');
      head.setAttribute('fill', filled ? color : 'none');
      head.setAttribute('stroke', color);
      head.setAttribute('stroke-width', '2');
      const body = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      body.setAttribute('d', 'M7 15h10a3 3 0 0 1 3 3v16a3 3 0 0 1-3 3h-1v13h-4V37h-1v13H7V37H6a3 3 0 0 1-3-3V18a3 3 0 0 1 4-3Z');
      body.setAttribute('fill', filled ? color : 'none');
      body.setAttribute('stroke', color);
      body.setAttribute('stroke-width', '2');
      body.setAttribute('stroke-linejoin', 'round');
      person.append(head, body);
      illustration.append(person);
    });
    return illustration;
  }

  function appendEditablePhotoGallery(container, profile) {
    const photoSection = document.createElement('section');
    photoSection.className = 'profile-editor-photo-section';
    photoSection.setAttribute('aria-labelledby', 'profile-editor-photo-heading');
    const toolbar = document.createElement('div');
    toolbar.className = 'profile-editor-photo-toolbar';
    const heading = document.createElement('h3');
    heading.id = 'profile-editor-photo-heading';
    heading.textContent = 'Photos';
    const photos = Array.isArray(profile.photoUrls) ? profile.photoUrls.filter(Boolean) : [];
    if (!photos.length && profile.photoUrl) photos.push(profile.photoUrl);
    const editPhotos = document.createElement('button');
    editPhotos.className = 'profile-editor-photo-action';
    editPhotos.type = 'button';
    editPhotos.dataset.photoManagerOpen = 'true';
    editPhotos.setAttribute('aria-label', photos.length ? 'Edit photos' : 'Add a photo');
    editPhotos.append(document.createTextNode(photos.length ? 'Edit photos' : 'Add a photo'));
    editPhotos.append(createProfileIcon('edit', 'profile-editor-photo-edit-icon'));
    toolbar.append(heading, editPhotos);

    const gallery = document.createElement('div');
    gallery.className = 'profile-editor-photo-gallery';
    gallery.setAttribute('role', 'group');
    gallery.setAttribute('aria-label', 'Profile photos');
    const photoSources = photos.length ? photos : [placeholderPhoto];

    photoSources.forEach((source, index) => {
      const card = document.createElement('figure');
      card.className = `profile-editor-photo${source === placeholderPhoto ? ' is-placeholder' : ''}`;
      const photoButton = document.createElement('button');
      photoButton.className = 'profile-editor-photo-button';
      photoButton.type = 'button';
      photoButton.disabled = source === placeholderPhoto;
      photoButton.setAttribute('aria-label', `View profile photo ${index + 1} full size`);
      const image = document.createElement('img');
      image.alt = source === placeholderPhoto ? 'No profile photo added' : `Profile photo ${index + 1}`;
      image.loading = 'lazy';
      window.CGMImages.setImageUrl(image, source, {
        userId: profile.userId,
        fallback: placeholderPhoto,
        onError: () => {
          card.classList.add('is-placeholder');
          photoButton.disabled = true;
        },
      });
      photoButton.append(image);
      photoButton.addEventListener('click', () => {
        window.CGMProfilePhotoViewer.open(photoSources, index);
      });
      card.append(photoButton);
      gallery.append(card);
    });
    photoSection.append(toolbar, gallery);
    container.append(photoSection);
  }

  function getProfilePhotoUrls(profile = currentProfile) {
    const photos = Array.isArray(profile && profile.photoUrls)
      ? profile.photoUrls.filter(Boolean)
      : [];
    if (!photos.length && profile && profile.photoUrl) photos.push(profile.photoUrl);
    return photos;
  }

  function clearPhotoPreviewUrls() {
    photoPreviewUrls.forEach((url) => window.URL.revokeObjectURL(url));
    photoPreviewUrls = [];
  }

  function getPhotoManagerItems() {
    const photos = getProfilePhotoUrls();
    if (!photoManagerOrder) {
      return [
        ...photos.map((source, savedIndex) => ({ type: 'saved', savedIndex, source })),
        ...Array(Math.max(0, TOTAL_PROFILE_PHOTO_SLOTS - photos.length)).fill(null),
      ];
    }
    return photoManagerOrder.map((item) => {
      if (!item || item.type !== 'saved') return item;
      return { ...item, source: photos[item.savedIndex] || '' };
    });
  }

  function ensurePhotoManagerOrder() {
    if (!photoManagerOrder) photoManagerOrder = getPhotoManagerItems();
    return photoManagerOrder;
  }

  function getPendingPhotoCount(items = getPhotoManagerItems()) {
    return items.filter((item) => item && item.type === 'pending').length;
  }

  function setPhotoManagerStatus(message, isError = false) {
    if (!photoManagerStatus) return;
    photoManagerStatus.textContent = message;
    photoManagerStatus.classList.toggle('is-error', isError);
  }

  function renderPhotoManager() {
    if (!photoManager || !photoManagerSaved) return;
    clearPhotoPreviewUrls();
    const photos = getProfilePhotoUrls();
    const items = getPhotoManagerItems();
    photoManagerSaved.replaceChildren();
    const photoLimit = membershipPlan === 'premium'
      ? TOTAL_PROFILE_PHOTO_SLOTS
      : FREE_PROFILE_PHOTO_LIMIT;
    items.forEach((item, index) => {
      if (item) {
        const card = document.createElement('figure');
        card.className = 'profile-photo-manager-card';
        card.dataset.photoManagerItemIndex = String(index);
        const image = document.createElement('img');
        if (item.type === 'pending') {
          card.classList.add('is-pending');
          const previewUrl = window.URL.createObjectURL(item.file);
          photoPreviewUrls.push(previewUrl);
          image.src = previewUrl;
          image.alt = `Selected profile photo ${index + 1}`;
        } else {
          window.CGMImages.setImageUrl(image, item.source, { userId: currentProfile.userId });
          image.alt = `Profile photo ${index + 1}`;
        }
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'profile-photo-manager-remove';
        if (item.type === 'pending') {
          remove.dataset.photoManagerRemovePending = String(index);
          remove.setAttribute('aria-label', `Remove selected photo ${index + 1}`);
        } else {
          remove.dataset.photoManagerRemoveSaved = String(item.savedIndex);
          remove.setAttribute('aria-label', `Remove profile photo ${index + 1}`);
        }
        remove.textContent = '×';
        card.append(image, remove);
        photoManagerSaved.append(card);
        return;
      }

      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = 'profile-photo-manager-card profile-photo-manager-empty-slot';
      slot.dataset.photoManagerSlotIndex = String(index);
      const premiumOnly = membershipPlan !== 'premium' && index >= FREE_PROFILE_PHOTO_LIMIT;
      if (premiumOnly) {
        slot.classList.add('profile-photo-manager-premium-slot');
        slot.disabled = true;
        slot.setAttribute('aria-label', `Photo slot ${index + 1}, Premium only`);
      } else {
        slot.dataset.photoManagerChooseSlot = String(index);
        slot.setAttribute('aria-label', `Add profile photo ${index + 1}`);
      }
      const addIcon = document.createElement('span');
      addIcon.setAttribute('aria-hidden', 'true');
      if (premiumOnly) {
        const lock = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        lock.setAttribute('viewBox', '0 0 24 24');
        lock.setAttribute('aria-hidden', 'true');
        const body = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        body.setAttribute('x', '5');
        body.setAttribute('y', '10');
        body.setAttribute('width', '14');
        body.setAttribute('height', '11');
        body.setAttribute('rx', '2');
        const shackle = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        shackle.setAttribute('d', 'M8 10V7a4 4 0 0 1 8 0v3');
        lock.append(body, shackle);
        addIcon.append(lock);
        const premiumLabel = document.createElement('small');
        premiumLabel.textContent = 'Premium';
        slot.append(addIcon, premiumLabel);
      } else {
        addIcon.textContent = '+';
        slot.append(addIcon);
      }
      photoManagerSaved.append(slot);
    });

    const pendingCount = getPendingPhotoCount(items);
    const total = items.filter(Boolean).length;
    if (photoManagerSavedHeading) photoManagerSavedHeading.hidden = false;
    if (photoManagerEmpty) photoManagerEmpty.hidden = total > 0;
    if (photoManagerLimit) {
      photoManagerLimit.textContent = membershipPlan === 'premium'
        ? `Premium: up to ${photoLimit} photos.`
        : `Free: up to ${photoLimit} photos.`;
    }
    if (photoManagerChoose) photoManagerChoose.disabled = photoManagerBusy || total >= photoLimit;
    if (photoManagerSave) photoManagerSave.disabled = photoManagerBusy || pendingCount === 0;
    if (photoManagerSaved) {
      photoManagerSaved.querySelectorAll('.profile-photo-manager-remove').forEach((button) => {
        button.disabled = photoManagerBusy;
      });
    }
  }

  async function reorderSavedPhotos(order) {
    const photos = getProfilePhotoUrls();
    if (photoManagerBusy || !Array.isArray(order) || order.length !== photos.length
      || order.every((index, position) => index === position)) return;
    photoManagerBusy = true;
    renderPhotoManager();
    setPhotoManagerStatus('Saving photo order…');
    try {
      const response = await fetch('/api/profiles/me/photos/order', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order }),
      });
      if (response.status === 401) {
        window.location.replace('/pages/login.html');
        throw new Error('Please sign in again to continue.');
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'We could not reorder your photos.');
      if (!result.profile) throw new Error('Your photos were reordered, but we could not refresh your profile.');
      photoManagerOrder = null;
      renderOwnProfile(result.profile, currentUser);
      window.dispatchEvent(new CustomEvent('app:profile-updated', {
        detail: { userId: currentUser && currentUser.id ? String(currentUser.id) : '', photoUpdated: true },
      }));
      setPhotoManagerStatus('Photo order saved.');
    } catch (error) {
      photoManagerOrder = null;
      setPhotoManagerStatus(error.message || 'We could not reorder your photos. Please try again.', true);
    } finally {
      photoManagerBusy = false;
      renderPhotoManager();
    }
  }

  function reorderPhotoManagerItems(fromIndex, toIndex) {
    if (photoManagerBusy || fromIndex === toIndex) return;
    const items = ensurePhotoManagerOrder();
    if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)
      || fromIndex < 0 || toIndex < 0 || fromIndex >= items.length || toIndex >= items.length
      || !items[fromIndex] || (membershipPlan !== 'premium' && toIndex >= FREE_PROFILE_PHOTO_LIMIT)) return;
    const [moved] = items.splice(fromIndex, 1);
    items.splice(toIndex, 0, moved);
    photoManagerOrder = items;
    if (getPendingPhotoCount(items)) {
      renderPhotoManager();
      setPhotoManagerStatus('Photo order will be saved when you add the selected photos.');
      return;
    }
    const savedItems = items.filter((item) => item && item.type === 'saved');
    photoManagerOrder = [
      ...savedItems,
      ...Array(Math.max(0, TOTAL_PROFILE_PHOTO_SLOTS - savedItems.length)).fill(null),
    ];
    const savedOrder = savedItems.map((item) => item.savedIndex);
    if (savedOrder.every((index, position) => index === position)) {
      photoManagerOrder = null;
      renderPhotoManager();
      return;
    }
    reorderSavedPhotos(savedOrder);
  }

  function openPhotoManager() {
    if (!photoManager || section.classList.contains('is-public-profile')) return;
    renderPhotoManager();
    setPhotoManagerStatus('');
    if (!photoManager.open) photoManager.showModal();
  }

  function renderOwnProfile(profile, user) {
    currentProfile = profile || {};
    currentUser = user;
    membershipPlan = user && user.membershipPlan === 'premium' ? 'premium' : 'free';
    const photoCount = getProfilePhotoUrls().length;
    addPhotoLink.textContent = photoCount ? 'Edit photos' : 'Add a photo';
    addPhotoLink.setAttribute('aria-label', photoCount ? 'Edit profile photos' : 'Add a profile photo');
    addPhotoLink.hidden = false;
    if (homePhoto) {
      const photo = getProfilePhotoUrls(currentProfile)[0] || placeholderPhoto;
      window.CGMImages.setImageUrl(homePhoto, photo, {
        userId: currentProfile.userId,
        fallback: placeholderPhoto,
      });
      homePhoto.alt = photo === placeholderPhoto
        ? 'Add a profile photo'
        : `${user && user.name ? user.name : 'Your'} profile photo`;
    }
    if (homeName) homeName.textContent = user && user.name ? user.name : 'My Profile';
    if (homeVerification) {
      homeVerification.hidden = !currentProfile.faceVerifiedAt;
      if (currentProfile.faceVerifiedAt) window.CGMVerifiedBadge?.attachInfoTrigger(homeVerification);
    }
    if (homeVerificationMark) {
      homeVerificationMark.hidden = !currentProfile.faceVerifiedAt;
      if (currentProfile.faceVerifiedAt) {
        homeVerificationMark.removeAttribute('aria-hidden');
        window.CGMVerifiedBadge?.attachInfoTrigger(homeVerificationMark);
      } else {
        homeVerificationMark.setAttribute('aria-hidden', 'true');
      }
    }
    editContent.replaceChildren(buildPresentation(currentProfile, user, true));
    biographyControls = [];
    previewPanel.replaceChildren(buildPresentation(currentProfile, user, false));
  }

  async function uploadPendingPhotos() {
    const items = getPhotoManagerItems();
    const pendingItems = items.filter((item) => item && item.type === 'pending');
    if (!photoManagerInput || photoManagerBusy || !pendingItems.length) return;
    const existingPhotoCount = getProfilePhotoUrls().length;
    const desiredOrder = items.filter(Boolean).map((item) => {
      if (item.type === 'saved') return item.savedIndex;
      const pendingIndex = pendingItems.indexOf(item);
      return existingPhotoCount + pendingIndex;
    });
    photoManagerBusy = true;
    renderPhotoManager();
    setPhotoManagerStatus('Adding your photos…');
    try {
      const formData = new FormData();
      pendingItems.forEach((item) => formData.append('photos', item.file));
      const response = await fetch('/api/profiles/me/photos', {
        method: 'POST',
        credentials: 'same-origin',
        body: formData,
      });
      if (response.status === 401) {
        window.location.replace('/pages/login.html');
        throw new Error('Please sign in again to continue.');
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'We could not add your photos.');
      if (!result.profile) throw new Error('Your photos were added, but we could not refresh your profile.');
      let updatedProfile = result.profile;
      photoManagerOrder = null;
      if (desiredOrder.some((index, position) => index !== position)) {
        try {
          const orderResponse = await fetch('/api/profiles/me/photos/order', {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ order: desiredOrder }),
          });
          if (orderResponse.status === 401) {
            window.location.replace('/pages/login.html');
            throw new Error('Please sign in again to continue.');
          }
          const orderResult = await orderResponse.json();
          if (!orderResponse.ok) throw new Error(orderResult.error || 'We could not save the selected photo order.');
          if (!orderResult.profile) throw new Error('We could not refresh your profile after saving the photo order.');
          updatedProfile = orderResult.profile;
        } catch (error) {
          renderOwnProfile(updatedProfile, currentUser);
          window.dispatchEvent(new CustomEvent('app:profile-updated', {
            detail: { userId: currentUser && currentUser.id ? String(currentUser.id) : '', photoUpdated: true },
          }));
          setPhotoManagerStatus(
            `Your photos were added, but their order could not be saved. ${error.message || 'Please try again.'}`,
            true,
          );
          return;
        }
      }
      renderOwnProfile(updatedProfile, currentUser);
      window.dispatchEvent(new CustomEvent('app:profile-updated', {
        detail: { userId: currentUser && currentUser.id ? String(currentUser.id) : '', photoUpdated: true },
      }));
      photoManager.close();
      setPhotoManagerStatus('');
    } catch (error) {
      setPhotoManagerStatus(error.message || 'We could not add your photos. Please try again.', true);
    } finally {
      photoManagerBusy = false;
      renderPhotoManager();
    }
  }

  async function removeSavedPhoto(index) {
    const photos = getProfilePhotoUrls();
    if (photoManagerBusy || !Number.isInteger(index) || index < 0 || index >= photos.length) return;
    photoManagerBusy = true;
    renderPhotoManager();
    setPhotoManagerStatus('Removing photo…');
    try {
      const response = await fetch(`/api/profiles/me/photos/${index}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (response.status === 401) {
        window.location.replace('/pages/login.html');
        throw new Error('Please sign in again to continue.');
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'We could not remove this photo.');
      if (!result.profile) throw new Error('Your photo was removed, but we could not refresh your profile.');
      const remainingItems = ensurePhotoManagerOrder()
        .filter((item) => item && (item.type !== 'saved' || item.savedIndex !== index))
        .map((item) => item.type === 'saved' && item.savedIndex > index
          ? { ...item, savedIndex: item.savedIndex - 1 }
          : item);
      photoManagerOrder = [
        ...remainingItems,
        ...Array(Math.max(0, TOTAL_PROFILE_PHOTO_SLOTS - remainingItems.length)).fill(null),
      ];
      renderOwnProfile(result.profile, currentUser);
      window.dispatchEvent(new CustomEvent('app:profile-updated', {
        detail: { userId: currentUser && currentUser.id ? String(currentUser.id) : '', photoUpdated: true },
      }));
      setPhotoManagerStatus(result.warning || 'Photo removed from your profile.');
    } catch (error) {
      setPhotoManagerStatus(error.message || 'We could not remove this photo. Please try again.', true);
    } finally {
      photoManagerBusy = false;
      renderPhotoManager();
    }
  }

  const profileIcons = {
    age: 'M8 3v3m8-3v3M5 8h14M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3 8h2m4 0h2m-8 4h2',
    location: 'M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    height: 'M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm1 4h4m-4 4h3m-3 4h4m-4 4h3',
    career: 'M3 8h18v13H3zM8 8V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v3m-13 5h18m-11-2v4h4v-4',
    education: 'm2 9 10-5 10 5-10 5L2 9Zm4 3v5c3 2 9 2 12 0v-5m4-3v6',
    gender: 'M12 15a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0 0v6m-3-3h6m-3-13V2m-2 0h4',
    intent: 'M20.8 8.7c0 5.2-8.8 10.1-8.8 10.1S3.2 13.9 3.2 8.7A4.7 4.7 0 0 1 12 6.4a4.7 4.7 0 0 1 8.8 2.3Z',
    eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    body: 'M12 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm-6 18v-3a6 6 0 0 1 12 0v3m-9-8-3 2m12-2 3 2',
    hair: 'M5 21c0-4 2-6 2-10a5 5 0 0 1 10 0c0 4 2 6 2 10M8 8c1-2 2-3 4-3m4 3c-1-2-2-3-4-3',
    globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm-10-10h20M12 2a15 15 0 0 1 0 20m0-20a15 15 0 0 0 0 20',
    book: 'M4 4h6a3 3 0 0 1 3 3v14a3 3 0 0 0-3-3H4zM20 4h-4a3 3 0 0 0-3 3v14a3 3 0 0 1 3-3h4z',
    spark: 'm12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Zm7 12 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z',
    message: 'M21 11.5a8.4 8.4 0 0 1-8.9 8.4 8.7 8.7 0 0 1-3.6-.9L3 21l1.5-4.8a8.4 8.4 0 1 1 16.5-4.7Z',
    heart: 'M20.8 8.7c0 5.2-8.8 10.1-8.8 10.1S3.2 13.9 3.2 8.7A4.7 4.7 0 0 1 12 6.4a4.7 4.7 0 0 1 8.8 2.3Z',
    ethnicity: 'M7 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm10 1h.01M4 13l3-3 3 2 3-2 3 2 4-2 2 3-5 5-3-2-3 2-3-2-4 2-2-3Zm5 4 2 2m2-2 2 2m2-3 2 2',
    smoking: 'M2 14h13l4 4H4a2 2 0 0 1-2-2v-2Zm13 0 2-3h4m-4 0v3M5 18v2',
    drinking: 'M8 3 2 10a6 6 0 0 0 12 0L8 3Zm9 0 5 5a5 5 0 0 1-8 6m5 2-2 2',
    drugs: 'M12 12c-3-7 1-9 3-7 2 2 0 4-3 7Zm0 0c7-3 9 1 7 3-2 2-4 0-7-3Zm0 0c3 7-1 9-3 7-2-2 0-4 3-7Zm0 0c-7 3-9-1-7-3 2-2 4 0 7 3Z',
    ambition: 'M12 22a10 10 0 1 0-10-10m4 0a6 6 0 1 0 6-6m0 3a3 3 0 1 0 3 3m-1-1 7-7m0 0h-4m4 0v4',
    sign: 'M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9Z',
    pets: 'M5 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm7-3a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm7 3a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM12 12c-3 0-7 4-7 7a2 2 0 0 0 3 2l4-2 4 2a2 2 0 0 0 3-2c0-3-4-7-7-7Z',
    personality: 'M12 3a8 8 0 0 0-4.5 14.6V21l4.5-2 4.5 2v-3.4A8 8 0 0 0 12 3Zm-3 7h.01M15 10h.01M9 14c1.5 1.5 4.5 1.5 6 0',
    car: 'M5 11 7 6h10l2 5m-15 0h16a2 2 0 0 1 2 2v5H2v-5a2 2 0 0 1 2-2Zm2 7v2m12-2v2M6 14h.01M18 14h.01',
    family: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 20v-2a5 5 0 0 1 9-3m11 5v-2a5 5 0 0 0-9-3',
    birthOrder: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0m-9-9 2 2 2-2',
    income: 'M12 2v20m5-16H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6',
    chevron: 'm9 18 6-6-6-6',
    down: 'm6 9 6 6 6-6',
    edit: 'm12 20 9-9m-4-4 2-2a2.1 2.1 0 0 1 3 3l-2 2m-3-3L6 17l-1 4 4-1L21 8m-4-1 3 3',
  };

  function createProfileIcon(name, className) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add(className);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', profileIcons[name] || profileIcons.spark);
    svg.append(path);
    return svg;
  }

  function appendProfileRow(container, { label, value, icon, focus, field, category, note = '' }) {
    const row = document.createElement(focus ? 'a' : 'div');
    row.className = 'profile-editor-row';
    if (focus) {
      const params = new URLSearchParams({ focus });
      if (field) params.set('field', field);
      if (category) params.set('category', category);
      if (field) params.set('title', label);
      row.href = `/pages/edit_profile.html?${params}`;
    }
    row.append(createProfileIcon(icon, 'profile-editor-icon'));

    const copy = document.createElement('span');
    copy.className = 'profile-editor-row-copy';
    const title = document.createElement('span');
    title.className = 'profile-editor-row-title';
    title.textContent = label;
    const content = document.createElement('span');
    content.className = 'profile-editor-row-value';
    content.textContent = value || 'Add';
    copy.append(title, content);
    if (note) {
      const privacyNote = document.createElement('span');
      privacyNote.className = 'profile-editor-row-note';
      privacyNote.append(createProfileIcon('eye', 'profile-editor-note-icon'));
      privacyNote.append(document.createTextNode(note));
      copy.append(privacyNote);
    }
    row.append(copy);
    if (focus) row.append(createProfileIcon('chevron', 'profile-editor-chevron'));
    container.append(row);
  }

  function buildEditableProfile(profile, user) {
    const presentation = document.createElement('div');
    presentation.className = 'profile-editor-list';

    const hero = document.createElement('section');
    hero.className = 'profile-editor-hero';
    appendEditablePhotoGallery(hero, profile);
    const identity = document.createElement('div');
    identity.className = 'profile-editor-identity-row';
    const name = document.createElement('h2');
    name.textContent = user.name || 'My Profile';
    window.CGMVerifiedBadge?.appendMemberBadge(name, profile);
    identity.append(name);
    hero.append(identity);

    const headline = String(profile.headline || '').trim()
      || list(profile.relationshipGoals).join(' · ');
    if (headline) {
      const headlineRow = document.createElement('div');
      headlineRow.className = 'profile-editor-headline-row';
      const headlineText = document.createElement('p');
      headlineText.textContent = headline;
      const editHeadline = document.createElement('a');
      editHeadline.className = 'profile-editor-about-edit';
      editHeadline.href = '/pages/edit_profile.html?focus=bio&field=headline&title=Headline';
      editHeadline.setAttribute('aria-label', 'Edit profile headline');
      editHeadline.append(createProfileIcon('edit', 'profile-editor-about-icon'));
      headlineRow.append(headlineText, editHeadline);
      hero.append(headlineRow);
    }
    presentation.append(hero);

    if (profile.faceVerifiedAt) {
      const badge = document.createElement('span');
      badge.className = 'profile-verification profile-editor-verification';
      badge.textContent = 'Selfie-Verified';
      window.CGMVerifiedBadge?.attachInfoTrigger(badge);
      presentation.append(badge);
    }

    const location = [profile.city, profile.region].filter((value) => (
      typeof value === 'string' && value.trim()
    )).map((value) => value.trim()).join(', ');
    const basicFields = [
      { label: 'Age', value: calculateAge(profile.birthDate), icon: 'age', focus: '' },
      { label: 'Location', value: location, icon: 'location', focus: '' },
      { label: 'Height', value: formatHeight(profile.heightCm), icon: 'height', focus: 'basics', field: 'heightCm' },
      {
        label: profile.occupation ? 'Occupation' : 'Industry',
        value: profile.occupation || profile.industry,
        icon: 'career',
        focus: 'career',
        field: profile.occupation ? 'occupation' : 'industry',
      },
      { label: 'Education', value: profile.educationLevel, icon: 'education', focus: 'career', field: 'educationLevel' },
      {
        label: 'Gender',
        value: profile.gender,
        icon: 'gender',
        focus: '',
        note: profile.genderShown === false ? 'Not visible to other members' : '',
      },
      { label: 'Relationship status', value: profile.relationshipStatus, icon: 'intent', focus: 'basics', field: 'relationshipStatus' },
      { label: 'Relationship goals', value: list(profile.relationshipGoals).join(', '), icon: 'heart', focus: 'goals', field: 'relationshipGoals' },
      { label: 'Interested in', value: list(profile.interestedIn).join(', '), icon: 'gender', focus: 'goals', field: 'interestedIn' },
    ];
    const bioFields = [
      { label: 'Eye color', value: profile.eyeColor, icon: 'eye', focus: 'basics', field: 'eyeColor', category: 'Bio' },
      { label: 'Hair color', value: profile.hairColor, icon: 'hair', focus: 'basics', field: 'hairColor', category: 'Bio' },
      { label: 'Body type', value: profile.bodyType, icon: 'body', focus: 'basics', field: 'bodyType', category: 'Bio' },
      { label: 'Religion', value: profile.religion, icon: 'book', focus: 'career', field: 'religion', category: 'Bio' },
      { label: 'Ethnicity', value: profile.ethnicity, icon: 'ethnicity', focus: 'career', field: 'ethnicity', category: 'Bio' },
    ];

    [
      { title: 'Basics', fields: basicFields },
      { title: 'Bio', fields: bioFields },
    ].forEach(({ title, fields }) => {
      const group = document.createElement('section');
      group.className = 'profile-editor-group';
      const heading = document.createElement('h2');
      heading.textContent = title;
      group.append(heading);
      fields.forEach((field) => appendProfileRow(group, field));
      presentation.append(group);
    });

    const about = document.createElement('section');
    about.className = 'profile-editor-about';
    const aboutHeader = document.createElement('header');
    aboutHeader.className = 'profile-editor-about-header';
    const aboutHeading = document.createElement('h2');
    aboutHeading.textContent = 'About Me';
    const editAbout = document.createElement('a');
    editAbout.className = 'profile-editor-about-edit';
    editAbout.href = '/pages/edit_profile.html?focus=bio&field=bio&title=About%20me';
    editAbout.setAttribute('aria-label', 'Edit About Me');
    editAbout.append(createProfileIcon('edit', 'profile-editor-about-icon'));
    aboutHeader.append(aboutHeading, editAbout);
    const aboutText = document.createElement('p');
    aboutText.className = 'profile-editor-about-copy';
    aboutText.textContent = String(profile.bio || '').trim() || 'Add';
    about.append(aboutHeader, aboutText);
    presentation.append(about);

    const lifestyle = document.createElement('section');
    lifestyle.className = 'profile-editor-group profile-editor-group--lifestyle';
    const lifestyleHeading = document.createElement('h2');
    lifestyleHeading.textContent = 'Lifestyle';
    lifestyle.append(lifestyleHeading);
    const hasAmbition = list(profile.personalityTypes)
      .some((value) => value.toLowerCase() === 'ambitious');
    [
      { label: 'Smoking', value: profile.smoking, icon: 'smoking', focus: 'lifestyle', field: 'smoking' },
      { label: 'Drinking', value: profile.drinking, icon: 'drinking', focus: 'lifestyle', field: 'drinking' },
      { label: 'Drugs', value: profile.drugUse, icon: 'drugs', focus: 'lifestyle', field: 'drugUse' },
      { label: 'Ambition', value: hasAmbition ? 'Ambitious' : '', icon: 'ambition', focus: 'lifestyle', field: 'personalityTypes' },
      { label: 'Has kids', value: formatHasChildren(profile), icon: 'family', focus: 'family', field: 'hasChildren' },
      { label: 'Want kids?', value: formatWantsChildren(profile.wantsChildren), icon: 'heart', focus: 'family', field: 'wantsChildren' },
    ].forEach((field) => appendProfileRow(lifestyle, field));
    presentation.append(lifestyle);

    const moreAbout = document.createElement('section');
    moreAbout.className = 'profile-editor-group profile-editor-group--more';
    const moreAboutHeading = document.createElement('h2');
    moreAboutHeading.textContent = 'More About Me';
    moreAbout.append(moreAboutHeading);
    const personality = list(profile.personalityTypes)
      .filter((value) => value.toLowerCase() !== 'ambitious')
      .join(', ');
    const secondLanguage = String(profile.secondLanguage || '').trim()
      || list(profile.languages)[1] || '';
    [
      { label: 'Sign', value: zodiacSign(profile.birthDate), icon: 'sign', focus: '' },
      { label: 'Siblings', value: profile.siblingCount == null ? '' : String(profile.siblingCount), icon: 'family', focus: 'family', field: 'siblingCount' },
      { label: 'Pets', value: profile.pets, icon: 'pets', focus: 'family', field: 'pets' },
      { label: 'Personality', value: personality, icon: 'personality', focus: 'lifestyle', field: 'personalityTypes' },
      { label: 'Car', value: profile.vehicleOwnership, icon: 'car', focus: 'lifestyle', field: 'vehicleOwnership' },
      { label: 'Second language', value: secondLanguage, icon: 'globe', focus: 'career', field: 'languages' },
      {
        label: 'Longest relationship',
        value: formatRelationshipLength(profile.longestRelationshipYears),
        icon: 'heart',
        focus: 'basics',
        field: 'longestRelationshipYears',
      },
    ].forEach((field) => appendProfileRow(moreAbout, field));
    presentation.append(moreAbout);

    const extended = document.createElement('section');
    extended.className = 'profile-editor-group profile-editor-group--extended';
    const extendedHeading = document.createElement('h2');
    extendedHeading.textContent = 'Extended Profile';
    extended.append(extendedHeading);
    [
      { label: 'Birth order', value: formatBirthOrder(profile), icon: 'birthOrder', focus: 'family', field: 'birthOrder' },
      {
        label: 'Would you date a smoker?',
        value: formatDatePreference(profile.preferredSmoking, {
          no: "I wouldn't date a smoker",
          yes: 'I would date a smoker',
        }),
        icon: 'smoking',
        focus: 'partner',
        field: 'preferredSmoking',
      },
      {
        label: 'Would you date someone who has kids?',
        value: formatDatePreference(profile.dateOthersWithChildren, {
          no: "I won't date someone with kids",
          yes: 'I would date someone with kids',
        }),
        icon: 'family',
        focus: 'partner',
        field: 'dateOthersWithChildren',
      },
      {
        label: 'Income',
        value: String(profile.incomeBracket || '').replace(/\$/g, ''),
        icon: 'income',
        focus: 'career',
        field: 'incomeBracket',
      },
    ].forEach((field) => appendProfileRow(extended, field));
    presentation.append(extended);

    const interests = document.createElement('section');
    interests.className = 'profile-editor-collection';
    const interestsHeader = document.createElement('header');
    interestsHeader.className = 'profile-editor-collection-header';
    const interestsHeading = document.createElement('h2');
    interestsHeading.textContent = 'Interests';
    const editInterests = document.createElement('a');
    editInterests.className = 'profile-editor-about-edit';
    editInterests.href = '/pages/edit_profile.html?focus=interests&field=interests&category=Interests&title=Interests';
    editInterests.setAttribute('aria-label', 'Edit Interests');
    editInterests.append(createProfileIcon('edit', 'profile-editor-about-icon'));
    interestsHeader.append(interestsHeading, editInterests);
    const interestList = document.createElement('div');
    interestList.className = 'profile-editor-chip-list';
    list(profile.interests).forEach((interest) => {
      const chip = document.createElement('span');
      chip.className = 'profile-editor-chip';
      chip.textContent = interest;
      interestList.append(chip);
    });
    interests.append(interestsHeader, interestList);
    presentation.append(interests);

    const conversation = document.createElement('section');
    conversation.className = 'profile-editor-collection profile-editor-conversation';
    const conversationHeader = document.createElement('header');
    conversationHeader.className = 'profile-editor-collection-header';
    const conversationHeading = document.createElement('h2');
    conversationHeading.textContent = 'Conversation Starters';
    const editConversation = document.createElement('a');
    editConversation.className = 'profile-editor-about-edit';
    editConversation.href = '/pages/edit_profile.html?focus=bio&field=talkAbout&category=Conversation%20Starters&title=Conversation%20Starters';
    editConversation.setAttribute('aria-label', 'Edit Conversation Starters');
    editConversation.append(createProfileIcon('edit', 'profile-editor-about-icon'));
    conversationHeader.append(conversationHeading, editConversation);
    const conversationCopy = document.createElement('p');
    conversationCopy.className = 'profile-editor-conversation-copy';
    conversationCopy.textContent = String(profile.talkAbout || '').trim() || 'Add';
    conversation.append(conversationHeader, conversationCopy);
    presentation.append(conversation);
    return presentation;
  }

  function buildPresentation(profile, user, editable) {
    if (editable) return buildEditableProfile(profile, user);
    const presentation = document.createElement('div');
    presentation.className = 'profile-presentation';
    appendPhotoGallery(presentation, profile);
    const identity = document.createElement('header');
    identity.className = 'profile-preview-identity';
    const name = document.createElement('h2');
    name.textContent = user.name || 'My Profile';
    identity.append(name);
    window.CGMVerifiedBadge?.appendMemberBadge(name, profile);

    const headline = String(profile.headline || '').trim()
      || list(profile.relationshipGoals).join(' · ');
    if (headline) {
      const headlineText = document.createElement('p');
      headlineText.className = 'profile-preview-headline';
      headlineText.textContent = headline;
      identity.append(headlineText);
    }
    if (profile.faceVerifiedAt) {
      const badge = document.createElement('span');
      badge.className = 'profile-verification';
      badge.textContent = 'Selfie-Verified';
      window.CGMVerifiedBadge?.attachInfoTrigger(badge);
      identity.append(badge);
    }
    presentation.append(identity);

    const facts = document.createElement('div');
    facts.className = 'profile-preview-facts';
    const location = [profile.city, profile.region].filter((value) => (
      typeof value === 'string' && value.trim()
    )).map((value) => value.trim()).join(', ');
    appendPreviewFact(facts, 'Age', calculateAge(profile.birthDate), 'age');
    appendPreviewFact(facts, 'Location', location, 'location');
    appendPreviewFact(facts, 'Height', formatHeight(profile.heightCm), 'height');
    if (facts.children.length) presentation.append(facts);

    const highlightedDetails = document.createElement('div');
    highlightedDetails.className = 'profile-preview-highlighted-details';
    appendPreviewRow(highlightedDetails, 'Occupation', profile.occupation, 'career');
    appendPreviewRow(highlightedDetails, 'Education', profile.educationLevel, 'education');
    appendPreviewRow(
      highlightedDetails,
      'Gender',
      profile.genderShown === false ? '' : profile.gender,
      'gender',
    );
    appendPreviewRow(
      highlightedDetails,
      'Looking for',
      [profile.relationshipStatus, ...list(profile.relationshipGoals), ...list(profile.interestedIn)],
      'intent',
    );
    if (highlightedDetails.children.length) presentation.append(highlightedDetails);

    const interests = document.createElement('section');
    interests.className = 'profile-preview-interest-section';
    const interestsHeading = document.createElement('h3');
    interestsHeading.textContent = 'Interests';
    interests.append(interestsHeading);
    appendPreviewChips(interests, profile.interests, 'profile-preview-interest-chips');
    if (interests.children.length > 1) presentation.append(interests);

    const bioDetails = document.createElement('section');
    bioDetails.className = 'profile-preview-bio-section';
    const bioHeading = document.createElement('h3');
    bioHeading.textContent = 'Bio';
    bioDetails.append(bioHeading);
    const attributes = document.createElement('div');
    attributes.className = 'profile-preview-bio-attributes';
    appendBioAttribute(attributes, 'Eye color', profile.eyeColor, 'eyes', 'eye');
    appendBioAttribute(attributes, 'Hair color', profile.hairColor, 'hair', 'hair');
    appendBioAttribute(attributes, 'Body type', profile.bodyType, 'body', 'body');
    if (attributes.children.length) bioDetails.append(attributes);
    appendPreviewChips(
      bioDetails,
      [profile.religion, profile.ethnicity],
      'profile-preview-bio-chips',
    );
    if (bioDetails.children.length > 1) presentation.append(bioDetails);

    const about = document.createElement('section');
    about.className = 'profile-preview-about-section';
    const aboutHeading = document.createElement('h3');
    aboutHeading.textContent = `About ${user.name || 'me'}`;
    about.append(aboutHeading);
    const biography = String(profile.bio || '').trim();
    let biographyParagraph = null;
    if (biography) {
      biographyParagraph = document.createElement('p');
      biographyParagraph.className = 'profile-preview-biography';
      biographyParagraph.textContent = biography;
      about.append(biographyParagraph);
    }
    if (about.children.length > 1) presentation.append(about);

    if (biography) {
      const divider = document.createElement('div');
      divider.className = 'profile-preview-bio-divider';
      divider.hidden = true;
      const expandBiography = document.createElement('button');
      expandBiography.className = 'profile-preview-bio-toggle';
      expandBiography.type = 'button';
      expandBiography.setAttribute('aria-label', 'Show full biography');
      expandBiography.setAttribute('aria-expanded', 'false');
      expandBiography.append(createProfileIcon('down', 'profile-preview-bio-toggle-icon'));
      expandBiography.addEventListener('click', () => {
        const expanded = biographyParagraph.classList.toggle('is-expanded');
        expandBiography.setAttribute('aria-expanded', String(expanded));
        expandBiography.setAttribute('aria-label', expanded ? 'Show less' : 'Show full biography');
        expandBiography.classList.toggle('is-expanded', expanded);
      });
      divider.append(expandBiography);
      presentation.append(divider);
      biographyControls.push({
        paragraph: biographyParagraph,
        divider,
        toggle: expandBiography,
      });
    }

    const lifestyle = document.createElement('section');
    lifestyle.className = 'profile-preview-lifestyle-section';
    lifestyle.id = 'profile-preview-lifestyle';
    const lifestyleHeading = document.createElement('h3');
    lifestyleHeading.textContent = 'Lifestyle';
    lifestyle.append(lifestyleHeading);
    const lifestyleValues = document.createElement('div');
    lifestyleValues.className = 'profile-preview-lifestyle-values';
    appendLifestyleValue(lifestyleValues, 'Smoking', profile.smoking, 'smoking');
    appendLifestyleValue(lifestyleValues, 'Drinking', profile.drinking, 'drinking');
    appendLifestyleValue(lifestyleValues, 'Drugs', profile.drugUse, 'drugs');
    if (lifestyleValues.children.length) lifestyle.append(lifestyleValues);
    appendPreviewChips(lifestyle, buildLifestyleTags(profile), 'profile-preview-lifestyle-chips');
    if (lifestyle.children.length > 1) presentation.append(lifestyle);

    const moreAbout = document.createElement('section');
    moreAbout.className = 'profile-preview-more-section';
    const moreAboutHeading = document.createElement('h3');
    moreAboutHeading.textContent = 'More About Me';
    moreAbout.append(moreAboutHeading);
    appendPreviewChips(moreAbout, buildMoreAboutTags(profile), 'profile-preview-more-chips');
    if (moreAbout.children.length > 1) presentation.append(moreAbout);

    const extended = document.createElement('section');
    extended.className = 'profile-preview-extended-section';
    const extendedHeading = document.createElement('h3');
    extendedHeading.textContent = 'Extended Profile';
    extended.append(extendedHeading);
    appendPreviewRow(extended, 'Income range', profile.incomeBracket, 'income');
    const birthOrder = formatBirthOrder(profile);
    if (birthOrder) {
      extended.append(createSiblingIllustration());
      const birthOrderText = document.createElement('p');
      birthOrderText.className = 'profile-preview-birth-order';
      birthOrderText.textContent = birthOrder;
      extended.append(birthOrderText);
    }
    const datingPreferences = [];
    const smokingPreference = formatDatePreference(profile.preferredSmoking, {
      no: "I wouldn't date a smoker",
      yes: 'I would date a smoker',
    });
    const childrenPreference = formatDatePreference(profile.dateOthersWithChildren, {
      no: "I won't date someone with kids",
      yes: 'I would date someone with kids',
    });
    if (smokingPreference) datingPreferences.push(smokingPreference);
    if (childrenPreference) datingPreferences.push(childrenPreference);
    const hasAgePreference = (profile.partnerAgeMin != null && profile.partnerAgeMin !== '')
      || (profile.partnerAgeMax != null && profile.partnerAgeMax !== '');
    if (hasAgePreference) {
      const ageRange = `${Number(profile.partnerAgeMin) || 18}–${Number(profile.partnerAgeMax) || 100}`;
      datingPreferences.push(`Preferred age range: ${ageRange}`);
    }
    datingPreferences.push(...list(profile.partnerQualities), ...list(profile.relationshipPriorities), ...list(profile.partnerPersonality));
    appendPreviewChips(extended, datingPreferences, 'profile-preview-extended-chips');
    if (extended.children.length > 1) presentation.append(extended);

    const conversation = document.createElement('section');
    conversation.className = 'profile-preview-conversation-section';
    const conversationHeading = document.createElement('h3');
    conversationHeading.textContent = 'Conversation Starters';
    conversation.append(conversationHeading);
    const conversationText = String(profile.talkAbout || '').trim();
    if (conversationText) {
      const paragraph = document.createElement('p');
      paragraph.textContent = conversationText;
      conversation.append(paragraph);
    }
    if (conversation.children.length > 1) presentation.append(conversation);

    const sections = document.createElement('div');
    sections.className = 'profile-preview-sections';
    profileSections(profile).forEach(({ title, fields }) => {
      const card = document.createElement('section');
      card.className = 'profile-preview-section';
      const heading = document.createElement('h3');
      heading.textContent = title === 'About me' ? 'More about me'
        : title === 'Interests' ? 'Personality'
          : title;
      card.append(heading);
      const details = document.createElement('div');
      details.className = 'profile-preview-details';
      let sectionFieldCount = 0;
      const alreadyShown = new Set([
        'Age',
        'Location',
        'Height',
        'Gender',
        'Relationship status',
        'Relationship goals',
        'Interested in',
        'Occupation',
        'Education',
        'Eye color',
        'Hair color',
        'Body type',
        'Ethnicity',
        'Religion',
        'About me',
        'Things I enjoy',
        'Exercise',
        'Pets',
        'Want children',
        'Vehicle ownership',
        'Longest relationship',
        'Personality types',
        'Siblings',
        'Birth order',
        'A favorite topic',
        'Preferred age range',
        'What I value in a partner',
        'Relationship priorities',
        'Partner personality',
      ]);
      fields.filter(([label]) => !alreadyShown.has(label)).forEach(([label, value]) => {
        if (appendValue(details, label, value)) sectionFieldCount += 1;
      });
      if (sectionFieldCount) {
        card.append(details);
        sections.append(card);
      }
    });
    presentation.append(sections);

    return presentation;
  }

  function updateBiographyControls() {
    if (!biographyControls.length) return;
    requestAnimationFrame(() => {
      biographyControls.forEach(({ paragraph, divider, toggle }) => {
        const wasExpanded = paragraph.classList.contains('is-expanded');
        paragraph.classList.remove('is-expanded');
        const collapsedHeight = paragraph.getBoundingClientRect().height;
        paragraph.classList.add('is-expanded');
        const expandedHeight = paragraph.getBoundingClientRect().height;
        const canExpand = expandedHeight > collapsedHeight + 1;
        divider.hidden = !canExpand;
        if (canExpand && !wasExpanded) paragraph.classList.remove('is-expanded');
        toggle.classList.toggle('is-expanded', canExpand && wasExpanded);
        toggle.setAttribute('aria-expanded', String(canExpand && wasExpanded));
        toggle.setAttribute('aria-label', wasExpanded ? 'Show less' : 'Show full biography');
      });
    });
  }

  function activateTab(tabName) {
    const searchParams = new URLSearchParams(window.location.search);
    const publicProfileView = Boolean(searchParams.get('profileId'));
    if (publicProfileView) {
      section.classList.remove('is-profile-edit-active', 'is-profile-preview-active');
      editPanel.hidden = true;
      previewPanel.hidden = false;
      tabs.forEach((tab) => {
        const selected = tab.dataset.profileTab === 'preview';
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
      });
      previewPanel.setAttribute('role', 'region');
      previewPanel.setAttribute('aria-labelledby', 'profile-view-title');
      return;
    }

    const previewActive = tabName === 'preview';
    section.classList.toggle('is-profile-edit-active', searchParams.get('profileMode') === 'edit');
    if (section.classList) section.classList.toggle('is-profile-preview-active', previewActive);
    editPanel.hidden = previewActive;
    previewPanel.hidden = !previewActive;
    previewPanel.setAttribute('role', 'tabpanel');
    previewPanel.setAttribute('aria-labelledby', 'profile-preview-tab');
    tabs.forEach((tab) => {
      const selected = tab.dataset.profileTab === tabName;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    const url = new URL(window.location.href);
    if (previewActive) url.searchParams.set('profileTab', 'preview');
    else url.searchParams.delete('profileTab');
    window.history.replaceState(window.history.state, '', url);
    if (previewActive) updateBiographyControls();
  }

  async function loadProfileOverview(profileId = '') {
    if (loading) return;
    loading = true;
    const isPublicProfile = Boolean(profileId);
    const activeStatus = isPublicProfile ? publicStatus : status;
    const requestedView = new URLSearchParams(window.location.search);
    const isProfileEditMode = !isPublicProfile && requestedView.get('profileMode') === 'edit';
    section.classList.toggle('is-public-profile', isPublicProfile);
    if (publicProfileMenu) {
      publicProfileMenu.dataset.profileId = isPublicProfile ? profileId : '';
      publicProfileMenu.dataset.profileName = 'Member';
    }
    if (isPublicProfile) {
      section.classList.remove('is-profile-edit-active', 'is-profile-preview-active');
    }
    profileTabs.hidden = isPublicProfile;
    editPanel.hidden = isPublicProfile;
    previewPanel.hidden = !isPublicProfile;
    if (isPublicProfile) {
      previewPanel.setAttribute('role', 'region');
      previewPanel.setAttribute('aria-labelledby', 'profile-view-title');
      tabs.forEach((tab) => {
        const selected = tab.dataset.profileTab === 'preview';
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
      });
    } else {
      previewPanel.setAttribute('role', 'tabpanel');
      previewPanel.setAttribute('aria-labelledby', 'profile-preview-tab');
      if (isProfileEditMode) activateTab('edit');
    }
    addPhotoLink.hidden = isPublicProfile;
    profileTitle.textContent = isPublicProfile ? 'Profile' : 'My Profile';
    activeStatus.hidden = false;
    activeStatus.textContent = isPublicProfile ? 'Loading profile…'
      : isProfileEditMode ? 'Loading your profile…' : '';
    try {
      if (isPublicProfile) {
        previewPanel.replaceChildren(publicStatus);
        const response = await fetch(`/api/discover/profiles/${encodeURIComponent(profileId)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (response.status === 401) {
          window.location.replace('/pages/login.html');
          return;
        }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'We could not load this profile.');
        if (!result.profile || !result.user) throw new Error('This profile is no longer available.');
        if (publicProfileMenu) publicProfileMenu.dataset.profileName = result.user.name || 'Member';
        activeStatus.hidden = true;
        activeStatus.textContent = '';
        previewPanel.replaceChildren(publicStatus, buildPresentation(result.profile, result.user, false));
        if (result.viewerState) {
          previewPanel.append(buildPublicProfileActions(profileId, result.profile, result.user, result.viewerState));
        }
        profileTitle.textContent = `${result.user.name || 'Member'}’s Profile`;
        if (sectionHeading) sectionHeading.textContent = `${result.user.name || 'Member'}’s Profile`;
        document.title = `${result.user.name || 'Profile'} — Come & Get Me`;
        window.recordProfileView(profileId).catch((error) => {
          if (loadedProfileId !== profileId || error.status === 404) return;
          publicStatus.hidden = false;
          publicStatus.textContent = error.message || 'We could not record this profile view.';
        });
        return;
      }

      const [profileResponse, accountResponse] = await Promise.all([
        fetch('/api/profiles/me', { credentials: 'same-origin', cache: 'no-store' }),
        fetch('/api/profiles/me/account', { credentials: 'same-origin', cache: 'no-store' }),
      ]);
      if (profileResponse.status === 401 || accountResponse.status === 401) {
        window.location.replace('/pages/login.html');
        return;
      }

      const accountResult = await accountResponse.json();
      if (!accountResponse.ok) throw new Error(accountResult.error || 'We could not load your account.');
      const profileResult = profileResponse.status === 404
        ? { profile: null }
        : await profileResponse.json();
      if (profileResponse.status !== 404 && !profileResponse.ok) {
        throw new Error(profileResult.error || 'We could not load your profile.');
      }

      const user = accountResult.user;
      const profile = profileResult.profile || {};
      activeStatus.hidden = false;
      activeStatus.textContent = '';
      renderOwnProfile(profile, user);
      profileTitle.textContent = 'My Profile';
      if (sectionHeading) sectionHeading.textContent = 'My Profile';
      activateTab(requestedView.get('profileMode') === 'edit'
        ? 'edit'
        : requestedView.get('profileTab') === 'preview' ? 'preview' : 'edit');
    } catch (error) {
      activeStatus.hidden = false;
      activeStatus.textContent = error.message || (
        isPublicProfile ? 'We could not load this profile.' : 'We could not load your profile. Please try again.'
      );
    } finally {
      loading = false;
    }
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => activateTab(tab.dataset.profileTab));
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const nextTab = tabs.find((candidate) => candidate !== tab);
      if (!nextTab) return;
      activateTab(nextTab.dataset.profileTab);
      nextTab.focus();
    });
  });

  addPhotoLink.addEventListener('click', openPhotoManager);
  if (publicProfileMenu) {
    const menuToggle = publicProfileMenu.querySelector('[data-public-profile-menu-toggle]');
    const menuPanel = publicProfileMenu.querySelector('[data-public-profile-menu-panel]');
    const closePublicProfileMenu = () => {
      menuToggle.setAttribute('aria-expanded', 'false');
      menuPanel.hidden = true;
    };
    publicProfileMenu.addEventListener('click', (event) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('[data-public-profile-menu-toggle]')) {
        const isOpen = menuToggle.getAttribute('aria-expanded') === 'true';
        menuToggle.setAttribute('aria-expanded', String(!isOpen));
        menuPanel.hidden = isOpen;
        return;
      }
      const actionButton = event.target.closest('[data-public-profile-menu-action]');
      if (!actionButton) return;
      closePublicProfileMenu();
      if (actionButton.dataset.publicProfileMenuAction === 'upgrade') {
        openMembershipPlansView();
        return;
      }
      const detail = {
        userId: publicProfileMenu.dataset.profileId,
        name: publicProfileMenu.dataset.profileName || 'Member',
      };
      document.dispatchEvent(new CustomEvent(
        actionButton.dataset.publicProfileMenuAction === 'report' ? 'app:report-profile' : 'app:block-profile',
        { detail },
      ));
    });
    document.addEventListener('click', (event) => {
      if (!publicProfileMenu.contains(event.target)) closePublicProfileMenu();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closePublicProfileMenu();
    });
  }
  if (addPhotosShortcut) addPhotosShortcut.addEventListener('click', openPhotoManager);
  editContent.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-photo-manager-open]');
    if (!trigger) return;
    event.preventDefault();
    openPhotoManager();
  });
  if (photoManagerClose) photoManagerClose.addEventListener('click', () => photoManager.close());
  if (photoManagerChoose && photoManagerInput) {
    photoManagerChoose.addEventListener('click', () => {
      if (photoManagerChoose.disabled) return;
      const photoLimit = membershipPlan === 'premium' ? TOTAL_PROFILE_PHOTO_SLOTS : FREE_PROFILE_PHOTO_LIMIT;
      const items = getPhotoManagerItems();
      requestedPhotoSlot = items.findIndex((item, index) => index < photoLimit && !item);
      photoManagerInput.click();
    });
    photoManagerInput.addEventListener('change', () => {
      const selectedFiles = Array.from(photoManagerInput.files || []);
      photoManagerInput.value = '';
      const insertAt = requestedPhotoSlot;
      requestedPhotoSlot = null;
      const invalidFile = selectedFiles.find((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
        || file.size > 5 * 1024 * 1024);
      if (invalidFile) {
        setPhotoManagerStatus(invalidFile.size > 5 * 1024 * 1024
          ? 'Each photo must be 5 MB or smaller.'
          : 'Choose JPG, PNG, or WebP photos.', true);
        return;
      }
      const photoLimit = membershipPlan === 'premium'
        ? TOTAL_PROFILE_PHOTO_SLOTS
        : FREE_PROFILE_PHOTO_LIMIT;
      const items = ensurePhotoManagerOrder();
      let slotIndex = Number.isInteger(insertAt)
        ? Math.max(0, Math.min(insertAt, photoLimit - 1))
        : items.findIndex((item, index) => index < photoLimit && !item);
      if (slotIndex < 0) slotIndex = items.findIndex((item, index) => index < photoLimit && !item);
      const availableSlots = slotIndex < 0
        ? 0
        : items.slice(slotIndex, photoLimit).filter((item) => !item).length;
      const filesToAdd = selectedFiles.slice(0, availableSlots);
      filesToAdd.forEach((file) => {
        while (slotIndex < photoLimit && items[slotIndex]) slotIndex += 1;
        if (slotIndex < photoLimit) {
          items[slotIndex] = { type: 'pending', file };
          slotIndex += 1;
        }
      });
      photoManagerOrder = items;
      renderPhotoManager();
      if (selectedFiles.length > availableSlots) {
        setPhotoManagerStatus(`You can add up to ${photoLimit} profile photos. Remove a photo or choose fewer.`);
      } else if (selectedFiles.length) {
        setPhotoManagerStatus('Photos selected. Tap Add selected photos to save them to your profile.');
      }
    });
  }
  if (photoManagerSave) photoManagerSave.addEventListener('click', uploadPendingPhotos);
  if (photoManagerSaved) {
    let pointerDrag = null;
    const clearPhotoDrag = () => {
      photoManagerSaved.querySelectorAll('.is-dragging, .is-drop-target').forEach((card) => {
        card.classList.remove('is-dragging', 'is-drop-target');
      });
    };
    photoManagerSaved.addEventListener('pointerdown', (event) => {
      const card = event.target.closest('[data-photo-manager-item-index]');
      if (!card || event.button !== 0 || event.isPrimary === false
        || event.target.closest('.profile-photo-manager-remove')) return;
      event.preventDefault();
      pointerDrag = {
        index: Number(card.dataset.photoManagerItemIndex),
        x: event.clientX,
        y: event.clientY,
        pointerId: event.pointerId,
        moved: false,
      };
      if (card.setPointerCapture) card.setPointerCapture(event.pointerId);
    });
    document.addEventListener('pointermove', (event) => {
      if (!pointerDrag || event.pointerId !== pointerDrag.pointerId) return;
      if (!pointerDrag.moved
        && Math.hypot(event.clientX - pointerDrag.x, event.clientY - pointerDrag.y) >= 8) {
        pointerDrag.moved = true;
        const source = photoManagerSaved.querySelector(
          `[data-photo-manager-item-index="${pointerDrag.index}"]`,
        );
        if (source) source.classList.add('is-dragging');
      }
      if (!pointerDrag.moved) return;
      event.preventDefault();
      clearPhotoDrag();
      const target = document.elementFromPoint(event.clientX, event.clientY);
      const card = target && target.closest('[data-photo-manager-item-index], [data-photo-manager-slot-index]');
      if (card && photoManagerSaved.contains(card)) card.classList.add('is-drop-target');
    });
    document.addEventListener('pointerup', (event) => {
      if (!pointerDrag || event.pointerId !== pointerDrag.pointerId) return;
      const start = pointerDrag;
      pointerDrag = null;
      const target = document.elementFromPoint(event.clientX, event.clientY);
      const card = target && target.closest('[data-photo-manager-item-index], [data-photo-manager-slot-index]');
      const destination = card && photoManagerSaved.contains(card)
        ? Number(card.dataset.photoManagerItemIndex || card.dataset.photoManagerSlotIndex)
        : start.index;
      clearPhotoDrag();
      if (start.moved && destination !== start.index) reorderPhotoManagerItems(start.index, destination);
    });
    document.addEventListener('pointercancel', (event) => {
      if (!pointerDrag || event.pointerId !== pointerDrag.pointerId) return;
      pointerDrag = null;
      clearPhotoDrag();
    });
    photoManagerSaved.addEventListener('click', (event) => {
      const chooseSlot = event.target.closest('[data-photo-manager-choose-slot]');
      if (chooseSlot) {
        if (photoManagerChoose && photoManagerInput && !photoManagerChoose.disabled) {
          requestedPhotoSlot = Number(chooseSlot.dataset.photoManagerChooseSlot);
          photoManagerInput.click();
        }
        return;
      }
      const removeButton = event.target.closest('[data-photo-manager-remove-saved]');
      if (removeButton) {
        removeSavedPhoto(Number(removeButton.dataset.photoManagerRemoveSaved));
        return;
      }
      const pendingRemoveButton = event.target.closest('[data-photo-manager-remove-pending]');
      if (!pendingRemoveButton || photoManagerBusy) return;
      const slotIndex = Number(pendingRemoveButton.dataset.photoManagerRemovePending);
      const items = ensurePhotoManagerOrder();
      if (!Number.isInteger(slotIndex) || slotIndex < 0
        || slotIndex >= items.length || !items[slotIndex] || items[slotIndex].type !== 'pending') return;
      items[slotIndex] = null;
      photoManagerOrder = items;
      renderPhotoManager();
      setPhotoManagerStatus('');
    });
  }
  if (photoManager) {
    photoManager.addEventListener('close', clearPhotoPreviewUrls);
    photoManager.addEventListener('click', (event) => {
      if (event.target === photoManager) photoManager.close();
    });
  }

  logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    status.textContent = '';
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error('We could not sign you out. Please try again.');
      window.CGMPageState?.clearTransientState();
      window.location.assign('/');
    } catch (error) {
      status.textContent = error.message || 'We could not sign you out. Please try again.';
      logoutButton.disabled = false;
    }
  });

  let firstContactComposer = null;
  let upgradeLimitDialog = null;
  let upgradeCountdownTimer = null;

  function formatRemainingTime(remainingMs) {
    const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const parts = [];
    if (hours > 0) parts.push(`${hours}h`);
    parts.push(`${String(minutes).padStart(hours > 0 ? 2 : 1, '0')}m`);
    parts.push(`${String(seconds).padStart(2, '0')}s`);
    return parts.join(' ');
  }

  function openChatConversation(matchId) {
    if (!matchId) return;
    const url = new URL(window.location.href);
    url.searchParams.set('section', 'chat');
    url.searchParams.set('match', String(matchId));
    url.searchParams.delete('view');
    url.searchParams.delete('profileId');
    url.searchParams.delete('profileMode');
    url.searchParams.delete('profileTab');
    window.history.pushState({ section: 'chat' }, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }

  function openMembershipPlansView() {
    const accountTrigger = document.querySelector('[data-account-view]');
    if (accountTrigger) {
      accountTrigger.click();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'account');
    url.searchParams.delete('profileId');
    url.searchParams.delete('profileMode');
    url.searchParams.delete('profileTab');
    window.history.pushState({ view: 'account' }, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }

  function openUpgradeLimitDialog(allowance) {
    if (!upgradeLimitDialog) {
      upgradeLimitDialog = document.createElement('dialog');
      upgradeLimitDialog.className = 'upgrade-limit-dialog';
      upgradeLimitDialog.setAttribute('aria-labelledby', 'upgrade-limit-title');
      upgradeLimitDialog.innerHTML = `
        <div class="upgrade-limit-card">
          <button type="button" class="upgrade-limit-close" aria-label="Close">×</button>
          <div class="upgrade-limit-badge" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm0 2 8 5 8-5"></path></svg>
          </div>
          <h2 id="upgrade-limit-title">Your free daily message is used</h2>
          <p class="upgrade-limit-copy">Free accounts include one free first-contact message every 24 hours. Upgrade to send unlimited messages right away.</p>
          <div class="upgrade-limit-countdown" role="status" aria-live="polite">
            <span class="upgrade-limit-countdown-label">Next free message in</span>
            <strong class="upgrade-limit-countdown-value" data-upgrade-countdown></strong>
          </div>
          <div class="upgrade-limit-actions">
            <button type="button" class="upgrade-limit-primary" data-upgrade-view-plans>View Membership Plans</button>
            <button type="button" class="upgrade-limit-secondary" data-upgrade-dismiss>Maybe later</button>
          </div>
        </div>
      `;
      document.body.append(upgradeLimitDialog);
      upgradeLimitDialog.querySelector('.upgrade-limit-close').addEventListener('click', () => upgradeLimitDialog.close());
      upgradeLimitDialog.querySelector('[data-upgrade-dismiss]').addEventListener('click', () => upgradeLimitDialog.close());
      upgradeLimitDialog.querySelector('[data-upgrade-view-plans]').addEventListener('click', () => {
        upgradeLimitDialog.close();
        openMembershipPlansView();
      });
      upgradeLimitDialog.addEventListener('click', (event) => {
        if (event.target === upgradeLimitDialog) upgradeLimitDialog.close();
      });
      upgradeLimitDialog.addEventListener('close', () => {
        clearInterval(upgradeCountdownTimer);
        upgradeCountdownTimer = null;
      });
    }

    const countdownEl = upgradeLimitDialog.querySelector('[data-upgrade-countdown]');
    const nextAtMs = allowance && allowance.nextAvailableAt
      ? new Date(allowance.nextAvailableAt).getTime()
      : Date.now() + Math.max(0, Number(allowance && allowance.remainingMs) || 0);
    const updateCountdown = () => {
      const remaining = Math.max(0, nextAtMs - Date.now());
      countdownEl.textContent = remaining > 0 ? formatRemainingTime(remaining) : 'Available now';
      if (remaining === 0) {
        clearInterval(upgradeCountdownTimer);
        upgradeCountdownTimer = null;
      }
    };
    updateCountdown();
    clearInterval(upgradeCountdownTimer);
    upgradeCountdownTimer = setInterval(updateCountdown, 1000);
    if (!upgradeLimitDialog.open) upgradeLimitDialog.showModal();
  }

  function openFirstContactComposer(profileId, profile, user, viewerState, onSent) {
    if (!firstContactComposer) {
      firstContactComposer = document.createElement('dialog');
      firstContactComposer.className = 'first-contact-dialog';
      firstContactComposer.setAttribute('aria-labelledby', 'first-contact-title');
      firstContactComposer.innerHTML = `
        <form class="first-contact-form" method="dialog">
          <div class="first-contact-header">
            <div class="first-contact-recipient">
              <img class="first-contact-avatar" alt="" data-first-contact-avatar>
              <h2 id="first-contact-title" data-first-contact-title></h2>
            </div>
            <button type="button" class="first-contact-close" aria-label="Close">×</button>
          </div>
          <section class="first-contact-prompt" aria-labelledby="first-contact-prompt-title">
            <svg class="first-contact-prompt-icon" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2"></rect>
              <path d="m4 7 8 6 8-6"></path>
            </svg>
            <span class="first-contact-prompt-badge" data-first-contact-badge hidden></span>
            <h3 id="first-contact-prompt-title">Ready to say hi?</h3>
            <p data-first-contact-copy></p>
          </section>
          <p class="first-contact-error" data-first-contact-error role="alert" hidden></p>
          <div class="first-contact-composer">
            <textarea id="first-contact-input" class="first-contact-textarea" rows="1" maxlength="10000" aria-label="Introduce yourself" placeholder="Introduce yourself"></textarea>
            <button type="submit" class="first-contact-send" data-first-contact-send aria-label="Send first contact">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m21 3-7.2 18-3.8-7-7-3.8L21 3Z"></path>
                <path d="M10 14 21 3"></path>
              </svg>
            </button>
          </div>
        </form>
      `;
      document.body.append(firstContactComposer);
      firstContactComposer.querySelector('.first-contact-close').addEventListener('click', () => firstContactComposer.close());
      firstContactComposer.querySelector('#first-contact-input').addEventListener('input', (event) => {
        event.currentTarget.style.height = 'auto';
        event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 120)}px`;
      });
      firstContactComposer.addEventListener('click', (event) => {
        if (event.target === firstContactComposer) firstContactComposer.close();
      });
    }

    const avatarEl = firstContactComposer.querySelector('[data-first-contact-avatar]');
    const titleEl = firstContactComposer.querySelector('[data-first-contact-title]');
    const badgeEl = firstContactComposer.querySelector('[data-first-contact-badge]');
    const copyEl = firstContactComposer.querySelector('[data-first-contact-copy]');
    const textarea = firstContactComposer.querySelector('#first-contact-input');
    const errorEl = firstContactComposer.querySelector('[data-first-contact-error]');
    const sendBtn = firstContactComposer.querySelector('[data-first-contact-send]');
    const form = firstContactComposer.querySelector('.first-contact-form');

    const photo = getProfilePhotoUrls(profile)[0] || placeholderPhoto;
    window.CGMImages.setImageUrl(avatarEl, photo, {
      userId: profile.userId,
      fallback: placeholderPhoto,
    });
    titleEl.textContent = user && user.name ? user.name : 'Member';
    const allowance = viewerState.firstContactAllowance;
    const isFreeFirstContact = Boolean(allowance && allowance.eligible && !allowance.isPremium);
    badgeEl.hidden = !isFreeFirstContact;
    badgeEl.textContent = isFreeFirstContact ? '✦ This one is on us!' : '';
    copyEl.textContent = isFreeFirstContact
      ? 'Send this First Contact for free, then it’s their turn to reply. You got this!'
      : 'Start a conversation with a thoughtful First Contact. A genuine hello can make all the difference.';
    textarea.value = '';
    textarea.style.height = '';
    errorEl.hidden = true;
    errorEl.textContent = '';
    sendBtn.disabled = false;

    form.onsubmit = async (event) => {
      event.preventDefault();
      const body = textarea.value.trim();
      if (!body) {
        errorEl.hidden = false;
        errorEl.textContent = 'Write a message before sending.';
        textarea.focus();
        return;
      }
      sendBtn.disabled = true;
      errorEl.hidden = true;
      try {
        const response = await fetch(`/api/messages/first-contact/${encodeURIComponent(profileId)}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body }),
        });
        if (response.status === 401) {
          window.location.replace('/pages/login.html');
          return;
        }
        const payload = await response.json();
        if (response.status === 403 && payload.code === 'FREE_MESSAGE_LIMIT_REACHED') {
          viewerState.firstContactAllowance = payload.allowance;
          viewerState.canMessageDirectly = false;
          firstContactComposer.close();
          openUpgradeLimitDialog(payload.allowance);
          return;
        }
        if (!response.ok) throw new Error(payload.error || 'We could not send your message.');
        viewerState.firstContactAllowance = payload.allowance;
        viewerState.matchId = payload.matchId;
        viewerState.canMessageDirectly = Boolean(
          payload.allowance && (payload.allowance.isPremium || payload.allowance.eligible),
        );
        firstContactComposer.close();
        if (typeof onSent === 'function') onSent(payload);
        openChatConversation(payload.matchId);
      } catch (error) {
        errorEl.hidden = false;
        errorEl.textContent = error.message || 'We could not send your message.';
      } finally {
        sendBtn.disabled = false;
      }
    };

    if (!firstContactComposer.open) firstContactComposer.showModal();
  }

  function buildPublicProfileActions(profileId, profile, user, viewerState) {
    const bar = document.createElement('div');
    bar.className = 'public-profile-floating-actions';
    bar.setAttribute('data-public-profile-actions', '');

    const messageWrap = document.createElement('button');
    messageWrap.type = 'button';
    messageWrap.className = 'public-profile-action public-profile-action--message';
    messageWrap.setAttribute('data-public-profile-message', '');
    messageWrap.innerHTML = `
      <span class="public-profile-action-circle" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm0 2 8 5 8-5"></path></svg>
      </span>
      <span class="public-profile-action-label"></span>
    `;
    const messageLabel = messageWrap.querySelector('.public-profile-action-label');

    const likeWrap = document.createElement('button');
    likeWrap.type = 'button';
    likeWrap.className = 'public-profile-action public-profile-action--like';
    likeWrap.setAttribute('data-public-profile-like', '');
    likeWrap.innerHTML = `
      <span class="public-profile-action-circle" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.7-9.2-8.7A5 5 0 0 1 12 6.8a5 5 0 0 1 9.2 5c-1.7 4-9.2 8.7-9.2 8.7Z"></path></svg>
      </span>
      <span class="public-profile-action-label">Like</span>
    `;

    const syncButtons = () => {
      const liked = Boolean(viewerState.hasLiked);
      likeWrap.hidden = liked;
      messageLabel.textContent = liked ? 'Message' : 'Say hi';
      messageWrap.setAttribute('aria-label', liked ? `Message ${user.name || 'member'}` : `Say hi to ${user.name || 'member'}`);
    };
    syncButtons();

    likeWrap.addEventListener('click', async () => {
      if (likeWrap.disabled || viewerState.hasLiked) return;
      likeWrap.disabled = true;
      try {
        const response = await fetch(`/api/discover/${encodeURIComponent(profileId)}/response`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'like' }),
        });
        if (response.status === 401) {
          window.location.replace('/pages/login.html');
          return;
        }
        const payload = await response.json();
        if (!response.ok && response.status !== 409) {
          throw new Error(payload.error || 'We could not send your like.');
        }
        viewerState.hasLiked = true;
        if (payload.matched) {
          viewerState.isMatched = true;
          viewerState.canOpenOngoingConversation = true;
          viewerState.canMessageDirectly = true;
          if (payload.matchId) viewerState.matchId = payload.matchId;
          publicStatus.textContent = `It’s a match! You can now chat with ${user.name || 'this member'}.`;
        } else {
          publicStatus.textContent = `You liked ${user.name || 'this member'}.`;
        }
        publicStatus.hidden = false;
        syncButtons();
      } catch (error) {
        publicStatus.hidden = false;
        publicStatus.textContent = error.message || 'We could not send your like.';
      } finally {
        likeWrap.disabled = false;
      }
    });

    messageWrap.addEventListener('click', () => {
      if (viewerState.canOpenOngoingConversation && viewerState.matchId) {
        openChatConversation(viewerState.matchId);
        return;
      }
      const allowance = viewerState.firstContactAllowance;
      if (allowance && (allowance.isPremium || allowance.eligible)) {
        openFirstContactComposer(profileId, profile, user, viewerState, syncButtons);
        return;
      }
      openUpgradeLimitDialog(allowance);
    });

    bar.append(messageWrap, likeWrap);
    return bar;
  }

  window.addEventListener('app:first-contact-limit', (event) => {
    openUpgradeLimitDialog(event && event.detail ? event.detail : null);
  });

  let loadedProfileId = null;
  document.addEventListener('app:profile-view', (event) => {
    if (!event.detail.active) {
      if (photoManager && photoManager.open) photoManager.close();
      return;
    }
    const profileId = event.detail.profileId || '';
    if (loadedProfileId === profileId) {
      if (profileId) {
        loadProfileOverview(profileId);
        return;
      }
      const requestedView = new URLSearchParams(window.location.search);
      activateTab(requestedView.get('profileMode') === 'edit'
        ? 'edit'
        : requestedView.get('profileTab') === 'preview' ? 'preview' : 'edit');
      return;
    }
    loadedProfileId = profileId;
    loadProfileOverview(profileId);
  });
  if (new URLSearchParams(window.location.search).get('view') === 'profile') {
    const profileId = new URLSearchParams(window.location.search).get('profileId') || '';
    loadedProfileId = profileId;
    loadProfileOverview(profileId);
  }

  if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
    let profileRefreshTimer = null;
    window.AppRealtime.on('profile:updated', (payload) => {
      const updatedUserId = payload && payload.userId ? String(payload.userId) : '';
      const isViewingOwn = loadedProfileId === '';
      const isViewingUpdated = Boolean(updatedUserId && loadedProfileId && String(loadedProfileId) === updatedUserId);
      if (!isViewingOwn && !isViewingUpdated) return;
      clearTimeout(profileRefreshTimer);
      profileRefreshTimer = setTimeout(() => {
        loadProfileOverview(loadedProfileId);
      }, 250);
    });
  }
})();
