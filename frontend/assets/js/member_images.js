// Keeps member-photo URL resolution and avatar fallback behavior consistent across pages.
((globalScope) => {
  const placeholderPhoto = '/assets/images/profile_placeholder.svg';
  const photoVersions = new Map();

  function getMemberId(member) {
    if (!member || typeof member !== 'object') return '';
    const value = member.id || member.userId || member._id;
    return value ? String(value) : '';
  }

  function resolveImageUrl(value) {
    if (typeof value !== 'string' || !value.trim() || !globalScope.location) return '';
    try {
      const input = value.trim();
      if (input.startsWith('//')) return '';
      const url = new URL(input, globalScope.location.origin);
      if (url.username || url.password) return '';
      if (url.protocol !== 'https:' && (
        url.protocol !== 'http:' || url.origin !== globalScope.location.origin
      )) return '';
      const photoMatch = url.pathname.match(/^\/api\/profiles\/([^/]+)\/photos\/\d+$/);
      if (photoMatch) {
        const version = photoVersions.get(decodeURIComponent(photoMatch[1]));
        if (version) url.searchParams.set('v', version);
      }
      return url.href;
    } catch {
      return '';
    }
  }

  function getProfilePhotoUrl(member) {
    if (typeof member === 'string') return resolveImageUrl(member);
    if (!member || typeof member !== 'object') return '';
    const photoUrls = Array.isArray(member.photoUrls) ? member.photoUrls : [];
    const firstAvailable = photoUrls.find((value) => resolveImageUrl(value));
    return resolveImageUrl(firstAvailable || member.photoUrl || '');
  }

  function setImageUrl(image, value, options = {}) {
    if (!image) return false;
    const source = resolveImageUrl(value);
    const fallback = Object.prototype.hasOwnProperty.call(options, 'fallback')
      ? options.fallback
      : placeholderPhoto;
    const fallbackUrl = fallback ? resolveImageUrl(fallback) : '';
    let userId = options.userId ? String(options.userId) : '';
    image.loading = options.loading || 'lazy';
    image.decoding = 'async';
    if (!userId && source) {
      try {
        const match = new URL(source, globalScope.location.origin)
          .pathname.match(/^\/api\/profiles\/([^/]+)\/photos\/\d+$/);
        if (match) userId = decodeURIComponent(match[1]);
      } catch {
        userId = '';
      }
    }
    image.onerror = null;
    if (userId) image.dataset.cgmProfileUserId = userId;
    else delete image.dataset.cgmProfileUserId;
    image.dataset.cgmImageSource = source ? value : '';
    image.dataset.cgmImageFallback = fallback || '';

    if (!source) {
      if (fallbackUrl) image.src = fallbackUrl;
      else image.removeAttribute('src');
      return false;
    }

    image.onerror = () => {
      image.onerror = null;
      if (typeof options.onError === 'function') options.onError();
      if (fallbackUrl && fallbackUrl !== source) image.src = fallbackUrl;
      else image.removeAttribute('src');
    };
    image.src = resolveImageUrl(source);
    return true;
  }

  function setProfileImage(image, member, options = {}) {
    const userId = getMemberId(member);
    return setImageUrl(image, getProfilePhotoUrl(member), { ...options, userId });
  }

  function createAvatar(member, className) {
    const avatar = globalScope.document.createElement('span');
    avatar.className = className;
    avatar.setAttribute('aria-hidden', 'true');
    const fallbackInitial = (member && member.name ? member.name : '')
      .trim().charAt(0).toUpperCase() || '♡';
    avatar.textContent = fallbackInitial;
    if (!getProfilePhotoUrl(member)) return avatar;

    const image = globalScope.document.createElement('img');
    image.alt = '';
    setProfileImage(image, member, {
      fallback: null,
      onError: () => {
        if (image.parentNode === avatar) image.remove();
        avatar.textContent = fallbackInitial;
      },
    });
    avatar.replaceChildren(image);
    return avatar;
  }

  function bumpProfilePhoto(userId) {
    const id = userId ? String(userId) : '';
    if (!id) return;
    photoVersions.set(id, String(Date.now()));
    if (!globalScope.document || !globalScope.document.querySelectorAll) return;
    globalScope.document.querySelectorAll('img[data-cgm-profile-user-id]').forEach((image) => {
      if (image.dataset.cgmProfileUserId !== id || !image.dataset.cgmImageSource) return;
      image.src = resolveImageUrl(image.dataset.cgmImageSource);
    });
  }

  function handleProfileUpdate(eventOrPayload) {
    const detail = eventOrPayload && eventOrPayload.detail
      ? eventOrPayload.detail
      : eventOrPayload;
    if (detail && detail.userId) bumpProfilePhoto(detail.userId);
  }

  globalScope.addEventListener('app:profile-updated', handleProfileUpdate);
  const subscribeRealtime = () => {
    if (globalScope.AppRealtime && typeof globalScope.AppRealtime.on === 'function') {
      globalScope.AppRealtime.on('profile:updated', handleProfileUpdate);
    }
  };
  if (globalScope.document && globalScope.document.readyState === 'loading') {
    globalScope.document.addEventListener('DOMContentLoaded', subscribeRealtime, { once: true });
  } else {
    subscribeRealtime();
  }

  globalScope.CGMImages = {
    createAvatar,
    getProfilePhotoUrl,
    placeholderPhoto,
    resolveImageUrl,
    setImageUrl,
    setProfileImage,
  };
})(window);
