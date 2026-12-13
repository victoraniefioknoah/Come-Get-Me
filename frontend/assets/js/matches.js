// Fetches mutual matches and renders links into their conversations.
const matchesGrid = document.querySelector('[data-matches-grid]');
const matchesStatus = document.querySelector('[data-matches-status]');

function createMatchCard(match) {
  const link = document.createElement('a');
  link.className = 'match-card';
  link.href = `/pages/messages.html?match=${encodeURIComponent(match.id)}`;

  const image = document.createElement('img');
  image.src = match.person.photoUrl || '/assets/images/profile_placeholder.svg';
  image.alt = '';
  const details = document.createElement('span');
  details.className = 'match-card-details';
  const name = document.createElement('strong');
  name.textContent = match.person.name;
  window.CGMVerifiedBadge?.appendBadge(name, match.person.identityVerified);
  const city = document.createElement('small');
  city.textContent = match.person.city || 'Say hello and get to know them';
  const action = document.createElement('span');
  action.className = 'match-card-action';
  action.textContent = 'Message ↗';
  details.append(name, city, action);
  link.append(image, details);
  return link;
}

async function loadMatches() {
  const response = await fetch('/api/matches', { credentials: 'same-origin' });
  if (response.status === 401) {
    window.location.replace('/pages/login.html');
    return;
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'We could not load your matches.');
  matchesStatus.remove();
  if (!result.matches.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-matches';
    empty.textContent = 'Your story is still unfolding. When a like is mutual, you’ll find each other here.';
    matchesGrid.append(empty);
    return;
  }
  matchesGrid.append(...result.matches.map(createMatchCard));
}

loadMatches().catch((error) => {
  matchesStatus.textContent = error.message || 'Something went wrong. Please try again.';
});

if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
  let matchesRefreshTimer = null;
  const refreshMatchesLive = () => {
    clearTimeout(matchesRefreshTimer);
    matchesRefreshTimer = setTimeout(() => {
      matchesGrid.replaceChildren();
      loadMatches().catch(() => {});
    }, 250);
  };
  window.AppRealtime.on('match:created', refreshMatchesLive);
  window.AppRealtime.on('conversation-blocked', refreshMatchesLive);
}

document.querySelector('[data-logout]').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  window.CGMPageState?.clearTransientState();
  window.location.assign('/');
});
