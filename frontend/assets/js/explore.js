// Coordinates paginated profile exploration, search filters, and profile actions.
(() => {
  const section = document.querySelector('[data-explore-section]');
  if (!section) return;

  const modes = ['search', 'nearby', 'recommended', 'liked', 'new_members'];
  const searchForm = section.querySelector('[data-explore-search]');
  const searchInput = searchForm.querySelector('[name="q"]');
  const filterForm = section.querySelector('[data-explore-filter-form]');
  const filterDialog = section.querySelector('[data-refine-dialog]');
  const profilesById = new Map();
  const defaultFilters = { minAge: '18', maxAge: '100', gender: '', interests: '', location: '' };
  const filters = { ...defaultFilters };
  let searchTerm = '';
  let initialized = false;

  const sectionStates = Object.fromEntries(modes.map((mode) => [
    mode,
    {
      page: 0,
      items: [],
      hasMore: true,
      loading: false,
      requestId: 0,
      controller: null,
      results: section.querySelector(`[data-explore-results="${mode}"]`),
      status: section.querySelector(`[data-section-status="${mode}"]`),
      loadMore: section.querySelector(`[data-load-more="${mode}"]`),
    },
  ]));

  async function loadSection(mode, { reset = false } = {}) {
    const state = sectionStates[mode];
    if (!state || (!reset && (state.loading || !state.hasMore))) return false;
    if (reset) {
      if (state.controller) state.controller.abort();
      state.requestId += 1;
      state.page = 0;
      state.items = [];
      state.hasMore = true;
      state.results.replaceChildren();
      state.status.textContent = '';
      state.loadMore.hidden = true;
    }

    const requestId = ++state.requestId;
    const page = state.page + 1;
    const controller = new AbortController();
    state.controller = controller;
    state.loading = true;
    state.loadMore.disabled = true;
    state.status.textContent = 'Finding profiles…';

    try {
      const params = new URLSearchParams({
        mode,
        page: String(page),
        limit: '8',
        minAge: filters.minAge,
        maxAge: filters.maxAge,
      });
      if (mode === 'search' && searchTerm) params.set('q', searchTerm);
      if (filters.gender) params.set('gender', filters.gender);
      if (filters.interests) params.set('interests', filters.interests);
      if (filters.location) params.set('location', filters.location);

      const response = await fetch(`/api/discover/explore?${params.toString()}`, {
        credentials: 'same-origin',
        signal: controller.signal,
      });
      if (response.status === 401) {
        window.location.assign('/pages/login.html');
        return;
      }
      if (response.status === 409) {
        window.location.assign('/pages/edit_profile.html');
        return;
      }

      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'We could not load Explore right now.');
      if (requestId !== state.requestId) return;

      const profiles = Array.isArray(payload.profiles) ? payload.profiles : [];
      state.items = reset ? profiles : state.items.concat(profiles);
      state.page = page;
      state.hasMore = Boolean(payload.hasMore);
      updateExplorePageUrl(mode, state.page);
      profiles.forEach((profile) => {
        profilesById.set(profile.id, profile);
      });
      renderProfiles(state, profiles, mode);
      state.status.textContent = state.items.length ? '' : emptyStatus(mode);
      state.loadMore.hidden = !state.hasMore;
      return true;
    } catch (error) {
      if (error.name !== 'AbortError' && requestId === state.requestId) {
        state.status.textContent = error.message || 'We could not load Explore right now.';
      }
      return false;
    } finally {
      if (requestId === state.requestId) {
        state.loading = false;
        state.loadMore.disabled = false;
      }
    }
  }

  function renderProfiles(state, profiles, mode) {
    if (!state.items.length && !profiles.length) {
      if (mode === 'liked') {
        state.results.replaceChildren();
        return;
      }
      const emptyState = document.createElement('p');
      emptyState.className = 'explore-empty-state';
      emptyState.textContent = emptyCopy(mode);
      state.results.replaceChildren(emptyState);
      return;
    }
    profiles.forEach((profile) => state.results.append(createProfileCard(profile, mode)));
  }

  function createProfileCard(profile, mode) {
    const card = document.createElement('article');
    card.className = `explore-profile-card${mode === 'nearby' ? ' explore-profile-card--nearby' : ''}`;

    const openButton = document.createElement('button');
    openButton.className = 'explore-profile-open';
    openButton.type = 'button';
    openButton.dataset.profileOpen = '';
    openButton.dataset.profileId = profile.id;
    openButton.setAttribute('aria-label', `View ${profile.name}, age ${profile.age}`);

    const photo = createPhoto(profile, 'explore-card-photo');
    openButton.append(photo);

    const copy = document.createElement('span');
    copy.className = 'explore-card-copy';
    const title = document.createElement('span');
    title.className = 'explore-card-title';
    const name = document.createElement('span');
    name.textContent = profile.name;
    const verificationBadge = window.CGMVerifiedBadge?.appendMemberBadge(name, profile);
    const age = document.createElement('span');
    age.textContent = `, ${profile.age}`;
    if (verificationBadge) age.className = 'cgm-verified-age-after-badge';
    title.append(name, age);
    const city = document.createElement('span');
    city.className = 'explore-card-city';
    city.textContent = profile.city || 'Location not shared';
    copy.append(title, city);
    openButton.append(copy);
    card.append(openButton);
    return card;
  }

  function emptyCopy(mode) {
    if (mode === 'liked') return 'Profiles you’ve liked will appear here.';
    if (mode === 'new_members') return 'There are no new profiles to show right now. Check back soon.';
    return 'Try a different search or update your filters.';
  }

  function emptyStatus(mode) {
    if (mode === 'liked') return '';
    if (mode === 'new_members') return 'No new members are available right now.';
    return 'No profiles match these filters yet.';
  }

  function createPhoto(profile, className) {
    const wrapper = document.createElement('span');
    wrapper.className = className;
    const image = document.createElement('img');
    image.alt = `${profile.name}'s profile`;
    image.loading = 'lazy';
    const hasPhoto = window.CGMImages.setProfileImage(image, profile, {
      fallback: null,
      onError: () => {
        wrapper.classList.add('is-placeholder');
      },
    });
    if (!hasPhoto) wrapper.classList.add('is-placeholder');
    wrapper.append(image);
    return wrapper;
  }

  function readPageCounts() {
    const params = new URLSearchParams(window.location.search);
    return Object.fromEntries(modes.map((mode) => {
      const requested = Number.parseInt(params.get(`explorePage_${mode}`), 10);
      return [mode, Number.isInteger(requested) ? Math.min(50, Math.max(1, requested)) : 1];
    }));
  }

  function writeExploreUrl(historyMode, pageCounts) {
    const url = new URL(window.location.href);
    const values = { q: searchTerm, ...filters };
    Object.entries(values).forEach(([name, value]) => {
      if (value && value !== defaultFilters[name]) url.searchParams.set(name, value);
      else url.searchParams.delete(name);
    });
    modes.forEach((mode) => {
      const page = pageCounts[mode] || 1;
      if (page > 1) url.searchParams.set(`explorePage_${mode}`, String(page));
      else url.searchParams.delete(`explorePage_${mode}`);
    });
    const state = { ...(window.history.state || {}), section: 'explore' };
    window.history[historyMode === 'push' ? 'pushState' : 'replaceState'](state, '', url);
  }

  function updateExplorePageUrl(mode, page) {
    const url = new URL(window.location.href);
    const key = `explorePage_${mode}`;
    if (page > 1) url.searchParams.set(key, String(page));
    else url.searchParams.delete(key);
    window.history.replaceState({ ...(window.history.state || {}) }, '', url);
  }

  function applyUrlState() {
    const params = new URLSearchParams(window.location.search);
    searchTerm = (params.get('q') || '').slice(0, 80).trim();
    searchInput.value = searchTerm;
    const minAge = params.get('minAge') || defaultFilters.minAge;
    const maxAge = params.get('maxAge') || defaultFilters.maxAge;
    const parsedMin = Number(minAge);
    const parsedMax = Number(maxAge);
    if (Number.isInteger(parsedMin) && Number.isInteger(parsedMax)
      && parsedMin >= 18 && parsedMax <= 100 && parsedMin <= parsedMax) {
      filters.minAge = String(parsedMin);
      filters.maxAge = String(parsedMax);
    } else {
      filters.minAge = defaultFilters.minAge;
      filters.maxAge = defaultFilters.maxAge;
    }
    filters.gender = (params.get('gender') || '').slice(0, 40);
    filters.interests = (params.get('interests') || '').slice(0, 300);
    filters.location = (params.get('location') || '').slice(0, 100);
    populateFilterForm();
  }

  async function restoreSections(pageCounts = readPageCounts()) {
    await Promise.all(modes.map(async (mode) => {
      const state = sectionStates[mode];
      let loaded = await loadSection(mode, { reset: true });
      while (loaded && state.page < pageCounts[mode] && state.hasMore) {
        loaded = await loadSection(mode);
      }
    }));
  }

  async function refreshAllSections() {
    const pageCounts = Object.fromEntries(modes.map((mode) => [
      mode,
      Math.max(1, sectionStates[mode].page),
    ]));
    await restoreSections(pageCounts);
  }

  function readFilterValues() {
    const data = new FormData(filterForm);
    return {
      minAge: String(data.get('minAge')).trim(),
      maxAge: String(data.get('maxAge')).trim(),
      gender: String(data.get('gender')).trim(),
      interests: String(data.get('interests')).trim(),
      location: String(data.get('location')).trim(),
    };
  }

  function populateFilterForm() {
    Object.entries(filters).forEach(([name, value]) => {
      const control = filterForm.elements.namedItem(name);
      if (control) control.value = value;
    });
  }

  applyUrlState();

  function setFilters(nextFilters) {
    Object.assign(filters, nextFilters);
    populateFilterForm();
    filterDialog.close();
    const pageCounts = Object.fromEntries(modes.map((mode) => [mode, 1]));
    writeExploreUrl('push', pageCounts);
    restoreSections(pageCounts);
  }

  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    searchTerm = searchInput.value.trim();
    const pageCounts = Object.fromEntries(modes.map((mode) => [mode, 1]));
    writeExploreUrl('push', pageCounts);
    restoreSections(pageCounts);
  });

  filterForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const nextFilters = readFilterValues();
    const minAge = Number(nextFilters.minAge);
    const maxAge = Number(nextFilters.maxAge);
    const error = section.querySelector('[data-filter-error]');
    if (!Number.isInteger(minAge) || !Number.isInteger(maxAge) || minAge < 18 || maxAge > 100 || minAge > maxAge) {
      error.textContent = 'Choose ages from 18 to 100, with the minimum no greater than the maximum.';
      return;
    }
    error.textContent = '';
    setFilters(nextFilters);
  });

  section.querySelectorAll('[data-refine-open]').forEach((button) => {
    button.addEventListener('click', () => {
      populateFilterForm();
      section.querySelector('[data-filter-error]').textContent = '';
      filterDialog.showModal();
    });
  });
  section.querySelector('[data-refine-close]').addEventListener('click', () => filterDialog.close());
  section.querySelector('[data-clear-filters]').addEventListener('click', () => {
    setFilters({ minAge: '18', maxAge: '100', gender: '', interests: '', location: '' });
  });
  section.querySelectorAll('[data-load-more]').forEach((button) => {
    button.addEventListener('click', () => loadSection(button.dataset.loadMore));
  });
  section.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const openButton = event.target.closest('[data-profile-open]');
    if (openButton) {
      const profile = profilesById.get(openButton.dataset.profileId);
      if (profile) window.openPublicProfile(profile.id);
      return;
    }
  });

  function initExploreIfActive() {
    if (initialized) return;
    initialized = true;
    applyUrlState();
    restoreSections();
  }

  document.addEventListener('app:section-change', (event) => {
    if (event.detail.section !== 'explore') return;
    initExploreIfActive();
  });

  if (document.querySelector('[data-app-section]')?.dataset.activeSection === 'explore'
    || new URLSearchParams(window.location.search).get('section') === 'explore') {
    initExploreIfActive();
  }

  window.addEventListener('popstate', () => {
    applyUrlState();
    if (new URLSearchParams(window.location.search).get('section') === 'explore') {
      restoreSections();
    }
  });

  if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
    let exploreRefreshTimer = null;
    const refreshExploreLive = () => {
      if (!initialized) return;
      clearTimeout(exploreRefreshTimer);
      exploreRefreshTimer = setTimeout(() => {
        restoreSections();
      }, 300);
    };
    window.AppRealtime.on('profile:updated', refreshExploreLive);
    window.AppRealtime.on('match:created', refreshExploreLive);
    window.AppRealtime.on('interest:updated', refreshExploreLive);
  }
})();
