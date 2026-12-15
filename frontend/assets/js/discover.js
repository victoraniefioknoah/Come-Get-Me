// Loads discovery profiles and handles pass, like, undo, and match feedback.
const statusMessage = document.querySelector('[data-discover-status]');
const personCard = document.querySelector('[data-person-card]');
const actionGroup = document.querySelector('[data-person-actions]');
const matchNotice = document.querySelector('[data-match-notice]');
const matchMessage = document.querySelector('[data-match-message]');
const matchLink = document.querySelector('[data-match-link]');
const inAppShell = Boolean(document.querySelector('[data-meet-me-section]'));
const actionLabels = { undo: 'Undo last pass', pass: 'Pass', like: 'Like', super_like: 'Super Like' };
let people = [];
let loadingPeople = false;
let hasLoadedPeople = false;

async function loadPeople() {
  if (loadingPeople) return;
  loadingPeople = true;
  statusMessage.hidden = false;
  statusMessage.textContent = 'Finding your people…';

  try {
    const response = await fetch('/api/discover/explore?mode=recommended&limit=24', {
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      window.location.replace('/pages/login.html');
      return;
    }
    if (response.status === 409) {
      window.location.replace('/pages/edit_profile.html');
      return;
    }

    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'We could not load people right now.');
    if (!Array.isArray(result.profiles)) throw new Error('We could not show your recommendations. Please try again.');
    people = result.profiles;
    hasLoadedPeople = true;
    showCurrentPerson();
  } catch (error) {
    hasLoadedPeople = false;
    throw error;
  } finally {
    loadingPeople = false;
  }
}

function showCurrentPerson() {
  const person = people[0];
  if (!person) {
    personCard.hidden = true;
    actionGroup.hidden = true;
    statusMessage.hidden = false;
    statusMessage.textContent = 'That’s everyone for now. Come back soon and see who else you might meet.';
    return;
  }

  statusMessage.hidden = true;
  personCard.hidden = false;
  actionGroup.hidden = false;
  personCard.dataset.personId = person.id;
  const personNameEl = document.querySelector('[data-person-name]');
  personNameEl.textContent = person.name;
  window.CGMVerifiedBadge?.appendMemberBadge(personNameEl, person);
  document.querySelector('[data-person-age]').textContent = `· ${person.age}`;
  document.querySelector('[data-person-city]').textContent = person.city
    ? `Near ${person.city}`
    : 'Location not shared';
  document.querySelector('[data-person-bio]').textContent = person.bio;

  const photo = document.querySelector('[data-person-photo]');
  const placeholderPhoto = '/assets/images/profile_placeholder.svg';
  const hasPhoto = window.CGMImages.setProfileImage(photo, person, {
    fallback: placeholderPhoto,
    onError: () => { photo.alt = 'Profile photo unavailable'; },
  });
  photo.alt = hasPhoto ? `Profile photo of ${person.name}` : 'A warm profile illustration';

  const interests = document.querySelector('[data-person-interests]');
  const tags = Array.isArray(person.interests) ? person.interests : [];
  interests.replaceChildren(...tags.map((interest) => {
    const tag = document.createElement('span');
    tag.className = 'interest-tag';
    tag.textContent = interest;
    return tag;
  }));

  for (const button of actionGroup.querySelectorAll('[data-action]')) {
    const actionName = actionLabels[button.dataset.action];
    button.setAttribute('aria-label', `${actionName} ${person.name}`);
  }

  window.recordProfileView(person.id).catch(showError);
}

function openCurrentProfile() {
  const person = people[0];
  if (!person || !person.id) return;

  if (typeof window.openPublicProfile === 'function') {
    window.openPublicProfile(person.id);
    return;
  }

  const url = new URL(window.location.href);
  url.searchParams.set('section', 'meet_me');
  url.searchParams.set('view', 'profile');
  url.searchParams.set('profileId', person.id);
  url.searchParams.delete('profileTab');
  window.history.pushState({ section: 'meet_me', view: 'profile' }, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function showMatch(person, matchId) {
  matchMessage.textContent = `You and ${person.name} liked each other.`;
  matchLink.hidden = !matchId;
  if (matchId) {
    matchLink.href = inAppShell
      ? `/pages/app.html?section=chat&match=${encodeURIComponent(matchId)}`
      : `/pages/messages.html?match=${encodeURIComponent(matchId)}`;
  }
  matchNotice.hidden = false;
}

function showError(error) {
  statusMessage.hidden = false;
  statusMessage.textContent = error.message || 'Something went wrong. Please try again.';
}

async function activateMeetMe() {
  if (hasLoadedPeople || loadingPeople) return;
  try {
    await loadPeople();
  } catch (error) {
    showError(error);
  }
}

async function respondToCurrentProfile(event) {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  if (button.dataset.action === 'undo') {
    await undoLastPass(button);
    return;
  }
  const person = people[0];
  if (!person) return;

  const actionButtons = actionGroup.querySelectorAll('button');
  actionButtons.forEach((item) => { item.disabled = true; });
  statusMessage.hidden = true;

  try {
    const response = await fetch(`/api/discover/${encodeURIComponent(person.id)}/response`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ action: button.dataset.action }),
    });
    if (response.status === 401) {
      window.location.replace('/pages/login.html');
      return;
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'We could not save your choice.');

    people.shift();
    showCurrentPerson();
    if (result.matched) showMatch(person, result.matchId);

    if (!people.length) await loadPeople();
  } catch (error) {
    showError(error);
  } finally {
    actionButtons.forEach((item) => { item.disabled = false; });
  }
}

async function undoLastPass(button) {
  const actionButtons = actionGroup.querySelectorAll('button');
  actionButtons.forEach((item) => { item.disabled = true; });
  statusMessage.hidden = true;

  try {
    const response = await fetch('/api/discover/undo', {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      window.location.replace('/pages/login.html');
      return;
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'We could not undo your last pass.');
    people.unshift(result.profile);
    matchNotice.hidden = true;
    showCurrentPerson();
    statusMessage.hidden = false;
    statusMessage.textContent = 'Your last pass was undone.';
  } catch (error) {
    showError(error);
  } finally {
    actionButtons.forEach((item) => { item.disabled = false; });
    button.disabled = false;
  }
}

actionGroup.addEventListener('click', respondToCurrentProfile);
personCard.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  if (event.target.closest('[data-action]')) return;
  if (event.target.closest('button') && !event.target.closest('[data-person-profile-open]')) return;
  openCurrentProfile();
});
personCard.addEventListener('keydown', (event) => {
  if (event.target !== personCard || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  openCurrentProfile();
});
if (inAppShell) {
  document.addEventListener('app:section-change', (event) => {
    if (event.detail.section === 'meet_me') activateMeetMe();
  });
  document.addEventListener('app:preferences-saved', () => {
    people = [];
    hasLoadedPeople = false;
    const activeSection = new URLSearchParams(window.location.search).get('section');
    if (!activeSection || activeSection === 'meet_me') activateMeetMe();
  });
  const requestedSection = new URLSearchParams(window.location.search).get('section');
  if (!requestedSection || requestedSection === 'meet_me') activateMeetMe();
} else {
  activateMeetMe();
}

if (!inAppShell) {
  document.querySelector('[data-logout]').addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    window.CGMPageState?.clearTransientState();
    window.location.assign('/');
  });
}

async function syncDiscoverInPlace() {
  if (loadingPeople) return;
  try {
    const response = await fetch('/api/discover/explore?mode=recommended&limit=24', {
      credentials: 'same-origin',
    });
    if (!response.ok) return;
    const result = await response.json();
    if (!Array.isArray(result.profiles)) return;
    const byId = new Map(result.profiles.map((entry) => [String(entry.id), entry]));
    if (!people.length) {
      people = result.profiles;
      hasLoadedPeople = true;
      showCurrentPerson();
      return;
    }
    const currentId = String(people[0].id);
    const updatedPeople = people
      .map((entry) => byId.get(String(entry.id)))
      .filter(Boolean);
    const existingIds = new Set(updatedPeople.map((entry) => String(entry.id)));
    result.profiles.forEach((entry) => {
      if (!existingIds.has(String(entry.id))) updatedPeople.push(entry);
    });
    people = updatedPeople;
    if (people.length && String(people[0].id) !== currentId && byId.has(currentId)) {
      const idx = people.findIndex((entry) => String(entry.id) === currentId);
      if (idx > 0) {
        const [current] = people.splice(idx, 1);
        people.unshift(current);
      }
    }
    showCurrentPerson();
  } catch {
    // Keep current deck if background sync fails.
  }
}

document.addEventListener('app:preferences-saved', () => {
  if (hasLoadedPeople) loadPeople().catch(() => {});
});

if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
  let discoverRefreshTimer = null;
  const refreshDiscoverLive = (payload) => {
    if (!hasLoadedPeople) return;
    clearTimeout(discoverRefreshTimer);
    discoverRefreshTimer = setTimeout(() => {
      if (!people.length) {
        loadPeople().catch(() => {});
        return;
      }
      const updatedId = payload && payload.userId ? String(payload.userId) : '';
      if (!updatedId || people.some((entry) => String(entry.id) === updatedId)) {
        syncDiscoverInPlace();
      }
    }, 300);
  };
  window.AppRealtime.on('profile:updated', refreshDiscoverLive);
  window.AppRealtime.on('interest:updated', refreshDiscoverLive);
  window.AppRealtime.on('match:created', refreshDiscoverLive);
}
