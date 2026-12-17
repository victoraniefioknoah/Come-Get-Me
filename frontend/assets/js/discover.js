// Loads discovery profiles and handles pass, like, undo, and match feedback.
const statusMessage = document.querySelector('[data-discover-status]');
const personCard = document.querySelector('[data-person-card]');
const actionGroup = document.querySelector('[data-person-actions]');
const matchNotice = document.querySelector('[data-match-notice]');
const matchMessage = document.querySelector('[data-match-message]');
const matchLink = document.querySelector('[data-match-link]');
const matchDismissButton = document.querySelector('[data-match-dismiss]');
const discoverMeetMeSection = document.querySelector('[data-meet-me-section]');
const inAppShell = Boolean(discoverMeetMeSection);
const actionLabels = { undo: 'Undo last pass', pass: 'Pass', like: 'Like', super_like: 'Super Like' };
let people = [];
let loadingPeople = false;
let prefetchingPeople = false;
let prefetchExhausted = false;
let responding = false;
let hasLoadedPeople = false;
let tutorialLoaded = false;
let tutorialPending = false;
let tutorialNeedsCompletion = false;
let savingTutorial = false;
let tutorialDemoRunning = false;
let tutorialDemoCompletes = false;
let tutorialDemoOriginalInert = false;
let tutorialDemoRunId = 0;
let tutorialDemoTimeout = null;
let tutorialDemoFrame = 0;
let matchNoticeTimer = null;
let pointerGesture = null;
let suppressCardClick = false;
let horizontalWheelDelta = 0;
let horizontalWheelTimer = null;

async function requestPeople() {
  const response = await fetch('/api/discover/explore?mode=recommended&limit=24', {
    credentials: 'same-origin',
  });
  if (response.status === 401) {
    window.location.replace('/pages/login.html');
    return [];
  }
  if (response.status === 409) {
    window.location.replace('/pages/edit_profile.html');
    return [];
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'We could not load people right now.');
  if (!Array.isArray(result.profiles)) {
    throw new Error('We could not show your recommendations. Please try again.');
  }
  return result.profiles;
}

async function loadPeople({ append = false } = {}) {
  if (loadingPeople) return;
  loadingPeople = true;
  if (!append) {
    statusMessage.hidden = false;
    statusMessage.textContent = 'Finding your people…';
  }

  try {
    const profiles = await requestPeople();
    if (append) {
      const existingIds = new Set(people.map((person) => String(person.id)));
      const newProfiles = profiles.filter((person) => !existingIds.has(String(person.id)));
      people.push(...newProfiles);
      prefetchExhausted = newProfiles.length === 0;
    } else {
      people = profiles;
      prefetchExhausted = false;
    }
    hasLoadedPeople = true;
    showCurrentPerson();
  } catch (error) {
    if (!append) hasLoadedPeople = false;
    throw error;
  } finally {
    loadingPeople = false;
  }
}

function showCurrentPerson() {
  if (tutorialDemoRunning) return;
  const person = people[0];
  if (!person) {
    personCard.hidden = true;
    personCard.inert = true;
    actionGroup.hidden = true;
    statusMessage.hidden = false;
    statusMessage.textContent = 'That’s everyone for now. Come back soon and see who else you might meet.';
    return;
  }

  statusMessage.hidden = true;
  personCard.hidden = false;
  actionGroup.hidden = false;
  personCard.inert = false;
  personCard.classList.remove('is-dragging', 'is-exiting');
  personCard.style.transform = '';
  personCard.style.opacity = '';
  personCard.style.removeProperty('--swipe-progress');
  personCard.dataset.swipeDirection = '';
  updateActionButtons();
  personCard.dataset.personId = person.id;
  personCard.setAttribute(
    'aria-label',
    `Profile card for ${person.name}, age ${person.age}. Use the left or right arrow key to pass or like.`,
  );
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

  if (tutorialPending && (!inAppShell || !discoverMeetMeSection.hidden)) {
    const completesTutorial = tutorialNeedsCompletion;
    tutorialPending = false;
    startTutorialDemo(completesTutorial);
  }

  window.recordProfileView(person.id).catch((error) => {
    if (error.status !== 404) showError(error);
  });
  maybePrefetchPeople();
}

function openCurrentProfile() {
  const person = people[0];
  if (tutorialDemoRunning || !person || !person.id) return;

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
  matchMessage.textContent = `It’s a match! You and ${person.name} liked each other.`;
  matchLink.hidden = !matchId;
  if (matchId) {
    matchLink.href = inAppShell
      ? `/pages/app.html?section=chat&match=${encodeURIComponent(matchId)}`
      : `/pages/messages.html?match=${encodeURIComponent(matchId)}`;
  }
  matchNotice.hidden = false;
  matchNotice.classList.remove('is-animating');
  void matchNotice.offsetWidth;
  matchNotice.classList.add('is-animating');
  clearTimeout(matchNoticeTimer);
  matchNoticeTimer = setTimeout(() => {
    matchNotice.hidden = true;
    matchNotice.classList.remove('is-animating');
  }, 8000);
}

function showError(error) {
  statusMessage.hidden = false;
  statusMessage.textContent = error.message || 'Something went wrong. Please try again.';
}

async function activateMeetMe() {
  if (inAppShell && !tutorialLoaded) {
    try {
      await loadTutorialState();
    } catch (error) {
      showError(error);
    }
  }
  if (tutorialPending && !personCard.hidden) {
    const completesTutorial = tutorialNeedsCompletion;
    tutorialPending = false;
    startTutorialDemo(completesTutorial);
  }
  if (!hasLoadedPeople && !loadingPeople) {
    try {
      await loadPeople();
    } catch (error) {
      showError(error);
    }
  }
}

async function respondToCurrentProfile(event) {
  if (tutorialDemoRunning || !(event.target instanceof Element)) return;
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled || responding) return;
  if (button.dataset.action === 'undo') {
    await undoLastPass();
    return;
  }
  await respondToProfile(button.dataset.action);
}

function updateActionButtons() {
  for (const button of actionGroup.querySelectorAll('button[data-action]')) {
    button.disabled = responding;
  }
  personCard.setAttribute('aria-busy', responding ? 'true' : 'false');
}

function maybePrefetchPeople() {
  if (!inAppShell || people.length === 0 || people.length > 4
    || prefetchingPeople || loadingPeople || prefetchExhausted) return;
  prefetchingPeople = true;
  loadPeople({ append: true })
    .catch(showError)
    .finally(() => { prefetchingPeople = false; });
}

async function saveProfileResponse(person, action) {
  const response = await fetch(`/api/discover/${encodeURIComponent(person.id)}/response`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ action }),
  });
  if (response.status === 401) {
    window.location.replace('/pages/login.html');
    throw new Error('Your session has ended. Please sign in again.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'We could not save your choice.');
  return result;
}

function animateCardOffscreen(action) {
  const direction = action === 'pass' ? -1 : 1;
  const distance = Math.max(window.innerWidth, personCard.offsetWidth) * 1.15;
  const translateX = action === 'super_like' ? 0 : direction * distance;
  const translateY = action === 'super_like' ? -Math.max(window.innerHeight, personCard.offsetHeight) : 0;
  personCard.inert = true;
  personCard.classList.remove('is-dragging');
  personCard.classList.add('is-exiting');
  personCard.style.transform = `translate3d(${translateX}px, ${translateY}px, 0) rotate(${direction * 12}deg)`;
  personCard.style.opacity = '0';
  return new Promise((resolve) => setTimeout(resolve, 320));
}

async function respondToProfile(action) {
  const person = people[0];
  if (tutorialDemoRunning || !person || responding || !['like', 'pass', 'super_like'].includes(action)) return;

  responding = true;
  statusMessage.hidden = true;
  updateActionButtons();
  const responsePromise = saveProfileResponse(person, action).then(
    (result) => ({ result }),
    (error) => ({ error }),
  );
  try {
    await animateCardOffscreen(action);
    if (people[0] && String(people[0].id) === String(person.id)) people.shift();
    showCurrentPerson();
    const response = await responsePromise;
    if (response.error) throw response.error;
    const { result } = response;
    if (result.matched) showMatch(person, result.matchId);
  } catch (error) {
    if (!people.some((entry) => String(entry.id) === String(person.id))) {
      people.unshift(person);
    }
    showCurrentPerson();
    showError(error);
    return;
  } finally {
    responding = false;
    updateActionButtons();
  }

  if (!people.length) {
    try {
      await loadPeople();
    } catch (error) {
      showError(error);
    }
  } else {
    maybePrefetchPeople();
  }
}

async function undoLastPass() {
  if (responding) return;
  responding = true;
  updateActionButtons();
  statusMessage.hidden = true;

  try {
    const response = await fetch('/api/discover/undo', {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      window.location.replace('/pages/login.html');
      throw new Error('Your session has ended. Please sign in again.');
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
    responding = false;
    updateActionButtons();
  }
}

async function loadTutorialState() {
  const response = await fetch('/api/discover/tutorial', { credentials: 'same-origin' });
  if (response.status === 401) {
    window.location.replace('/pages/login.html');
    throw new Error('Your session has ended. Please sign in again.');
  }
  if (response.status === 409) {
    window.location.replace('/pages/edit_profile.html');
    throw new Error('Complete your profile before opening Meet Me.');
  }
  const result = await response.json();
  if (!response.ok || typeof result.completed !== 'boolean') {
    throw new Error(result.error || 'We could not load the Meet Me guide.');
  }
  tutorialLoaded = true;
  tutorialNeedsCompletion = !result.completed;
  if (tutorialNeedsCompletion) {
    if (personCard.hidden || (inAppShell && discoverMeetMeSection.hidden)) {
      tutorialPending = true;
    } else {
      startTutorialDemo(true);
    }
  }
}

function stopTutorialMotion() {
  const wasRunning = tutorialDemoRunning;
  tutorialDemoRunId += 1;
  if (tutorialDemoTimeout !== null) clearTimeout(tutorialDemoTimeout);
  if (tutorialDemoFrame) cancelAnimationFrame(tutorialDemoFrame);
  tutorialDemoTimeout = null;
  tutorialDemoFrame = 0;
  if (wasRunning) {
    personCard.classList.add('is-tutorial-demo-stopped');
    personCard.style.transition = 'none';
    personCard.style.transform = 'translate3d(0, 0, 0)';
    personCard.style.removeProperty('--swipe-progress');
    personCard.dataset.swipeDirection = '';
    void personCard.offsetWidth;
    personCard.style.removeProperty('transform');
    personCard.style.removeProperty('transition');
    personCard.classList.remove('is-tutorial-demo-stopped');
    personCard.classList.remove('is-tutorial-demonstration');
    personCard.inert = tutorialDemoOriginalInert;
  }
  tutorialDemoRunning = false;
  return tutorialDemoRunId;
}

function finishTutorialDemo(runId) {
  if (runId !== tutorialDemoRunId) return;
  tutorialDemoRunning = false;
  personCard.classList.remove('is-tutorial-demonstration');
  personCard.style.removeProperty('transform');
  personCard.style.removeProperty('--swipe-progress');
  personCard.dataset.swipeDirection = '';
  personCard.inert = tutorialDemoOriginalInert;
  const completesTutorial = tutorialDemoCompletes;
  tutorialDemoCompletes = false;
  if (completesTutorial) saveTutorialCompletion();
}

function animateTutorialDirection(direction, runId, onReturn) {
  if (!tutorialDemoRunning || runId !== tutorialDemoRunId) return;
  const directionSign = direction === 'like' ? 1 : -1;
  const distance = Math.min(42, Math.max(28, personCard.clientWidth * 0.11));
  const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 470;
  personCard.dataset.swipeDirection = direction;
  personCard.style.setProperty('--swipe-progress', '1');
  tutorialDemoFrame = requestAnimationFrame(() => {
    tutorialDemoFrame = 0;
    if (runId !== tutorialDemoRunId) return;
    personCard.style.transform = `translate3d(${directionSign * distance}px, 0, 0) rotate(${directionSign * 3}deg)`;
    tutorialDemoTimeout = setTimeout(() => {
      tutorialDemoTimeout = null;
      if (runId !== tutorialDemoRunId) return;
      personCard.style.transform = 'translate3d(0, 0, 0)';
      personCard.style.removeProperty('--swipe-progress');
      personCard.dataset.swipeDirection = '';
      tutorialDemoTimeout = setTimeout(() => {
        tutorialDemoTimeout = null;
        if (runId !== tutorialDemoRunId) return;
        personCard.style.removeProperty('transform');
        onReturn();
      }, duration);
    }, duration);
  });
}

function startTutorialDemo(completeOnFinish) {
  if (personCard.hidden) {
    tutorialPending = tutorialPending || completeOnFinish;
    return;
  }
  if (pointerGesture) cancelPointerGesture();
  const runId = stopTutorialMotion();
  tutorialDemoOriginalInert = personCard.inert;
  tutorialDemoRunning = true;
  tutorialDemoCompletes = tutorialDemoCompletes || completeOnFinish;
  personCard.inert = true;
  personCard.classList.add('is-tutorial-demonstration');
  animateTutorialDirection('like', runId, () => {
    animateTutorialDirection('pass', runId, () => finishTutorialDemo(runId));
  });
}

async function saveTutorialCompletion() {
  if (savingTutorial || !tutorialNeedsCompletion) return;
  savingTutorial = true;
  try {
    const response = await fetch('/api/discover/tutorial', {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      window.location.replace('/pages/login.html');
      throw new Error('Your session has ended. Please sign in again.');
    }
    const result = await response.json();
    if (!response.ok || result.completed !== true) {
      throw new Error(result.error || 'We could not save your Meet Me guide.');
    }
    tutorialLoaded = true;
    tutorialNeedsCompletion = false;
    tutorialPending = false;
  } catch (error) {
    showError(error);
  } finally {
    savingTutorial = false;
  }
}

function resetCardPosition() {
  personCard.classList.remove('is-dragging', 'is-exiting');
  personCard.style.transform = '';
  personCard.style.opacity = '';
  personCard.style.removeProperty('--swipe-progress');
  personCard.dataset.swipeDirection = '';
  personCard.inert = false;
}

function cancelPointerGesture() {
  pointerGesture = null;
  resetCardPosition();
}

personCard.addEventListener('pointerdown', (event) => {
  if (!(event.target instanceof Element) || tutorialDemoRunning || responding || !event.isPrimary || event.button !== 0
    || event.target.closest('button[data-action], a, input, select, textarea')) return;
  pointerGesture = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    deltaX: 0,
    dragging: false,
  };
  personCard.setPointerCapture(event.pointerId);
});

personCard.addEventListener('pointermove', (event) => {
  if (tutorialDemoRunning || !pointerGesture || pointerGesture.pointerId !== event.pointerId || responding) return;
  const deltaX = event.clientX - pointerGesture.startX;
  const deltaY = event.clientY - pointerGesture.startY;
  if (!pointerGesture.dragging && Math.abs(deltaY) > 12
    && Math.abs(deltaY) > Math.abs(deltaX) * 1.25) {
    cancelPointerGesture();
    return;
  }
  if (Math.abs(deltaX) < 6) return;
  pointerGesture.dragging = true;
  pointerGesture.deltaX = deltaX;
  event.preventDefault();
  const progress = Math.min(1, Math.abs(deltaX) / Math.max(84, personCard.clientWidth * 0.27));
  personCard.classList.add('is-dragging');
  personCard.dataset.swipeDirection = deltaX > 0 ? 'like' : 'pass';
  personCard.style.setProperty('--swipe-progress', String(progress));
  personCard.style.transform = `translate3d(${deltaX}px, 0, 0) rotate(${deltaX / personCard.clientWidth * 8}deg)`;
});

personCard.addEventListener('pointerup', (event) => {
  if (!pointerGesture || pointerGesture.pointerId !== event.pointerId) return;
  const gesture = pointerGesture;
  pointerGesture = null;
  const threshold = Math.max(84, personCard.clientWidth * 0.27);
  if (gesture.dragging && Math.abs(gesture.deltaX) >= threshold) {
    suppressCardClick = true;
    setTimeout(() => { suppressCardClick = false; }, 450);
    respondToProfile(gesture.deltaX > 0 ? 'like' : 'pass');
    return;
  }
  resetCardPosition();
});

personCard.addEventListener('pointercancel', cancelPointerGesture);
personCard.addEventListener('lostpointercapture', (event) => {
  if (pointerGesture && pointerGesture.pointerId === event.pointerId) cancelPointerGesture();
});

if (discoverMeetMeSection) {
  discoverMeetMeSection.addEventListener('wheel', (event) => {
    if (tutorialDemoRunning || responding || personCard.hidden) return;
    const deltaX = event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? event.deltaX * 16
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? event.deltaX * window.innerWidth : event.deltaX;
    if (Math.abs(deltaX) < 4 || Math.abs(deltaX) < Math.abs(event.deltaY) * 1.15) {
      horizontalWheelDelta = 0;
      return;
    }
    horizontalWheelDelta += deltaX;
    clearTimeout(horizontalWheelTimer);
    horizontalWheelTimer = setTimeout(() => { horizontalWheelDelta = 0; }, 180);
    if (Math.abs(horizontalWheelDelta) < 96) return;
    event.preventDefault();
    const action = horizontalWheelDelta > 0 ? 'like' : 'pass';
    horizontalWheelDelta = 0;
    respondToProfile(action);
  }, { passive: false });
}

actionGroup.addEventListener('click', respondToCurrentProfile);
personCard.addEventListener('click', (event) => {
  if (tutorialDemoRunning || !(event.target instanceof Element)) return;
  if (suppressCardClick) {
    suppressCardClick = false;
    return;
  }
  if (event.target.closest('[data-action]')) return;
  if (event.target.closest('button') && !event.target.closest('[data-person-profile-open]')) return;
  openCurrentProfile();
});
personCard.addEventListener('keydown', (event) => {
  if (tutorialDemoRunning || event.target !== personCard) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    respondToProfile(event.key === 'ArrowLeft' ? 'pass' : 'like');
    return;
  }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    openCurrentProfile();
  }
});
if (matchDismissButton) {
  matchDismissButton.addEventListener('click', () => {
    clearTimeout(matchNoticeTimer);
    matchNotice.hidden = true;
    matchNotice.classList.remove('is-animating');
  });
}

if (inAppShell) {
  document.addEventListener('app:section-change', (event) => {
    if (event.detail.section === 'meet_me') {
      activateMeetMe();
      return;
    }
    if (tutorialDemoRunning) {
      const completesTutorial = tutorialDemoCompletes;
      stopTutorialMotion();
      tutorialDemoCompletes = false;
      if (completesTutorial) tutorialPending = true;
    }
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
