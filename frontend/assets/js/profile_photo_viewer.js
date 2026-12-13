(() => {
  const placeholderPhoto = '/assets/images/profile_placeholder.svg';
  const dialog = document.createElement('dialog');
  dialog.className = 'profile-photo-viewer';
  dialog.setAttribute('aria-label', 'Profile photos');

  const closeButton = document.createElement('button');
  closeButton.className = 'profile-photo-viewer-close';
  closeButton.type = 'button';
  closeButton.setAttribute('aria-label', 'Close photos');
  closeButton.textContent = '×';

  const previousButton = document.createElement('button');
  previousButton.className = 'profile-photo-viewer-nav profile-photo-viewer-previous';
  previousButton.type = 'button';
  previousButton.setAttribute('aria-label', 'Previous photo');
  previousButton.textContent = '‹';

  const nextButton = document.createElement('button');
  nextButton.className = 'profile-photo-viewer-nav profile-photo-viewer-next';
  nextButton.type = 'button';
  nextButton.setAttribute('aria-label', 'Next photo');
  nextButton.textContent = '›';

  const track = document.createElement('div');
  track.className = 'profile-photo-viewer-track';
  track.setAttribute('role', 'group');
  track.setAttribute('aria-label', 'Swipe through profile photos');

  const count = document.createElement('p');
  count.className = 'profile-photo-viewer-count';
  count.setAttribute('aria-live', 'polite');

  dialog.append(closeButton, previousButton, track, nextButton, count);
  document.body.append(dialog);

  let photoCount = 0;
  let currentIndex = 0;

  function getPhotoUrls(profileOrUrls) {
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
  }

  function updateControls() {
    currentIndex = photoCount
      ? Math.max(0, Math.min(photoCount - 1, Math.round(track.scrollLeft / Math.max(track.clientWidth, 1))))
      : 0;
    count.textContent = photoCount > 1 ? `${currentIndex + 1} / ${photoCount}` : '';
    count.hidden = photoCount < 2;
    previousButton.hidden = photoCount < 2;
    nextButton.hidden = photoCount < 2;
    previousButton.disabled = currentIndex === 0;
    nextButton.disabled = currentIndex >= photoCount - 1;
  }

  function showPhoto(index) {
    const slides = track.children;
    if (index < 0 || index >= slides.length) return;
    track.scrollTo({ left: slides[index].offsetLeft, behavior: 'smooth' });
  }

  function open(profileOrUrls, startIndex = 0) {
    const sources = getPhotoUrls(profileOrUrls);
    if (!sources.length) return;

    track.replaceChildren();
    sources.forEach((source, index) => {
      const slide = document.createElement('div');
      slide.className = 'profile-photo-viewer-slide';
      const image = document.createElement('img');
      image.alt = `Profile photo ${index + 1} of ${sources.length}`;
      image.draggable = false;
      image.src = source;
      image.addEventListener('error', () => {
        image.src = placeholderPhoto;
        image.alt = 'Profile photo unavailable';
      }, { once: true });
      slide.append(image);
      track.append(slide);
    });

    photoCount = sources.length;
    if (!dialog.open) dialog.showModal();
    currentIndex = Math.max(0, Math.min(sources.length - 1, Number(startIndex) || 0));
    track.scrollLeft = track.children[currentIndex].offsetLeft;
    updateControls();
    closeButton.focus({ preventScroll: true });
  }

  closeButton.addEventListener('click', () => dialog.close());
  previousButton.addEventListener('click', () => showPhoto(currentIndex - 1));
  nextButton.addEventListener('click', () => showPhoto(currentIndex + 1));
  track.addEventListener('scroll', updateControls, { passive: true });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' && currentIndex > 0) {
      event.preventDefault();
      showPhoto(currentIndex - 1);
    }
    if (event.key === 'ArrowRight' && currentIndex < photoCount - 1) {
      event.preventDefault();
      showPhoto(currentIndex + 1);
    }
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });

  window.CGMProfilePhotoViewer = { getPhotoUrls, open };
})();
