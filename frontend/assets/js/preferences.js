// Saves the member's location and discovery preferences on their existing profile.
(() => {
  const section = document.querySelector('[data-preferences-section]');
  if (!section) return;

  const locationValue = section.querySelector('[data-preferences-location-value]');
  const locationButton = section.querySelector('[data-preferences-location-open]');
  const locationDialog = section.querySelector('#preferences-location-dialog');
  const locationForm = section.querySelector('[data-preferences-location-form]');
  const locationStatus = section.querySelector('[data-preferences-location-status]');
  const cancelLocationButton = section.querySelector('[data-preferences-location-cancel]');
  const ageMinimum = section.querySelector('[data-preferences-age-min]');
  const ageMaximum = section.querySelector('[data-preferences-age-max]');
  const ageLabel = section.querySelector('[data-preferences-age-label]');
  const ageFill = section.querySelector('[data-preferences-age-fill]');
  const distanceInput = section.querySelector('[data-preferences-distance]');
  const distanceLabel = section.querySelector('[data-preferences-distance-label]');
  const saveButton = section.querySelector('[data-preferences-save]');
  const status = section.querySelector('[data-preferences-status]');
  let profile = null;
  let loading = false;
  let loaded = false;
  let saving = false;
  let locationDraft = { city: '', region: '', country: '' };

  function showLocation() {
    locationValue.textContent = locationDraft.city || 'Add your location';
  }

  function updateAgeRange(changed) {
    let minimum = Number(ageMinimum.value);
    let maximum = Number(ageMaximum.value);
    if (minimum > maximum) {
      if (changed === 'minimum') {
        maximum = minimum;
        ageMaximum.value = String(maximum);
      } else {
        minimum = maximum;
        ageMinimum.value = String(minimum);
      }
    }
    ageLabel.textContent = minimum === 18 && maximum === 100
      ? 'Any age'
      : `${minimum}–${maximum}`;
    const span = Number(ageMinimum.max) - Number(ageMinimum.min);
    ageFill.style.left = `${((minimum - Number(ageMinimum.min)) / span) * 100}%`;
    ageFill.style.right = `${100 - ((maximum - Number(ageMinimum.min)) / span) * 100}%`;
  }

  function updateDistance() {
    const distance = Number(distanceInput.value);
    distanceLabel.textContent = distance >= Number(distanceInput.max)
      ? 'Anywhere'
      : `Within ${distance} km`;
  }

  function render() {
    locationDraft = {
      city: String(profile.city || '').trim(),
      region: String(profile.region || '').trim(),
      country: String(profile.country || '').trim(),
    };
    ageMinimum.value = String(Number.isInteger(profile.partnerAgeMin) ? profile.partnerAgeMin : 18);
    ageMaximum.value = String(Number.isInteger(profile.partnerAgeMax) ? profile.partnerAgeMax : 100);
    distanceInput.value = String(
      Number.isInteger(profile.distanceKm) && profile.distanceKm >= 25 && profile.distanceKm <= 500
        ? profile.distanceKm
        : 500,
    );
    showLocation();
    updateAgeRange();
    updateDistance();
  }

  async function request(url, options = {}) {
    const response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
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
    if (!response.ok) throw new Error(payload.error || 'We could not load your preferences. Please try again.');
    return payload;
  }

  async function loadPreferences() {
    if (loading || loaded) return;
    loading = true;
    saveButton.disabled = true;
    status.textContent = 'Loading preferences…';
    try {
      const payload = await request('/api/profiles/me');
      if (!payload.profile || typeof payload.profile !== 'object') {
        throw new Error('We could not load your preferences. Please try again.');
      }
      profile = payload.profile;
      render();
      status.textContent = '';
      loaded = true;
    } catch (error) {
      status.textContent = error.message || 'We could not load your preferences. Please try again.';
    } finally {
      loading = false;
      saveButton.disabled = !profile;
    }
  }

  function openLocationEditor() {
    if (!profile) return;
    locationForm.elements.city.value = locationDraft.city;
    locationForm.elements.region.value = locationDraft.region;
    locationForm.elements.country.value = locationDraft.country;
    locationStatus.textContent = '';
    locationDialog.showModal();
    locationForm.elements.city.focus();
  }

  locationButton.addEventListener('click', openLocationEditor);
  cancelLocationButton.addEventListener('click', () => locationDialog.close());
  locationForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const city = locationForm.elements.city.value.trim();
    const region = locationForm.elements.region.value.trim();
    const country = locationForm.elements.country.value.trim();
    if (!city || !country) {
      locationStatus.textContent = 'Enter your city and country.';
      return;
    }
    locationDraft = { city, region, country };
    showLocation();
    locationDialog.close();
    locationButton.focus();
  });

  [ageMinimum, ageMaximum].forEach((input) => {
    input.addEventListener('input', () => {
      updateAgeRange(input === ageMinimum ? 'minimum' : 'maximum');
    });
    input.addEventListener('pointerdown', () => {
      ageMinimum.classList.toggle('is-active', input === ageMinimum);
      ageMaximum.classList.toggle('is-active', input === ageMaximum);
    });
    input.addEventListener('focus', () => input.classList.add('is-active'));
    input.addEventListener('blur', () => input.classList.remove('is-active'));
  });
  distanceInput.addEventListener('input', updateDistance);

  saveButton.addEventListener('click', async () => {
    if (!profile || saving) return;
    if (!locationDraft.city || !locationDraft.country) {
      status.textContent = 'Add your city and country to save your preferences.';
      openLocationEditor();
      return;
    }
    saving = true;
    saveButton.disabled = true;
    status.textContent = 'Saving your preferences…';
    const updates = {
      city: locationDraft.city,
      region: locationDraft.region,
      country: locationDraft.country,
      partnerAgeMin: Number(ageMinimum.value),
      partnerAgeMax: Number(ageMaximum.value),
      distanceKm: Number(distanceInput.value),
    };
    try {
      const payload = await request('/api/profiles/me', {
        method: 'PUT',
        body: JSON.stringify(updates),
      });
      if (!payload.profile || typeof payload.profile !== 'object') {
        throw new Error('Your preferences could not be confirmed. Please refresh and try again.');
      }
      profile = payload.profile;
      render();
      status.textContent = payload.locationEstimateAvailable === false
        ? 'Your preferences are saved, but we couldn’t estimate distance for this location. Try again later or choose Anywhere.'
        : 'Your preferences are saved.';
      document.dispatchEvent(new CustomEvent('app:preferences-saved'));
    } catch (error) {
      status.textContent = error.message || 'We could not save your preferences. Please try again.';
    } finally {
      saving = false;
      saveButton.disabled = !profile;
    }
  });

  document.addEventListener('app:preferences-view', (event) => {
    if (event.detail.active) loadPreferences();
  });
  if (new URLSearchParams(window.location.search).get('view') === 'preferences') {
    loadPreferences();
  }

  if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
    let preferencesRefreshTimer = null;
    window.AppRealtime.on('profile:updated', () => {
      if (saving || !profile) return;
      clearTimeout(preferencesRefreshTimer);
      preferencesRefreshTimer = setTimeout(() => {
        loadPreferences();
      }, 300);
    });
  }
})();
