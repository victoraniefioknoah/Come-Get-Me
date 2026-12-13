// Connects location fields to scoped suggestions and browser-based IP location.
(() => {
  const locationData = window.CGM_LOCATION_DATA;
  const countries = locationData ? locationData.countries : window.CGM_LOCATION_COUNTRIES || [];
  const normalize = locationData
    ? locationData.normalize
    : (value) => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .trim().toLocaleLowerCase('en');
  const countryByName = new Map(countries.map((country) => [normalize(country.name), country]));
  const regionCache = new Map();
  const regionRequests = new Map();
  let nextPopupId = 0;
  let applyingDetection = false;

  function countryCodeFor(countryControl) {
    if (!countryControl) return '';
    if (countryControl.tagName === 'SELECT') {
      const selected = countryControl.selectedOptions[0];
      if (!selected) return '';
      const optionCode = selected.dataset.countryCode || selected.value;
      if (/^[A-Z]{2}$/i.test(optionCode)) return optionCode.toUpperCase();
      const matchingCountry = countryByName.get(normalize(
        selected.dataset.countryName || selected.textContent,
      ));
      return matchingCountry ? matchingCountry.code : '';
    }
    const exactMatch = countryByName.get(normalize(countryControl.value));
    return exactMatch ? exactMatch.code : countryControl.dataset.locationCountryCode || '';
  }

  function createSuggestions(input, loadItems, onSelect, searchPlaceholder = '') {
    const popup = document.createElement('div');
    const status = document.createElement('div');
    const options = document.createElement('div');
    const searchInput = searchPlaceholder ? document.createElement('input') : null;
    const popupId = `location-suggestions-${++nextPopupId}`;
    let activeIndex = -1;
    let requestId = 0;
    let searchTimer = 0;
    let requestController = null;
    let visibleItems = [];
    let selecting = false;

    popup.className = 'location-suggestions';
    popup.id = `${popupId}-popup`;
    popup.hidden = true;
    status.className = 'location-suggestions-status';
    status.setAttribute('role', 'status');
    options.className = 'location-suggestions-options';
    options.id = `${popupId}-listbox`;
    options.setAttribute('role', 'listbox');
    if (searchInput) {
      searchInput.type = 'search';
      searchInput.className = 'cgm-select-search location-suggestion-search';
      searchInput.placeholder = searchPlaceholder;
      searchInput.autocomplete = 'off';
      searchInput.setAttribute('role', 'searchbox');
      searchInput.setAttribute('aria-label', searchPlaceholder);
      searchInput.setAttribute('aria-controls', options.id);
      popup.append(searchInput);
    }
    popup.append(status, options);
    document.body.append(popup);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-haspopup', 'listbox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', options.id);
    input.setAttribute('aria-expanded', 'false');

    function positionPopup() {
      if (popup.hidden) return;
      const rect = input.getBoundingClientRect();
      const gap = 6;
      const edge = 8;
      const below = window.innerHeight - rect.bottom - gap - edge;
      const above = rect.top - gap - edge;
      const placeAbove = below < 180 && above > below;
      const available = Math.max(100, placeAbove ? above : below);
      const height = Math.min(popup.scrollHeight, available, 240);
      popup.style.left = `${Math.max(edge, Math.min(rect.left, window.innerWidth - rect.width - edge))}px`;
      popup.style.width = `${Math.min(rect.width, window.innerWidth - edge * 2)}px`;
      popup.style.maxHeight = `${height}px`;
      popup.style.top = placeAbove
        ? `${Math.max(edge, rect.top - gap - height)}px`
        : `${Math.min(window.innerHeight - height - edge, rect.bottom + gap)}px`;
    }

    function close() {
      requestId += 1;
      clearTimeout(searchTimer);
      if (requestController) requestController.abort();
      popup.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-busy');
      input.removeAttribute('aria-activedescendant');
      activeIndex = -1;
    }

    function setActive(index) {
      if (!visibleItems.length) return;
      activeIndex = (index + visibleItems.length) % visibleItems.length;
      [...options.children].forEach((option, optionIndex) => {
        option.setAttribute('aria-selected', String(optionIndex === activeIndex));
        option.classList.toggle('is-active', optionIndex === activeIndex);
      });
      input.setAttribute('aria-activedescendant', `${options.id}-option-${activeIndex}`);
      options.children[activeIndex].scrollIntoView({ block: 'nearest' });
    }

    function choose(index) {
      const item = visibleItems[index];
      if (!item) return;
      const label = typeof item === 'string' ? item : item.name;
      if (!label) return;
      selecting = true;
      input.value = label;
      if (onSelect) onSelect(item);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      selecting = false;
      close();
    }

    function render(items, messageText) {
      visibleItems = items;
      activeIndex = -1;
      options.replaceChildren();
      items.forEach((item, index) => {
        const label = typeof item === 'string' ? item : item.name;
        const option = document.createElement('button');
        option.type = 'button';
        option.id = `${options.id}-option-${index}`;
        option.className = 'location-suggestion-option';
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.textContent = label;
        option.addEventListener('pointerdown', (event) => event.preventDefault());
        option.addEventListener('click', () => choose(index));
        options.append(option);
      });
      status.textContent = items.length ? '' : messageText;
      positionPopup();
    }

    async function search(query = input.value) {
      const currentRequest = ++requestId;
      if (requestController) requestController.abort();
      const currentController = new AbortController();
      requestController = currentController;
      popup.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      input.setAttribute('aria-busy', 'true');
      status.textContent = 'Loading suggestions…';
      options.replaceChildren();
      positionPopup();
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        currentController.abort();
      }, 8000);
      try {
        const result = await loadItems(query, currentController.signal);
        if (currentRequest !== requestId) return;
        render(result.items || [], result.message || 'No matching locations. You can enter this manually.');
      } catch (error) {
        if (currentRequest !== requestId || (error.name === 'AbortError' && !timedOut)) return;
        render([], 'We could not show suggestions right now. You can enter this yourself.');
      } finally {
        clearTimeout(timeout);
        if (currentRequest === requestId) input.removeAttribute('aria-busy');
      }
    }

    function scheduleSearch(query) {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => search(query), 250);
    }

    input.addEventListener('focus', () => {
      if (input.dataset.locationSuppressSuggestion) return;
      if (searchInput) searchInput.value = '';
      search(searchInput ? '' : input.value);
    });
    input.addEventListener('input', () => {
      if (selecting || input.dataset.locationSuppressSuggestion) return;
      if (searchInput) searchInput.value = input.value;
      scheduleSearch(input.value);
    });
    function handleKeydown(event) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (popup.hidden) search(searchInput ? searchInput.value : input.value);
        else if (activeIndex < 0) setActive(event.key === 'ArrowDown' ? 0 : visibleItems.length - 1);
        else setActive(activeIndex + (event.key === 'ArrowDown' ? 1 : -1));
      } else if (event.key === 'Enter' && !popup.hidden && activeIndex >= 0) {
        event.preventDefault();
        choose(activeIndex);
      } else if (event.key === 'Escape' && !popup.hidden) {
        event.preventDefault();
        close();
      }
    }
    input.addEventListener('keydown', handleKeydown);
    if (searchInput) {
      searchInput.addEventListener('input', () => scheduleSearch(searchInput.value));
      searchInput.addEventListener('keydown', handleKeydown);
    }
    document.addEventListener('pointerdown', (event) => {
      if (!input.contains(event.target) && !popup.contains(event.target)) close();
    });
    window.addEventListener('resize', positionPopup);
    window.addEventListener('scroll', positionPopup, true);

    return { close };
  }

  async function fetchJson(url, signal) {
    const response = await fetch(url, { credentials: 'same-origin', signal });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Location suggestions are unavailable.');
    return result;
  }

  function locationFields(form) {
    const country = form.elements.country;
    const region = form.elements.region;
    const city = form.elements.city;
    const postalCode = form.elements.postalCode;
    if (!country || !region || !city) return;

    const registration = form.dataset.authForm === 'register';
    const detectionPanel = registration ? form.querySelector('[data-location-detection]') : null;
    const detectionMessage = detectionPanel && detectionPanel.querySelector('[data-location-detection-message]');
    const approximateButton = detectionPanel && detectionPanel.querySelector('[data-location-approximate]');
    const useDetectedButton = detectionPanel && detectionPanel.querySelector('[data-location-use-detected]');
    const manuallyEdited = { country: false, region: false, city: false, postalCode: false };
    const locationControls = { country, region, city, postalCode };
    if (registration && form.dataset.locationManual) {
      try {
        const savedManualEdits = JSON.parse(form.dataset.locationManual);
        Object.keys(manuallyEdited).forEach((field) => {
          manuallyEdited[field] = savedManualEdits[field] === true;
        });
      } catch {
        delete form.dataset.locationManual;
      }
    }
    const suggestedValues = {};
    if (registration && form.dataset.locationSuggestion) {
      try {
        const savedSuggestions = JSON.parse(form.dataset.locationSuggestion);
        for (const field of Object.keys(manuallyEdited)) {
          const value = locationControls[field].value;
          if (manuallyEdited[field] || !value) continue;
          if (typeof savedSuggestions[field] === 'string'
            && normalize(value) === normalize(savedSuggestions[field])) {
            suggestedValues[field] = savedSuggestions[field];
          } else {
            suggestedValues[field] = value;
          }
        }
      } catch {
        delete form.dataset.locationSuggestion;
        Object.keys(manuallyEdited).forEach((field) => {
          if (!manuallyEdited[field] && locationControls[field].value) {
            suggestedValues[field] = locationControls[field].value;
          }
        });
      }
    } else if (registration) {
      Object.keys(manuallyEdited).forEach((field) => {
        if (!manuallyEdited[field] && locationControls[field].value) {
          suggestedValues[field] = locationControls[field].value;
        }
      });
    }
    const autoSuggested = {
      country: Boolean(suggestedValues.country),
      region: Boolean(suggestedValues.region),
      city: Boolean(suggestedValues.city),
      postalCode: Boolean(suggestedValues.postalCode),
    };
    let ipController = null;
    let ipLookupPromise = null;
    let ipLookupResult = null;
    let ipRequestId = 0;
    let ipSuggestedLocation = Object.values(autoSuggested).some(Boolean);
    let callingCodeRequestId = 0;
    const detectionStatus = (text, loading = false) => {
      if (!detectionPanel) return;
      detectionMessage.textContent = text;
      detectionPanel.classList.toggle('is-loading', loading);
      if (approximateButton) approximateButton.hidden = loading;
      if (loading && useDetectedButton) useDetectedButton.hidden = true;
    };

    function saveSuggestedValues() {
      for (const field of Object.keys(autoSuggested)) {
        if (!autoSuggested[field]) delete suggestedValues[field];
      }
      if (Object.keys(suggestedValues).length) {
        form.dataset.locationSuggestion = JSON.stringify(suggestedValues);
      } else {
        delete form.dataset.locationSuggestion;
      }
    }

    function saveManualEdits() {
      if (Object.values(manuallyEdited).some(Boolean)) {
        form.dataset.locationManual = JSON.stringify(manuallyEdited);
      } else {
        delete form.dataset.locationManual;
      }
    }

    function hasManualLocationEdits() {
      return manuallyEdited.country || manuallyEdited.region || manuallyEdited.city;
    }

    function markSuggested(field, value) {
      if (!field || !value || !Object.prototype.hasOwnProperty.call(autoSuggested, field)) return;
      autoSuggested[field] = true;
      suggestedValues[field] = value;
      saveSuggestedValues();
    }

    function clearSuggested(field) {
      if (!field || !Object.prototype.hasOwnProperty.call(autoSuggested, field)) return;
      autoSuggested[field] = false;
      delete suggestedValues[field];
      saveSuggestedValues();
    }

    let lastCountryToken = countryCodeFor(country) || normalize(country.value);
    let lastRegionValue = region.value;
    let regionPicker;
    let cityPicker;

    function countryToken() {
      return countryCodeFor(country) || normalize(country.value);
    }

    function dispatchFieldEvents(control) {
      control.dataset.locationSuppressSuggestion = 'true';
      control.dispatchEvent(new Event('input', { bubbles: true }));
      control.dispatchEvent(new Event('change', { bubbles: true }));
      delete control.dataset.locationSuppressSuggestion;
    }

    function loadRegionData(countryCode) {
      if (regionCache.has(countryCode)) return Promise.resolve(regionCache.get(countryCode));
      if (regionRequests.has(countryCode)) return regionRequests.get(countryCode);
      const request = fetchJson(`/api/locations/regions?country=${encodeURIComponent(countryCode)}`)
        .then((result) => {
          const data = {
            items: Array.isArray(result.items) ? result.items : [],
            options: Array.isArray(result.options) ? result.options : [],
            callingCode: locationData
              ? locationData.normalizeCallingCode(result.callingCode)
              : '',
          };
          regionCache.set(countryCode, data);
          return data;
        })
        .finally(() => {
          if (regionRequests.get(countryCode) === request) regionRequests.delete(countryCode);
        });
      regionRequests.set(countryCode, request);
      return request;
    }

    function updateCallingCode(countryCode) {
      const callingCodeInput = form.querySelector('[data-location-calling-code]');
      if (!callingCodeInput) return;
      const requestId = ++callingCodeRequestId;
      callingCodeInput.value = '';
      if (!countryCode) return;
      loadRegionData(countryCode).then((data) => {
        if (requestId !== callingCodeRequestId || countryToken() !== countryCode) return;
        locationData.updateCallingCode(callingCodeInput, data.callingCode);
      }).catch(() => {
        if (requestId === callingCodeRequestId && countryToken() === countryCode) {
          callingCodeInput.value = '';
        }
      });
    }

    function markManualEdit(field) {
      if (detectionPanel && !applyingDetection) {
        if (field && Object.prototype.hasOwnProperty.call(manuallyEdited, field)) {
          manuallyEdited[field] = true;
          clearSuggested(field);
          ipSuggestedLocation = Object.values(autoSuggested).some(Boolean);
          saveManualEdits();
        }
        if (useDetectedButton) useDetectedButton.hidden = true;
        detectionStatus('Your location edits are kept.');
      }
    }

    function clearField(control) {
      if (!control || !control.value) return;
      const wasApplyingDetection = applyingDetection;
      // Programmatic dependent-field resets must not be recorded as user edits.
      applyingDetection = true;
      control.value = '';
      control.dataset.locationSuppressSuggestion = 'true';
      try {
        control.dispatchEvent(new Event('input', { bubbles: true }));
        control.dispatchEvent(new Event('change', { bubbles: true }));
      } finally {
        delete control.dataset.locationSuppressSuggestion;
        applyingDetection = wasApplyingDetection;
      }
    }

    function clearRegionAndCity(clearPostalCode, resetManualEdits = false) {
      if (regionPicker) regionPicker.close();
      if (cityPicker) cityPicker.close();
      clearField(region);
      clearField(city);
      clearSuggested('region');
      clearSuggested('city');
      lastRegionValue = '';
      if (clearPostalCode) clearField(postalCode);
      if (clearPostalCode) {
        clearSuggested('postalCode');
        manuallyEdited.postalCode = false;
      }
      if (resetManualEdits) {
        manuallyEdited.region = false;
        manuallyEdited.city = false;
        manuallyEdited.postalCode = false;
        saveManualEdits();
      }
    }

    function onCountryChanged() {
      if (country.tagName !== 'SELECT') {
        const matchedCountry = countryByName.get(normalize(country.value));
        country.dataset.locationCountryCode = matchedCountry ? matchedCountry.code : '';
      }
      const manualCountryChange = !applyingDetection;
      markManualEdit('country');
      const nextToken = countryToken();
      if (nextToken === lastCountryToken) return;
      lastCountryToken = nextToken;
      const nextCountryCode = countryCodeFor(country);
      updateCallingCode(nextCountryCode);
      if (manualCountryChange) {
        clearRegionAndCity(true, true);
      }
      if (nextCountryCode) {
        loadRegionData(nextCountryCode).catch(() => {
          if (countryToken() === nextCountryCode) {
            region.dataset.locationSuggestionsUnavailable = 'true';
          }
        });
      }
    }

    if (country.tagName === 'SELECT') {
      country.addEventListener('change', onCountryChanged);
    } else {
      country.addEventListener('input', onCountryChanged);
      country.addEventListener('change', onCountryChanged);
      createSuggestions(country, async (query) => {
        const search = normalize(query);
        const items = countries
          .filter((entry) => !search || normalize(entry.name).includes(search))
          .slice(0, 20);
        return {
          items,
          message: countries.length ? 'No matching countries. You can keep entering the country manually.' : 'Country suggestions are unavailable.',
        };
      }, (item) => {
        country.dataset.locationCountryCode = item.code;
      });
    }

    region.addEventListener('input', () => {
      markManualEdit('region');
      if (region.value !== lastRegionValue) {
        lastRegionValue = region.value;
        if (!applyingDetection) {
          manuallyEdited.city = false;
          clearField(city);
          clearSuggested('city');
          if (cityPicker) cityPicker.close();
        }
      }
    });
    city.addEventListener('input', () => markManualEdit('city'));
    if (postalCode) postalCode.addEventListener('input', () => markManualEdit('postalCode'));

    regionPicker = createSuggestions(region, async (query, signal) => {
      const countryCode = countryCodeFor(country);
      if (!countryCode) {
        return { items: [], message: 'Choose a recognized country to see regions. Manual entry is always available.' };
      }
      const regionData = await loadRegionData(countryCode);
      delete region.dataset.locationSuggestionsUnavailable;
      const search = normalize(query);
      const items = regionData.options
        .map((option) => locationData.displayRegionName(option.name))
        .filter((name) => !search || normalize(name).includes(search))
        .slice(0, 20);
      return {
        items,
        message: regionData.items.length
          ? 'No matching regions. You can enter the region yourself.'
          : 'We do not have region suggestions for this country. You can enter the region yourself.',
      };
    }, null, 'Search states or provinces');

    cityPicker = createSuggestions(city, async (query, signal) => {
      const countryCode = countryCodeFor(country);
      if (!countryCode) {
        return { items: [], message: 'Choose a recognized country to see city suggestions. Manual entry is always available.' };
      }
      const regionData = await loadRegionData(countryCode);
      const matchingRegion = locationData.findRegionOption(
        regionData.options,
        region.value.trim(),
        '',
      );
      if (regionData.items.length && !matchingRegion) {
        return {
          items: [],
          message: 'Choose a listed state or province to search matching cities, or enter the city manually.',
        };
      }
      if (query.trim().length < 2) {
        return { items: [], message: 'Type at least two letters to search for a city.' };
      }
      const params = new URLSearchParams({
        country: countryCode,
        region: matchingRegion ? matchingRegion.name : region.value.trim(),
        q: query.trim(),
      });
      const result = await fetchJson(`/api/locations/cities?${params}`, signal);
      if (result.requiresRegion) {
        return { items: [], message: 'Choose a region for accurate city suggestions, or enter the city manually.' };
      }
      if (!result.available) {
        return { items: [], message: 'We do not have city suggestions for this country. You can enter the city yourself.' };
      }
      return {
        items: result.items,
        message: 'No matching cities in this country and region. You can enter the city manually.',
      };
    }, null, 'Search cities or towns');

    if (detectionPanel) {
      function currentIpFields() {
        return {
          countryCode: countryCodeFor(country),
          countryValue: country.value.trim(),
          region: region.value.trim(),
          city: city.value.trim(),
          postalCode: postalCode ? postalCode.value.trim() : '',
        };
      }

      function showDetectedLocation(result) {
        if (hasManualLocationEdits()) {
          if (useDetectedButton) useDetectedButton.hidden = true;
          detectionStatus('Your location edits are kept.');
          return;
        }
        const detectedCountry = countries.find((entry) => entry.code === result.countryCode);
        const summary = [
          detectedCountry ? detectedCountry.name : result.countryCode,
          result.region,
          result.city,
        ].filter(Boolean).join(', ');
        if (useDetectedButton) useDetectedButton.hidden = false;
        detectionStatus(`Approximate match: ${summary}. Your existing location was kept.`);
      }

      function setDetectedValue(control, value, field) {
        if (!control || !value || control.value === value) return false;
        const wasApplyingDetection = applyingDetection;
        applyingDetection = true;
        try {
          control.value = value;
          markSuggested(field, control.value);
          dispatchFieldEvents(control);
        } finally {
          applyingDetection = wasApplyingDetection;
        }
        return true;
      }

      function setDetectedCountry(result) {
        if (country.tagName !== 'SELECT') {
          const entry = countries.find((item) => item.code === result.countryCode);
          if (!entry || manuallyEdited.country
            || (country.value.trim() && !autoSuggested.country)) return false;
          country.dataset.locationCountryCode = entry.code;
          return setDetectedValue(country, entry.name, 'country');
        }

        const option = locationData.findCountryOption(country.options, result.countryCode, countries);
        if (!option || manuallyEdited.country || (country.value && !autoSuggested.country)) return false;
        const wasApplyingDetection = applyingDetection;
        applyingDetection = true;
        try {
          country.value = option.value;
          if (country.value !== option.value) return false;
          markSuggested('country', country.value);
          dispatchFieldEvents(country);
        } finally {
          applyingDetection = wasApplyingDetection;
        }
        return countryCodeFor(country) === result.countryCode;
      }

      function clearAutomaticIpSuggestions() {
        if (!Object.values(autoSuggested).some(Boolean)) return;
        const wasApplyingDetection = applyingDetection;
        applyingDetection = true;
        try {
          if (autoSuggested.country && country.value
            && normalize(country.value) === normalize(suggestedValues.country)) {
            country.value = '';
            if (country.tagName !== 'SELECT') country.dataset.locationCountryCode = '';
            dispatchFieldEvents(country);
          }
          if (autoSuggested.region && normalize(region.value) === normalize(suggestedValues.region)) {
            clearField(region);
          }
          if (autoSuggested.city && normalize(city.value) === normalize(suggestedValues.city)) {
            clearField(city);
          }
          if (postalCode && autoSuggested.postalCode
            && normalize(postalCode.value) === normalize(suggestedValues.postalCode)) {
            clearField(postalCode);
          }
          Object.keys(autoSuggested).forEach(clearSuggested);
          lastRegionValue = region.value;
        } finally {
          applyingDetection = wasApplyingDetection;
        }
        ipSuggestedLocation = false;
      }

      function ipRequestIsCurrent(requestId, signal) {
        return form.isConnected
          && requestId === ipRequestId
          && (!signal || !signal.aborted);
      }

      async function applyIpLocation(result, signal, requestId) {
        if (!locationData || !ipRequestIsCurrent(requestId, signal)) return false;
        const initialPlan = locationData.createIpAutofillPlan({
          location: result,
          regions: null,
          current: currentIpFields(),
          manuallyEdited,
          autoSuggested,
        });
        if (!initialPlan) return false;

        let countryWasSuggested = false;
        if (initialPlan.countryCode) {
          countryWasSuggested = setDetectedCountry(result);
          ipSuggestedLocation = ipSuggestedLocation || countryWasSuggested;
        }
        if (!ipRequestIsCurrent(requestId, signal)
          || countryCodeFor(country) !== result.countryCode) {
          showDetectedLocation(result);
          return false;
        }

        let regionData = { items: [], options: [], callingCode: '' };
        try {
          regionData = await loadRegionData(result.countryCode);
        } catch {
          if (!ipRequestIsCurrent(requestId, signal)) return false;
        }
        if (!ipRequestIsCurrent(requestId, signal)) return false;

        const regions = regionData.items;
        const matchingRegionOption = locationData.findRegionOption(
          regionData.options,
          result.region,
          result.regionCode,
        );
        const matchingRegion = matchingRegionOption
          ? locationData.displayRegionName(matchingRegionOption.name)
          : '';
        const plan = locationData.createIpAutofillPlan({
          location: { ...result, region: matchingRegion || result.region },
          regions,
          current: currentIpFields(),
          manuallyEdited,
          autoSuggested,
        });
        if (!plan || !ipRequestIsCurrent(requestId, signal)) return false;
        const regionWasSuggested = (!region.value.trim() || autoSuggested.region)
          && !manuallyEdited.region
          ? setDetectedValue(region, plan.region, 'region')
          : false;
        const cityWasSuggested = (!city.value.trim() || autoSuggested.city)
          && !manuallyEdited.city
          ? setDetectedValue(city, plan.city || result.city, 'city')
          : false;
        const postalCodeWasSuggested = postalCode
          && (!postalCode.value.trim() || autoSuggested.postalCode)
          && !manuallyEdited.postalCode
          ? setDetectedValue(postalCode, plan.postalCode, 'postalCode')
          : false;
        const callingCodeInput = form.querySelector('[data-location-calling-code]');
        if (callingCodeInput && !callingCodeInput.value && plan.callingCode) {
          locationData.updateCallingCode(callingCodeInput, plan.callingCode);
        }
        ipSuggestedLocation = ipSuggestedLocation
          || countryWasSuggested
          || regionWasSuggested
          || cityWasSuggested
          || postalCodeWasSuggested;
        const detectedRegion = matchingRegion;
        const locationMatches = countryCodeFor(country) === result.countryCode
          && (!detectedRegion || normalize(region.value) === normalize(detectedRegion))
          && (!result.city || normalize(city.value) === normalize(result.city));
        if (!ipSuggestedLocation && !locationMatches) {
          showDetectedLocation(result);
        } else {
          if (useDetectedButton) useDetectedButton.hidden = true;
          detectionStatus(ipSuggestedLocation
            ? 'Approximate location suggested. You can change these suggestions at any time.'
            : 'Approximate location matches your current selections.');
        }
        return true;
      }

      async function requestIpSuggestion(force = false) {
        if (!locationData || !form.isConnected) return null;
        if (ipLookupPromise && !force) return ipLookupPromise;
        if (ipLookupResult && !force) {
          await applyIpLocation(ipLookupResult, null, ipRequestId);
          return ipLookupResult;
        }
        if (ipController) ipController.abort();
        clearAutomaticIpSuggestions();

        const controller = new AbortController();
        const requestId = ++ipRequestId;
        ipController = controller;
        const timeout = setTimeout(() => controller.abort(), 8000);
        const lookup = (async () => {
          try {
            const result = await locationData.requestIpLocation(
              (url, options) => fetch(url, options),
              controller.signal,
              undefined,
              undefined,
            );
            if (!ipRequestIsCurrent(requestId, controller.signal)) {
              return null;
            }
            if (!result) {
              return null;
            }
            if (result.coverageStatus && result.coverageStatus !== 'matched') {
              ipLookupResult = null;
              return result;
            }
            ipLookupResult = result;
            if (locationData.cacheIpLocation) locationData.cacheIpLocation(result);
            await applyIpLocation(result, controller.signal, requestId);
            return result;
          } finally {
            clearTimeout(timeout);
            if (ipController === controller) ipController = null;
          }
        })();
        ipLookupPromise = lookup;
        try {
          return await lookup;
        } finally {
          if (ipLookupPromise === lookup) ipLookupPromise = null;
        }
      }

      function showIpLookupFailure(result) {
        if (hasManualLocationEdits()) {
          detectionStatus('Your changes are kept. We could not suggest a location right now.');
          return;
        }
        if (result && result.message) {
          detectionStatus(result.message);
          return;
        }
        if (result && result.coverageStatus === 'no_coverage') {
          detectionStatus('We could not suggest a location right now. Enter it yourself or try again.');
          return;
        }
        if (result && result.coverageStatus === 'ip_unavailable') {
          detectionStatus('We could not suggest a location right now. Enter it yourself or try again.');
          return;
        }
        detectionStatus('We could not suggest a location right now. Enter it yourself or try again.');
      }

      approximateButton.addEventListener('click', async () => {
        detectionStatus('Looking for a location suggestion…', true);
        const result = await requestIpSuggestion(true);
        if (!form.isConnected) return;
        if (!result || result.coverageStatus !== 'matched') showIpLookupFailure(result);
      });

      useDetectedButton.addEventListener('click', async () => {
        if (!ipLookupResult || !form.isConnected) return;
        detectionStatus('Updating your location…', true);
        const wasApplyingDetection = applyingDetection;
        applyingDetection = true;
        try {
          country.value = '';
          if (country.tagName !== 'SELECT') country.dataset.locationCountryCode = '';
          dispatchFieldEvents(country);
          clearRegionAndCity(true);
          Object.keys(manuallyEdited).forEach((field) => {
            manuallyEdited[field] = false;
          });
          saveManualEdits();
          Object.keys(autoSuggested).forEach((field) => {
            autoSuggested[field] = false;
            delete suggestedValues[field];
          });
          saveSuggestedValues();
        } finally {
          applyingDetection = wasApplyingDetection;
        }
        ipSuggestedLocation = false;
        await applyIpLocation(ipLookupResult, null, ipRequestId);
      });

      const cancelIpLookup = () => {
        ipRequestId += 1;
        if (ipController) ipController.abort();
        if (detachObserver) detachObserver.disconnect();
        document.removeEventListener('signup:step-shown', onSignupStepShown);
      };

      function detectLocation(forceRefresh = false) {
        if (!form.isConnected) return;
        if (!forceRefresh && !ipLookupResult && locationData.readCachedIpLocation) {
          const cached = locationData.readCachedIpLocation();
          if (cached) {
            ipLookupResult = cached;
            updateCallingCode(cached.countryCode || countryCodeFor(country));
            applyIpLocation(cached, null, ipRequestId);
            return;
          }
        }
        if (!forceRefresh && ipLookupResult) {
          applyIpLocation(ipLookupResult, null, ipRequestId);
          return;
        }
        detectionStatus('Looking for a location suggestion…', true);
        updateCallingCode(countryCodeFor(country));
        requestIpSuggestion(forceRefresh).then((result) => {
          if (!form.isConnected || (result && result.coverageStatus === 'matched')) return;
          showIpLookupFailure(result);
        });
      }

      function onSignupStepShown(event) {
        if (event.detail && event.detail.step === 5) {
          detectLocation(false);
        }
      }

      let detachObserver = null;
      if (typeof MutationObserver !== 'undefined') {
        detachObserver = new MutationObserver(() => {
          if (!form.isConnected) cancelIpLookup();
        });
        detachObserver.observe(document.documentElement, { childList: true, subtree: true });
      }

      window.addEventListener('pagehide', cancelIpLookup, { once: true });
      document.addEventListener('signup:step-shown', onSignupStepShown);
      detectLocation(false);
    }
  }

  document.querySelectorAll('form[data-auth-form="register"], form[data-profile-form]')
    .forEach(locationFields);
})();
