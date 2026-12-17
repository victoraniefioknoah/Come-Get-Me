// Opens profile photos in a navigable, accessible full-screen dialog.
(() => {
  const placeholderPhoto = '/assets/images/profile_placeholder.svg';
  const primaryNavigation = document.querySelector('.primary-navigation');
  const dialog = document.createElement('dialog');
  dialog.className = 'profile-photo-viewer';
  dialog.classList.toggle('has-app-navigation', Boolean(primaryNavigation));
  dialog.setAttribute('aria-labelledby', 'profile-photo-viewer-title');

  const header = document.createElement('header');
  header.className = 'profile-photo-viewer-header';
  const closeButton = document.createElement('button');
  closeButton.className = 'profile-photo-viewer-close';
  closeButton.type = 'button';
  closeButton.setAttribute('aria-label', 'Back');
  const backIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  backIcon.setAttribute('viewBox', '0 0 24 24');
  backIcon.setAttribute('aria-hidden', 'true');
  const backPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  backPath.setAttribute('d', 'M15 18l-6-6 6-6M20 12H9');
  backIcon.append(backPath);
  closeButton.append(backIcon);
  const title = document.createElement('h2');
  title.id = 'profile-photo-viewer-title';
  title.textContent = 'Photos';
  header.append(closeButton, title);

  const track = document.createElement('div');
  track.className = 'profile-photo-viewer-track';
  track.setAttribute('role', 'group');
  track.setAttribute('aria-label', 'Profile photos');

  const pagination = document.createElement('div');
  pagination.className = 'profile-photo-viewer-count';
  pagination.setAttribute('role', 'group');
  pagination.setAttribute('aria-label', 'Choose a photo');

  dialog.append(header, track, pagination);
  document.body.append(dialog);

  let currentIndex = 0;
  let returnFocusTarget = null;
  let navigationPlaceholder = null;
  let photos = [];

  const getPhotoUrls = (profileOrUrls) => {
    let sources = Array.isArray(profileOrUrls)
      ? profileOrUrls
      : profileOrUrls && Array.isArray(profileOrUrls.photoUrls)
        ? profileOrUrls.photoUrls
        : [];
    if (!sources.length && profileOrUrls && !Array.isArray(profileOrUrls) && profileOrUrls.photoUrl) {
      sources = [profileOrUrls.photoUrl];
    }
    return sources.filter((source) => {
      if (typeof source !== 'string' || !source.trim()) return false;
      try {
        return ['http:', 'https:'].includes(new URL(source, window.location.origin).protocol);
      } catch {
        return false;
      }
    });
  };

  const showPhoto = (index) => {
    if (index < 0 || index >= photos.length) return;
    currentIndex = index;
    track.scrollTo({ left: track.children[currentIndex].offsetLeft, behavior: 'smooth' });
    updatePagination();
  };

  const updatePagination = () => {
    Array.from(pagination.children).forEach((dot, dotIndex) => {
      if (dotIndex === currentIndex) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
  };

  const renderPhotos = (sources, altText, activeIndex) => {
    photos = sources;
    track.replaceChildren();
    pagination.replaceChildren();
    photos.forEach((source, index) => {
      const slide = document.createElement('div');
      slide.className = 'profile-photo-viewer-slide';
      const image = document.createElement('img');
      image.alt = typeof altText === 'function'
        ? altText(index, photos.length)
        : altText || `Profile photo ${index + 1} of ${photos.length}`;
      image.draggable = false;
      image.loading = index === activeIndex ? 'eager' : 'lazy';
      image.src = source;
      image.addEventListener('error', () => {
        image.src = placeholderPhoto;
        image.alt = 'Profile photo unavailable';
      }, { once: true });
      slide.append(image);
      track.append(slide);

      const dot = document.createElement('button');
      dot.className = 'profile-photo-viewer-dot';
      dot.type = 'button';
      dot.setAttribute('aria-label', `Show photo ${index + 1} of ${photos.length}`);
      dot.addEventListener('click', () => showPhoto(index));
      pagination.append(dot);
    });
    pagination.hidden = photos.length < 2;
  };

  const moveNavigationIntoViewer = () => {
    if (!primaryNavigation || navigationPlaceholder) return;
    navigationPlaceholder = document.createComment('Primary navigation position');
    primaryNavigation.parentNode.insertBefore(navigationPlaceholder, primaryNavigation);
    dialog.append(primaryNavigation);
  };

  const restoreNavigation = () => {
    if (!navigationPlaceholder) return;
    navigationPlaceholder.parentNode.replaceChild(primaryNavigation, navigationPlaceholder);
    navigationPlaceholder = null;
  };

  const open = (sources, startIndex = 0, altText = '') => {
    photos = getPhotoUrls(sources);
    if (!photos.length) return;
    const requestedIndex = Number(startIndex);
    currentIndex = Number.isInteger(requestedIndex)
      ? Math.min(Math.max(requestedIndex, 0), photos.length - 1)
      : 0;
    renderPhotos(photos, altText, currentIndex);
    returnFocusTarget = document.activeElement;
    moveNavigationIntoViewer();
    if (!dialog.open) dialog.showModal();
    track.scrollLeft = track.children[currentIndex].offsetLeft;
    showPhoto(currentIndex);
    closeButton.focus();
  };

  closeButton.addEventListener('click', () => dialog.close());
  track.addEventListener('scroll', () => {
    const slideWidth = track.children[0] && track.children[0].getBoundingClientRect().width;
    if (slideWidth) {
      currentIndex = Math.min(Math.round(track.scrollLeft / slideWidth), photos.length - 1);
      updatePagination();
    }
  }, { passive: true });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' && currentIndex > 0) {
      event.preventDefault();
      showPhoto(currentIndex - 1);
    }
    if (event.key === 'ArrowRight' && currentIndex < photos.length - 1) {
      event.preventDefault();
      showPhoto(currentIndex + 1);
    }
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    restoreNavigation();
    if (returnFocusTarget && returnFocusTarget.isConnected) returnFocusTarget.focus({ preventScroll: true });
    returnFocusTarget = null;
  });

  if (primaryNavigation) {
    primaryNavigation.addEventListener('click', (event) => {
      if (!dialog.open || !(event.target instanceof Element)) return;
      if (event.target.closest('a[data-section]')) dialog.close();
    }, true);
  }

  window.CGMProfilePhotoViewer = { getPhotoUrls, open };
})();
