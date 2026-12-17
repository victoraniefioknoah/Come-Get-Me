// Records a profile view through the authenticated, same-origin API.
window.recordProfileView = async function recordProfileView(targetUserId) {
  const response = await fetch(`/api/profiles/${encodeURIComponent(targetUserId)}/view`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  if (response.status === 401) {
    window.location.replace('/pages/login.html');
    throw new Error('Please sign in again to continue.');
  }
  if (response.ok) return;

  const result = await response.json();
  const error = new Error(result.error || 'We could not record this profile view.');
  error.status = response.status;
  throw error;
};
