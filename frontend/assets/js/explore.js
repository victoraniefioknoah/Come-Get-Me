// Coordinates paginated profile exploration, search filters, and profile actions.
(() => {
  const section = document.querySelector('[data-explore-section]');
  if (!section) return;

  const modes = ['search', 'nearby', 'recommended', 'liked', 'new_members'];
  const filterForm = section.querySelector('[data-explore-filter-form]');
  const searchRefineScreen = section.querySelector('[data-search-refine-screen]');
  const searchAllHeader = section.querySelector('[data-search-all-header]');
  const searchAllActions = section.querySelector('[data-search-all-actions]');
  const nearbyAllHeader = section.querySelector('[data-nearby-all-header]');
  const recommendedAllHeader = section.querySelector('[data-recommended-all-header]');
  const likedAllHeader = section.querySelector('[data-liked-all-header]');
  const newMembersAllHeader = section.querySelector('[data-new-members-all-header]');
  const nearbyDistanceUnitToggle = section.querySelector('[data-nearby-distance-unit]');
  let nearbyDistanceUnit = 'mi';
  const profilesById = new Map();
  if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
    window.AppRealtime.on('member-presence', (presence) => {
      if (!presence || typeof presence.userId !== 'string'
        || typeof presence.online !== 'boolean') return;
      updateExploreResultPresence(presence.userId, presence.online);
    });
  }
  const defaultFilters = {
    minAge: '18',
    maxAge: '100',
    gender: '',
    interests: '',
    location: '',
    intent: '',
    ethnicity: '',
    bodyType: '',
    educationLevel: '',
    minHeightCm: '120',
    maxHeightCm: '230',
    hasChildren: '',
    religion: '',
    drugUse: '',
    smoking: '',
    relationshipStatus: '',
    incomeBracket: '',
    wantsChildren: '',
    drinking: '',
    longestRelationship: '',
    withinMiles: '',
    profiles: '',
    sort: 'lastOnline',
    zip: '',
  };
  const filters = { ...defaultFilters };
  let searchTerm = '';
  let initialized = false;
  let exploreSectionActive = false;

  const sectionStates = Object.fromEntries(modes.map((mode) => [
    mode,
    {
      mode,
      page: 0,
      items: [],
      expanded: false,
      hasMore: true,
      loading: false,
      requestId: 0,
      controller: null,
      results: section.querySelector(`[data-explore-results="${mode}"]`),
      status: section.querySelector(`[data-section-status="${mode}"]`),
      nextButton: section.querySelector(`[data-explore-next="${mode}"]`),
      gridLoadMore: section.querySelector(`[data-grid-load-more="${mode}"]`),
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
      if (mode === 'nearby' && state.expanded) renderNearbySkeletons(state.results);
      state.status.textContent = '';
      state.nextButton.hidden = true;
    }

    const requestId = ++state.requestId;
    const page = state.page + 1;
    const controller = new AbortController();
    state.controller = controller;
    state.loading = true;
    state.nextButton.disabled = true;
    state.status.textContent = 'Finding profiles…';

    try {
      const params = new URLSearchParams({
        mode,
        page: String(page),
        limit: '8',
      });
      let requestUrl = `/api/discover/explore?${params.toString()}`;
      if (mode === 'nearby' && state.expanded) {
        requestUrl = '/api/nearby?limit=24';
      }
      if (mode === 'search') {
        params.set('minAge', filters.minAge);
        params.set('maxAge', filters.maxAge);
        if (searchTerm) params.set('q', searchTerm);
        Object.entries(filters).forEach(([name, value]) => {
          if (value && (value !== defaultFilters[name] || name === 'sort')) params.set(name, value);
        });
      }

      const response = await fetch(requestUrl, {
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

      const profiles = mode === 'nearby' && state.expanded
        ? (Array.isArray(payload.items) ? payload.items : []).map((item) => ({
          ...item,
          online: item.isOnline === true,
          distanceMiles: item.distanceMi,
          distanceKilometres: item.distanceKm,
          distanceApproximate: item.distanceApproximate === true,
          photoUrls: item.photoUrl ? [item.photoUrl] : [],
        }))
        : Array.isArray(payload.profiles) ? payload.profiles : [];
      state.items = reset ? profiles : state.items.concat(profiles);
      state.page = page;
      state.hasMore = mode === 'nearby' && state.expanded ? false : Boolean(payload.hasMore);
      updateExplorePageUrl(mode, state.page);
      if (reset) state.results.replaceChildren();
      profiles.forEach((profile) => {
        profilesById.set(profile.id, profile);
      });
      renderProfiles(state, profiles, mode);
      renderViewAllCard(state);
      updateNextButton(state);
      state.status.textContent = state.items.length
        ? ''
        : mode === 'nearby' && payload.locationAvailable === false
          ? 'Nearby profiles will appear when we can match the location saved in your profile.'
          : emptyStatus(mode);
      return true;
    } catch (error) {
      if (error.name !== 'AbortError' && requestId === state.requestId) {
        state.status.textContent = error.message || 'We could not load Explore right now.';
      }
      return false;
    } finally {
      if (requestId === state.requestId) {
        state.loading = false;
        updateNextButton(state);
        updateGridLoadMore(state);
      }
    }
  }

  function advanceSection(mode) {
    const state = sectionStates[mode];
    if (!state || state.loading || state.expanded) return;
    const maxScroll = state.results.scrollWidth - state.results.clientWidth;
    if (maxScroll <= state.results.scrollLeft) return;
    state.results.scrollBy({
      left: Math.min(state.results.clientWidth * 0.8, maxScroll - state.results.scrollLeft),
      behavior: 'smooth',
    });
  }

  function updateNextButton(state) {
    const icon = state.nextButton.querySelector('span');
    if (state.mode === 'search' && state.expanded) {
      state.nextButton.hidden = true;
      return;
    }
    if (state.mode === 'search') {
      state.nextButton.hidden = !state.items.length;
      state.nextButton.disabled = state.loading;
      state.nextButton.setAttribute('aria-label', 'View all Search profiles');
      icon.textContent = '›';
      return;
    }
    if (state.mode === 'nearby') {
      state.nextButton.hidden = !state.expanded && !state.items.length;
      state.nextButton.disabled = state.loading;
      state.nextButton.setAttribute(
        'aria-label',
        state.expanded ? 'Back to Nearby profiles' : 'View all Nearby profiles',
      );
      icon.textContent = state.expanded ? '‹' : '›';
      return;
    }
    if (['recommended', 'liked', 'new_members'].includes(state.mode)) {
      state.nextButton.hidden = state.expanded || !state.items.length;
      state.nextButton.disabled = state.loading;
      state.nextButton.setAttribute(
        'aria-label',
        state.mode === 'recommended'
          ? 'View all Recommended for You profiles'
          : state.mode === 'liked'
            ? 'View all profiles you’ve liked'
            : 'View all new members',
      );
      icon.textContent = '›';
      return;
    }
    if (state.expanded) {
      state.nextButton.hidden = false;
      state.nextButton.disabled = state.loading;
      state.nextButton.setAttribute('aria-label', `Back to ${state.mode.replace('_', ' ')} carousel`);
      icon.textContent = '‹';
      return;
    }

    const canScroll = state.results.scrollWidth > state.results.clientWidth + 1;
    const atEnd = state.results.scrollLeft + state.results.clientWidth >= state.results.scrollWidth - 1;
    state.nextButton.hidden = !canScroll || atEnd;
    state.nextButton.disabled = state.loading;
    state.nextButton.setAttribute('aria-label', `Show more ${state.mode.replace('_', ' ')} profiles`);
    icon.textContent = '›';
  }

  function updateGridLoadMore(state) {
    state.gridLoadMore.hidden = !state.expanded || !state.hasMore;
    state.gridLoadMore.disabled = state.loading;
  }

  function renderViewAllCard(state) {
    state.results.querySelector('.explore-view-all-card')?.remove();
    if (state.expanded
      || (!['recommended', 'liked', 'new_members'].includes(state.mode) && !state.hasMore)
      || !state.items.length) return;

    const card = document.createElement('article');
    card.className = `explore-view-all-card${state.mode === 'nearby' ? ' explore-view-all-card--nearby' : ''}`;
    const button = document.createElement('button');
    button.className = 'explore-view-all-button';
    button.type = 'button';
    button.dataset.exploreViewAll = state.mode;
    button.setAttribute('aria-label', `View all ${state.mode.replace('_', ' ')} profiles`);

    const collage = document.createElement('span');
    collage.className = 'explore-view-all-collage';
    collage.setAttribute('aria-hidden', 'true');
    state.items.slice(0, 4).forEach((profile) => {
      const photo = createPhoto(profile, 'explore-view-all-photo');
      photo.querySelector('img').alt = '';
      collage.append(photo);
    });

    const label = document.createElement('span');
    label.className = 'explore-view-all-label';
    label.textContent = 'View all';
    button.append(collage, label);
    card.append(button);
    state.results.append(card);
  }

  async function openAllProfiles(mode) {
    const state = sectionStates[mode];
    if (!state || state.expanded) return;
    if (mode === 'search') {
      await openAllSearchResults(state);
      return;
    }
    window.history.pushState(
      { ...(window.history.state || {}), section: 'explore', exploreExpanded: mode },
      '',
      window.location.href,
    );
    state.expanded = true;
    state.results.classList.remove('explore-profile-list--horizontal', 'explore-profile-list--grid');
    state.results.scrollLeft = 0;
    state.results.querySelector('.explore-view-all-card')?.remove();
    if (mode === 'nearby') {
      state.results.classList.add('explore-profile-list--grid');
      setNearbyAllView(true);
    } else if (['recommended', 'liked', 'new_members'].includes(mode)) {
      if (mode === 'recommended') setRecommendedAllView(true);
      else if (mode === 'liked') setLikedAllView(true);
      else setNewMembersAllView(true);
      state.results.replaceChildren();
      renderProfiles(state, state.items, mode);
      window.scrollTo(0, 0);
    }
    if (mode === 'nearby') {
      await loadSection(mode, { reset: true });
      return;
    }
    updateNextButton(state);
    updateGridLoadMore(state);
    if (state.hasMore) await loadSection(mode);
  }

  async function openAllSearchResults(state) {
    window.history.pushState(
      {
        ...(window.history.state || {}),
        section: 'explore',
        exploreExpanded: 'search',
        exploreView: 'search-all',
      },
      '',
      window.location.href,
    );
    state.expanded = true;
    setSearchRefineView(false);
    setSearchAllView(true);
    state.results.replaceChildren();
    renderProfiles(state, state.items, 'search');
    state.results.scrollTop = 0;
    updateNextButton(state);
    updateGridLoadMore(state);
    if (state.hasMore) await loadSection('search');
  }

  function renderProfiles(state, profiles, mode) {
    if (!state.items.length && !profiles.length) {
      const emptyState = document.createElement('p');
      emptyState.className = 'explore-empty-state';
      emptyState.textContent = emptyCopy(mode);
      state.results.replaceChildren(emptyState);
      return;
    }
    profiles.forEach((profile) => {
      let card;
      if (mode === 'search' && state.expanded) {
        card = createExploreListCard(profile, searchRelationshipGoal(profile), true);
      } else if (mode === 'nearby' && state.expanded) {
        card = createNearbyAllCard(profile);
      } else if (['recommended', 'liked', 'new_members'].includes(mode) && state.expanded) {
        card = createExploreListCard(
          profile,
          String(profile.bio || '').trim(),
          mode !== 'recommended',
        );
      } else {
        card = createProfileCard(profile, mode);
      }
      state.results.append(card);
    });
  }

  function createExploreListCard(profile, detailText, showPresence) {
    const card = document.createElement('article');
    card.className = 'explore-profile-card explore-search-result-card';

    const openButton = document.createElement('button');
    openButton.className = 'explore-profile-open explore-search-result-open';
    openButton.type = 'button';
    openButton.dataset.profileOpen = '';
    openButton.dataset.profileId = profile.id;
    openButton.setAttribute(
      'aria-label',
      `View ${profile.name}, age ${profile.age}${profile.online ? ', Online' : ''}`,
    );

    const photo = createPhoto(profile, 'explore-card-photo explore-search-result-photo');
    openButton.append(photo);

    const copy = document.createElement('span');
    copy.className = 'explore-search-result-copy';
    const name = document.createElement('span');
    name.className = 'explore-search-result-name';
    name.textContent = profile.name;
    const location = document.createElement('span');
    location.className = 'explore-search-result-location';
    location.textContent = `${profile.age}, ${profile.city || 'Location not shared'}`;
    copy.append(name, location);

    if (detailText) {
      const intent = document.createElement('span');
      intent.className = 'explore-search-result-intent';
      intent.textContent = detailText;
      copy.append(intent);
    }
    if (showPresence) {
      const presence = document.createElement('span');
      presence.className = 'explore-search-result-presence';
      presence.dataset.searchResultPresence = '';
      presence.textContent = 'Online';
      presence.hidden = profile.online !== true;
      copy.append(presence);
    }

    const heart = document.createElement('span');
    heart.className = 'explore-search-result-heart';
    heart.setAttribute('aria-hidden', 'true');
    const heartSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    heartSvg.setAttribute('viewBox', '0 0 24 24');
    const heartPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    heartPath.setAttribute('d', 'M20.8 8.7c0 5.2-8.8 10.1-8.8 10.1S3.2 13.9 3.2 8.7A4.7 4.7 0 0 1 12 6.4a4.7 4.7 0 0 1 8.8 2.3Z');
    heartSvg.append(heartPath);
    heart.append(heartSvg);
    openButton.append(copy, heart);
    card.append(openButton);
    return card;
  }

  function updateExploreResultPresence(userId, online) {
    const profile = profilesById.get(userId);
    if (profile) profile.online = online;
    sectionStates.search.results.querySelectorAll('.explore-profile-open[data-profile-id]').forEach((button) => {
      if (button.dataset.profileId !== userId) return;
      const presence = button.querySelector('[data-search-result-presence]');
      if (presence) presence.hidden = !online;
      const resultProfile = profilesById.get(userId);
      if (resultProfile) {
        button.setAttribute(
          'aria-label',
          `View ${resultProfile.name}, age ${resultProfile.age}${online ? ', Online' : ''}`,
        );
      }
    });
    sectionStates.new_members.results.querySelectorAll('.explore-profile-open[data-profile-id]').forEach((button) => {
      if (button.dataset.profileId !== userId) return;
      const presence = button.querySelector('[data-search-result-presence]');
      if (presence) presence.hidden = !online;
      if (profile) {
        button.setAttribute(
          'aria-label',
          `View ${profile.name}, age ${profile.age}${online ? ', Online' : ''}`,
        );
      }
    });
    sectionStates.liked.results.querySelectorAll('.explore-profile-open[data-profile-id]').forEach((button) => {
      if (button.dataset.profileId !== userId) return;
      const presence = button.querySelector('[data-search-result-presence]');
      if (presence) presence.hidden = !online;
      if (profile) {
        button.setAttribute(
          'aria-label',
          `View ${profile.name}, age ${profile.age}${online ? ', Online' : ''}`,
        );
      }
    });
    sectionStates.nearby.results.querySelectorAll('[data-nearby-result-open]').forEach((button) => {
      if (button.dataset.profileId !== userId) return;
      const presence = button.querySelector('[data-nearby-result-presence]');
      if (presence) presence.hidden = !online;
      if (profile) {
        const distance = Number.isFinite(profile.distanceMiles) ? `, ${profile.distanceMiles} mi away` : '';
        button.setAttribute(
          'aria-label',
          `View ${profile.name}, age ${profile.age}${distance}${online ? ', Online' : ''}`,
        );
      }
    });
  }

  function searchRelationshipGoal(profile) {
    const goal = Array.isArray(profile.relationshipGoals) ? profile.relationshipGoals[0] : '';
    if (!goal) return String(profile.bio || '').trim().slice(0, 90);
    const labels = {
      'Serious relationship': 'Is looking for a relationship',
      'Long-term relationship': 'Is looking for a long-term relationship',
      Marriage: 'Is looking for marriage',
      Friendship: 'Is looking for friendship',
      'Casual dating': 'Wants to date casually',
      'Someone to talk to': 'Is looking for someone to talk to',
      Companionship: 'Is looking for companionship',
      'Still figuring it out': 'Is still figuring it out',
    };
    return labels[goal] || goal;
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
    window.CGMVerifiedBadge?.appendMemberBadge(name, profile);
    title.append(name);
    const city = document.createElement('span');
    city.className = 'explore-card-city';
    city.textContent = `${profile.age}, ${profile.city || 'Location not shared'}`;
    copy.append(title, city);
    if (mode === 'search') {
      const presence = document.createElement('span');
      presence.className = 'explore-card-online';
      presence.dataset.searchResultPresence = '';
      presence.textContent = 'Online';
      presence.hidden = profile.online !== true;
      copy.append(presence);
      openButton.setAttribute(
        'aria-label',
        `View ${profile.name}, age ${profile.age}${profile.online ? ', Online' : ''}`,
      );
    }
    openButton.append(copy);
    card.append(openButton);
    return card;
  }

  function createNearbyAllCard(profile) {
    const card = document.createElement('article');
    card.className = 'explore-profile-card explore-profile-card--nearby-all';

    const openButton = document.createElement('button');
    openButton.className = 'explore-profile-open explore-nearby-profile-open';
    openButton.type = 'button';
    openButton.dataset.profileOpen = '';
    openButton.dataset.nearbyResultOpen = '';
    openButton.dataset.profileId = profile.id;

    const distance = nearbyDistanceUnit === 'km' ? profile.distanceKilometres : profile.distanceMiles;
    const distanceLabelText = Number.isFinite(distance)
      ? `${distance < 1 ? '<1' : Math.round(distance)} ${nearbyDistanceUnit}`
      : '';
    const approximateDistance = profile.distanceApproximate ? `~${distanceLabelText}` : distanceLabelText;
    openButton.setAttribute(
      'aria-label',
      `View ${profile.name}, approximately ${distanceLabelText}${profile.online ? ', Online' : ''}`,
    );
    const photo = createPhoto(profile, 'explore-card-photo explore-nearby-photo');
    const addFishPlaceholder = () => {
      if (photo.querySelector('.explore-nearby-fish-placeholder')) return;
      const fish = document.createElement('img');
      fish.className = 'explore-nearby-fish-placeholder';
      fish.src = '/assets/images/fish-frame.svg';
      fish.alt = '';
      fish.setAttribute('aria-hidden', 'true');
      photo.append(fish);
    };
    if (!profile.photoUrl) addFishPlaceholder();
    else photo.querySelector('img')?.addEventListener('error', addFishPlaceholder, { once: true });
    openButton.append(photo);

    const details = document.createElement('span');
    details.className = 'explore-nearby-card-details';
    const distanceLabel = document.createElement('span');
    distanceLabel.className = 'explore-nearby-distance';
    distanceLabel.textContent = approximateDistance;
    details.append(distanceLabel);
    const presence = document.createElement('span');
    presence.className = 'explore-nearby-online';
    presence.dataset.nearbyResultPresence = '';
    presence.textContent = 'Online';
    presence.hidden = profile.online !== true;
    details.append(presence);
    openButton.append(details);
    card.append(openButton);
    return card;
  }

  function renderNearbySkeletons(results) {
    for (let index = 0; index < 6; index += 1) {
      const card = document.createElement('article');
      card.className = 'explore-profile-card explore-profile-card--nearby-all explore-nearby-skeleton';
      card.setAttribute('aria-hidden', 'true');
      results.append(card);
    }
  }

  function emptyCopy(mode) {
    if (mode === 'liked') return 'No one here yet.';
    if (mode === 'recommended') return 'There are no recommended profiles to show right now. Check back soon.';
    if (mode === 'new_members') return 'There are no new profiles to show right now. Check back soon.';
    return 'Try a different search or update your filters.';
  }

  function emptyStatus(mode) {
    if (mode === 'liked') return '';
    if (mode === 'recommended') return 'No recommended profiles are available right now.';
    if (mode === 'new_members') return 'No new members are available right now.';
    if (mode === 'nearby') return 'No Nearby profiles match your dating preferences right now.';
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

  async function restoreSearchResults() {
    const state = sectionStates.search;
    await loadSection('search', { reset: true });
    while (state.page < 1 && state.hasMore) {
      const loaded = await loadSection('search');
      if (!loaded) break;
    }
  }

  function readExpandedMode() {
    if (['search-all', 'refine'].includes(window.history.state?.exploreView)) return 'search';
    const mode = window.history.state?.exploreExpanded;
    return modes.includes(mode) ? mode : null;
  }

  function readExploreView() {
    const view = window.history.state?.exploreView;
    return ['explore', 'search-all', 'refine'].includes(view) ? view : null;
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
    delete state.exploreExpanded;
    window.history[historyMode === 'push' ? 'pushState' : 'replaceState'](state, '', url);
  }

  function writeSearchFiltersToUrl() {
    const url = new URL(window.location.href);
    Object.entries({ q: searchTerm, ...filters }).forEach(([name, value]) => {
      if (value && value !== defaultFilters[name]) url.searchParams.set(name, value);
      else url.searchParams.delete(name);
    });
    url.searchParams.delete('explorePage_search');
    window.history.replaceState({ ...(window.history.state || {}), section: 'explore' }, '', url);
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
    Object.keys(defaultFilters).forEach((name) => {
      if (['minAge', 'maxAge', 'gender', 'interests', 'location'].includes(name)) return;
      const value = params.get(name);
      filters[name] = value == null ? defaultFilters[name] : value.slice(0, name === 'zip' ? 12 : 100);
    });
    populateFilterForm();
  }

  async function restoreSections(pageCounts = readPageCounts(), expandedMode = readExpandedMode()) {
    const exploreView = readExploreView();
    await Promise.all(modes.map(async (mode) => {
      const state = sectionStates[mode];
      state.expanded = mode === expandedMode;
      if (mode === 'search') {
        setSearchAllView(state.expanded && exploreView !== 'refine');
        setSearchRefineView(exploreView === 'refine');
      } else {
        state.results.classList.toggle('explore-profile-list--horizontal', !state.expanded);
        state.results.classList.toggle(
          'explore-profile-list--grid',
          state.expanded && !['recommended', 'liked', 'new_members'].includes(mode),
        );
        if (mode === 'nearby') setNearbyAllView(state.expanded);
        if (mode === 'recommended') setRecommendedAllView(state.expanded);
        if (mode === 'liked') setLikedAllView(state.expanded);
        if (mode === 'new_members') setNewMembersAllView(state.expanded);
      }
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
    const values = { ...defaultFilters };
    Object.keys(values).forEach((name) => {
      const value = data.get(name);
      values[name] = value == null ? filters[name] : String(value).trim();
    });
    values.zip = values.zip.trim().toUpperCase();
    return values;
  }

  function populateFilterForm() {
    Object.entries(filters).forEach(([name, value]) => {
      const control = filterForm.elements.namedItem(name);
      if (control) control.value = value;
    });
    updateAgeRangeLabel();
    updateHeightOptions();
  }

  applyUrlState();

  function openSearchRefine() {
    if (!section.classList.contains('explore-search-all-active')) {
      openAllSearchResults(sectionStates.search);
    }
    const state = {
      ...(window.history.state || {}),
      section: 'explore',
      exploreExpanded: 'search',
      exploreView: 'refine',
      exploreReturnView: 'search-all',
    };
    window.history.replaceState(state, '', window.location.href);
    sectionStates.search.expanded = true;
    populateFilterForm();
    setSearchAllView(false);
    setSearchRefineView(true);
  }

  function setSearchAllView(active) {
    section.classList.toggle('explore-search-all-active', active);
    document.body.classList.toggle('explore-search-all-open', active);
    searchAllHeader.hidden = !active;
    searchAllActions.hidden = !active;
    sectionStates.search.results.classList.toggle('explore-profile-list--search-all', active);
    sectionStates.search.results.classList.toggle('explore-profile-list--horizontal', !active);
    sectionStates.search.results.classList.remove('explore-profile-list--grid');
  }

  function setNearbyAllView(active) {
    section.classList.toggle('explore-nearby-all-active', active);
    document.body.classList.toggle('explore-nearby-all-open', active);
    nearbyAllHeader.hidden = !active;
    sectionStates.nearby.results.classList.toggle('explore-profile-list--nearby-all', active);
  }

  function setRecommendedAllView(active) {
    section.classList.toggle('explore-recommended-all-active', active);
    document.body.classList.toggle('explore-recommended-all-open', active);
    recommendedAllHeader.hidden = !active;
    sectionStates.recommended.results.classList.toggle('explore-profile-list--recommended-all', active);
  }

  function setLikedAllView(active) {
    section.classList.toggle('explore-liked-all-active', active);
    document.body.classList.toggle('explore-liked-all-open', active);
    likedAllHeader.hidden = !active;
    sectionStates.liked.results.classList.toggle('explore-profile-list--liked-all', active);
  }

  function setNewMembersAllView(active) {
    section.classList.toggle('explore-new-members-all-active', active);
    document.body.classList.toggle('explore-new-members-all-open', active);
    newMembersAllHeader.hidden = !active;
    sectionStates.new_members.results.classList.toggle('explore-profile-list--new-members-all', active);
  }

  function setSearchRefineView(active) {
    section.classList.toggle('explore-search-refine-active', active);
    document.body.classList.toggle('explore-search-all-open', active || section.classList.contains('explore-search-all-active'));
    searchRefineScreen.hidden = !active;
  }

  function returnFromSearchRefine() {
    const state = { ...(window.history.state || {}), section: 'explore' };
    const returnView = state.exploreReturnView;
    if (returnView !== 'search-all') {
      window.history.back();
      return;
    }

    delete state.exploreReturnView;
    state.exploreExpanded = 'search';
    state.exploreView = 'search-all';
    window.history.replaceState(state, '', window.location.href);
    sectionStates.search.expanded = true;
    setSearchRefineView(false);
    setSearchAllView(true);
  }

  function updateAgeRangeLabel() {
    const minAge = filterForm.elements.namedItem('minAge');
    const maxAge = filterForm.elements.namedItem('maxAge');
    if (!minAge || !maxAge) return;
    const min = Number(minAge.value);
    const max = Number(maxAge.value);
    section.querySelector('[data-age-range-label]').value = `${min}–${max}`;
    minAge.style.setProperty('--range-start', `${((min - 18) / 82) * 100}%`);
    minAge.style.setProperty('--range-end', `${((max - 18) / 82) * 100}%`);
  }

  function updateHeightOptions() {
    const minimum = Number(filterForm.elements.namedItem('minHeightCm').value);
    const maximum = Number(filterForm.elements.namedItem('maxHeightCm').value);
    const minControl = filterForm.elements.namedItem('minHeightCm');
    const maxControl = filterForm.elements.namedItem('maxHeightCm');
    minControl.setCustomValidity(minimum && maximum && minimum > maximum ? 'Minimum height must not exceed maximum height.' : '');
    maxControl.setCustomValidity(minimum && maximum && minimum > maximum ? 'Maximum height must be at least the minimum height.' : '');
  }

  function setFilters(nextFilters) {
    Object.assign(filters, nextFilters);
    populateFilterForm();
    writeSearchFiltersToUrl();
    window.history.replaceState({
      ...(window.history.state || {}),
      section: 'explore',
      exploreExpanded: 'search',
      exploreView: 'search-all',
    }, '', window.location.href);
    setSearchRefineView(false);
    sectionStates.search.expanded = true;
    setSearchAllView(true);
    restoreSearchResults();
  }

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
    const minHeight = Number(nextFilters.minHeightCm);
    const maxHeight = Number(nextFilters.maxHeightCm);
    if (minHeight && maxHeight && minHeight > maxHeight) {
      error.textContent = 'Minimum height must not exceed maximum height.';
      return;
    }
    error.textContent = '';
    setFilters(nextFilters);
  });

  section.querySelectorAll('[data-refine-open]').forEach((button) => {
    button.addEventListener('click', openSearchRefine);
  });
  section.querySelector('[data-search-refine-back]').addEventListener('click', returnFromSearchRefine);
  section.querySelector('[data-search-all-back]').addEventListener('click', () => window.history.back());
  section.querySelector('[data-recommended-all-back]').addEventListener('click', () => window.history.back());
  section.querySelector('[data-liked-all-back]').addEventListener('click', () => window.history.back());
  section.querySelector('[data-new-members-all-back]').addEventListener('click', () => window.history.back());
  section.querySelector('[data-nearby-all-open]').addEventListener('click', () => openAllProfiles('nearby'));
  nearbyDistanceUnitToggle.addEventListener('click', () => {
    nearbyDistanceUnit = nearbyDistanceUnit === 'mi' ? 'km' : 'mi';
    nearbyDistanceUnitToggle.textContent = nearbyDistanceUnit;
    nearbyDistanceUnitToggle.setAttribute('aria-pressed', String(nearbyDistanceUnit === 'km'));
    nearbyDistanceUnitToggle.setAttribute(
      'aria-label',
      `Show distances in ${nearbyDistanceUnit === 'km' ? 'miles' : 'kilometres'}`,
    );
    const nearbyState = sectionStates.nearby;
    if (nearbyState.expanded) {
      nearbyState.results.replaceChildren();
      renderProfiles(nearbyState, nearbyState.items, 'nearby');
    }
  });
  filterForm.querySelectorAll('[data-age-min], [data-age-max]').forEach((input) => {
    input.addEventListener('input', () => {
      const minControl = filterForm.elements.namedItem('minAge');
      const maxControl = filterForm.elements.namedItem('maxAge');
      if (Number(minControl.value) > Number(maxControl.value)) {
        if (input === minControl) maxControl.value = minControl.value;
        else minControl.value = maxControl.value;
      }
      updateAgeRangeLabel();
    });
  });
  section.querySelectorAll('[data-explore-next]').forEach((button) => {
    button.addEventListener('click', () => {
      const state = sectionStates[button.dataset.exploreNext];
      if (!state) return;
      if (state.mode === 'search' && !state.expanded) {
        openAllProfiles('search');
        return;
      }
      if (state.mode === 'nearby' && !state.expanded) {
        openAllProfiles('nearby');
        return;
      }
      if (['recommended', 'liked', 'new_members'].includes(state.mode) && !state.expanded) {
        openAllProfiles(state.mode);
        return;
      }
      if (state?.expanded) {
        window.history.back();
        return;
      }
      advanceSection(button.dataset.exploreNext);
    });
  });
  section.querySelectorAll('[data-grid-load-more]').forEach((button) => {
    button.addEventListener('click', () => loadSection(button.dataset.gridLoadMore));
  });
  Object.values(sectionStates).forEach((state) => {
    state.results.addEventListener('scroll', () => updateNextButton(state), { passive: true });
  });
  window.addEventListener('resize', () => Object.values(sectionStates).forEach(updateNextButton));
  section.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-nearby-all-back]')) {
      window.history.back();
      return;
    }
    if (event.target.closest('[data-search-all-open]')) {
      openAllProfiles('search');
      return;
    }
    if (event.target.closest('[data-recommended-all-open]')) {
      openAllProfiles('recommended');
      return;
    }
    if (event.target.closest('[data-liked-all-open]')) {
      openAllProfiles('liked');
      return;
    }
    if (event.target.closest('[data-new-members-all-open]')) {
      openAllProfiles('new_members');
      return;
    }
    const viewAllButton = event.target.closest('[data-explore-view-all]');
    if (viewAllButton) {
      openAllProfiles(viewAllButton.dataset.exploreViewAll);
      return;
    }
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
    exploreSectionActive = true;
    applyUrlState();
    const expandedMode = readExpandedMode();
    const pageCounts = readPageCounts();
    if (expandedMode !== 'search') {
      pageCounts.search = 1;
      updateExplorePageUrl('search', 1);
    }
    restoreSections(pageCounts, expandedMode);
  }

  document.addEventListener('app:section-change', (event) => {
    const activeExploreView = event.detail.section === 'explore' && event.detail.view === 'section';
    if (!activeExploreView) {
      exploreSectionActive = false;
      setSearchAllView(false);
      setSearchRefineView(false);
      setNearbyAllView(false);
      setRecommendedAllView(false);
      setLikedAllView(false);
      setNewMembersAllView(false);
      return;
    }
    if (!initialized) {
      initExploreIfActive();
    } else {
      const expandedMode = readExpandedMode();
      const currentExpandedMode = modes.find((mode) => sectionStates[mode].expanded) || null;
      const searchViewNeedsRestore = expandedMode === 'search'
        && !section.classList.contains('explore-search-all-active');
      if (exploreSectionActive && expandedMode === currentExpandedMode && !searchViewNeedsRestore) return;
      exploreSectionActive = true;
      applyUrlState();
      const pageCounts = readPageCounts();
      if (expandedMode !== 'search') {
        pageCounts.search = 1;
        updateExplorePageUrl('search', 1);
      }
      restoreSections(pageCounts, expandedMode);
    }
  });

  if (document.querySelector('[data-app-section]')?.dataset.activeSection === 'explore'
    || new URLSearchParams(window.location.search).get('section') === 'explore') {
    initExploreIfActive();
  }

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
