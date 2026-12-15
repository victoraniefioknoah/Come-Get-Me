// Loads profile views and incoming likes, then handles profile responses.
(() => {
  const section = document.querySelector('[data-interest-section]');
  if (!section) return;

  const interestList = section.querySelector('[data-interest-list]');
  const statusMessage = section.querySelector('[data-interest-status-message]');
  const notice = section.querySelector('[data-interest-notice]');
  const loadMoreButton = section.querySelector('[data-interest-load-more]');
  const filterControl = section.querySelector('[data-interest-filter-control]');
  const interestsById = new Map();
  const pendingActions = new Set();
  let loadSequence = 0;
  const requestedFilter = new URLSearchParams(window.location.search).get('interestFilter');
  const state = {
    filter: ['everyone', 'verified', 'nearby'].includes(requestedFilter) ? requestedFilter : 'everyone',
    page: 1,
    hasMore: false,
    loading: false,
  };
  let loaded = false;

  async function request(url, options = {}) {
    const response = await fetch(url, { credentials: 'same-origin', ...options });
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
    if (!response.ok) throw new Error(payload.error || 'We could not load your interests.');
    return payload;
  }

  async function loadInterests({ reset = false } = {}) {
    if ((!reset && state.loading) || (!reset && !state.hasMore)) return false;
    if (reset) {
      state.page = 1;
      state.hasMore = false;
      interestsById.clear();
      interestList.replaceChildren();
      loadMoreButton.hidden = true;
    }

    const requestId = ++loadSequence;
    state.loading = true;
    loadMoreButton.disabled = true;
    setStatus(reset ? 'Loading your interests…' : 'Loading more interests…');
    try {
      const params = new URLSearchParams({
        filter: state.filter,
        page: String(state.page),
        limit: '12',
      });
      const payload = await request(`/api/interests?${params.toString()}`);
      if (requestId !== loadSequence) return;
      if (payload.filter !== state.filter || !Array.isArray(payload.interests)) {
        throw new Error('The interest list could not be displayed. Please try again.');
      }

      payload.interests.forEach((interest) => {
        interestsById.set(interest.id, interest);
        interestList.append(createInterestCard(interest));
      });
      state.hasMore = Boolean(payload.hasMore);
      state.page = payload.page + 1;
      updateInterestUrl('replace', state.page - 1);
      loadMoreButton.hidden = !state.hasMore;

      if (reset && payload.interests.length === 0) renderEmptyState();
      setStatus('');
      fetch('/api/interests/seen', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'all' }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((counts) => {
          const unseen = counts && typeof counts.interestUnseenCount === 'number'
            ? counts.interestUnseenCount
            : 0;
          window.CGMNavBadges?.updateNavBadge('interest', unseen);
        })
        .catch(() => {});
      return true;
    } catch (error) {
      if (requestId === loadSequence) {
        setStatus(error.message || 'We could not load your interests. Please try again.', true);
      }
      return false;
    } finally {
      if (requestId === loadSequence) {
        state.loading = false;
        loadMoreButton.disabled = false;
      }
    }
  }

  function createInterestCard(interest) {
    const card = document.createElement('article');
    card.className = 'interest-card';
    card.dataset.interestId = interest.id;

    const header = document.createElement('header');
    header.className = 'interest-card-header';
    const photo = document.createElement('img');
    photo.className = 'interest-card-photo';
    window.CGMImages.setProfileImage(photo, interest.person);
    photo.alt = '';
    photo.loading = 'lazy';
    photo.decoding = 'async';
    const photoButton = document.createElement('button');
    photoButton.className = 'interest-card-photo-button';
    photoButton.type = 'button';
    photoButton.dataset.interestAction = 'preview';
    photoButton.setAttribute('aria-label', `View ${interest.person.name}'s profile`);
    photoButton.append(photo);

    const summary = document.createElement('div');
    summary.className = 'interest-card-summary';
    const name = document.createElement('h2');
    const displayName = document.createElement('span');
    displayName.textContent = interest.person.name;
    const verificationBadge = window.CGMVerifiedBadge?.appendMemberBadge(displayName, interest.person);
    const age = document.createElement('span');
    age.textContent = `, ${interest.person.age}`;
    if (verificationBadge) age.className = 'cgm-verified-age-after-badge';
    name.append(displayName, age);
    const location = document.createElement('p');
    location.textContent = interest.person.city || 'Location not shared';
    summary.append(name, location);

    const badge = document.createElement('span');
    badge.className = `interest-badge${interest.status === 'new' ? ' interest-badge--new' : ''}`;
    badge.textContent = interest.hasLiked
      ? interest.hasViewed ? 'Liked & viewed you' : interest.action === 'super_like' ? 'Super Liked you' : 'Liked you'
      : 'Viewed you';
    header.append(photoButton, badge);
    card.append(header, summary);

    const footer = document.createElement('footer');
    footer.className = 'interest-card-footer';
    const viewedAt = document.createElement('time');
    viewedAt.dateTime = interest.createdAt;
    viewedAt.textContent = `Interested ${formatDate(interest.createdAt)}`;

    const actions = document.createElement('div');
    actions.className = 'interest-card-actions';
    if (interest.status === 'new') {
      const likeButton = document.createElement('button');
      likeButton.type = 'button';
      likeButton.className = 'interest-like-button';
      likeButton.dataset.interestAction = 'like';
      likeButton.textContent = interest.hasLiked ? 'Like back' : 'Like';
      likeButton.setAttribute('aria-label', `${likeButton.textContent} ${interest.person.name}`);
      const passButton = document.createElement('button');
      passButton.type = 'button';
      passButton.dataset.interestAction = 'pass';
      passButton.textContent = 'Pass';
      passButton.setAttribute('aria-label', `Pass on ${interest.person.name}`);
      actions.append(likeButton, passButton);
    } else if (interest.matchId) {
      actions.append(createMatchLink(interest.matchId));
    }

    footer.append(viewedAt);
    if (actions.childElementCount) footer.append(actions);
    card.append(footer);
    return card;
  }

  function createMatchLink(matchId) {
    const link = document.createElement('a');
    link.className = 'interest-match-link';
    link.href = `/pages/app.html?section=chat&match=${encodeURIComponent(matchId)}`;
    link.textContent = 'Open match';
    return link;
  }

  function renderEmptyState() {
    const empty = document.createElement('article');
    empty.className = 'interest-empty';

    const illustration = document.createElement('div');
    const heading = document.createElement('h2');
    const copy = document.createElement('p');
    illustration.className = 'interest-empty-art';
    illustration.setAttribute('aria-hidden', 'true');
    illustration.innerHTML = '<svg viewBox="0 0 150 110"><path d="M42 64c-14-10-22-20-18-31 4-10 18-11 25-2 7-9 21-8 25 2 4 11-4 21-25 36Z"></path><path d="M91 53c-12-9-18-17-15-26 4-9 15-10 21-2 6-8 17-7 20 2 4 9-3 17-21 29Z"></path><path d="m41 70-6 15m16-13 6 13m26-28-5 15m15-13 5 13M19 93h112M14 99h10m94-6 14 6"></path><path d="M59 22c7-8 16-12 26-11m-2-5 4 5-6 3"></path></svg>';

    heading.textContent = state.filter === 'verified'
      ? 'No verified interest yet'
      : state.filter === 'nearby' ? 'No nearby interest yet' : 'No interest yet';
    copy.textContent = state.filter === 'nearby'
      ? 'When someone nearby shows interest in your profile, you’ll find them here.'
      : 'When someone shows interest in your profile, you’ll find them here.';

    const exploreLink = document.createElement('a');
    exploreLink.className = 'interest-empty-action';
    exploreLink.href = '/pages/app.html?section=explore';
    exploreLink.textContent = 'Explore profiles';
    empty.append(illustration, heading, copy, exploreLink);
    interestList.append(empty);
  }

  async function respondToInterest(interest, action, button) {
    if (pendingActions.has(interest.id)) return;
    pendingActions.add(interest.id);
    button.disabled = true;
    try {
      const result = await request(`/api/discover/${encodeURIComponent(interest.person.id)}/response`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (result.matched && result.matchId) {
        setNotice(`You and ${interest.person.name} liked each other.`, result.matchId);
      } else {
        setNotice(action === 'pass'
          ? `You passed on ${interest.person.name}.`
          : `You liked ${interest.person.name}.`);
      }
      await restoreInterests(Math.max(1, state.page - 1));
    } catch (error) {
      setStatus(error.message || 'We could not save your response. Please try again.', true);
      if (error.message && /already responded|no longer available/i.test(error.message)) {
        await restoreInterests(Math.max(1, state.page - 1));
      }
    } finally {
      pendingActions.delete(interest.id);
      button.disabled = false;
    }
  }

  function setStatus(message, isError = false) {
    statusMessage.textContent = message;
    statusMessage.classList.toggle('is-error', isError);
  }

  function setNotice(message, matchId = '') {
    notice.replaceChildren(document.createTextNode(message));
    if (matchId) {
      notice.append(document.createTextNode(' '), createMatchLink(matchId));
    }
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Recently'
      : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
  }

  function updateControls() {
    section.querySelectorAll('[data-interest-filter]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.interestFilter === state.filter));
    });
  }

  function readInterestPageCount() {
    const requestedPage = Number.parseInt(
      new URLSearchParams(window.location.search).get('interestPage'),
      10,
    );
    return Number.isInteger(requestedPage) ? Math.min(50, Math.max(1, requestedPage)) : 1;
  }

  function updateInterestUrl(historyMode, loadedPages) {
    const url = new URL(window.location.href);
    if (state.filter !== 'everyone') url.searchParams.set('interestFilter', state.filter);
    else url.searchParams.delete('interestFilter');
    url.searchParams.delete('interestType');
    if (loadedPages > 1) url.searchParams.set('interestPage', String(loadedPages));
    else url.searchParams.delete('interestPage');
    window.history[historyMode === 'push' ? 'pushState' : 'replaceState'](
      { ...(window.history.state || {}) },
      '',
      url,
    );
  }

  async function restoreInterests(targetPage = readInterestPageCount()) {
    loaded = false;
    let restored = await loadInterests({ reset: true });
    while (restored && state.page - 1 < targetPage && state.hasMore) {
      restored = await loadInterests();
    }
    if (restored) loaded = true;
  }

  filterControl.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('[data-interest-filter]');
    if (!button || button.dataset.interestFilter === state.filter) return;
    state.filter = button.dataset.interestFilter;
    setNotice('');
    updateControls();
    updateInterestUrl('push', 1);
    restoreInterests(1);
  });

  interestList.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('[data-interest-action]');
    const card = button && button.closest('[data-interest-id]');
    const interest = card && interestsById.get(card.dataset.interestId);
    if (!button || !interest) return;
    if (button.dataset.interestAction === 'preview') {
      if (typeof window.openPublicProfile !== 'function') {
        setStatus('We could not open this profile. Please try again.', true);
        return;
      }
      window.openPublicProfile(interest.person.id);
    }
    if (button.dataset.interestAction === 'like' || button.dataset.interestAction === 'pass') {
      respondToInterest(interest, button.dataset.interestAction, button);
    }
  });

  loadMoreButton.addEventListener('click', () => loadInterests());

  document.addEventListener('app:section-change', (event) => {
    if (event.detail.section === 'interest' && !loaded) restoreInterests();
  });

  updateControls();
  if (new URLSearchParams(window.location.search).get('section') === 'interest') {
    restoreInterests();
  }

  window.addEventListener('popstate', () => {
    const params = new URLSearchParams(window.location.search);
    const filter = params.get('interestFilter');
    state.filter = ['everyone', 'verified', 'nearby'].includes(filter) ? filter : 'everyone';
    updateControls();
    if (params.get('section') === 'interest') restoreInterests();
  });

  let interestRefreshTimer = null;
  const refreshInterestsLive = (eventOrPayload) => {
    if (!loaded) return;
    clearTimeout(interestRefreshTimer);
    interestRefreshTimer = setTimeout(() => {
      loadInterests({ reset: true });
    }, 250);
  };
  window.addEventListener('app:profile-updated', refreshInterestsLive);

  if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
    window.AppRealtime.on('interest:updated', refreshInterestsLive);
    window.AppRealtime.on('match:created', refreshInterestsLive);
    window.AppRealtime.on('profile:updated', refreshInterestsLive);
  }
})();
