// Manages community feed posts, image uploads, comments, and member reports.
(() => {
  const section = document.querySelector('[data-feed-section]');
  if (!section) return;

  const createForm = section.querySelector('[data-feed-create]');
  const postList = section.querySelector('[data-feed-posts]');
  const feedStatus = section.querySelector('[data-feed-status]');
  const feedModeButtons = [...section.querySelectorAll('[data-feed-mode]')];
  const feedSortLabel = section.querySelector('[data-feed-sort-label]');
  const loadMoreButton = section.querySelector('[data-feed-load-more]');
  const imageDialog = section.querySelector('[data-feed-image-dialog]');
  const fullImage = section.querySelector('[data-feed-full-image]');
  const imageTitle = section.querySelector('#feed-image-title');
  const editDialog = section.querySelector('[data-feed-edit-dialog]');
  const deleteDialog = section.querySelector('[data-feed-delete-dialog]');
  const reportDialog = section.querySelector('[data-feed-report-dialog]');
  const blockDialog = section.querySelector('[data-feed-block-dialog]');
  const commentsDialog = section.querySelector('[data-feed-comments-dialog]');
  const postsById = new Map();
  const commentsById = new Map();
  const replyStates = new Map();
  let nextCursor = '';
  let hasMore = false;
  let loadedPages = 0;
  let feedMode = 'for-you';
  let feedLoaded = false;
  let feedLoading = false;
  let selectedPost = null;
  let selectedCommentId = '';
  let commentsCursor = '';
  let commentsHaveMore = false;
  let commentsLoading = false;
  let createPreviewUrls = [];
  let editPreviewUrls = [];
  const currentMember = { name: 'You', photoUrl: '' };

  async function request(url, options = {}) {
    const response = await fetch(url, { credentials: 'same-origin', ...options });
    let payload = {};
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }
    if (response.status === 401) {
      window.location.assign('/pages/login.html');
      throw new Error('Please sign in again to continue.');
    }
    if (!response.ok) throw new Error(payload.error || 'That did not work. Please try again.');
    return payload;
  }

  async function loadFeed({ reset = false } = {}) {
    if (feedLoading || (!reset && !hasMore)) return false;
    if (reset) {
      nextCursor = '';
      hasMore = false;
      loadedPages = 0;
      postsById.clear();
      postList.replaceChildren();
    }
    feedLoading = true;
    loadMoreButton.disabled = true;
    if (reset) setStatus(feedStatus, 'Loading your feed...');

    try {
      const params = new URLSearchParams({ limit: '10', mode: feedMode });
      if (!reset && nextCursor) params.set('cursor', nextCursor);
      const payload = await request(`/api/feed?${params.toString()}`);
      const posts = Array.isArray(payload.posts) ? payload.posts : [];
      posts.forEach((post) => {
        postsById.set(post.id, post);
        postList.append(createPostCard(post));
      });
      hasMore = Boolean(payload.hasMore);
      nextCursor = payload.nextCursor || '';
      loadedPages += 1;
      updateFeedPageUrl();
      loadMoreButton.hidden = !hasMore;
      if (reset && posts.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'feed-post-empty';
        empty.textContent = 'Your feed is ready for a little more life. Share a moment or come back soon.';
        postList.append(empty);
      }
      if (reset) setStatus(feedStatus, '');
      if (reset) {
        const sharedPostId = new URLSearchParams(window.location.search).get('post');
        const sharedCard = sharedPostId
          ? postList.querySelector(`[data-post-id="${CSS.escape(sharedPostId)}"]`)
          : null;
        if (sharedCard) requestAnimationFrame(() => sharedCard.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      }
      return true;
    } catch (error) {
      setStatus(feedStatus, error.message, true);
      return false;
    } finally {
      feedLoading = false;
      loadMoreButton.disabled = false;
    }
  }

  function updateFeedPageUrl() {
    const url = new URL(window.location.href);
    url.searchParams.set('feedSort', feedMode);
    if (loadedPages > 1) url.searchParams.set('feedPage', String(loadedPages));
    else url.searchParams.delete('feedPage');
    window.history.replaceState({ ...(window.history.state || {}) }, '', url);
  }

  function setFeedMode(mode) {
    feedMode = mode;
    feedModeButtons.forEach((button) => {
      const selected = button.dataset.feedMode === mode;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    feedSortLabel.textContent = mode === 'for-you' ? 'Picked for you' : 'Newest first';
  }

  async function restoreFeed() {
    const requestedMode = new URLSearchParams(window.location.search).get('feedSort');
    setFeedMode(requestedMode === 'recent' ? 'recent' : 'for-you');
    const requestedPage = Number.parseInt(
      new URLSearchParams(window.location.search).get('feedPage'),
      10,
    );
    const targetPage = Number.isInteger(requestedPage) ? Math.min(50, Math.max(1, requestedPage)) : 1;
    let loaded = await loadFeed({ reset: true });
    while (loaded && loadedPages < targetPage && hasMore) loaded = await loadFeed();
    if (loaded) feedLoaded = true;
  }

  function createPostCard(post) {
    const card = document.createElement('article');
    card.className = 'feed-post';
    card.dataset.postId = post.id;

    const header = document.createElement('header');
    header.className = 'feed-post-header';
    header.append(createAvatar(post.author, 'feed-author-avatar'));

    const authorCopy = document.createElement('div');
    authorCopy.className = 'feed-author-copy';
    const authorName = document.createElement('strong');
    authorName.className = 'feed-author-name';
    authorName.textContent = post.author.name;
    window.CGMVerifiedBadge?.appendBadge(authorName, post.author.identityVerified);
    authorCopy.append(authorName);
    const meta = document.createElement('div');
    meta.className = 'feed-author-meta';
    if (post.author.city) {
      const city = document.createElement('span');
      city.textContent = post.author.city;
      meta.append(city);
      const separator = document.createElement('span');
      separator.className = 'feed-meta-separator';
      separator.setAttribute('aria-hidden', 'true');
      separator.textContent = '·';
      meta.append(separator);
    }
    const timestamp = document.createElement('time');
    timestamp.dateTime = post.createdAt;
    timestamp.textContent = formatTimestamp(post.createdAt);
    const timestampDate = new Date(post.createdAt);
    timestamp.title = Number.isNaN(timestampDate.getTime())
      ? 'Just now'
      : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(timestampDate);
    meta.append(timestamp);
    authorCopy.append(meta);
    header.append(authorCopy);

    header.append(createPostMenu(post));
    card.append(header);

    if (post.content) {
      const content = document.createElement('p');
      content.className = 'feed-post-content';
      content.textContent = post.content;
      card.append(content);
    }
    const imageUrls = getPostImageUrls(post);
    if (imageUrls.length) {
      const gallery = document.createElement('div');
      gallery.className = 'feed-post-gallery';
      const viewport = document.createElement('div');
      viewport.className = 'feed-post-gallery-viewport';
      viewport.dataset.galleryViewport = '';
      viewport.tabIndex = 0;
      viewport.setAttribute('role', 'region');
      viewport.setAttribute('aria-label', `Photos shared by ${post.author.name}`);
      imageUrls.forEach((imageUrl, imageIndex) => {
        const imageButton = document.createElement('button');
        imageButton.className = 'feed-post-photo-button';
        imageButton.type = 'button';
        imageButton.dataset.postAction = 'view-image';
        imageButton.dataset.postId = post.id;
        imageButton.dataset.imageIndex = String(imageIndex);
        imageButton.setAttribute('aria-label', `View photo ${imageIndex + 1} of ${imageUrls.length} shared by ${post.author.name}`);
        const image = document.createElement('img');
        image.className = 'feed-post-photo';
        image.src = imageUrl;
        image.alt = `Photo ${imageIndex + 1} of ${imageUrls.length} shared by ${post.author.name}`;
        image.loading = 'lazy';
        image.addEventListener('error', () => imageButton.remove(), { once: true });
        imageButton.append(image);
        viewport.append(imageButton);
      });
      gallery.append(viewport);
      if (imageUrls.length > 1) {
        const controls = document.createElement('div');
        controls.className = 'feed-gallery-controls';
        const previous = createGalleryButton('Previous photo', 'gallery-move', post.id);
        previous.dataset.direction = '-1';
        previous.textContent = '‹';
        const dots = document.createElement('div');
        dots.className = 'feed-gallery-dots';
        dots.setAttribute('role', 'group');
        dots.setAttribute('aria-label', 'Choose a photo');
        const counter = document.createElement('span');
        counter.className = 'feed-gallery-counter';
        imageUrls.forEach((_, imageIndex) => {
          const dot = createGalleryButton(`Show photo ${imageIndex + 1}`, 'gallery-select', post.id);
          dot.dataset.imageIndex = String(imageIndex);
          dots.append(dot);
        });
        const next = createGalleryButton('Next photo', 'gallery-move', post.id);
        next.dataset.direction = '1';
        next.textContent = '›';
        controls.append(previous, dots, next, counter);
        gallery.append(controls);
        const syncGallery = () => {
          const activeIndex = Math.min(
            imageUrls.length - 1,
            Math.max(0, Math.round(viewport.scrollLeft / Math.max(1, viewport.clientWidth))),
          );
          post.activeImageIndex = activeIndex;
          counter.textContent = `${activeIndex + 1} of ${imageUrls.length}`;
          previous.disabled = activeIndex === 0;
          next.disabled = activeIndex === imageUrls.length - 1;
          dots.querySelectorAll('button').forEach((dot, index) => {
            dot.setAttribute('aria-current', String(index === activeIndex));
          });
        };
        viewport.addEventListener('scroll', () => requestAnimationFrame(syncGallery), { passive: true });
        requestAnimationFrame(() => {
          viewport.scrollLeft = Math.min(imageUrls.length - 1, post.activeImageIndex || 0) * viewport.clientWidth;
          syncGallery();
        });
      }
      card.append(gallery);
    }

    const stats = document.createElement('div');
    stats.className = 'feed-post-stats';
    const likesSummary = document.createElement('span');
    likesSummary.className = 'feed-likes-summary';
    const heart = document.createElement('span');
    heart.className = 'feed-heart-dot';
    heart.setAttribute('aria-hidden', 'true');
    heart.textContent = '♥';
    const likeCount = document.createElement('span');
    likeCount.dataset.likeCount = '';
    likeCount.textContent = `${post.likeCount} ${post.likeCount === 1 ? 'like' : 'likes'}`;
    likesSummary.append(heart, likeCount);
    const commentCount = document.createElement('button');
    commentCount.type = 'button';
    commentCount.className = 'feed-comment-count';
    commentCount.dataset.postAction = 'comments';
    commentCount.dataset.postId = post.id;
    commentCount.dataset.commentCount = '';
    commentCount.textContent = `${post.commentCount} ${post.commentCount === 1 ? 'comment' : 'comments'}`;
    stats.append(likesSummary, commentCount);
    card.append(stats);

    const actions = document.createElement('div');
    actions.className = 'feed-post-actions';
    const likeButton = createPostActionButton('Like', 'like', post.id);
    likeButton.setAttribute('aria-pressed', String(post.likedByMe));
    likeButton.lastChild.textContent = post.likedByMe ? 'Unlike' : 'Like';
    const commentButton = createPostActionButton('Comment', 'comments', post.id);
    const shareButton = createPostActionButton('Share', 'share', post.id);
    actions.append(likeButton, commentButton, shareButton);
    card.append(actions);
    if (post.latestComment) card.append(createCommentPreview(post.latestComment));
    if (post.commentCount > 0) {
      const viewComments = document.createElement('button');
      viewComments.type = 'button';
      viewComments.className = 'feed-view-comments';
      viewComments.dataset.postAction = 'comments';
      viewComments.dataset.postId = post.id;
      viewComments.textContent = `View all ${post.commentCount} ${post.commentCount === 1 ? 'comment' : 'comments'}`;
      card.append(viewComments);
    }
    card.append(createQuickCommentForm(post));
    return card;
  }

  function createCommentPreview(comment) {
    const preview = document.createElement('div');
    preview.className = 'feed-comment-preview';
    preview.append(createAvatar(comment.author, 'feed-author-avatar'));
    const bubble = document.createElement('div');
    bubble.className = 'feed-comment-bubble';
    const author = document.createElement('strong');
    author.textContent = comment.author.name;
    bubble.append(author, document.createTextNode(comment.content));
    preview.append(bubble);
    return preview;
  }

  function createQuickCommentForm(post) {
    const form = document.createElement('form');
    form.className = 'feed-quick-comment';
    form.dataset.quickComment = post.id;
    form.append(createAvatar(currentMember, 'feed-author-avatar'));
    const input = document.createElement('input');
    input.name = 'content';
    input.maxLength = 500;
    input.placeholder = 'Write a comment...';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', `Write a comment on ${post.author.name}'s post`);
    input.required = true;
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.textContent = 'Post';
    form.append(input, submit);
    return form;
  }

  function createPostMenu(post) {
    const menu = document.createElement('details');
    menu.className = 'feed-post-menu';
    const summary = document.createElement('summary');
    summary.setAttribute('aria-label', 'Post options');
    summary.title = 'Post options';
    summary.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1"></circle><circle cx="12" cy="12" r="1"></circle><circle cx="19" cy="12" r="1"></circle></svg>';
    const panel = document.createElement('div');
    panel.className = 'feed-post-menu-panel';
    const options = post.canEdit
      ? [['Edit post', 'edit'], ['Delete post', 'delete']]
      : [['Report post', 'report'], ['Block member', 'block']];
    options.forEach(([label, action]) => panel.append(createToolButton(label, action, post.id)));
    menu.append(summary, panel);
    return menu;
  }

  function createToolButton(label, action, postId) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.postAction = action;
    button.dataset.postId = postId;
    if (action === 'delete' || action === 'report' || action === 'block') {
      button.className = 'feed-menu-danger';
    }
    button.textContent = label;
    return button;
  }

  function createPostActionButton(label, action, postId) {
    const button = document.createElement('button');
    button.className = `feed-post-action feed-post-action--${action === 'comments' ? 'comment' : action}`;
    button.type = 'button';
    button.dataset.postAction = action;
    button.dataset.postId = postId;
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const paths = {
      like: 'M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.8a5.4 5.4 0 0 0 0-7.6Z',
      comments: 'M21 11.5a8.5 8.5 0 0 1-9 8.5 9.5 9.5 0 0 1-4.2-.9L3 21l1.8-4.5a8.2 8.2 0 1 1 15.7-5Z',
      share: 'M12 16V3m0 0L7 8m5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6',
    };
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', paths[action]);
    icon.append(path);
    button.append(icon, document.createTextNode(label));
    return button;
  }

  function createGalleryButton(label, action, postId) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.postAction = action;
    button.dataset.postId = postId;
    button.setAttribute('aria-label', label);
    return button;
  }

  function getPostImageUrls(post) {
    if (Array.isArray(post.imageUrls) && post.imageUrls.length) return post.imageUrls;
    return post.imageUrl ? [post.imageUrl] : [];
  }

  function createAvatar(author, className) {
    const avatar = document.createElement('span');
    avatar.className = className;
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = author.name.trim().charAt(0).toUpperCase() || '♡';
    const photoUrl = safeProfilePhoto(author.photoUrl);
    if (photoUrl) {
      const image = document.createElement('img');
      image.src = photoUrl;
      image.alt = '';
      image.addEventListener('error', () => image.remove(), { once: true });
      avatar.replaceChildren(image);
    }
    return avatar;
  }

  async function loadCurrentMember() {
    try {
      const payload = await request('/api/profiles/me');
      currentMember.name = payload.user && payload.user.name
        ? payload.user.name
        : payload.profile && payload.profile.name ? payload.profile.name : 'You';
      currentMember.photoUrl = safeProfilePhoto(
        payload.profile && (payload.profile.photoUrl || (payload.profile.photoUrls || [])[0]),
      );
      section.querySelectorAll('[data-quick-comment] .feed-author-avatar').forEach((currentAvatar) => {
        currentAvatar.replaceWith(createAvatar(currentMember, 'feed-author-avatar'));
      });
    } catch (error) {
      setStatus(feedStatus, error.message, true);
    }
  }

  function safeProfilePhoto(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      const url = new URL(value, window.location.origin);
      return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
    } catch {
      return '';
    }
  }

  function formatTimestamp(value) {
    const date = new Date(value);
    const elapsed = Date.now() - date.getTime();
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed < 60_000) return 'Just now';
    if (elapsed < 60 * 60_000) return `${Math.floor(elapsed / 60_000)} min ago`;
    if (elapsed < 24 * 60 * 60_000) return `${Math.floor(elapsed / (60 * 60_000))} hr ago`;
    if (elapsed < 7 * 24 * 60 * 60_000) {
      const days = Math.floor(elapsed / (24 * 60 * 60_000));
      return `${days} day${days === 1 ? '' : 's'} ago`;
    }
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
  }

  function setStatus(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle('is-error', isError);
  }

  function setPost(post) {
    postsById.set(post.id, post);
    const oldCard = postList.querySelector(`[data-post-id="${CSS.escape(post.id)}"]`);
    const newCard = createPostCard(post);
    if (oldCard) {
      oldCard.replaceWith(newCard);
      const viewport = newCard.querySelector('[data-gallery-viewport]');
      if (viewport && post.activeImageIndex) {
        requestAnimationFrame(() => {
          viewport.scrollLeft = post.activeImageIndex * viewport.clientWidth;
        });
      }
    }
    else postList.prepend(newCard);
  }

  async function createPost(event) {
    event.preventDefault();
    const content = createForm.elements.namedItem('content').value.trim();
    const imageInput = createForm.elements.namedItem('images');
    const files = [...imageInput.files];
    if (!content && !files.length) {
      setStatus(feedStatus, 'Add a note or choose a photo to share.', true);
      return;
    }
    if (files.length && !validateImageFiles(files, feedStatus)) {
      imageInput.value = '';
      clearCreatePreview();
      syncCreateButton();
      return;
    }

    const formData = new FormData();
    formData.set('content', content);
    formData.set('audience', createForm.elements.namedItem('audience').value || 'all');
    files.forEach((file) => formData.append('images', file, file.name));
    const submitButton = createForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      const payload = await request('/api/feed/posts', { method: 'POST', body: formData });
      createForm.reset();
      clearCreatePreview();
      syncCreateButton();
      if (postList.querySelector('.feed-post-empty')) postList.replaceChildren();
      setPost(payload.post);
      setStatus(feedStatus, 'Your post is in the feed.');
    } catch (error) {
      setStatus(feedStatus, error.message, true);
    } finally {
      syncCreateButton();
    }
  }

  function validateImageFile(file, statusElement) {
    const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!acceptedTypes.includes(file.type)) {
      setStatus(statusElement, 'Choose a JPG, PNG, or WebP photo.', true);
      return false;
    }
    if (file.size > 5 * 1024 * 1024) {
      setStatus(statusElement, 'Photos must be 5 MB or smaller.', true);
      return false;
    }
    return true;
  }

  function validateImageFiles(files, statusElement) {
    if (files.length > 5) {
      setStatus(statusElement, 'Choose up to five photos per post.', true);
      return false;
    }
    return files.every((file) => validateImageFile(file, statusElement));
  }

  function showCreatePreview(files) {
    clearCreatePreview();
    const preview = section.querySelector('[data-create-preview-images]');
    files.forEach((file, index) => {
      const url = URL.createObjectURL(file);
      createPreviewUrls.push(url);
      const item = document.createElement('div');
      item.className = 'feed-compose-preview-item';
      const image = document.createElement('img');
      image.src = url;
      image.alt = `Selected photo ${index + 1} of ${files.length}`;
      const removeButton = document.createElement('button');
      removeButton.className = 'feed-compose-preview-remove';
      removeButton.type = 'button';
      removeButton.dataset.removeCreateImage = String(index);
      removeButton.setAttribute('aria-label', `Remove photo ${index + 1}`);
      removeButton.textContent = '×';
      item.append(image, removeButton);
      preview.append(item);
    });
    section.querySelector('[data-create-preview]').hidden = false;
  }

  function clearCreatePreview() {
    createPreviewUrls.forEach((url) => URL.revokeObjectURL(url));
    createPreviewUrls = [];
    section.querySelector('[data-create-preview-images]').replaceChildren();
    section.querySelector('[data-create-preview]').hidden = true;
  }

  function syncCreateButton() {
    const hasContent = Boolean(createForm.elements.namedItem('content').value.trim());
    const hasImage = createForm.elements.namedItem('images').files.length > 0;
    createForm.querySelector('[type="submit"]').disabled = !hasContent && !hasImage;
  }

  async function toggleLike(post) {
    const card = postList.querySelector(`[data-post-id="${CSS.escape(post.id)}"]`);
    const button = card && card.querySelector('[data-post-action="like"]');
    if (!button) return;
    button.disabled = true;
    try {
      const payload = await request(`/api/feed/posts/${encodeURIComponent(post.id)}/like`, {
        method: post.likedByMe ? 'DELETE' : 'PUT',
      });
      post.likedByMe = payload.liked;
      post.likeCount = payload.likeCount;
      setPost(post);
    } catch (error) {
      setStatus(feedStatus, error.message, true);
    } finally {
      const currentButton = postList.querySelector(`[data-post-id="${CSS.escape(post.id)}"] [data-post-action="like"]`);
      if (currentButton) currentButton.disabled = false;
    }
  }

  async function submitQuickComment(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const post = postsById.get(form.dataset.quickComment);
    const content = form.elements.namedItem('content').value.trim();
    if (!post || !content) return;
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const payload = await request(`/api/feed/posts/${encodeURIComponent(post.id)}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
      post.commentCount += 1;
      post.latestComment = payload.comment;
      setPost(post);
      setStatus(feedStatus, 'Your comment is in.');
    } catch (error) {
      setStatus(feedStatus, error.message, true);
      button.disabled = false;
    }
  }

  async function sharePost(post) {
    const url = new URL('/pages/app.html', window.location.origin);
    url.searchParams.set('section', 'feed');
    url.searchParams.set('post', post.id);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: `${post.author.name}'s post`, url: url.href });
      } else if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url.href);
        setStatus(feedStatus, 'Post link copied.');
      } else {
        throw new Error('Sharing is not available in this browser.');
      }
    } catch (error) {
      if (error.name !== 'AbortError') setStatus(feedStatus, error.message, true);
    }
  }

  function openEditDialog(post) {
    selectedPost = post;
    const form = section.querySelector('[data-feed-edit-form]');
    form.elements.namedItem('content').value = post.content;
    form.elements.namedItem('images').value = '';
    form.elements.namedItem('removeImage').checked = false;
    renderEditPreview(getPostImageUrls(post));
    section.querySelector('[data-remove-image-control]').hidden = !getPostImageUrls(post).length;
    setStatus(section.querySelector('[data-edit-status]'), '');
    editDialog.showModal();
  }

  async function saveEdit(event) {
    event.preventDefault();
    if (!selectedPost) return;
    const form = event.target;
    const imageInput = form.elements.namedItem('images');
    const files = [...imageInput.files];
    if (files.length && !validateImageFiles(files, section.querySelector('[data-edit-status]'))) {
      imageInput.value = '';
      restoreEditPreview();
      return;
    }
    const formData = new FormData();
    formData.set('content', form.elements.namedItem('content').value.trim());
    files.forEach((file) => formData.append('images', file, file.name));
    if (!files.length && form.elements.namedItem('removeImage').checked) formData.set('removeImage', 'true');

    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      const payload = await request(`/api/feed/posts/${encodeURIComponent(selectedPost.id)}`, {
        method: 'PATCH',
        body: formData,
      });
      Object.assign(selectedPost, payload.post);
      setPost(selectedPost);
      editDialog.close();
      setStatus(feedStatus, 'Your changes are saved.');
    } catch (error) {
      setStatus(section.querySelector('[data-edit-status]'), error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  }

  function releaseEditPreview() {
    editPreviewUrls.forEach((url) => URL.revokeObjectURL(url));
    editPreviewUrls = [];
  }

  function renderEditPreview(imageUrls) {
    const gallery = section.querySelector('[data-edit-preview-gallery]');
    gallery.replaceChildren();
    imageUrls.forEach((imageUrl, index) => {
      const image = document.createElement('img');
      image.src = imageUrl;
      image.alt = `Photo ${index + 1} of ${imageUrls.length}`;
      gallery.append(image);
    });
  }

  function restoreEditPreview() {
    releaseEditPreview();
    const images = section.querySelector('[name="removeImage"]').checked
      ? []
      : selectedPost ? getPostImageUrls(selectedPost) : [];
    renderEditPreview(images);
    section.querySelector('[data-remove-image-control]').hidden = !getPostImageUrls(selectedPost || {}).length;
  }

  function openDeleteDialog(post) {
    selectedPost = post;
    setStatus(section.querySelector('[data-delete-status]'), '');
    deleteDialog.showModal();
  }

  async function deleteSelectedPost() {
    if (!selectedPost) return;
    const button = section.querySelector('[data-confirm-delete]');
    button.disabled = true;
    try {
      await request(`/api/feed/posts/${encodeURIComponent(selectedPost.id)}`, { method: 'DELETE' });
      postsById.delete(selectedPost.id);
      postList.querySelector(`[data-post-id="${CSS.escape(selectedPost.id)}"]`)?.remove();
      selectedPost = null;
      deleteDialog.close();
      setStatus(feedStatus, 'That post has been removed.');
      if (!postList.querySelector('.feed-post')) {
        if (hasMore) await loadFeed({ reset: true });
        else renderEmptyFeed();
      }
    } catch (error) {
      setStatus(section.querySelector('[data-delete-status]'), error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  function renderEmptyFeed() {
    const empty = document.createElement('p');
    empty.className = 'feed-post-empty';
    empty.textContent = 'Your feed is ready for a little more life. Share a moment or come back soon.';
    postList.replaceChildren(empty);
  }

  function openReportDialog(post) {
    selectedPost = post;
    selectedCommentId = '';
    const form = section.querySelector('[data-feed-report-form]');
    form.reset();
    reportDialog.querySelector('#feed-report-title').textContent = 'Report this post';
    setStatus(section.querySelector('[data-report-status]'), '');
    reportDialog.showModal();
  }

  function openCommentReportDialog(commentId) {
    selectedPost = null;
    selectedCommentId = commentId;
    const form = section.querySelector('[data-feed-report-form]');
    form.reset();
    reportDialog.querySelector('#feed-report-title').textContent = 'Report this comment';
    setStatus(section.querySelector('[data-report-status]'), '');
    reportDialog.showModal();
  }

  async function submitReport(event) {
    event.preventDefault();
    if (!selectedPost && !selectedCommentId) return;
    const form = event.currentTarget;
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      const endpoint = selectedPost
        ? `/api/feed/posts/${encodeURIComponent(selectedPost.id)}/report`
        : `/api/feed/comments/${encodeURIComponent(selectedCommentId)}/report`;
      await request(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: form.elements.namedItem('reason').value,
          details: form.elements.namedItem('details').value.trim(),
        }),
      });
      reportDialog.close();
      selectedPost = null;
      selectedCommentId = '';
      setStatus(feedStatus, 'Thanks for letting us know. Your report has been sent.');
    } catch (error) {
      setStatus(section.querySelector('[data-report-status]'), error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  }

  function openBlockDialog(post) {
    selectedPost = post;
    section.querySelector('[data-block-copy]').textContent = `${post.author.name}'s posts and interactions will be hidden from your feed.`;
    setStatus(section.querySelector('[data-block-status]'), '');
    blockDialog.showModal();
  }

  async function blockSelectedUser() {
    if (!selectedPost) return;
    const button = section.querySelector('[data-confirm-block]');
    button.disabled = true;
    try {
      await request(`/api/profiles/${encodeURIComponent(selectedPost.author.id)}/block`, { method: 'POST' });
      const blockedName = selectedPost.author.name;
      blockDialog.close();
      selectedPost = null;
      await loadFeed({ reset: true });
      setStatus(feedStatus, `${blockedName} is blocked. Their posts and interactions are hidden.`);
    } catch (error) {
      setStatus(section.querySelector('[data-block-status]'), error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  function openComments(post) {
    selectedPost = post;
    commentsById.clear();
    replyStates.clear();
    commentsCursor = '';
    commentsHaveMore = false;
    section.querySelector('[data-feed-comments]').replaceChildren();
    section.querySelector('[data-feed-comments-title]').textContent = `Comments on ${post.author.name}'s post`;
    setStatus(section.querySelector('[data-comments-status]'), '');
    section.querySelector('[data-comments-more]').hidden = true;
    commentsDialog.showModal();
    loadComments({ reset: true });
  }

  async function loadComments({ reset = false } = {}) {
    if (!selectedPost || commentsLoading || (!reset && !commentsHaveMore)) return;
    commentsLoading = true;
    const status = section.querySelector('[data-comments-status]');
    const moreButton = section.querySelector('[data-comments-more]');
    moreButton.disabled = true;
    if (reset) {
      commentsCursor = '';
      commentsHaveMore = false;
      commentsById.clear();
      section.querySelector('[data-feed-comments]').replaceChildren();
      setStatus(status, 'Loading comments...');
    }
    try {
      const params = new URLSearchParams({ limit: '20' });
      if (!reset && commentsCursor) params.set('cursor', commentsCursor);
      const payload = await request(`/api/feed/posts/${encodeURIComponent(selectedPost.id)}/comments?${params.toString()}`);
      (payload.comments || []).forEach((comment) => {
        commentsById.set(comment.id, comment);
        section.querySelector('[data-feed-comments]').append(createCommentCard(comment));
      });
      commentsHaveMore = Boolean(payload.hasMore);
      commentsCursor = payload.nextCursor || '';
      moreButton.hidden = !commentsHaveMore;
      if (reset && !(payload.comments || []).length) {
        const empty = document.createElement('p');
        empty.className = 'feed-post-empty';
        empty.textContent = 'No comments yet. You can start with a kind hello.';
        section.querySelector('[data-feed-comments]').append(empty);
      }
      setStatus(status, '');
    } catch (error) {
      setStatus(status, error.message, true);
    } finally {
      commentsLoading = false;
      moreButton.disabled = false;
    }
  }

  function createCommentCard(comment, isReply = false) {
    const card = document.createElement('article');
    card.className = isReply ? 'feed-reply' : 'feed-comment';
    card.dataset.commentId = comment.id;

    const header = document.createElement('div');
    header.className = 'feed-comment-header';
    header.append(createAvatar(comment.author, 'feed-author-avatar'));
    const author = document.createElement('strong');
    author.className = 'feed-comment-author';
    author.textContent = comment.author.name;
    window.CGMVerifiedBadge?.appendBadge(author, comment.author.identityVerified);
    const timestamp = document.createElement('time');
    timestamp.dateTime = comment.createdAt;
    timestamp.textContent = formatTimestamp(comment.createdAt);
    header.append(author, timestamp);

    const content = document.createElement('p');
    content.className = 'feed-comment-content';
    content.textContent = comment.content;
    card.append(header, content);
    if (isReply) return card;

    const controls = document.createElement('div');
    controls.className = 'feed-comment-controls';
    const replyButton = document.createElement('button');
    replyButton.type = 'button';
    replyButton.dataset.replyToggle = comment.id;
    replyButton.textContent = 'Reply';
    controls.append(replyButton);
    const reportButton = document.createElement('button');
    reportButton.type = 'button';
    reportButton.dataset.commentReport = comment.id;
    reportButton.textContent = 'Report';
    controls.append(reportButton);
    const repliesButton = document.createElement('button');
    repliesButton.type = 'button';
    repliesButton.dataset.repliesToggle = comment.id;
    repliesButton.textContent = `Show replies (${comment.replyCount})`;
    repliesButton.hidden = !comment.replyCount;
    controls.append(repliesButton);
    card.append(controls);

    const replies = document.createElement('div');
    replies.className = 'feed-replies';
    replies.dataset.repliesFor = comment.id;
    replies.hidden = true;
    card.append(replies);
    return card;
  }

  function toggleReplyForm(commentId) {
    const commentCard = section.querySelector(`[data-comment-id="${CSS.escape(commentId)}"]`);
    if (!commentCard || commentCard.querySelector('.feed-reply-form')) return;
    const form = document.createElement('form');
    form.className = 'feed-reply-form';
    form.dataset.replyFormFor = commentId;
    const label = document.createElement('label');
    label.className = 'feed-sr-only';
    label.textContent = 'Write a reply';
    const textarea = document.createElement('textarea');
    textarea.name = 'content';
    textarea.maxLength = 500;
    textarea.rows = 2;
    textarea.placeholder = 'Write a thoughtful reply...';
    textarea.required = true;
    label.append(textarea);
    const send = document.createElement('button');
    send.className = 'feed-primary-button';
    send.type = 'submit';
    send.textContent = 'Reply';
    form.append(label, send);
    commentCard.append(form);
    textarea.focus();
  }

  async function loadReplies(commentId, { reset = false } = {}) {
    const state = replyStates.get(commentId) || { cursor: '', hasMore: false, loading: false, loaded: false };
    if (state.loading || (!reset && state.loaded && !state.hasMore)) return;
    if (reset) {
      state.cursor = '';
      state.hasMore = false;
      state.loaded = false;
    }
    state.loading = true;
    replyStates.set(commentId, state);
    const repliesContainer = section.querySelector(`[data-replies-for="${CSS.escape(commentId)}"]`);
    if (!repliesContainer) return;
    repliesContainer.hidden = false;
    let moreButton = repliesContainer.querySelector('[data-replies-more]');
    if (!moreButton) {
      moreButton = document.createElement('button');
      moreButton.className = 'feed-quiet-button';
      moreButton.type = 'button';
      moreButton.dataset.repliesMore = commentId;
      moreButton.textContent = 'Load more replies';
      repliesContainer.append(moreButton);
    }
    moreButton.disabled = true;

    try {
      const params = new URLSearchParams({ limit: '10' });
      if (!reset && state.cursor) params.set('cursor', state.cursor);
      const payload = await request(`/api/feed/comments/${encodeURIComponent(commentId)}/replies?${params.toString()}`);
      if (reset) {
        [...repliesContainer.children].forEach((child) => {
          if (child !== moreButton) child.remove();
        });
      }
      (payload.replies || []).forEach((reply) => {
        repliesContainer.insertBefore(createCommentCard(reply, true), moreButton);
      });
      state.cursor = payload.nextCursor || '';
      state.hasMore = Boolean(payload.hasMore);
      state.loaded = true;
      moreButton.hidden = !state.hasMore;
      if (reset && !(payload.replies || []).length) {
        const empty = document.createElement('p');
        empty.className = 'feed-comment-content';
        empty.textContent = 'No replies yet.';
        repliesContainer.insertBefore(empty, moreButton);
      }
    } catch (error) {
      setStatus(section.querySelector('[data-comments-status]'), error.message, true);
    } finally {
      state.loading = false;
      moreButton.disabled = false;
    }
  }

  async function submitComment(event, parentCommentId = null) {
    event.preventDefault();
    if (!selectedPost) return;
    const form = event.target;
    const content = form.elements.namedItem('content').value.trim();
    if (!content) return;
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const payload = await request(`/api/feed/posts/${encodeURIComponent(selectedPost.id)}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, ...(parentCommentId ? { parentCommentId } : {}) }),
      });
      form.reset();
      selectedPost.commentCount += 1;
      if (!parentCommentId) selectedPost.latestComment = payload.comment;
      setPost(selectedPost);
      if (parentCommentId) {
        const parent = commentsById.get(parentCommentId);
        if (parent) parent.replyCount += 1;
        await loadReplies(parentCommentId, { reset: true });
        const repliesButton = section.querySelector(`[data-replies-toggle="${CSS.escape(parentCommentId)}"]`);
        const repliesContainer = section.querySelector(`[data-replies-for="${CSS.escape(parentCommentId)}"]`);
        if (parent && repliesButton && repliesContainer) {
          repliesButton.hidden = parent.replyCount === 0;
          repliesButton.textContent = repliesContainer.hidden
            ? `Show replies (${parent.replyCount})`
            : 'Hide replies';
        }
      } else {
        await loadComments({ reset: true });
      }
      setStatus(section.querySelector('[data-comments-status]'), 'Your comment is in.');
    } catch (error) {
      setStatus(section.querySelector('[data-comments-status]'), error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  syncCreateButton();
  createForm.addEventListener('submit', createPost);
  createForm.elements.namedItem('content').addEventListener('input', syncCreateButton);
  feedModeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const mode = button.dataset.feedMode;
      if (!['for-you', 'recent'].includes(mode) || mode === feedMode) return;
      setFeedMode(mode);
      feedLoaded = false;
      loadFeed({ reset: true }).then((loaded) => {
        if (loaded) feedLoaded = true;
      });
    });
  });
  createForm.elements.namedItem('images').addEventListener('change', (event) => {
    const files = [...event.currentTarget.files];
    if (!files.length) {
      clearCreatePreview();
      syncCreateButton();
      setStatus(feedStatus, '');
      return;
    }
    if (!validateImageFiles(files, feedStatus)) {
      event.currentTarget.value = '';
      clearCreatePreview();
      syncCreateButton();
      return;
    }
    showCreatePreview(files);
    syncCreateButton();
    setStatus(feedStatus, `${files.length} ${files.length === 1 ? 'photo' : 'photos'} selected.`);
  });
  section.querySelector('[data-create-preview-images]').addEventListener('click', (event) => {
    const removeButton = event.target.closest('[data-remove-create-image]');
    if (!removeButton) return;
    const input = createForm.elements.namedItem('images');
    const files = [...input.files];
    const removeIndex = Number(removeButton.dataset.removeCreateImage);
    if (!Number.isInteger(removeIndex) || removeIndex < 0 || removeIndex >= files.length) return;
    files.splice(removeIndex, 1);
    const transfer = new DataTransfer();
    files.forEach((file) => transfer.items.add(file));
    input.files = transfer.files;
    if (files.length) showCreatePreview(files);
    else clearCreatePreview();
    syncCreateButton();
    setStatus(feedStatus, files.length
      ? `${files.length} ${files.length === 1 ? 'photo' : 'photos'} selected.`
      : '');
    if (files.length) {
      const nextIndex = Math.min(removeIndex, files.length - 1);
      section.querySelector(`[data-remove-create-image="${nextIndex}"]`).focus();
    }
  });
  section.querySelector('[data-feed-edit-form]').addEventListener('submit', saveEdit);
  section.querySelector('[data-feed-edit-form]').elements.namedItem('images').addEventListener('change', (event) => {
    const files = [...event.currentTarget.files];
    if (!files.length) return restoreEditPreview();
    if (!validateImageFiles(files, section.querySelector('[data-edit-status]'))) {
      event.currentTarget.value = '';
      restoreEditPreview();
      return;
    }
    releaseEditPreview();
    editPreviewUrls = files.map((file) => URL.createObjectURL(file));
    renderEditPreview(editPreviewUrls);
    section.querySelector('[data-remove-image-control]').hidden = true;
    section.querySelector('[name="removeImage"]').checked = false;
  });
  section.querySelector('[name="removeImage"]').addEventListener('change', (event) => {
    if (event.currentTarget.checked) renderEditPreview([]);
    else restoreEditPreview();
  });
  section.querySelector('[data-feed-report-form]').addEventListener('submit', submitReport);
  section.querySelector('[data-feed-comment-form]').addEventListener('submit', submitComment);
  section.querySelector('[data-comments-more]').addEventListener('click', () => loadComments());
  section.querySelector('[data-confirm-delete]').addEventListener('click', deleteSelectedPost);
  section.querySelector('[data-confirm-block]').addEventListener('click', blockSelectedUser);
  imageDialog.addEventListener('click', (event) => {
    if (event.target === imageDialog) imageDialog.close();
  });
  section.querySelectorAll('[data-feed-dialog-close],[data-feed-dialog-cancel]').forEach((button) => {
    button.addEventListener('click', () => button.closest('dialog').close());
  });
  editDialog.addEventListener('close', releaseEditPreview);
  loadMoreButton.addEventListener('click', () => loadFeed());
  postList.addEventListener('submit', (event) => {
    if (event.target instanceof HTMLFormElement && event.target.matches('[data-quick-comment]')) {
      submitQuickComment(event);
    }
  });

  postList.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('[data-post-action]');
    if (!button) return;
    const postId = button.dataset.postId || button.closest('[data-post-id]')?.dataset.postId;
    const post = postsById.get(postId);
    if (!post) return;
    const menu = button.closest('.feed-post-menu');
    if (menu) menu.open = false;
    if (button.dataset.postAction === 'gallery-move' || button.dataset.postAction === 'gallery-select') {
      const viewport = button.closest('.feed-post-gallery').querySelector('[data-gallery-viewport]');
      const imageCount = getPostImageUrls(post).length;
      const currentIndex = Math.round(viewport.scrollLeft / Math.max(1, viewport.clientWidth));
      const targetIndex = button.dataset.postAction === 'gallery-select'
        ? Number(button.dataset.imageIndex)
        : currentIndex + Number(button.dataset.direction);
      const boundedIndex = Math.min(imageCount - 1, Math.max(0, targetIndex));
      viewport.scrollTo({ left: boundedIndex * viewport.clientWidth, behavior: 'smooth' });
      return;
    }
    if (button.dataset.postAction === 'view-image') {
      const imageUrls = getPostImageUrls(post);
      const imageIndex = Number(button.dataset.imageIndex || 0);
      fullImage.src = imageUrls[imageIndex] || imageUrls[0];
      fullImage.alt = `Photo ${imageIndex + 1} of ${imageUrls.length} shared by ${post.author.name}`;
      imageTitle.textContent = `${post.author.name}'s photo ${imageIndex + 1} of ${imageUrls.length}`;
      imageDialog.showModal();
    }
    if (button.dataset.postAction === 'like') toggleLike(post);
    if (button.dataset.postAction === 'comments') openComments(post);
    if (button.dataset.postAction === 'share') sharePost(post);
    if (button.dataset.postAction === 'edit' && post.canEdit) openEditDialog(post);
    if (button.dataset.postAction === 'delete' && post.canEdit) openDeleteDialog(post);
    if (button.dataset.postAction === 'report' && !post.canEdit) openReportDialog(post);
    if (button.dataset.postAction === 'block' && !post.canEdit) openBlockDialog(post);
  });

  section.querySelector('[data-feed-comments]').addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const commentReport = event.target.closest('[data-comment-report]');
    if (commentReport) {
      openCommentReportDialog(commentReport.dataset.commentReport);
      return;
    }
    const replyButton = event.target.closest('[data-reply-toggle]');
    if (replyButton) return toggleReplyForm(replyButton.dataset.replyToggle);
    const repliesButton = event.target.closest('[data-replies-toggle]');
    if (repliesButton) {
      const commentId = repliesButton.dataset.repliesToggle;
      const repliesContainer = section.querySelector(`[data-replies-for="${CSS.escape(commentId)}"]`);
      repliesContainer.hidden = !repliesContainer.hidden;
      repliesButton.textContent = repliesContainer.hidden
        ? `Show replies (${(commentsById.get(commentId) || {}).replyCount || 0})`
        : 'Hide replies';
      if (!repliesContainer.hidden) loadReplies(commentId);
      return;
    }
    const moreReplies = event.target.closest('[data-replies-more]');
    if (moreReplies) loadReplies(moreReplies.dataset.repliesMore);
  });
  section.querySelector('[data-feed-comments]').addEventListener('submit', (event) => {
    if (!(event.target instanceof HTMLFormElement)) return;
    const parentId = event.target.dataset.replyFormFor;
    if (parentId) submitComment(event, parentId);
  });

  document.addEventListener('app:section-change', (event) => {
    if (event.detail.section === 'feed') {
      syncCreateButton();
      if (!feedLoaded) restoreFeed();
    }
  });

  loadCurrentMember();

  if (window.AppRealtime && typeof window.AppRealtime.on === 'function') {
    let feedRefreshTimer = null;
    window.AppRealtime.on('feed:updated', (payload) => {
      if (!feedLoaded) return;
      clearTimeout(feedRefreshTimer);
      feedRefreshTimer = setTimeout(() => {
        loadFeed({ reset: true });
        if (payload && payload.postId && selectedPost
          && String(selectedPost.id) === String(payload.postId) && commentsDialog.open) {
          loadComments({ reset: true });
        }
      }, 250);
    });
  }
})();
