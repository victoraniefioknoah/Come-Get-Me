// Manages community feed posts, reactions, image uploads, comments, and member reports.
(() => {
  const section = document.querySelector('[data-feed-section]');
  if (!section) return;

  const POST_REACTIONS = [
    { key: 'love', emoji: '❤️', label: 'Love' },
    { key: 'like', emoji: '👍', label: 'Like' },
    { key: 'haha', emoji: '😂', label: 'Haha' },
    { key: 'wow', emoji: '😮', label: 'Wow' },
    { key: 'sad', emoji: '😢', label: 'Sad' },
    { key: 'angry', emoji: '😡', label: 'Angry' },
  ];
  const MAX_POST_IMAGES = 5;
  const createForm = section.querySelector('[data-feed-create]');
  const postList = section.querySelector('[data-feed-posts]');
  const feedStatus = section.querySelector('[data-feed-status]');
  const feedModeButtons = [...section.querySelectorAll('[data-feed-mode]')];
  const feedSortLabel = section.querySelector('[data-feed-sort-label]');
  const loadMoreButton = section.querySelector('[data-feed-load-more]');
  const editDialog = section.querySelector('[data-feed-edit-dialog]');
  const deleteDialog = section.querySelector('[data-feed-delete-dialog]');
  const commentDeleteDialog = section.querySelector('[data-feed-comment-delete-dialog]');
  const reportDialog = section.querySelector('[data-feed-report-dialog]');
  const blockDialog = section.querySelector('[data-feed-block-dialog]');
  const commentsDialog = section.querySelector('[data-feed-comments-dialog]');
  const commentsList = section.querySelector('[data-feed-comments]');
  const commentForm = section.querySelector('[data-feed-comment-form]');
  const commentTextarea = commentForm.elements.namedItem('content');
  const commentLabel = commentForm.querySelector('label');
  const commentSubmit = commentForm.querySelector('[data-comment-submit]');
  const replyContext = section.querySelector('[data-reply-context]');
  const replyContextLabel = section.querySelector('[data-reply-context-label]');
  const replyCancel = section.querySelector('[data-reply-cancel]');
  const reactionsDialog = section.querySelector('[data-feed-reactions-dialog]');
  const postsById = new Map();
  const commentsById = new Map();
  const replyStates = new Map();
  const hiddenCommentIds = new Set();
  let nextCursor = '';
  let hasMore = false;
  let loadedPages = 0;
  let feedMode = 'for-you';
  let feedLoaded = false;
  let feedLoading = false;
  let selectedPost = null;
  let selectedCommentId = '';
  let selectedBlockMember = null;
  let selectedDeleteCommentId = '';
  let commentsCursor = '';
  let commentsHaveMore = false;
  let commentsLoading = false;
  let replyMode = null;
  const startupTarget = (() => {
    const params = new URLSearchParams(window.location.search);
    return {
      postId: params.get('post') || '',
      commentId: params.get('comment') || '',
      parentCommentId: params.get('parentComment') || '',
    };
  })();
  let startupTargetHandled = false;
  let reactionCursor = '';
  let reactionHasMore = false;
  let reactionLoading = false;
  let selectedReactionPost = null;
  let reactionPressTimer = null;
  let suppressReactionClick = false;
  let suppressReactionClickTimer = null;
  let touchReactionClick = false;
  let touchReactionClickTimer = null;
  let createPreviewUrls = [];
  let editPreviewUrls = [];
  let editImages = [];
  let editPhotoSelectionBusy = false;
  let editSessionId = 0;
  let pendingFeedReset = false;
  const currentMember = { id: '', name: 'You', photoUrl: '', photoUrls: [] };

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
    if (feedLoading) {
      if (reset) pendingFeedReset = true;
      return false;
    }
    if (!reset && !hasMore) return false;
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
      if (pendingFeedReset) {
        pendingFeedReset = false;
        loadFeed({ reset: true });
      }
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
    if (post.author && post.author.id) {
      const profileButton = document.createElement('button');
      profileButton.className = 'feed-author-profile-button';
      profileButton.type = 'button';
      profileButton.dataset.feedAuthorProfile = '';
      profileButton.dataset.profileId = post.author.id;
      profileButton.dataset.ownProfile = String(Boolean(post.canEdit));
      profileButton.setAttribute('aria-label', `View ${post.author.name}'s profile`);
      profileButton.append(createAvatar(post.author, 'feed-author-avatar'));
      header.append(profileButton);
    } else {
      header.append(createAvatar(post.author, 'feed-author-avatar'));
    }

    const authorCopy = document.createElement('div');
    authorCopy.className = 'feed-author-copy';
    const authorName = document.createElement('strong');
    authorName.className = 'feed-author-name';
    authorName.textContent = post.author.name;
    window.CGMVerifiedBadge?.appendMemberBadge(authorName, post.author);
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
      const contentText = document.createElement('span');
      contentText.className = 'feed-post-content-copy';
      contentText.textContent = post.content;
      const contentToggle = document.createElement('button');
      contentToggle.className = 'feed-post-content-toggle';
      contentToggle.type = 'button';
      contentToggle.textContent = 'See more';
      contentToggle.setAttribute('aria-label', 'Show full post text');
      contentToggle.setAttribute('aria-expanded', 'false');
      contentToggle.hidden = true;
      contentToggle.addEventListener('click', () => {
        const expanded = content.classList.toggle('is-expanded');
        contentToggle.textContent = expanded ? 'See less' : 'See more';
        contentToggle.setAttribute('aria-label', expanded ? 'Show less post text' : 'Show full post text');
        contentToggle.setAttribute('aria-expanded', String(expanded));
      });
      content.append(contentText, contentToggle);
      card.append(content);
      requestAnimationFrame(() => {
        const collapsedHeight = content.getBoundingClientRect().height;
        content.classList.add('is-expanded');
        const expandedHeight = content.getBoundingClientRect().height;
        content.classList.remove('is-expanded');
        contentToggle.hidden = expandedHeight <= collapsedHeight + 1;
      });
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
        image.src = window.CGMImages.resolveImageUrl(imageUrl);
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
        const counter = document.createElement('span');
        counter.className = 'feed-gallery-counter';
        counter.setAttribute('role', 'status');
        counter.setAttribute('aria-live', 'polite');
        controls.append(counter);
        gallery.append(controls);
        const syncGallery = () => {
          const activeIndex = Math.min(
            imageUrls.length - 1,
            Math.max(0, Math.round(viewport.scrollLeft / Math.max(1, viewport.clientWidth))),
          );
          post.activeImageIndex = activeIndex;
          counter.textContent = `${activeIndex + 1}/${imageUrls.length}`;
          counter.setAttribute('aria-label', `Photo ${activeIndex + 1} of ${imageUrls.length}`);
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
    const reactionSummary = document.createElement('button');
    reactionSummary.type = 'button';
    reactionSummary.className = 'feed-reaction-summary';
    reactionSummary.dataset.postAction = 'reaction-details';
    reactionSummary.dataset.postId = post.id;
    const reactionGroups = document.createElement('span');
    reactionGroups.className = 'feed-reaction-groups';
    const reactionCounts = post.reactionCounts || {};
    POST_REACTIONS.forEach((reaction) => {
      const count = Number(reactionCounts[reaction.key] || 0);
      if (!count) return;
      const group = document.createElement('span');
      group.textContent = `${reaction.emoji} ${count}`;
      group.title = `${reaction.label}: ${count}`;
      reactionGroups.append(group);
    });
    const reactionTotal = Number(post.reactionCount || 0);
    const reactionCountLabel = document.createElement('span');
    reactionCountLabel.textContent = `${reactionTotal} ${reactionTotal === 1 ? 'reaction' : 'reactions'}`;
    reactionSummary.setAttribute(
      'aria-label',
      `${reactionTotal} ${reactionTotal === 1 ? 'reaction' : 'reactions'}. View who reacted and which reaction they used.`,
    );
    reactionSummary.append(reactionGroups, reactionCountLabel);
    const commentCount = document.createElement('button');
    commentCount.type = 'button';
    commentCount.className = 'feed-comment-count';
    commentCount.dataset.postAction = 'comments';
    commentCount.dataset.postId = post.id;
    commentCount.dataset.commentCount = '';
    commentCount.textContent = `${post.commentCount} ${post.commentCount === 1 ? 'comment' : 'comments'}`;
    stats.append(reactionSummary, commentCount);
    card.append(stats);

    const actions = document.createElement('div');
    actions.className = 'feed-post-actions';
    const reactionControl = createReactionControl(post);
    const commentButton = createPostActionButton('Comment', 'comments', post.id);
    const shareButton = createPostActionButton('Share', 'share', post.id);
    actions.append(reactionControl, commentButton, shareButton);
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

  function createReactionControl(post) {
    const control = document.createElement('div');
    control.className = 'feed-reaction-control';
    const selectedReaction = POST_REACTIONS.find((item) => item.key === post.myReaction);
    const trigger = createPostActionButton('Like', 'like', post.id);
    trigger.classList.add('feed-reaction-trigger');
    trigger.dataset.postAction = 'reaction-picker';
    trigger.setAttribute('aria-haspopup', 'true');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-pressed', String(Boolean(selectedReaction)));
    trigger.setAttribute(
      'aria-label',
      selectedReaction
        ? `Your reaction is ${selectedReaction.label}. Change reaction.`
        : 'Like this post with Love.',
    );
    if (selectedReaction) {
      const emoji = document.createElement('span');
      emoji.className = 'feed-reaction-trigger-emoji';
      emoji.textContent = selectedReaction.emoji;
      const label = document.createElement('span');
      label.textContent = selectedReaction.label;
      trigger.replaceChildren(emoji, label);
    }

    const picker = document.createElement('div');
    picker.className = 'feed-reaction-picker';
    picker.setAttribute('role', 'group');
    picker.setAttribute('aria-label', 'Choose a reaction');
    POST_REACTIONS.forEach((reaction) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'feed-reaction-option';
      option.dataset.postAction = 'reaction-select';
      option.dataset.postId = post.id;
      option.dataset.reaction = reaction.key;
      option.title = reaction.label;
      option.setAttribute('aria-label', reaction.label);
      option.setAttribute('aria-pressed', String(post.myReaction === reaction.key));
      option.textContent = reaction.emoji;
      picker.append(option);
    });
    if (selectedReaction) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'feed-reaction-remove';
      remove.dataset.postAction = 'reaction-remove';
      remove.dataset.postId = post.id;
      remove.textContent = 'Remove reaction';
      picker.append(remove);
    }

    control.append(trigger, picker);
    let closeTimer = null;
    control.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') {
        clearTimeout(closeTimer);
        setReactionPickerOpen(control, true);
      }
    });
    control.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse' && !control.contains(document.activeElement)) {
        clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
          setReactionPickerOpen(control, false);
        }, 120);
      }
    });
    control.addEventListener('focusin', () => setReactionPickerOpen(control, true));
    control.addEventListener('focusout', (event) => {
      if (!control.contains(event.relatedTarget)) setReactionPickerOpen(control, false);
    });
    return control;
  }

  function setReactionPickerOpen(control, isOpen) {
    control.classList.toggle('is-open', isOpen);
    const trigger = control.querySelector('.feed-reaction-trigger');
    if (trigger) trigger.setAttribute('aria-expanded', String(isOpen));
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

  function getPostImageUrls(post) {
    if (Array.isArray(post.imageUrls) && post.imageUrls.length) return post.imageUrls;
    return post.imageUrl ? [post.imageUrl] : [];
  }

  function openFullImageViewer(post, startIndex) {
    const imageUrls = getPostImageUrls(post).map((imageUrl) => window.CGMImages.resolveImageUrl(imageUrl));
    window.CGMProfilePhotoViewer.open(
      imageUrls,
      startIndex,
      (index, total) => `Photo ${index + 1} of ${total} shared by ${post.author.name}`,
    );
  }

  function createAvatar(author, className) {
    return window.CGMImages.createAvatar(author, className);
  }

  async function loadCurrentMember() {
    try {
      const payload = await request('/api/profiles/me');
      currentMember.id = payload.user && payload.user.id
        ? String(payload.user.id)
        : payload.profile && payload.profile.userId ? String(payload.profile.userId) : currentMember.id;
      currentMember.name = payload.user && payload.user.name
        ? payload.user.name
        : payload.profile && payload.profile.name ? payload.profile.name : 'You';
      currentMember.photoUrl = payload.profile
        ? window.CGMImages.getProfilePhotoUrl(payload.profile)
        : '';
      currentMember.photoUrls = payload.profile && Array.isArray(payload.profile.photoUrls)
        ? payload.profile.photoUrls
        : [];
      section.querySelectorAll('[data-quick-comment] .feed-author-avatar').forEach((currentAvatar) => {
        currentAvatar.replaceWith(createAvatar(currentMember, 'feed-author-avatar'));
      });
    } catch (error) {
      setStatus(feedStatus, error.message, true);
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
    if (files.length > MAX_POST_IMAGES) {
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

  async function setReaction(post, reaction) {
    const previousReaction = post.myReaction || null;
    const nextReaction = reaction && reaction !== previousReaction ? reaction : null;
    const previousCounts = { ...(post.reactionCounts || {}) };
    const previousCount = Number(post.reactionCount || 0);
    const nextCounts = Object.fromEntries(POST_REACTIONS.map((item) => [
      item.key,
      Number(previousCounts[item.key] || 0),
    ]));
    if (previousReaction && nextCounts[previousReaction] > 0) nextCounts[previousReaction] -= 1;
    if (nextReaction) nextCounts[nextReaction] += 1;
    post.myReaction = nextReaction;
    post.reactionCounts = nextCounts;
    post.reactionCount = Math.max(0, previousCount + (nextReaction ? 1 : 0) - (previousReaction ? 1 : 0));
    post.likeCount = nextCounts.like;
    post.likedByMe = nextReaction === 'like';
    setPost(post);
    setReactionControlsDisabled(post.id, true);

    try {
      const options = { method: nextReaction ? 'PUT' : 'DELETE' };
      if (nextReaction) {
        options.headers = { 'Content-Type': 'application/json' };
        options.body = JSON.stringify({ reaction: nextReaction });
      }
      const payload = await request(
        `/api/feed/posts/${encodeURIComponent(post.id)}/reaction`,
        options,
      );
      post.myReaction = payload.myReaction;
      post.reactionCounts = payload.reactionCounts;
      post.reactionCount = payload.reactionCount;
      post.likeCount = payload.likeCount;
      post.likedByMe = payload.liked;
      setPost(post);
    } catch (error) {
      post.myReaction = previousReaction;
      post.reactionCounts = previousCounts;
      post.reactionCount = previousCount;
      post.likeCount = previousCounts.like || 0;
      post.likedByMe = previousReaction === 'like';
      setPost(post);
      setStatus(feedStatus, error.message, true);
    } finally {
      setReactionControlsDisabled(post.id, false);
    }
  }

  function setReactionControlsDisabled(postId, disabled) {
    const card = postList.querySelector(`[data-post-id="${CSS.escape(postId)}"]`);
    card?.querySelectorAll('.feed-reaction-control button').forEach((button) => {
      button.disabled = disabled;
    });
  }

  function openReactionDetails(post) {
    selectedReactionPost = post;
    if (!reactionsDialog.open) reactionsDialog.showModal();
    loadReactionDetails(true);
  }

  async function loadReactionDetails(reset = false) {
    if (!selectedReactionPost || reactionLoading) return;
    const list = section.querySelector('[data-feed-reactions-list]');
    const status = section.querySelector('[data-reactions-status]');
    const moreButton = section.querySelector('[data-reactions-more]');
    if (reset) {
      reactionCursor = '';
      reactionHasMore = false;
      list.replaceChildren();
    }
    reactionLoading = true;
    moreButton.disabled = true;
    if (reset) setStatus(status, 'Loading...');
    try {
      const params = new URLSearchParams({ limit: '30' });
      if (reactionCursor) params.set('cursor', reactionCursor);
      const payload = await request(
        `/api/feed/posts/${encodeURIComponent(selectedReactionPost.id)}/reactions?${params}`,
      );
      if (!Array.isArray(payload.reactions)) {
        throw new Error('Reactions are temporarily unavailable.');
      }
      payload.reactions.forEach((participant) => {
        const reaction = POST_REACTIONS.find((item) => item.key === participant.reaction);
        if (!reaction) return;
        const row = document.createElement('div');
        row.className = 'feed-reaction-person';
        row.append(createAvatar(participant, 'feed-author-avatar'));
        const name = document.createElement('strong');
        name.textContent = participant.name;
        const label = document.createElement('span');
        label.className = 'feed-reaction-person-choice';
        label.textContent = `${reaction.emoji} ${reaction.label}`;
        row.append(name, label);
        list.append(row);
      });
      reactionCursor = payload.nextCursor || '';
      reactionHasMore = Boolean(payload.hasMore);
      moreButton.hidden = !reactionHasMore;
      setStatus(
        status,
        list.childElementCount ? '' : 'No reactions yet.',
      );
    } catch (error) {
      moreButton.hidden = true;
      setStatus(status, error.message, true);
    } finally {
      reactionLoading = false;
      moreButton.disabled = false;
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
    releaseEditPreview();
    editImages = getPostImageUrls(post).map((url, index) => ({ kind: 'existing', index, url }));
    renderEditPreview();
    setStatus(section.querySelector('[data-edit-status]'), '');
    editDialog.showModal();
  }

  async function saveEdit(event) {
    event.preventDefault();
    if (!selectedPost) return;
    if (editPhotoSelectionBusy) return;
    const form = event.target;
    const files = editImages.filter((image) => image.kind === 'new');
    const formData = new FormData();
    formData.set('content', form.elements.namedItem('content').value.trim());
    formData.set('keepImageIndexes', JSON.stringify(
      editImages.filter((image) => image.kind === 'existing').map((image) => image.index),
    ));
    files.forEach(({ file }) => formData.append('images', file, file.name));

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
    editSessionId += 1;
    editPhotoSelectionBusy = false;
    editPreviewUrls.forEach((url) => URL.revokeObjectURL(url));
    editPreviewUrls = [];
    editImages = [];
  }

  function renderEditPreview() {
    const gallery = section.querySelector('[data-edit-preview-gallery]');
    gallery.replaceChildren();
    editImages.forEach((entry, index) => {
      const tile = document.createElement('div');
      tile.className = 'feed-edit-photo-tile';
      const image = document.createElement('img');
      image.className = 'feed-edit-photo-image';
      image.alt = `Photo ${index + 1} of ${editImages.length}`;
      const fallback = document.createElement('span');
      fallback.className = 'feed-edit-photo-fallback';
      fallback.textContent = 'Photo unavailable';
      fallback.hidden = true;
      image.addEventListener('error', () => {
        tile.classList.add('is-unavailable');
        image.hidden = true;
        fallback.hidden = false;
        image.removeAttribute('src');
      }, { once: true });
      image.src = entry.url;
      const removeButton = document.createElement('button');
      removeButton.className = 'feed-edit-photo-remove';
      removeButton.type = 'button';
      removeButton.dataset.editPhotoRemove = String(index);
      removeButton.setAttribute('aria-label', `Remove photo ${index + 1}`);
      removeButton.textContent = '×';
      tile.append(image, fallback, removeButton);
      gallery.append(tile);
    });
    if (editImages.length < MAX_POST_IMAGES) {
      const addButton = document.createElement('button');
      addButton.className = 'feed-edit-upload-tile';
      addButton.type = 'button';
      addButton.dataset.editAddPhoto = '';
      addButton.setAttribute('aria-label', 'Add photo');
      const plus = document.createElement('span');
      plus.setAttribute('aria-hidden', 'true');
      plus.textContent = '+';
      addButton.append(plus);
      gallery.append(addButton);
    }
  }

  async function getEditFileFingerprint(file) {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  async function addEditPhotos(event) {
    const input = event.currentTarget;
    const files = [...input.files];
    input.value = '';
    if (!files.length) return;
    const status = section.querySelector('[data-edit-status]');
    if (!validateImageFiles(files, status)) return;

    editPhotoSelectionBusy = true;
    const activeEditSessionId = editSessionId;
    const addButton = editGallery.querySelector('[data-edit-add-photo]');
    if (addButton) addButton.disabled = true;
    try {
      const fingerprints = new Set();
      for (const image of editImages.filter((entry) => entry.kind === 'new')) {
        fingerprints.add(image.fingerprint || await getEditFileFingerprint(image.file));
        if (activeEditSessionId !== editSessionId) return;
      }
      let skippedDuplicate = false;
      const additions = [];
      for (const file of files) {
        const fingerprint = await getEditFileFingerprint(file);
        if (activeEditSessionId !== editSessionId) return;
        if (fingerprints.has(fingerprint)) {
          skippedDuplicate = true;
          continue;
        }
        fingerprints.add(fingerprint);
        additions.push({ file, fingerprint });
      }
      if (editImages.length + additions.length > MAX_POST_IMAGES) {
        setStatus(status, 'You can add up to five photos. Remove a photo or choose fewer.', true);
        return;
      }
      for (const { file, fingerprint } of additions) {
        const previewUrl = URL.createObjectURL(file);
        editPreviewUrls.push(previewUrl);
        editImages.push({ kind: 'new', file, url: previewUrl, fingerprint });
      }
      renderEditPreview();
      setStatus(status, skippedDuplicate ? 'Duplicate photos were skipped.' : '');
    } catch {
      if (activeEditSessionId === editSessionId) {
        setStatus(status, 'A photo could not be checked. Please select it again.', true);
      }
    } finally {
      if (activeEditSessionId === editSessionId) {
        editPhotoSelectionBusy = false;
        const currentAddButton = editGallery.querySelector('[data-edit-add-photo]');
        if (currentAddButton) currentAddButton.disabled = false;
      }
    }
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
      const reportCommentId = selectedCommentId;
      const endpoint = reportCommentId
        ? `/api/feed/comments/${encodeURIComponent(reportCommentId)}/report`
        : `/api/feed/posts/${encodeURIComponent(selectedPost.id)}/report`;
      await request(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: form.elements.namedItem('reason').value,
          details: form.elements.namedItem('details').value.trim(),
        }),
      });
      reportDialog.close();
      selectedCommentId = '';
      if (!commentsDialog.open) selectedPost = null;
      setStatus(
        commentsDialog.open ? section.querySelector('[data-comments-status]') : feedStatus,
        'Thanks for letting us know. Your report has been sent.',
      );
    } catch (error) {
      setStatus(section.querySelector('[data-report-status]'), error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  }

  function openBlockDialog(member, preserveSelectedPost = false) {
    if (!preserveSelectedPost) selectedPost = null;
    selectedBlockMember = member;
    section.querySelector('#feed-block-title').textContent = `Block ${member.name}?`;
    section.querySelector('[data-block-copy]').textContent = "You won't be able to see or contact each other.";
    setStatus(section.querySelector('[data-block-status]'), '');
    blockDialog.showModal();
  }

  async function blockSelectedUser() {
    if (!selectedBlockMember) return;
    const button = section.querySelector('[data-confirm-block]');
    button.disabled = true;
    try {
      const member = selectedBlockMember;
      await request(`/api/profiles/${encodeURIComponent(member.id)}/block`, { method: 'POST' });
      blockDialog.close();
      selectedBlockMember = null;
      await loadFeed({ reset: true });
      if (commentsDialog.open) {
        if (selectedPost && selectedPost.author.id === member.id) {
          commentsDialog.close();
          selectedPost = null;
        } else {
          await loadComments({ reset: true });
        }
      }
      setStatus(
        commentsDialog.open ? section.querySelector('[data-comments-status]') : feedStatus,
        `${member.name} is blocked.`,
      );
    } catch (error) {
      setStatus(section.querySelector('[data-block-status]'), error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  function openCommentDeleteDialog(comment) {
    selectedDeleteCommentId = comment.id;
    section.querySelector('[data-comment-delete-copy]').textContent = comment.parentCommentId
      ? 'This reply will be removed.'
      : 'This comment and its replies will be removed.';
    setStatus(section.querySelector('[data-comment-delete-status]'), '');
    commentDeleteDialog.showModal();
  }

  async function deleteSelectedComment() {
    const comment = commentsById.get(selectedDeleteCommentId);
    if (!comment) return;
    const button = section.querySelector('[data-confirm-comment-delete]');
    button.disabled = true;
    try {
      const payload = await request(`/api/feed/comments/${encodeURIComponent(comment.id)}`, {
        method: 'DELETE',
      });
      commentDeleteDialog.close();
      const deletedIds = Array.isArray(payload.deletedIds) ? payload.deletedIds : [comment.id];
      deletedIds.forEach((id) => {
        commentsById.delete(String(id));
        hiddenCommentIds.delete(String(id));
        section.querySelector(`[data-comment-id="${CSS.escape(String(id))}"]`)?.remove();
        replyStates.delete(String(id));
      });
      if (comment.parentCommentId) {
        const parent = commentsById.get(comment.parentCommentId);
        const parentCard = section.querySelector(`[data-comment-id="${CSS.escape(comment.parentCommentId)}"]`);
        if (parent) {
          parent.replyCount = Math.max(0, Number(parent.replyCount || 0) - 1);
          const repliesButton = parentCard && parentCard.querySelector('[data-replies-toggle]');
          if (repliesButton) {
            repliesButton.textContent = formatReplyCount(parent.replyCount);
            repliesButton.hidden = parent.replyCount === 0;
          }
          if (parent.replyCount === 0) {
            const replies = parentCard && parentCard.querySelector('.feed-replies');
            if (replies) replies.hidden = true;
          }
        }
      }
      if (!commentsList.querySelector('.feed-comment:not([hidden])')) {
        const empty = document.createElement('p');
        empty.className = 'feed-post-empty';
        empty.textContent = 'No comments to show.';
        commentsList.prepend(empty);
      }
      setStatus(section.querySelector('[data-comments-status]'), 'Comment deleted.');
      selectedDeleteCommentId = '';
      await refreshSelectedPost();
    } catch (error) {
      setStatus(section.querySelector('[data-comment-delete-status]'), error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  function closeCommentMenus(exceptMenu = null) {
    commentsList.querySelectorAll('.feed-comment-menu').forEach((menu) => {
      if (menu === exceptMenu) return;
      const panel = menu.querySelector('.feed-comment-menu-panel');
      const toggle = menu.querySelector('[data-comment-menu-toggle]');
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    });
  }

  function openCommentEditor(comment) {
    closeCommentMenus();
    commentsList.querySelectorAll('[data-comment-edit-form]').forEach((form) => {
      form.hidden = true;
    });
    commentsList.querySelectorAll('[data-comment-content]').forEach((content) => {
      content.hidden = false;
    });
    const card = section.querySelector(`[data-comment-id="${CSS.escape(comment.id)}"]`);
    const form = card && card.querySelector('[data-comment-edit-form]');
    if (!form) return;
    const textarea = form.querySelector('textarea');
    textarea.value = comment.content;
    card.querySelector('[data-comment-content]').hidden = true;
    form.hidden = false;
    textarea.focus();
  }

  function cancelCommentEditor(commentId) {
    const comment = commentsById.get(commentId);
    const card = section.querySelector(`[data-comment-id="${CSS.escape(commentId)}"]`);
    const form = card && card.querySelector('[data-comment-edit-form]');
    if (!form) return;
    form.hidden = true;
    const content = card.querySelector('[data-comment-content]');
    content.hidden = false;
    if (comment) form.querySelector('textarea').value = comment.content;
  }

  async function saveCommentEdit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const commentId = form.dataset.commentEditForm;
    const comment = commentsById.get(commentId);
    if (!comment) return;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const payload = await request(`/api/feed/comments/${encodeURIComponent(commentId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: form.querySelector('textarea').value.trim() }),
      });
      Object.assign(comment, payload.comment);
      form.closest('[data-comment-id]').querySelector('[data-comment-content]').textContent = comment.content;
      form.hidden = true;
      form.closest('[data-comment-id]').querySelector('[data-comment-content]').hidden = false;
      if (selectedPost && selectedPost.latestComment && selectedPost.latestComment.id === commentId) {
        selectedPost.latestComment.content = comment.content;
        setPost(selectedPost);
      }
      setStatus(section.querySelector('[data-comments-status]'), 'Comment updated.');
    } catch (error) {
      setStatus(section.querySelector('[data-comments-status]'), error.message, true);
    } finally {
      submit.disabled = false;
    }
  }

  let pendingTargetCommentId = '';

  function notifyActivePostViewing(postId) {
    const socket = window.AppRealtime && typeof window.AppRealtime.getSocket === 'function'
      ? window.AppRealtime.getSocket()
      : null;
    if (socket && typeof socket.emit === 'function') {
      socket.emit('feed:viewing', { postId: postId ? String(postId) : '' });
    }
  }

  function highlightTargetComment(commentId) {
    if (!commentId) return;
    const target = section.querySelector(`[data-comment-id="${CSS.escape(String(commentId))}"]`);
    if (!target) return;
    target.classList.remove('is-notification-target');
    void target.offsetWidth;
    target.classList.add('is-notification-target');
    requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }

  function openComments(post, targetCommentId = '', targetParentCommentId = '') {
    selectedPost = post;
    pendingTargetCommentId = targetCommentId ? String(targetCommentId) : '';
    clearReplyMode();
    commentsById.clear();
    replyStates.clear();
    commentsCursor = '';
    commentsHaveMore = false;
    commentsList.replaceChildren();
    section.querySelector('[data-feed-comments-title]').textContent = 'Comments';
    setStatus(section.querySelector('[data-comments-status]'), '');
    section.querySelector('[data-comments-more]').hidden = true;
    commentsDialog.showModal();
    notifyActivePostViewing(post.id);
    loadComments({
      reset: true,
      targetCommentId: targetParentCommentId || targetCommentId,
    }).then(async () => {
      if (pendingTargetCommentId) {
        if (targetParentCommentId) {
          await loadReplies(String(targetParentCommentId), {
            reset: true,
            targetReplyId: pendingTargetCommentId,
          });
        }
        highlightTargetComment(pendingTargetCommentId);
        pendingTargetCommentId = '';
      }
    });
  }

  async function loadTargetPost(postId) {
    const existing = postsById.get(String(postId));
    if (existing) return existing;
    const payload = await request(`/api/feed/posts/${encodeURIComponent(postId)}`);
    if (!payload.post) throw new Error('That post is no longer available.');
    setPost(payload.post);
    return payload.post;
  }

  async function refreshSelectedPost() {
    if (!selectedPost) return;
    try {
      const payload = await request(`/api/feed/posts/${encodeURIComponent(selectedPost.id)}`);
      Object.assign(selectedPost, payload.post);
      setPost(selectedPost);
    } catch (error) {
      setStatus(
        commentsDialog.open ? section.querySelector('[data-comments-status]') : feedStatus,
        error.message || 'The post could not be refreshed.',
        true,
      );
    }
  }

  if (commentsDialog) {
    commentsDialog.addEventListener('close', () => {
      notifyActivePostViewing('');
    });
  }
  commentDeleteDialog.addEventListener('close', () => {
    selectedDeleteCommentId = '';
  });
  blockDialog.addEventListener('close', () => {
    selectedBlockMember = null;
  });

  async function loadComments({ reset = false, targetCommentId = '' } = {}) {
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
      setStatus(status, 'Loading...');
    }
    try {
      const params = new URLSearchParams({ limit: '20' });
      if (!reset && commentsCursor) params.set('cursor', commentsCursor);
      if (targetCommentId) params.set('targetCommentId', targetCommentId);
      const payload = await request(`/api/feed/posts/${encodeURIComponent(selectedPost.id)}/comments?${params.toString()}`);
      (payload.comments || []).forEach((comment) => {
        if (commentsById.has(comment.id)) return;
        commentsById.set(comment.id, comment);
        const card = createCommentCard(comment);
        card.hidden = hiddenCommentIds.has(comment.id);
        commentsList.append(card);
      });
      commentsHaveMore = Boolean(payload.hasMore);
      commentsCursor = payload.nextCursor || '';
      moreButton.hidden = !commentsHaveMore;
      if (reset && !(payload.comments || []).length) {
        const empty = document.createElement('p');
        empty.className = 'feed-post-empty';
        empty.textContent = 'No comments yet.';
        commentsList.append(empty);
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
    const avatar = createAvatar(comment.author, 'feed-author-avatar');
    const author = document.createElement('strong');
    author.className = 'feed-comment-author';
    const authorHasProfile = Boolean(comment.author && comment.author.id);
    const authorName = document.createElement(authorHasProfile ? 'button' : 'span');
    authorName.className = 'feed-comment-profile-name';
    if (authorHasProfile) {
      authorName.type = 'button';
      configureCommentProfileButton(authorName, comment.author, comment.canEdit);
    }
    authorName.textContent = comment.author.name;
    author.append(authorName);
    window.CGMVerifiedBadge?.appendMemberBadge(author, comment.author);
    const timestamp = document.createElement('time');
    timestamp.dateTime = comment.createdAt;
    timestamp.textContent = formatTimestamp(comment.createdAt);

    const content = document.createElement('p');
    content.className = 'feed-comment-content';
    content.dataset.commentContent = comment.id;
    content.textContent = comment.content;
    const editForm = createCommentEditForm(comment);
    if (isReply) {
      header.append(createCommentAvatarButton(avatar, comment));
      const bubble = document.createElement('div');
      bubble.className = 'feed-comment-bubble';
      const meta = document.createElement('div');
      meta.className = 'feed-comment-meta';
      meta.append(author, timestamp, createCommentMenu(comment));
      bubble.append(meta);
      if (comment.replyTo && comment.replyTo.id !== comment.parentCommentId) {
        const replyTo = document.createElement('p');
        replyTo.className = 'feed-reply-to';
        replyTo.textContent = `Replying to ${comment.replyTo.name}`;
        bubble.append(replyTo);
      }
      bubble.append(content, editForm);
      card.append(header, bubble);
    } else {
      header.append(createCommentAvatarButton(avatar, comment));
      const bubble = document.createElement('div');
      bubble.className = 'feed-comment-bubble';
      const meta = document.createElement('div');
      meta.className = 'feed-comment-meta';
      meta.append(author, timestamp, createCommentMenu(comment));
      bubble.append(meta, content, editForm);
      card.append(header, bubble);
    }

    const controls = document.createElement('div');
    controls.className = 'feed-comment-controls';
    const likeButton = document.createElement('button');
    likeButton.type = 'button';
    likeButton.dataset.commentLike = comment.id;
    likeButton.setAttribute('aria-pressed', String(Boolean(comment.likedByMe)));
    likeButton.textContent = comment.likeCount ? `Like (${comment.likeCount})` : 'Like';
    controls.append(likeButton);
    const replyButton = document.createElement('button');
    replyButton.type = 'button';
    replyButton.dataset.replyToggle = comment.id;
    replyButton.textContent = 'Reply';
    controls.append(replyButton);
    if (isReply) {
      card.append(controls);
      return card;
    }

    function configureCommentProfileButton(button, author, canEdit) {
      button.dataset.feedCommentProfile = '';
      button.dataset.profileId = String(author.id);
      button.dataset.ownProfile = String(Boolean(canEdit));
      button.setAttribute('aria-label', `View ${author.name || 'member'}'s profile`);
    }

    function createCommentAvatarButton(avatar, comment) {
      if (!comment.author || !comment.author.id) return avatar;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'feed-comment-profile-avatar';
      configureCommentProfileButton(button, comment.author, comment.canEdit);
      button.append(avatar);
      return button;
    }
    const repliesButton = document.createElement('button');
    repliesButton.type = 'button';
    repliesButton.dataset.repliesToggle = comment.id;
    repliesButton.textContent = formatReplyCount(comment.replyCount);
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

  function createCommentMenu(comment) {
    const menu = document.createElement('div');
    menu.className = 'feed-comment-menu';
    const toggle = document.createElement('button');
    toggle.className = 'feed-comment-menu-toggle';
    toggle.type = 'button';
    toggle.dataset.commentMenuToggle = comment.id;
    const itemType = comment.parentCommentId ? 'reply' : 'comment';
    toggle.setAttribute('aria-label', `More options for ${comment.author.name}'s ${itemType}`);
    toggle.setAttribute('aria-haspopup', 'menu');
    toggle.setAttribute('aria-expanded', 'false');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    [5, 12, 19].forEach((x) => {
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('cx', String(x));
      dot.setAttribute('cy', '12');
      dot.setAttribute('r', '1.6');
      icon.append(dot);
    });
    toggle.append(icon);

    const panel = document.createElement('div');
    panel.className = 'feed-comment-menu-panel';
    panel.setAttribute('role', 'menu');
    panel.hidden = true;
    const options = comment.canEdit
      ? [['Edit', 'edit'], ['Delete', 'delete']]
      : [
        ['Hide comment', 'hide'],
        [`Block ${comment.author.name}`, 'block', "You won't be able to see or contact each other."],
        ['Report comment', 'report'],
      ];
    options.forEach(([label, action, description]) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.dataset.commentMenuAction = action;
      item.dataset.commentId = comment.id;
      item.setAttribute('role', 'menuitem');
      item.textContent = label;
      if (description) {
        const detail = document.createElement('span');
        detail.className = 'feed-comment-menu-description';
        detail.textContent = description;
        item.append(detail);
      }
      panel.append(item);
    });
    menu.append(toggle, panel);
    return menu;
  }

  function createCommentEditForm(comment) {
    const form = document.createElement('form');
    form.className = 'feed-comment-edit-form';
    form.dataset.commentEditForm = comment.id;
    form.hidden = true;
    const textarea = document.createElement('textarea');
    textarea.maxLength = 500;
    textarea.required = true;
    textarea.value = comment.content;
    textarea.setAttribute('aria-label', 'Edit comment');
    const actions = document.createElement('div');
    actions.className = 'feed-comment-edit-actions';
    const cancel = document.createElement('button');
    cancel.className = 'feed-quiet-button';
    cancel.type = 'button';
    cancel.dataset.commentEditCancel = comment.id;
    cancel.textContent = 'Cancel';
    const save = document.createElement('button');
    save.className = 'feed-primary-button';
    save.type = 'submit';
    save.textContent = 'Save';
    actions.append(cancel, save);
    form.append(textarea, actions);
    return form;
  }

  function formatReplyCount(count) {
    const total = Number(count) || 0;
    return `View ${total} ${total === 1 ? 'reply' : 'replies'}`;
  }

  function setReplyMode(comment) {
    const parentCommentId = comment.parentCommentId || comment.id;
    replyMode = {
      parentCommentId,
      replyToCommentId: comment.id,
    };
    replyContextLabel.textContent = `Replying to ${comment.author.name}`;
    replyContext.hidden = false;
    commentTextarea.placeholder = 'Add a reply...';
    commentLabel.textContent = 'Write a reply';
    commentSubmit.textContent = 'Reply';
    commentForm.classList.add('is-reply-mode');
    commentTextarea.focus();
  }

  function clearReplyMode(clearDraft = false) {
    replyMode = null;
    if (!replyContext) return;
    replyContext.hidden = true;
    replyContextLabel.textContent = '';
    commentTextarea.placeholder = 'Write a comment...';
    commentLabel.textContent = 'Write a comment';
    commentSubmit.textContent = 'Send';
    commentForm.classList.remove('is-reply-mode');
    if (clearDraft) commentTextarea.value = '';
  }

  async function loadReplies(commentId, { reset = false, targetReplyId = '' } = {}) {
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
      if (targetReplyId) params.set('targetReplyId', targetReplyId);
      const payload = await request(`/api/feed/comments/${encodeURIComponent(commentId)}/replies?${params.toString()}`);
      if (reset) {
        [...repliesContainer.children].forEach((child) => {
          if (child !== moreButton) child.remove();
        });
      }
      (payload.replies || []).forEach((reply) => {
        if (repliesContainer.querySelector(`[data-comment-id="${CSS.escape(reply.id)}"]`)) return;
        commentsById.set(reply.id, reply);
        const card = createCommentCard(reply, true);
        card.hidden = hiddenCommentIds.has(reply.id);
        repliesContainer.insertBefore(card, moreButton);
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

  async function submitComment(event) {
    event.preventDefault();
    if (!selectedPost) return;
    const form = event.target;
    const content = form.elements.namedItem('content').value.trim();
    if (!content) return;
    const parentCommentId = replyMode && replyMode.parentCommentId;
    const replyToCommentId = replyMode && replyMode.replyToCommentId;
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const payload = await request(`/api/feed/posts/${encodeURIComponent(selectedPost.id)}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content,
          ...(parentCommentId ? { parentCommentId, replyToCommentId } : {}),
        }),
      });
      form.reset();
      selectedPost.commentCount += 1;
      if (!parentCommentId) selectedPost.latestComment = payload.comment;
      setPost(selectedPost);
      if (parentCommentId) {
        const parent = commentsById.get(parentCommentId);
        if (parent) parent.replyCount += 1;
        clearReplyMode();
        await loadReplies(parentCommentId, { reset: true, targetReplyId: payload.comment.id });
        const repliesButton = section.querySelector(`[data-replies-toggle="${CSS.escape(parentCommentId)}"]`);
        const repliesContainer = section.querySelector(`[data-replies-for="${CSS.escape(parentCommentId)}"]`);
        if (parent && repliesButton && repliesContainer) {
          repliesButton.hidden = parent.replyCount === 0;
          repliesButton.textContent = repliesContainer.hidden
            ? formatReplyCount(parent.replyCount)
            : 'Hide replies';
        }
      } else {
        clearReplyMode();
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
  const editForm = section.querySelector('[data-feed-edit-form]');
  const editGallery = section.querySelector('[data-edit-preview-gallery]');
  editForm.addEventListener('submit', saveEdit);
  editForm.elements.namedItem('images').addEventListener('change', addEditPhotos);
  editGallery.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    if (editPhotoSelectionBusy) return;
    const addButton = event.target.closest('[data-edit-add-photo]');
    if (addButton) {
      editForm.elements.namedItem('images').click();
      return;
    }
    const removeButton = event.target.closest('[data-edit-photo-remove]');
    if (!removeButton) return;
    const removeIndex = Number(removeButton.dataset.editPhotoRemove);
    if (!Number.isInteger(removeIndex) || removeIndex < 0 || removeIndex >= editImages.length) return;
    const [removedImage] = editImages.splice(removeIndex, 1);
    if (removedImage.kind === 'new') {
      URL.revokeObjectURL(removedImage.url);
      editPreviewUrls = editPreviewUrls.filter((url) => url !== removedImage.url);
    }
    renderEditPreview();
    setStatus(section.querySelector('[data-edit-status]'), '');
    const nextRemoveButton = editGallery.querySelector('[data-edit-photo-remove]');
    (nextRemoveButton || editGallery.querySelector('[data-edit-add-photo]'))?.focus();
  });
  section.querySelector('[data-feed-report-form]').addEventListener('submit', submitReport);
  section.querySelector('[data-feed-comment-form]').addEventListener('submit', submitComment);
  section.querySelector('[data-comments-more]').addEventListener('click', () => loadComments());
  section.querySelector('[data-reactions-more]').addEventListener('click', () => loadReactionDetails());
  section.querySelector('[data-confirm-delete]').addEventListener('click', deleteSelectedPost);
  section.querySelector('[data-confirm-block]').addEventListener('click', blockSelectedUser);
  section.querySelector('[data-confirm-comment-delete]').addEventListener('click', deleteSelectedComment);
  reactionsDialog.addEventListener('click', (event) => {
    if (event.target === reactionsDialog) reactionsDialog.close();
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

  postList.addEventListener('pointerdown', (event) => {
    if (!(event.target instanceof Element) || event.pointerType !== 'touch') return;
    const trigger = event.target.closest('[data-post-action="reaction-picker"]');
    if (!trigger) return;
    window.clearTimeout(reactionPressTimer);
    touchReactionClick = true;
    window.clearTimeout(touchReactionClickTimer);
    touchReactionClickTimer = window.setTimeout(() => {
      touchReactionClick = false;
    }, 1200);
    reactionPressTimer = window.setTimeout(() => {
      const control = trigger.closest('.feed-reaction-control');
      if (!control) return;
      setReactionPickerOpen(control, true);
      suppressReactionClick = true;
      window.clearTimeout(suppressReactionClickTimer);
      suppressReactionClickTimer = window.setTimeout(() => {
        suppressReactionClick = false;
      }, 1200);
    }, 500);
  });
  const stopReactionPress = () => {
    window.clearTimeout(reactionPressTimer);
    reactionPressTimer = null;
  };
  document.addEventListener('pointerup', stopReactionPress);
  document.addEventListener('pointercancel', stopReactionPress);

  postList.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const authorProfileButton = event.target.closest('[data-feed-author-profile]');
    if (authorProfileButton) {
      if (authorProfileButton.dataset.ownProfile === 'true') {
        window.openOwnProfile();
      } else {
        window.openPublicProfile(authorProfileButton.dataset.profileId);
      }
      return;
    }
    const button = event.target.closest('[data-post-action]');
    if (!button) return;
    const postId = button.dataset.postId || button.closest('[data-post-id]')?.dataset.postId;
    const post = postsById.get(postId);
    if (!post) return;
    if (button.dataset.postAction === 'reaction-picker') {
      if (suppressReactionClick) {
        suppressReactionClick = false;
        window.clearTimeout(suppressReactionClickTimer);
        return;
      }
      if (touchReactionClick) {
        touchReactionClick = false;
        window.clearTimeout(touchReactionClickTimer);
        setReaction(post, post.myReaction === 'love' ? null : 'love');
        return;
      }
      const update = setReaction(post, 'love');
      const control = button.closest('.feed-reaction-control');
      const updatedControl = postList.querySelector(`[data-post-id="${CSS.escape(post.id)}"] .feed-reaction-control`);
      if (window.matchMedia('(hover: hover)').matches && updatedControl) {
        setReactionPickerOpen(updatedControl, true);
      } else if (control) {
        setReactionPickerOpen(control, false);
      }
      return update;
    }
    if (button.dataset.postAction === 'reaction-select') {
      setReactionPickerOpen(button.closest('.feed-reaction-control'), false);
      setReaction(post, button.dataset.reaction);
      return;
    }
    if (button.dataset.postAction === 'reaction-remove') {
      setReactionPickerOpen(button.closest('.feed-reaction-control'), false);
      setReaction(post, null);
      return;
    }
    if (button.dataset.postAction === 'reaction-details') {
      openReactionDetails(post);
      return;
    }
    const menu = button.closest('.feed-post-menu');
    if (menu) menu.open = false;
    if (button.dataset.postAction === 'view-image') {
      const imageIndex = Number(button.dataset.imageIndex || 0);
      openFullImageViewer(post, imageIndex);
    }
    if (button.dataset.postAction === 'comments') openComments(post);
    if (button.dataset.postAction === 'share') sharePost(post);
    if (button.dataset.postAction === 'edit' && post.canEdit) openEditDialog(post);
    if (button.dataset.postAction === 'delete' && post.canEdit) openDeleteDialog(post);
    if (button.dataset.postAction === 'report' && !post.canEdit) openReportDialog(post);
    if (button.dataset.postAction === 'block' && !post.canEdit) openBlockDialog(post.author);
  });

  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('.feed-comment-menu')) {
      closeCommentMenus();
    }
    if (event.target instanceof Element && event.target.closest('.feed-reaction-control')) return;
    section.querySelectorAll('.feed-reaction-control.is-open').forEach((control) => {
      setReactionPickerOpen(control, false);
    });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const openCommentMenu = commentsList.querySelector('.feed-comment-menu-panel:not([hidden])');
    if (openCommentMenu) {
      event.preventDefault();
      event.stopPropagation();
      const toggle = openCommentMenu.closest('.feed-comment-menu').querySelector('[data-comment-menu-toggle]');
      closeCommentMenus();
      toggle.focus();
    }
    section.querySelectorAll('.feed-reaction-control.is-open').forEach((control) => {
      setReactionPickerOpen(control, false);
    });
  });

  async function toggleCommentLike(commentId, button) {
    const item = commentsById.get(commentId);
    if (!item || !button) return;
    const liked = Boolean(item.likedByMe);
    button.disabled = true;
    try {
      const payload = await request(`/api/feed/comments/${encodeURIComponent(commentId)}/like`, {
        method: liked ? 'DELETE' : 'PUT',
      });
      item.likedByMe = Boolean(payload.liked);
      item.likeCount = Number(payload.likeCount || 0);
      button.setAttribute('aria-pressed', String(item.likedByMe));
      button.textContent = item.likeCount ? `Like (${item.likeCount})` : 'Like';
    } catch (error) {
      setStatus(section.querySelector('[data-comments-status]'), error.message || 'Could not update comment like.', true);
    } finally {
      button.disabled = false;
    }
  }

  commentsList.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const commentProfileButton = event.target.closest('[data-feed-comment-profile]');
    if (commentProfileButton) {
      if (commentProfileButton.dataset.ownProfile === 'true') {
        window.openOwnProfile();
      } else {
        window.openPublicProfile(commentProfileButton.dataset.profileId);
      }
      return;
    }
    const commentMenuToggle = event.target.closest('[data-comment-menu-toggle]');
    if (commentMenuToggle) {
      const menu = commentMenuToggle.closest('.feed-comment-menu');
      const panel = menu.querySelector('.feed-comment-menu-panel');
      const shouldOpen = panel.hidden;
      closeCommentMenus(menu);
      panel.hidden = !shouldOpen;
      commentMenuToggle.setAttribute('aria-expanded', String(shouldOpen));
      if (shouldOpen) panel.querySelector('[role="menuitem"]')?.focus();
      return;
    }
    const commentMenuAction = event.target.closest('[data-comment-menu-action]');
    if (commentMenuAction) {
      const comment = commentsById.get(commentMenuAction.dataset.commentId);
      const action = commentMenuAction.dataset.commentMenuAction;
      closeCommentMenus();
      if (!comment) return;
      if (action === 'edit' && comment.canEdit) openCommentEditor(comment);
      if (action === 'delete' && comment.canEdit) openCommentDeleteDialog(comment);
      if (action === 'hide') {
        const card = section.querySelector(`[data-comment-id="${CSS.escape(comment.id)}"]`);
        hiddenCommentIds.add(comment.id);
        if (card) card.hidden = true;
        setStatus(section.querySelector('[data-comments-status]'), 'Comment hidden from this view.');
      }
      if (action === 'block' && !comment.canEdit) openBlockDialog(comment.author, true);
      if (action === 'report' && !comment.canEdit) openCommentReportDialog(comment.id);
      return;
    }
    const editCancel = event.target.closest('[data-comment-edit-cancel]');
    if (editCancel) {
      cancelCommentEditor(editCancel.dataset.commentEditCancel);
      return;
    }
    const commentLike = event.target.closest('[data-comment-like]');
    if (commentLike) {
      toggleCommentLike(commentLike.dataset.commentLike, commentLike);
      return;
    }
    const replyButton = event.target.closest('[data-reply-toggle]');
    if (replyButton) {
      const comment = commentsById.get(replyButton.dataset.replyToggle);
      if (comment) setReplyMode(comment);
      return;
    }
    const repliesButton = event.target.closest('[data-replies-toggle]');
    if (repliesButton) {
      const commentId = repliesButton.dataset.repliesToggle;
      const repliesContainer = section.querySelector(`[data-replies-for="${CSS.escape(commentId)}"]`);
      repliesContainer.hidden = !repliesContainer.hidden;
      repliesButton.textContent = repliesContainer.hidden
        ? formatReplyCount((commentsById.get(commentId) || {}).replyCount)
        : 'Hide replies';
      if (!repliesContainer.hidden) loadReplies(commentId);
      return;
    }
    const moreReplies = event.target.closest('[data-replies-more]');
    if (moreReplies) loadReplies(moreReplies.dataset.repliesMore);
  });
  commentsList.addEventListener('submit', (event) => {
    if (event.target instanceof HTMLFormElement && event.target.matches('[data-comment-edit-form]')) {
      saveCommentEdit(event);
    }
  });
  commentsList.addEventListener('keydown', (event) => {
    const activeItem = event.target instanceof Element
      ? event.target.closest('[role="menuitem"]')
      : null;
    if (!activeItem || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [...activeItem.closest('[role="menu"]').querySelectorAll('[role="menuitem"]')];
    const index = items.indexOf(activeItem);
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
    event.preventDefault();
    items[nextIndex].focus();
  });
  commentForm.addEventListener('submit', submitComment);
  replyCancel.addEventListener('click', () => clearReplyMode(true));

  document.addEventListener('app:section-change', (event) => {
    if (event.detail.section === 'feed') {
      syncCreateButton();
      loadCurrentMember();
      if (startupTarget.postId && startupTarget.commentId && !startupTargetHandled) {
        startupTargetHandled = true;
        (async () => {
          if (!feedLoaded) await restoreFeed();
          const post = await loadTargetPost(startupTarget.postId);
          openComments(post, startupTarget.commentId, startupTarget.parentCommentId);
        })().catch((error) => {
          setStatus(feedStatus, error.message || 'That comment could not be opened.', true);
        });
      } else if (!feedLoaded) {
        restoreFeed();
      }
    }
  });

  loadCurrentMember();

  document.addEventListener('app:open-notification-target', async (event) => {
    const detail = (event && event.detail) || {};
    if (!detail.postId) return;
    try {
      if (!feedLoaded) await restoreFeed();
      const post = await loadTargetPost(detail.postId);
      const card = postList.querySelector(`[data-post-id="${CSS.escape(String(post.id))}"]`);
      if (card) requestAnimationFrame(() => card.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      if (detail.commentId) {
        openComments(post, detail.commentId, detail.parentCommentId || '');
      }
    } catch (error) {
      setStatus(feedStatus, error.message || 'That comment could not be opened.', true);
    }
  });

  const refreshFeedForProfileUpdate = (() => {
    let profileRefreshTimer = null;
    return (eventOrPayload) => {
      const detail = eventOrPayload && eventOrPayload.detail ? eventOrPayload.detail : eventOrPayload;
      clearTimeout(profileRefreshTimer);
      profileRefreshTimer = setTimeout(() => {
        loadCurrentMember();
        if (feedLoaded) loadFeed({ reset: true });
        if (selectedPost && commentsDialog.open) loadComments({ reset: true });
      }, 250);
    };
  })();

  window.addEventListener('app:profile-updated', refreshFeedForProfileUpdate);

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
    window.AppRealtime.on('profile:updated', refreshFeedForProfileUpdate);
  }
})();
