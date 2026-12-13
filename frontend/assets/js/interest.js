// Loads profile views and incoming likes, then handles profile responses.
(() => {
  const section = document.querySelector('[data-interest-section]');
  if (!section) return;

  const interestList = section.querySelector('[data-interest-list]');
  const statusMessage = section.querySelector('[data-interest-status-message]');
  const notice = section.querySelector('[data-interest-notice]');
  const loadMoreButton = section.querySelector('[data-interest-load-more]');
  const typeControl = section.querySelector('[data-interest-type-control]');
  const profileDialog = section.querySelector('[data-interest-profile-dialog]');
  const interestsById = new Map();
  const pendingActions = new Set();
  let loadSequence = 0;
  let activeInterest = null;
  const requestedType = new URLSearchParams(window.location.search).get('interestType');
  const state = {
    type: requestedType === 'likes' ? 'likes' : 'views',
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
        type: state.type,
        page: String(state.page),
        limit: '12',
      });
      const payload = await request(`/api/interests?${params.toString()}`);
      if (requestId !== loadSequence) return;
      if (payload.type !== state.type || !Array.isArray(payload.interests)) {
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
    photo.src = profilePhoto(interest.person.photoUrl);
    photo.alt = '';
    photo.addEventListener('error', () => {
      photo.src = '/assets/images/profile_placeholder.svg';
    }, { once: true });

    const summary = document.createElement('div');
    summary.className = 'interest-card-summary';
    const name = document.createElement('h2');
    name.textContent = `${interest.person.name}, ${interest.person.age}`;
    window.CGMVerifiedBadge?.appendBadge(name, interest.person.identityVerified);
    const location = document.createElement('p');
    location.textContent = interest.person.city || 'Location not shared';
    summary.append(name, location);

    const badge = document.createElement('span');
    badge.className = 'interest-badge';
    badge.textContent = interest.type === 'views'
      ? 'Profile view'
      : interest.action === 'super_like' ? 'Super Like' : 'Like';
    header.append(photo, summary, badge);
    card.append(header);

    const actionSummary = document.createElement('p');
    actionSummary.className = 'interest-action-summary';
    actionSummary.textContent = describeInterest(interest);
    card.append(actionSummary);

    if (interest.person.interests.length) {
      const tags = document.createElement('div');
      tags.className = 'interest-tags';
      interest.person.interests.forEach((item) => {
        const tag = document.createElement('span');
        tag.className = 'interest-tag';
        tag.textContent = item;
        tags.append(tag);
      });
      card.append(tags);
    }

    const footer = document.createElement('footer');
    footer.className = 'interest-card-footer';
    const viewedAt = document.createElement('time');
    viewedAt.dateTime = interest.createdAt;
    viewedAt.textContent = `${interest.type === 'views' ? 'Viewed' : 'Liked'} ${formatDate(interest.createdAt)}`;
    footer.append(viewedAt);

    const actions = document.createElement('div');
    actions.className = 'interest-card-actions';
    const previewButton = document.createElement('button');
    previewButton.type = 'button';
    previewButton.dataset.interestAction = 'preview';
    previewButton.textContent = 'View profile';
    previewButton.setAttribute('aria-label', `View ${interest.person.name}'s profile`);
    actions.append(previewButton);

    if (interest.status === 'new') {
      const likeButton = document.createElement('button');
      likeButton.type = 'button';
      likeButton.className = 'interest-like-button';
      likeButton.dataset.interestAction = 'like';
      likeButton.textContent = interest.type === 'views' ? 'Like' : 'Like back';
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

    footer.append(actions);
    card.append(footer);
    return card;
  }

  function describeInterest(interest) {
    if (interest.type === 'views') {
      if (interest.matchId) return 'You matched. Keep the good feeling going.';
      if (interest.status === 'handled') {
        return interest.viewerAction === 'pass'
          ? 'You passed on this profile view.'
          : 'You liked this profile.';
      }
      return 'They viewed your profile.';
    }
    if (interest.matchId) return 'You matched. Keep the good feeling going.';
    if (interest.status === 'handled') {
      return interest.viewerAction === 'pass' ? 'You passed on this Like.' : 'You liked them back.';
    }
    return interest.action === 'super_like' ? 'They sent you a Super Like.' : 'They liked your profile.';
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

    if (state.type === 'views') {
      heading.textContent = 'No profile views yet';
      copy.textContent = 'When someone visits your profile, you’ll find them here.';
    } else {
      heading.textContent = 'No Likes yet';
      copy.textContent = 'When someone Likes your profile, you’ll find them here.';
    }

    const exploreLink = document.createElement('a');
    exploreLink.className = 'interest-empty-action';
    exploreLink.href = '/pages/app.html?section=explore';
    exploreLink.textContent = 'Explore profiles';
    empty.append(illustration, heading, copy, exploreLink);
    interestList.append(empty);
  }

  function openProfile(interest) {
    activeInterest = interest;
    const person = interest.person;
    const photoButton = section.querySelector('[data-interest-profile-photo-open]');
    const photo = section.querySelector('[data-interest-profile-photo]');
    const photoUrl = profilePhoto(person.photoUrl);
    photo.src = photoUrl;
    photo.alt = person.photoUrl ? `Profile photo of ${person.name}` : '';
    photoButton.hidden = !person.photoUrl;
    photoButton.setAttribute('aria-label', `View ${person.name}'s photos full size`);
    const interestDialogName = section.querySelector('[data-interest-profile-name]');
    interestDialogName.textContent = `${person.name}, ${person.age}`;
    window.CGMVerifiedBadge?.appendBadge(interestDialogName, person.identityVerified);
    section.querySelector('[data-interest-profile-location]').textContent = person.city || 'Location not shared';
    const income = section.querySelector('[data-interest-profile-income]');
    income.textContent = person.incomeBracket ? `Income range: ${person.incomeBracket}` : '';
    income.hidden = !person.incomeBracket;
    section.querySelector('[data-interest-profile-bio]').textContent = person.bio || 'No introduction added yet.';
    const tags = section.querySelector('[data-interest-profile-tags]');
    tags.replaceChildren(...person.interests.map((item) => {
      const tag = document.createElement('span');
      tag.className = 'interest-tag';
      tag.textContent = item;
      return tag;
    }));
    profileDialog.showModal();
    window.recordProfileView(person.id).catch((error) => {
      setStatus(error.message || 'We could not record this profile view.', true);
    });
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

  function profilePhoto(value) {
    if (typeof value !== 'string' || !value.trim()) return '/assets/images/profile_placeholder.svg';
    try {
      const url = new URL(value, window.location.origin);
      return url.protocol === 'https:' || url.origin === window.location.origin
        ? url.href
        : '/assets/images/profile_placeholder.svg';
    } catch {
      return '/assets/images/profile_placeholder.svg';
    }
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Recently'
      : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
  }

  function updateControls() {
    section.querySelectorAll('[data-interest-type]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.interestType === state.type));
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
    if (state.type === 'likes') url.searchParams.set('interestType', 'likes');
    else url.searchParams.delete('interestType');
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

  typeControl.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('[data-interest-type]');
    if (!button || button.dataset.interestType === state.type) return;
    state.type = button.dataset.interestType;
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
    if (button.dataset.interestAction === 'preview') openProfile(interest);
    if (button.dataset.interestAction === 'like' || button.dataset.interestAction === 'pass') {
      respondToInterest(interest, button.dataset.interestAction, button);
    }
  });

  section.querySelector('[data-interest-profile-close]').addEventListener('click', () => profileDialog.close());
  section.querySelector('[data-interest-profile-photo-open]').addEventListener('click', () => {
    const person = activeInterest && activeInterest.person;
    if (person) window.CGMProfilePhotoViewer.open(person, 0);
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
    state.type = params.get('interestType') === 'likes' ? 'likes' : 'views';
    updateControls();
    if (params.get('section') === 'interest') restoreInterests();
  });

  if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
    let interestRefreshTimer = null;
    const refreshInterestsLive = () => {
      if (!loaded) return;
      clearTimeout(interestRefreshTimer);
      interestRefreshTimer = setTimeout(() => {
        loadInterests({ reset: true });
      }, 250);
    };
    window.AppRealtime.on('interest:updated', refreshInterestsLive);
    window.AppRealtime.on('match:created', refreshInterestsLive);
  }
})();
