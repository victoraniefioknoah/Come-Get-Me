// Connects text, protected media, presence, safety controls, and WebRTC calls to each match.
const conversationList = document.querySelector('[data-conversation-list]');
const chatPlaceholder = document.querySelector('[data-chat-placeholder]');
const activeConversation = document.querySelector('[data-active-conversation]');
const chatMessages = document.querySelector('[data-chat-messages]');
const chatForm = document.querySelector('[data-chat-form]');
const chatFeedback = document.querySelector('[data-chat-feedback]');
const isChatInAppShell = Boolean(document.querySelector('[data-chat-section]'));
const chatLayout = document.querySelector('[data-chat-layout]');
const chatEmptyState = document.querySelector('[data-chat-empty]');
const chatTabs = [...document.querySelectorAll('[data-chat-tab]')];
const reportDialog = document.querySelector('[data-report-dialog]');
const reportForm = document.querySelector('[data-report-form]');
const callDialog = document.querySelector('[data-call-dialog]');
const conversationSearch = document.querySelector('[data-conversation-search]');
const conversationSearchHeading = conversationSearch.closest('.conversation-list-heading');
const conversationSearchToggle = document.querySelector('[data-conversation-search-toggle]');
const mobileConversationSearchMedia = window.matchMedia('(max-width: 650px)');
const chatBackButton = document.querySelector('[data-chat-back]');
const chatMoreToggle = document.querySelector('[data-chat-more-toggle]');
const chatMoreMenu = document.querySelector('[data-chat-more-menu]');

function setChatConversationOpen(open) {
  chatLayout.classList.toggle('mobile-chat-open', open);
  if (isChatInAppShell) document.body.classList.toggle('chat-conversation-open', open);
}

const messageCache = new Map();
let activeMessageMenu = null;
let selectedReplyMessage = null;
let messagePointer = null;
let suppressNextMessageClick = false;
const messageContextMenu = document.createElement('div');
messageContextMenu.className = 'message-context-menu';
messageContextMenu.setAttribute('role', 'menu');
messageContextMenu.setAttribute('aria-label', 'Message actions');
messageContextMenu.hidden = true;
document.body.append(messageContextMenu);
const messageInfoDialog = document.createElement('dialog');
messageInfoDialog.className = 'message-info-dialog';
messageInfoDialog.setAttribute('aria-labelledby', 'message-info-title');
document.body.append(messageInfoDialog);
let matches = [];
let currentMatchId = new URLSearchParams(window.location.search).get('match');
let currentUserId = '';
let canViewReadReceipts = false;
let activeChatTab = 'conversations';
let conversationsLoaded = false;
let socket;
let reportTarget = null;
let typingTimer;
let presenceTimer;
let recorder;
let recordingStream;
let recordingChunks = [];
let pendingMediaFiles = [];
let imagePreviewUrls = [];
let recordingStartedAt = 0;
let recordingMatchId = '';
let discardRecording = false;
let recordingLimitTimer;
let recordingPausedAt = 0;
let recordingPausedDuration = 0;
let callId = '';
let callMatchId = '';
let callType = '';
let callRole = '';
let callSetupPending = false;
let callSetupCancelled = false;
let callPeer;

function setConversationSearchExpanded(expanded) {
  const isExpanded = expanded && mobileConversationSearchMedia.matches;
  conversationSearchHeading.classList.toggle('is-search-expanded', isExpanded);
  conversationSearchToggle.setAttribute('aria-expanded', String(isExpanded));
  conversationSearchToggle.setAttribute('aria-label', isExpanded ? 'Close conversation search' : 'Search conversations');
  if (isExpanded) conversationSearch.focus();
}

function syncConversationSearchMode() {
  const isMobile = mobileConversationSearchMedia.matches;
  conversationSearchToggle.hidden = !isMobile;
  if (!isMobile) setConversationSearchExpanded(false);
}

function closeConversationSearch() {
  if (conversationSearch.value) {
    conversationSearch.value = '';
    conversationSearch.dispatchEvent(new Event('input', { bubbles: true }));
  }
  setConversationSearchExpanded(false);
  conversationSearchToggle.focus();
}

syncConversationSearchMode();
mobileConversationSearchMedia.addEventListener('change', syncConversationSearchMode);
let localCallStream;
let pendingIceCandidates = [];
let selectedVideoDeviceId = '';
let lastRenderedMessageDay = '';
const pendingDeliveryUpdates = new Map();
const readReceiptsByMatch = new Map();

const messageInput = chatForm.elements.namedItem('body');
const sendMessageButton = chatForm.querySelector('.chat-send-button');
let composerSubmissionPending = false;
const replyPreview = document.createElement('section');
replyPreview.className = 'chat-reply-preview';
replyPreview.setAttribute('aria-label', 'Replying to message');
replyPreview.hidden = true;
chatForm.before(replyPreview);
const uploadProgress = document.querySelector('[data-upload-progress]');
const attachmentStatus = document.querySelector('[data-attachment-status]');
const mediaInput = document.querySelector('[data-chat-media-input]');
const imagePreview = document.querySelector('[data-image-preview]');
const imagePreviewGallery = document.querySelector('[data-image-preview-gallery]');
const imagePreviewVideo = document.querySelector('[data-image-preview-video]');
const imagePreviewStatus = document.querySelector('[data-image-preview-status]');
const sendImageButton = document.querySelector('[data-send-image]');
const cancelImageButton = document.querySelector('[data-cancel-image]');
const pickImageButton = document.querySelector('[data-pick-image]');
const recordButton = document.querySelector('[data-record-voice]');
const voiceRecordingBar = document.querySelector('[data-voice-recording]');
const recordingTimer = document.querySelector('[data-record-timer]');
const recordingWaveform = document.querySelector('[data-recording-waveform]');
const recordingPauseButton = document.querySelector('[data-record-pause]');
const recordingCancelButton = document.querySelector('[data-record-cancel]');
const recordingSendButton = document.querySelector('[data-record-send]');
const callStatus = document.querySelector('[data-call-status]');
const callLocalVideo = document.querySelector('[data-local-video]');
const callRemoteVideo = document.querySelector('[data-remote-video]');
const callRemoteAudio = document.querySelector('[data-remote-audio]');
const callAcceptButton = document.querySelector('[data-call-accept]');
const callDeclineButton = document.querySelector('[data-call-decline]');
const callEndButton = document.querySelector('[data-call-end]');
const callMuteButton = document.querySelector('[data-call-mute]');
const callCameraButton = document.querySelector('[data-call-camera]');
const callSwitchCameraButton = document.querySelector('[data-call-switch-camera]');

function syncComposerControls() {
  const hasContent = Boolean(messageInput.value.trim() || pendingMediaFiles.length);
  sendMessageButton.hidden = !hasContent;
  recordButton.hidden = hasContent;
  sendMessageButton.disabled = composerSubmissionPending;
}

syncComposerControls();

function currentMatch() {
  return matches.find((match) => match.id === currentMatchId);
}

function closeChatMoreMenu() {
  chatMoreMenu.hidden = true;
  chatMoreToggle.setAttribute('aria-expanded', 'false');
}

callDialog.addEventListener('cancel', (event) => {
  if (callSetupPending) {
    event.preventDefault();
    callSetupCancelled = true;
    setCallStatus('Cancelling call setup…');
  }
});

function findMessageBubble(messageId) {
  return [...chatMessages.querySelectorAll('[data-message-id]')]
    .find((element) => element.dataset.messageId === messageId);
}

function messageSummary(message) {
  if (message.kind === 'image') return message.body ? `Photo: ${message.body}` : 'Photo';
  if (message.kind === 'video') return message.body ? `Video: ${message.body}` : 'Video';
  if (message.kind === 'audio') return message.body ? `Voice note: ${message.body}` : 'Voice note';
  if (message.kind === 'call') return message.body || 'Call';
  if (message.kind === 'deleted') return 'Original message removed';
  return message.body || 'Message';
}

function renderReplyPreview(message) {
  selectedReplyMessage = message || null;
  replyPreview.replaceChildren();
  replyPreview.hidden = !message;
  if (!message) return;

  const copy = document.createElement('div');
  copy.className = 'chat-reply-preview-copy';
  appendText(copy, 'strong', '', `Replying to ${message.senderId === currentUserId ? 'yourself' : currentMatch()?.person.name || 'your match'}`);
  const original = document.createElement('button');
  original.type = 'button';
  original.className = 'chat-reply-preview-original';
  original.textContent = messageSummary(message);
  original.addEventListener('click', () => locateMessage(message.matchId, message.id));
  copy.append(original);

  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'chat-reply-preview-cancel';
  cancel.setAttribute('aria-label', 'Cancel reply');
  cancel.title = 'Cancel reply';
  cancel.textContent = '×';
  cancel.addEventListener('click', () => renderReplyPreview(null));
  replyPreview.append(copy, cancel);
}

function openMessageInfo(message) {
  messageInfoDialog.replaceChildren();
  const heading = appendText(messageInfoDialog, 'h2', '', 'Message info');
  heading.id = 'message-info-title';
  const details = document.createElement('dl');
  const addDetail = (label, value) => {
    if (!value) return;
    appendText(details, 'dt', '', label);
    const date = new Date(value);
    appendText(details, 'dd', '', Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString());
  };
  const addDetailText = (label, value) => {
    appendText(details, 'dt', '', label);
    appendText(details, 'dd', '', value);
  };
  addDetail('Sent', message.createdAt);
  addDetail('Delivered', message.deliveredAt);
  if (canViewReadReceipts) addDetail('Read', message.readAt);
  else addDetailText('Read receipts', 'Premium feature');
  messageInfoDialog.append(details);
  const close = appendText(messageInfoDialog, 'button', 'message-info-close', 'Close');
  close.type = 'button';
  close.addEventListener('click', () => messageInfoDialog.close());
  messageInfoDialog.showModal();
}

function closeMessageMenu({ restoreFocus = false } = {}) {
  if (messageContextMenu.hidden) return;
  messageContextMenu.hidden = true;
  const previous = activeMessageMenu;
  activeMessageMenu = null;
  if (restoreFocus && previous) previous.focus();
}

function menuAction(label, action, iconPath, { disabled = false } = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'message-context-action';
  button.dataset.messageAction = action;
  button.setAttribute('role', 'menuitem');
  button.disabled = disabled;
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = iconPath;
  const copy = document.createElement('span');
  copy.className = 'message-context-action-copy';
  appendText(copy, 'span', 'message-context-action-label', label);
  button.append(icon, copy);
  return button;
}

function openMessageMenu(message, bubble, x, y) {
  if (!message || message.kind === 'deleted') return;
  closeMessageMenu();
  activeMessageMenu = bubble;
  messageContextMenu.replaceChildren(
    menuAction('Reply', 'reply', '<path d="M9 10 4 14l5 4v-3c5 0 8 1 11 4-1-5-4-9-11-9v-2Z"></path>'),
    menuAction(message.pinnedAt ? 'Unpin' : 'Pin', 'pin', '<path d="m8 4 8 0 1 5 3 3v2H4v-2l3-3 1-5Z"></path><path d="M12 14v7"></path>'),
    menuAction('Info', 'info', '<circle cx="12" cy="12" r="9"></circle><path d="M12 11v5m0-8h.01"></path>'),
    menuAction('Delete for me', 'delete-me', '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7Z"></path>'),
  );
  if (message.senderId === currentUserId) {
    const canDeleteForEveryone = Date.now() - new Date(message.createdAt).getTime() <= 15 * 60 * 1000;
    messageContextMenu.append(menuAction(
      'Delete for everyone',
      'delete-everyone',
      '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7Z"></path><path d="m10 11 4 5m0-5-4 5"></path>',
      { disabled: !canDeleteForEveryone },
    ));
  }
  if (message.senderId !== currentUserId) {
    messageContextMenu.append(menuAction(
      'Report',
      'report',
      '<path d="M12 3 22 21H2L12 3Z"></path><path d="M12 9v5m0 3h.01"></path>',
    ));
  }
  messageContextMenu.hidden = false;
  const menuRect = messageContextMenu.getBoundingClientRect();
  messageContextMenu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - menuRect.width - 8))}px`;
  messageContextMenu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - menuRect.height - 8))}px`;
  messageContextMenu.querySelector('[role="menuitem"]').focus();
}

async function locateMessage(matchId, messageId) {
  closeMessageMenu();
  let bubble = findMessageBubble(messageId);
  if (!bubble) {
    try {
      const response = await fetch(
        `/api/messages/${encodeURIComponent(matchId)}/${encodeURIComponent(messageId)}`,
        { credentials: 'same-origin', cache: 'no-store' },
      );
      const result = await response.json();
      if (!response.ok || !result.message) throw new Error(result.error || 'That message is no longer available.');
      appendMessage(result.message);
      bubble = findMessageBubble(messageId);
    } catch (error) {
      chatFeedback.textContent = error.message || 'That message is no longer available.';
      return;
    }
  }
  if (!bubble) return;
  bubble.scrollIntoView({ behavior: 'smooth', block: 'center' });
  bubble.classList.add('is-message-highlighted');
  window.setTimeout(() => bubble.classList.remove('is-message-highlighted'), 1500);
}

function activateReply(message) {
  closeMessageMenu();
  renderReplyPreview(message);
  messageInput.focus();
}

async function setMessagePinned(message, pinned) {
  try {
    const response = await fetch(
      `/api/messages/${encodeURIComponent(message.matchId)}/${encodeURIComponent(message.id)}/pin`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ pinned }),
      },
    );
    const result = await response.json();
    if (!response.ok || !result.message) throw new Error(result.error || 'The message could not be updated.');
    applyPinnedMessage(result.message);
  } catch (error) {
    chatFeedback.textContent = error.message || 'The message could not be updated.';
  }
}

function applyPinnedMessage(message) {
  messageCache.set(message.id, message);
  const bubble = findMessageBubble(message.id);
  if (!bubble) return;
  bubble.classList.toggle('is-pinned', Boolean(message.pinnedAt));
  const currentBadge = bubble.querySelector('[data-pinned-badge]');
  if (message.pinnedAt && !currentBadge) {
    const badge = appendText(bubble, 'span', 'chat-pinned-badge', 'Pinned');
    badge.dataset.pinnedBadge = '';
  } else if (!message.pinnedAt && currentBadge) {
    currentBadge.remove();
  }
}

function handleMessageMenuAction(action) {
  const message = activeMessageMenu && messageCache.get(activeMessageMenu.dataset.messageId);
  if (!message) return closeMessageMenu();
  if (action === 'reply') activateReply(message);
  else if (action === 'pin') {
    closeMessageMenu();
    setMessagePinned(message, !message.pinnedAt);
  } else if (action === 'info') {
    closeMessageMenu();
    openMessageInfo(message);
  } else if (action === 'delete-me') {
    closeMessageMenu();
    deleteMessage(message, 'me');
  } else if (action === 'delete-everyone') {
    closeMessageMenu();
    deleteMessage(message, 'everyone');
  } else if (action === 'report') {
    closeMessageMenu();
    openReportDialog({ type: 'message', messageId: message.id });
  }
}

messageContextMenu.addEventListener('click', (event) => {
  const button = event.target.closest('[data-message-action]');
  if (button) handleMessageMenuAction(button.dataset.messageAction);
});
messageContextMenu.addEventListener('keydown', (event) => {
  const items = [...messageContextMenu.querySelectorAll('[role="menuitem"]')];
  const index = items.indexOf(document.activeElement);
  if (event.key === 'Escape') {
    event.preventDefault();
    closeMessageMenu({ restoreFocus: true });
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    items[(index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
  }
});
document.addEventListener('pointerdown', (event) => {
  if (!messageContextMenu.hidden && !messageContextMenu.contains(event.target)) closeMessageMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeMessageMenu({ restoreFocus: true });
});

chatMessages.addEventListener('pointerdown', (event) => {
  if (!(event.target instanceof Element)) return;
  const bubble = event.target.closest('[data-message-id]');
  if (!bubble || event.button !== 0 || !bubble.isConnected) return;
  messagePointer = {
    id: bubble.dataset.messageId,
    bubble,
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    startX: event.clientX,
    startY: event.clientY,
    deltaX: 0,
    longPressed: false,
    timer: null,
  };
  if (event.pointerType === 'touch' || event.pointerType === 'pen') {
    messagePointer.timer = window.setTimeout(() => {
      if (!messagePointer || messagePointer.id !== bubble.dataset.messageId) return;
      messagePointer.longPressed = true;
      openMessageMenu(messageCache.get(messagePointer.id), bubble, event.clientX, event.clientY);
    }, 500);
  }
});
document.addEventListener('pointermove', (event) => {
  if (!messagePointer || event.pointerId !== messagePointer.pointerId) return;
  const deltaX = event.clientX - messagePointer.startX;
  const deltaY = event.clientY - messagePointer.startY;
  if (Math.abs(deltaY) > 10 && Math.abs(deltaY) >= Math.abs(deltaX)) {
    window.clearTimeout(messagePointer.timer);
    messagePointer.bubble.classList.remove('is-swiping-to-reply');
    messagePointer.bubble.style.removeProperty('--reply-swipe-offset');
    messagePointer = null;
    return;
  }
  if ((messagePointer.pointerType === 'touch' || messagePointer.pointerType === 'pen')
    && Math.abs(deltaX) > 10 && Math.abs(deltaX) > Math.abs(deltaY)) {
    window.clearTimeout(messagePointer.timer);
    if (deltaX < -12) {
      messagePointer.deltaX = deltaX;
      messagePointer.bubble.classList.add('is-swiping-to-reply');
      messagePointer.bubble.style.setProperty('--reply-swipe-offset', `${Math.max(deltaX, -64)}px`);
    } else {
      messagePointer.deltaX = 0;
      messagePointer.bubble.classList.remove('is-swiping-to-reply');
      messagePointer.bubble.style.removeProperty('--reply-swipe-offset');
    }
  }
});
document.addEventListener('pointerup', (event) => {
  if (!messagePointer || event.pointerId !== messagePointer.pointerId) return;
  const gesture = messagePointer;
  window.clearTimeout(gesture.timer);
  gesture.bubble.classList.remove('is-swiping-to-reply');
  gesture.bubble.style.removeProperty('--reply-swipe-offset');
  if (gesture.deltaX <= -72 && !gesture.longPressed) {
    const message = messageCache.get(gesture.id);
    if (message) activateReply(message);
  }
  if (gesture.longPressed) {
    suppressNextMessageClick = true;
    window.setTimeout(() => { suppressNextMessageClick = false; }, 800);
  }
  messagePointer = null;
});
document.addEventListener('pointercancel', () => {
  if (!messagePointer) return;
  window.clearTimeout(messagePointer.timer);
  messagePointer.bubble.classList.remove('is-swiping-to-reply');
  messagePointer.bubble.style.removeProperty('--reply-swipe-offset');
  messagePointer = null;
});
chatMessages.addEventListener('contextmenu', (event) => {
  if (!(event.target instanceof Element)) return;
  const bubble = event.target.closest('[data-message-id]');
  if (!bubble) return;
  event.preventDefault();
  openMessageMenu(messageCache.get(bubble.dataset.messageId), bubble, event.clientX, event.clientY);
});
chatMessages.addEventListener('click', (event) => {
  if (!suppressNextMessageClick || !(event.target instanceof Element)) return;
  if (!event.target.closest('[data-message-id]')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  suppressNextMessageClick = false;
}, true);
chatMessages.addEventListener('keydown', (event) => {
  if (!(event.target instanceof Element) || !(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) return;
  const bubble = event.target.closest('[data-message-id]');
  if (!bubble) return;
  event.preventDefault();
  const bounds = bubble.getBoundingClientRect();
  openMessageMenu(
    messageCache.get(bubble.dataset.messageId),
    bubble,
    bounds.left + Math.min(bounds.width / 2, 100),
    bounds.bottom,
  );
});

function formatVoiceTime(seconds) {
  const totalSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

function createVoiceWaveform(container, count = 38) {
  container.replaceChildren(...Array.from({ length: count }, (_, index) => {
    const bar = document.createElement('span');
    const firstWave = Math.abs(Math.sin((index + 1) * 2.17));
    const secondWave = Math.abs(Math.sin((index + 2) * 0.61));
    bar.style.height = `${5 + Math.round((firstWave * 0.72 + secondWave * 0.28) * 17)}px`;
    bar.style.animationDelay = `${-(index % 8) * 70}ms`;
    return bar;
  }));
}

function updateVoiceWaveform(container, progress) {
  const bars = [...container.children];
  const playedBars = Math.round(Math.max(0, Math.min(1, progress)) * bars.length);
  bars.forEach((bar, index) => bar.classList.toggle('is-played', index < playedBars));
}

createVoiceWaveform(recordingWaveform, 42);

function createVoicePlayer(message) {
  const player = document.createElement('div');
  player.className = 'chat-voice-player';
  const audio = document.createElement('audio');
  audio.className = 'chat-voice-audio';
  audio.src = message.media.url;
  audio.preload = 'metadata';
  audio.setAttribute('aria-hidden', 'true');
  audio.tabIndex = -1;

  const playButton = document.createElement('button');
  playButton.className = 'chat-voice-play';
  playButton.type = 'button';
  playButton.setAttribute('aria-label', 'Play voice note');
  playButton.title = 'Play voice note';
  playButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7z"></path></svg>';

  const content = document.createElement('div');
  content.className = 'chat-voice-content';
  const waveform = document.createElement('div');
  waveform.className = 'chat-voice-waveform';
  waveform.setAttribute('aria-hidden', 'true');
  createVoiceWaveform(waveform);
  const times = document.createElement('div');
  times.className = 'chat-voice-times';
  const currentTime = appendText(times, 'span', '', '0:00');
  const durationTime = appendText(times, 'span', '', formatVoiceTime(message.media.durationSeconds));
  content.append(waveform, times);
  player.append(playButton, content, audio);

  const updateDuration = () => {
    const duration = Number.isFinite(audio.duration) ? audio.duration : message.media.durationSeconds;
    durationTime.textContent = formatVoiceTime(duration);
  };
  const setPlayState = (isPlaying) => {
    playButton.setAttribute('aria-label', isPlaying ? 'Pause voice note' : 'Play voice note');
    playButton.title = isPlaying ? 'Pause voice note' : 'Play voice note';
    playButton.innerHTML = isPlaying
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM14 5h4v14h-4z"></path></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7z"></path></svg>';
  };
  playButton.addEventListener('click', () => {
    if (audio.paused) {
      audio.play().catch(() => {
        chatFeedback.textContent = 'This voice note could not be played.';
      });
    } else {
      audio.pause();
    }
  });
  audio.addEventListener('loadedmetadata', updateDuration);
  audio.addEventListener('timeupdate', () => {
    currentTime.textContent = formatVoiceTime(audio.currentTime);
    updateDuration();
    updateVoiceWaveform(waveform, audio.currentTime / (audio.duration || 1));
  });
  audio.addEventListener('play', () => setPlayState(true));
  audio.addEventListener('pause', () => setPlayState(false));
  audio.addEventListener('ended', () => {
    setPlayState(false);
    currentTime.textContent = formatVoiceTime(audio.duration);
  });
  audio.addEventListener('error', () => {
    chatFeedback.textContent = 'This voice note could not be played.';
  });
  return player;
}

function isChatSectionVisible() {
  const chatSection = document.querySelector('[data-chat-section]');
  return !chatSection || !chatSection.hidden;
}

function isMobileChatLayout() {
  return window.matchMedia('(max-width: 650px)').matches;
}

function isConversationVisible() {
  return !chatLayout.hidden
    && !activeConversation.hidden
    && document.visibilityState === 'visible'
    && isChatSectionVisible();
}

function selectedVisibleMatch(visibleMatches) {
  return visibleMatches.find((match) => match.id === currentMatchId) || visibleMatches[0];
}

function messagePreview(message) {
  if (!message) return 'Start a conversation';
  if (message.kind === 'image') return 'Photo';
  if (message.kind === 'audio') return 'Voice note';
  if (message.kind === 'call') return message.body || 'Call';
  if (message.kind === 'deleted') return 'Message removed';
  return message.body || 'Message';
}

function selectMatch(match) {
  if (!match) return;
  if (currentMatchId !== match.id) {
    if (pendingMediaFiles.length) clearImagePreview();
    closeMessageMenu();
    renderReplyPreview(null);
    messageCache.clear();
  }
  currentMatchId = match.id;
  setChatConversationOpen(true);
  const url = new URL(window.location.href);
  if (isChatInAppShell) {
    url.searchParams.set('match', match.id);
  } else {
    url.pathname = '/pages/messages.html';
    url.search = `?match=${encodeURIComponent(match.id)}`;
  }
  window.history.replaceState({}, '', url);
  chatPlaceholder.hidden = true;
  activeConversation.hidden = false;
  const chatNameEl = document.querySelector('[data-chat-name]');
  chatNameEl.textContent = match.person.name;
  window.CGMVerifiedBadge?.appendBadge(chatNameEl, match.person.identityVerified);
  const image = document.querySelector('[data-chat-photo]');
  image.src = match.person.photoUrl || '/assets/images/profile_placeholder.svg';
  image.alt = '';
  chatMessages.replaceChildren();
  lastRenderedMessageDay = '';
  chatFeedback.textContent = '';
  document.querySelector('[data-typing-status]').hidden = true;
  for (const link of conversationList.querySelectorAll('[data-match-id]')) {
    link.classList.toggle('selected', link.dataset.matchId === match.id);
  }
  updatePresence(match);
  if (socket && socket.connected) {
    socket.emit('typing', { matchId: match.id, typing: false });
  }
  loadMessages(match.id).catch((error) => {
    chatFeedback.textContent = error.message || 'We could not load this conversation.';
  });
}

async function loadMessages(matchId) {
  const response = await fetch(`/api/messages/${encodeURIComponent(matchId)}`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (response.status === 401) {
    window.location.replace('/pages/login.html');
    return;
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Conversation is not available.');
  if (matchId !== currentMatchId) return;
  result.messages.forEach(appendMessage);
  updateUnreadCount(matchId, 0);
}

function updateUnreadCount(matchId, unreadCount) {
  const match = matches.find((item) => item.id === matchId);
  if (match) match.unreadCount = unreadCount;
  const badge = [...conversationList.querySelectorAll('[data-unread-count]')]
    .find((element) => element.dataset.unreadCount === matchId);
  if (!badge) return;
  badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
  badge.hidden = unreadCount < 1;
}

async function markMessagesRead(matchId) {
  const response = await fetch(`/api/messages/${encodeURIComponent(matchId)}/read`, {
    method: 'PUT',
    credentials: 'same-origin',
  });
  if (response.status === 401) {
    window.location.replace('/pages/login.html');
    return;
  }
  if (!response.ok) {
    const result = await response.json();
    throw new Error(result.error || 'We could not update this conversation.');
  }
  updateUnreadCount(matchId, 0);
}

async function loadConversations() {
  const [matchesResponse, accountResponse] = await Promise.all([
    fetch('/api/matches', { credentials: 'same-origin', cache: 'no-store' }),
    fetch('/api/profiles/me/account', { credentials: 'same-origin', cache: 'no-store' }),
  ]);
  if (matchesResponse.status === 401 || accountResponse.status === 401) {
    window.location.replace('/pages/login.html');
    return;
  }
  const [matchResult, accountResult] = await Promise.all([matchesResponse.json(), accountResponse.json()]);
  if (!matchesResponse.ok) throw new Error(matchResult.error || 'We could not load your matches.');
  if (!accountResponse.ok) throw new Error(accountResult.error || 'We could not load your account.');
  matches = matchResult.matches;
  currentUserId = String(accountResult.user.id || accountResult.user._id || '');
  canViewReadReceipts = accountResult.user.role === 'admin'
    || accountResult.user.membershipPlan === 'premium';
  conversationsLoaded = true;

  if (isChatInAppShell) {
    renderAppConversations();
    return;
  }
  if (!matches.length) {
    conversationList.replaceChildren();
    appendText(conversationList, 'p', 'empty-conversations', 'Mutual likes show up here when they happen.');
    return;
  }
  renderConversationButtons(matches);
  const selected = matches.find((match) => match.id === currentMatchId) || matches[0];
  if (!isMobileChatLayout() || currentMatchId) selectMatch(selected);
}

function renderAppConversations() {
  if (!conversationsLoaded) return;
  const visibleMatches = activeChatTab === 'sent'
    ? matches.filter((match) => match.lastSentMessage)
    : matches;
  if (!visibleMatches.length) {
    setChatConversationOpen(false);
    chatLayout.hidden = true;
    chatEmptyState.hidden = false;
    const sentView = activeChatTab === 'sent';
    document.querySelector('[data-chat-empty-title]').textContent = sentView
      ? 'No sent messages yet'
      : 'No new messages';
    document.querySelector('[data-chat-empty-copy]').textContent = sentView
      ? 'Messages you send will be collected here.'
      : 'Get more mutual matches by meeting people who feel right for you.';
    return;
  }

  chatEmptyState.hidden = true;
  chatLayout.hidden = false;
  renderConversationButtons(visibleMatches);
  if (isChatSectionVisible()) {
    if (!isMobileChatLayout() || currentMatchId) {
      selectMatch(selectedVisibleMatch(visibleMatches));
    } else {
      setChatConversationOpen(false);
    }
  }
}

function renderConversationButtons(visibleMatches) {
  const searchTerm = conversationSearch.value.trim().toLocaleLowerCase();
  const filteredMatches = visibleMatches.filter((match) => {
    const lastMessage = isChatInAppShell && activeChatTab === 'sent'
      ? match.lastSentMessage
      : match.lastMessage;
    const preview = lastMessage
      ? `${lastMessage.senderId === currentUserId ? 'You: ' : ''}${messagePreview(lastMessage)}`
      : 'Start a conversation';
    return `${match.person.name} ${preview}`.toLocaleLowerCase().includes(searchTerm);
  });
  conversationList.replaceChildren(...filteredMatches.map((match) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'conversation-link';
    button.dataset.matchId = match.id;
    if (match.id === currentMatchId) button.classList.add('selected');
    const image = document.createElement('img');
    image.src = match.person.photoUrl || '/assets/images/profile_placeholder.svg';
    image.alt = '';
    const name = document.createElement('span');
    name.textContent = match.person.name;
    window.CGMVerifiedBadge?.appendBadge(name, match.person.identityVerified);
    const lastMessage = isChatInAppShell && activeChatTab === 'sent'
      ? match.lastSentMessage
      : match.lastMessage;
    if (isChatInAppShell) {
      const copy = document.createElement('span');
      copy.className = 'conversation-link-copy';
      const preview = document.createElement('small');
      preview.textContent = lastMessage
        ? `${lastMessage.senderId === currentUserId ? 'You: ' : ''}${messagePreview(lastMessage)}`
        : 'Start a conversation';
      copy.append(name, preview);
      button.append(image, copy);
      if (lastMessage) {
        const time = document.createElement('time');
        time.dateTime = lastMessage.createdAt;
        time.textContent = formatMessageDate(lastMessage.createdAt);
        button.append(time);
      }
    } else {
      button.append(image, name);
    }
    const unreadCount = Number(match.unreadCount) || 0;
    const unreadBadge = document.createElement('span');
    unreadBadge.className = 'conversation-unread-count';
    unreadBadge.dataset.unreadCount = match.id;
    unreadBadge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
    unreadBadge.hidden = unreadCount < 1;
    unreadBadge.setAttribute('aria-label', `${unreadCount} unread messages`);
    button.append(unreadBadge);
    button.addEventListener('click', () => selectMatch(match));
    return button;
  }));
  if (!filteredMatches.length) {
    appendText(
      conversationList,
      'p',
      'empty-conversations',
      searchTerm ? 'No conversations match your search.' : 'Mutual likes show up here when they happen.',
    );
  }
}

function createMessageTimestamp(createdAt) {
  const time = document.createElement('time');
  time.dateTime = createdAt;
  time.textContent = new Date(createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return time;
}

function appendMessage(message) {
  if (message.matchId !== currentMatchId || !message.id) return;
  if (findMessageBubble(message.id)) return;
  messageCache.set(message.id, message);
  const date = new Date(message.createdAt);
  const dayKey = date.toDateString();
  if (dayKey !== lastRenderedMessageDay) {
    const divider = document.createElement('div');
    divider.className = 'chat-day-divider';
    divider.setAttribute('role', 'separator');
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const label = Number.isNaN(date.getTime())
      ? ''
      : dayKey === today.toDateString()
      ? 'Today'
      : dayKey === yesterday.toDateString()
        ? 'Yesterday'
        : new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', year: 'numeric' }).format(date);
    if (label) {
      appendText(divider, 'span', '', label);
      chatMessages.append(divider);
    }
    lastRenderedMessageDay = dayKey;
  }
  const isMine = message.senderId === currentUserId;
  const row = document.createElement('div');
  row.className = `chat-message-row${isMine ? ' mine' : ''}`;
  const content = document.createElement('div');
  content.className = 'chat-message-content';
  const bubble = document.createElement('article');
  bubble.className = `chat-bubble${isMine ? ' mine' : ''}`;
  bubble.dataset.messageId = message.id;
  bubble.dataset.matchId = message.matchId;
  bubble.tabIndex = message.kind === 'deleted' ? -1 : 0;
  bubble.style.touchAction = 'pan-y';

  if (message.replyTo && message.kind !== 'deleted') {
    const originalRemoved = message.replyTo.kind === 'deleted';
    const reply = document.createElement(originalRemoved ? 'div' : 'button');
    if (!originalRemoved) reply.type = 'button';
    reply.className = 'chat-message-reply-reference';
    if (!originalRemoved) reply.setAttribute('aria-label', `View replied-to message: ${messageSummary(message.replyTo)}`);
    appendText(reply, 'strong', '', originalRemoved
      ? 'Original message'
      : message.replyTo.senderId === currentUserId ? 'You' : currentMatch()?.person.name || 'Your match');
    appendText(reply, 'span', '', messageSummary(message.replyTo));
    if (!originalRemoved) reply.addEventListener('click', () => locateMessage(message.matchId, message.replyTo.id));
    bubble.append(reply);
  }

  if (message.kind === 'image' && message.media && message.media.url) {
    const image = document.createElement('img');
    image.className = 'chat-bubble-image';
    image.src = message.media.url;
    image.alt = 'Picture shared in this conversation';
    image.loading = 'lazy';
    bubble.append(image);
  } else if (message.kind === 'video' && message.media && message.media.url) {
    const video = document.createElement('video');
    video.className = 'chat-bubble-video';
    video.src = message.media.url;
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.setAttribute('aria-label', 'Video shared in this conversation');
    bubble.append(video);
  } else if (message.kind === 'audio' && message.media && message.media.url) {
    bubble.append(createVoicePlayer(message));
  } else if (message.kind === 'call') {
    const body = appendText(bubble, 'p', 'chat-call-message', message.body || 'Call');
    body.setAttribute('aria-label', 'Call history');
  } else if (message.kind === 'deleted') {
    appendText(bubble, 'p', 'chat-deleted-message', 'Message removed');
  } else if (message.body) {
    appendText(bubble, 'p', '', message.body);
  }

  if (message.body && (message.kind === 'image' || message.kind === 'video' || message.kind === 'audio')) {
    appendText(bubble, 'p', 'chat-message-caption', message.body);
  }
  if (message.pinnedAt && message.kind !== 'deleted') {
    const badge = appendText(bubble, 'span', 'chat-pinned-badge', 'Pinned');
    badge.dataset.pinnedBadge = '';
    bubble.classList.add('is-pinned');
  }
  bubble.append(createMessageTimestamp(message.createdAt));
  if (message.senderId === currentUserId && message.kind !== 'deleted') {
    const meta = document.createElement('span');
    meta.className = 'chat-message-meta';
    const pending = pendingDeliveryUpdates.get(message.id) || {};
    pendingDeliveryUpdates.delete(message.id);
    const latestReadAt = readReceiptsByMatch.get(message.matchId);
    const readAt = message.readAt || pending.readAt
      || (latestReadAt && new Date(latestReadAt) >= new Date(message.createdAt) ? latestReadAt : null);
    const deliveredAt = message.deliveredAt || pending.deliveredAt;
    const delivery = appendText(
      bubble,
      'small',
      'chat-delivery-status',
      '',
    );
    delivery.dataset.deliveryStatus = '';
    delivery.dataset.messageId = message.id;
    renderDeliveryStatus(delivery, { ...message, readAt, deliveredAt });
    meta.append(delivery);
    content.append(bubble, meta);
  } else {
    content.append(bubble);
  }
  if (!isMine) {
    const avatar = document.createElement('img');
    avatar.className = 'chat-bubble-avatar';
    avatar.src = currentMatch()?.person.photoUrl || '/assets/images/profile_placeholder.svg';
    avatar.alt = '';
    avatar.setAttribute('aria-hidden', 'true');
    row.append(avatar);
  }
  row.append(content);
  chatMessages.append(row);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function deliveryLabel(message) {
  if (message.readAt && canViewReadReceipts) return 'Read';
  if (message.deliveredAt) return 'Delivered';
  return 'Sent';
}

function renderDeliveryStatus(element, message) {
  const label = deliveryLabel(message);
  const state = label.toLowerCase();
  element.textContent = label;
  element.dataset.state = state;
  element.setAttribute('aria-label', label);
  element.title = label;
}

async function deleteMessage(message, scope) {
  const confirmation = scope === 'everyone'
    ? 'Delete this message for everyone? This cannot be undone.'
    : 'Delete this message from your conversation only?';
  if (!window.confirm(confirmation)) return;
  try {
    const response = await fetch(
      `/api/messages/${encodeURIComponent(message.matchId)}/${encodeURIComponent(message.id)}?scope=${scope}`,
      { method: 'DELETE', credentials: 'same-origin' },
    );
    if (!response.ok) {
      const result = await response.json();
      throw new Error(result.error || 'The message could not be deleted.');
    }
    if (scope === 'me') {
      const bubble = findMessageBubble(message.id);
      if (bubble) bubble.closest('.chat-message-row')?.remove();
      messageCache.delete(message.id);
      if (selectedReplyMessage?.id === message.id) renderReplyPreview(null);
      refreshConversationPreview({ ...message, kind: 'deleted', body: 'Message removed' });
    } else {
      const deletedMessage = {
        ...message,
        kind: 'deleted',
        body: '',
        deletedAt: new Date().toISOString(),
        pinnedAt: null,
        pinnedBy: null,
      };
      applyDeletedMessage(deletedMessage);
      applyReplyTargetDeleted(message.id);
    }
  } catch (error) {
    callSetupPending = false;
    callAcceptButton.disabled = false;
    callDeclineButton.disabled = false;
    chatFeedback.textContent = error.message || 'The message could not be deleted.';
  }
}

function updateMessageDelivery(messageId, readAt, deliveredAt) {
  const cachedMessage = messageCache.get(messageId);
  if (cachedMessage) {
    if (readAt) cachedMessage.readAt = readAt;
    if (deliveredAt) cachedMessage.deliveredAt = deliveredAt;
  }
  const bubble = findMessageBubble(messageId);
  const status = bubble && bubble.closest('.chat-message-row')?.querySelector('[data-delivery-status]');
  if (!status) {
    pendingDeliveryUpdates.set(messageId, { readAt, deliveredAt });
    return;
  }
  renderDeliveryStatus(status, {
    ...(cachedMessage || {}),
    readAt: readAt || (cachedMessage && cachedMessage.readAt),
    deliveredAt: deliveredAt || (cachedMessage && cachedMessage.deliveredAt),
  });
}

function applyDeletedMessage(message) {
  const bubble = findMessageBubble(message.id);
  if (bubble) {
    bubble.closest('.chat-message-row')?.querySelector('[data-delivery-status]')?.remove();
    bubble.replaceChildren();
    appendText(bubble, 'p', 'chat-deleted-message', 'Message removed');
    bubble.append(createMessageTimestamp(message.createdAt));
    bubble.classList.remove('is-pinned');
  }
  messageCache.set(message.id, message);
  if (selectedReplyMessage?.id === message.id) renderReplyPreview(null);
  closeMessageMenu();
  refreshConversationPreview(message);
}

function applyReplyTargetDeleted(messageId) {
  for (const message of messageCache.values()) {
    if (!message.replyTo || message.replyTo.id !== messageId) continue;
    message.replyTo.kind = 'deleted';
    message.replyTo.body = '';
    message.replyTo.senderId = '';
    const bubble = findMessageBubble(message.id);
    const reference = bubble && bubble.querySelector('.chat-message-reply-reference');
    if (!reference) continue;
    const replacement = document.createElement('div');
    replacement.className = reference.className;
    appendText(replacement, 'strong', '', 'Original message');
    appendText(replacement, 'span', '', 'Original message removed');
    reference.replaceWith(replacement);
  }
}

async function updatePresence(match) {
  const label = document.querySelector('[data-presence-status]');
  if (!match || !label) return;
  label.textContent = match.person.online
    ? 'Online now'
    : match.person.lastSeenAt
      ? `Last active ${formatMessageDate(match.person.lastSeenAt)}`
      : 'Offline';
  if (!socket || !socket.connected) return;
  socket.emit('get-presence', { matchId: match.id }, (result) => {
    if (match.id !== currentMatchId) return;
    if (!result || result.error) {
      label.textContent = 'Status unavailable';
    } else if (result.online) {
      label.textContent = 'Online now';
    } else if (result.lastSeenAt) {
      label.textContent = `Last active ${formatMessageDate(result.lastSeenAt)}`;
    } else {
      label.textContent = 'Offline';
    }
  });
}

function formatMessageDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

async function uploadMedia(file, durationSeconds = null, targetMatchId = currentMatchId, callbacks = {}) {
  if (!targetMatchId || !file) return;
  const caption = callbacks.caption === undefined ? messageInput.value.trim() : callbacks.caption;
  const defaultReplyToId = selectedReplyMessage && selectedReplyMessage.matchId === targetMatchId
    ? selectedReplyMessage.id
    : '';
  const replyToId = callbacks.replyToId === undefined ? defaultReplyToId : callbacks.replyToId;
  if (file.size > 12 * 1024 * 1024) {
    attachmentStatus.textContent = 'Attachments must be 12 MB or smaller.';
    if (callbacks.onFailure) callbacks.onFailure();
    return;
  }
  const data = new FormData();
  data.append('media', file, file.name || 'voice-note');
  if (durationSeconds !== null) data.append('durationSeconds', String(durationSeconds));
  if (caption) data.append('caption', caption);
  if (replyToId) data.append('replyToId', replyToId);
  const xhr = new XMLHttpRequest();
  xhr.open('POST', `/api/messages/${encodeURIComponent(targetMatchId)}/media`);
  xhr.withCredentials = true;
  xhr.timeout = 120_000;
  uploadProgress.hidden = false;
  uploadProgress.value = 0;
  attachmentStatus.textContent = 'Uploading attachment…';
  xhr.upload.addEventListener('progress', (event) => {
    if (event.lengthComputable) uploadProgress.value = Math.round((event.loaded / event.total) * 100);
  });
  xhr.addEventListener('load', () => {
    let result = {};
    try {
      result = JSON.parse(xhr.responseText);
    } catch {
      result = {};
    }
    uploadProgress.hidden = true;
    if (xhr.status < 200 || xhr.status >= 300) {
      attachmentStatus.textContent = result.error || 'The attachment could not be uploaded.';
      if (callbacks.onFailure) callbacks.onFailure();
      return;
    }
    if (currentMatchId === targetMatchId && messageInput.value.trim() === caption) {
      messageInput.value = '';
      syncComposerControls();
    }
    attachmentStatus.textContent = currentMatchId === targetMatchId
      ? 'Attachment sent.'
      : 'Attachment sent to the selected conversation.';
    appendMessage(result.message);
    refreshConversationPreview(result.message);
    if (selectedReplyMessage?.id === replyToId) renderReplyPreview(null);
    if (callbacks.onSuccess) callbacks.onSuccess();
  });
  xhr.addEventListener('error', () => {
    uploadProgress.hidden = true;
    attachmentStatus.textContent = 'We could not send this attachment. Please try again.';
    if (callbacks.onFailure) callbacks.onFailure();
  });
  xhr.addEventListener('abort', () => {
    uploadProgress.hidden = true;
    attachmentStatus.textContent = 'Upload cancelled.';
    if (callbacks.onFailure) callbacks.onFailure();
  });
  xhr.addEventListener('timeout', () => {
    uploadProgress.hidden = true;
    attachmentStatus.textContent = 'Sending took too long. Please try again.';
    if (callbacks.onFailure) callbacks.onFailure();
  });
  xhr.send(data);
}

function setMediaInputFiles(files) {
  const transfer = new DataTransfer();
  files.forEach((file) => transfer.items.add(file));
  mediaInput.files = transfer.files;
}

function syncPreviewSendLabel() {
  if (pendingMediaFiles.length > 1) {
    sendImageButton.textContent = `Send ${pendingMediaFiles.length} photos`;
  } else if (pendingMediaFiles.length === 1) {
    sendImageButton.textContent = ['video/mp4', 'video/webm'].includes(pendingMediaFiles[0].type.toLowerCase())
      ? 'Send video'
      : 'Send photo';
  } else {
    sendImageButton.textContent = 'Send photo';
  }
}

function setPreviewControlsDisabled(disabled) {
  sendImageButton.disabled = disabled;
  cancelImageButton.disabled = disabled;
  pickImageButton.disabled = disabled;
  imagePreviewGallery.querySelectorAll('[data-remove-pending-image]').forEach((button) => {
    button.disabled = disabled;
  });
}

function renderImagePreviewGallery() {
  imagePreviewGallery.replaceChildren();
  pendingMediaFiles.forEach((file, index) => {
    const item = document.createElement('div');
    item.className = 'chat-image-preview-item';
    const image = document.createElement('img');
    image.src = imagePreviewUrls[index];
    image.alt = `Photo ${index + 1} of ${pendingMediaFiles.length}`;
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'chat-image-preview-remove';
    removeButton.dataset.removePendingImage = String(index);
    removeButton.setAttribute('aria-label', `Remove photo ${index + 1}`);
    removeButton.textContent = '×';
    removeButton.disabled = composerSubmissionPending;
    item.append(image, removeButton);
    imagePreviewGallery.append(item);
  });
  imagePreviewGallery.hidden = pendingMediaFiles.length === 0;
}

function clearImagePreview() {
  pendingMediaFiles = [];
  imagePreviewUrls.forEach((url) => URL.revokeObjectURL(url));
  imagePreviewUrls = [];
  imagePreviewGallery.replaceChildren();
  imagePreviewGallery.hidden = true;
  imagePreviewVideo.pause();
  imagePreviewVideo.removeAttribute('src');
  imagePreviewVideo.load();
  imagePreviewVideo.hidden = true;
  imagePreview.hidden = true;
  imagePreviewStatus.textContent = '';
  syncPreviewSendLabel();
  setPreviewControlsDisabled(composerSubmissionPending);
  mediaInput.value = '';
  syncComposerControls();
}

function removePendingImage(index, allowDuringSend = false) {
  if (composerSubmissionPending && !allowDuringSend) return;
  if (!Number.isInteger(index) || index < 0 || index >= pendingMediaFiles.length) return;
  const [url] = imagePreviewUrls.splice(index, 1);
  if (url) URL.revokeObjectURL(url);
  pendingMediaFiles.splice(index, 1);
  setMediaInputFiles(pendingMediaFiles);
  if (!pendingMediaFiles.length) {
    clearImagePreview();
    return;
  }
  renderImagePreviewGallery();
  syncPreviewSendLabel();
  imagePreviewStatus.textContent = `${pendingMediaFiles.length} ${pendingMediaFiles.length === 1 ? 'photo' : 'photos'} selected. Each will be sent as a separate message.`;
  syncComposerControls();
  const nextIndex = Math.min(index, pendingMediaFiles.length - 1);
  imagePreviewGallery.querySelector(`[data-remove-pending-image="${nextIndex}"]`)?.focus();
}

function previewAttachments(files) {
  clearImagePreview();
  if (!files.length) return;
  if (!currentMatchId) {
    attachmentStatus.textContent = 'Choose a conversation before selecting a photo.';
    return;
  }
  if (files.length > 5) {
    attachmentStatus.textContent = 'Choose up to five photos at a time.';
    return;
  }
  if (files.some((file) => file.size > 12 * 1024 * 1024)) {
    attachmentStatus.textContent = 'Attachments must be 12 MB or smaller.';
    return;
  }
  const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
  const videoTypes = ['video/mp4', 'video/webm'];
  const hasVideo = files.some((file) => videoTypes.includes(file.type.toLowerCase()));
  const isSingleVideo = files.length === 1 && hasVideo;
  if ((hasVideo && files.length > 1)
    || files.some((file) => !imageTypes.includes(file.type.toLowerCase()) && !videoTypes.includes(file.type.toLowerCase()))) {
    attachmentStatus.textContent = 'Select up to five photos, or one video at a time.';
    return;
  }
  pendingMediaFiles = files;
  imagePreviewUrls = files.map((file) => URL.createObjectURL(file));
  if (isSingleVideo) {
    imagePreviewVideo.src = imagePreviewUrls[0];
    imagePreviewVideo.hidden = false;
    sendImageButton.textContent = 'Send video';
  } else {
    renderImagePreviewGallery();
    syncPreviewSendLabel();
  }
  imagePreview.hidden = false;
  imagePreviewStatus.textContent = files.length > 1
    ? `${files.length} photos selected. Each will be sent as a separate message.`
    : `Preview your ${isSingleVideo ? 'video' : 'photo'}. It will only be sent when you choose Send ${isSingleVideo ? 'video' : 'photo'}.`;
  attachmentStatus.textContent = '';
  syncComposerControls();
}

function sendPreviewedImage() {
  if (!pendingMediaFiles.length || !currentMatchId || composerSubmissionPending) return;
  const files = [...pendingMediaFiles];
  const matchId = currentMatchId;
  const caption = messageInput.value.trim();
  const replyToId = selectedReplyMessage && selectedReplyMessage.matchId === matchId
    ? selectedReplyMessage.id
    : '';
  composerSubmissionPending = true;
  syncComposerControls();
  setPreviewControlsDisabled(true);

  if (files.length === 1) {
    const file = files[0];
    imagePreviewStatus.textContent = 'Sending your attachment…';
    uploadMedia(file, null, matchId, {
      caption,
      replyToId,
      onSuccess: () => {
        composerSubmissionPending = false;
        if (pendingMediaFiles[0] === file) clearImagePreview();
        setPreviewControlsDisabled(false);
        syncComposerControls();
      },
      onFailure: () => {
        composerSubmissionPending = false;
        setPreviewControlsDisabled(false);
        syncComposerControls();
      },
    });
    return;
  }

  let index = 0;
  const uploadNextPhoto = () => {
    if (index >= files.length) {
      composerSubmissionPending = false;
      if (pendingMediaFiles.length) clearImagePreview();
      setPreviewControlsDisabled(false);
      syncComposerControls();
      attachmentStatus.textContent = `${files.length} photos sent as separate messages.`;
      return;
    }
    const file = files[index];
    imagePreviewStatus.textContent = `Sending photo ${index + 1} of ${files.length}…`;
    sendImageButton.textContent = `Sending ${index + 1} of ${files.length}`;
    uploadMedia(file, null, matchId, {
      caption: index === 0 ? caption : '',
      replyToId,
      onSuccess: () => {
        if (pendingMediaFiles[0] === file) removePendingImage(0, true);
        index += 1;
        uploadNextPhoto();
      },
      onFailure: () => {
        composerSubmissionPending = false;
        imagePreviewStatus.textContent = 'Some photos were not sent. Retry to send the remaining photos.';
        syncPreviewSendLabel();
        setPreviewControlsDisabled(false);
        syncComposerControls();
      },
    });
  };
  uploadNextPhoto();
}

imagePreviewGallery.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('[data-remove-pending-image]');
  if (button) removePendingImage(Number(button.dataset.removePendingImage));
});

function refreshConversationPreview(message) {
  const match = matches.find((item) => item.id === message.matchId);
  if (!match) return;
  match.lastMessage = message;
  if (message.senderId === currentUserId) match.lastSentMessage = message;
  if (isChatInAppShell) {
    const visibleMatches = activeChatTab === 'sent'
      ? matches.filter((item) => item.lastSentMessage)
      : matches;
    renderConversationButtons(visibleMatches);
    for (const link of conversationList.querySelectorAll('[data-match-id]')) {
      link.classList.toggle('selected', link.dataset.matchId === currentMatchId);
    }
  }
}

function openReportDialog(target) {
  reportTarget = target;
  const context = document.querySelector('[data-report-context]');
  context.textContent = target.type === 'message'
    ? 'The message and conversation linked to your report are available to the safety team for review. Your report is kept confidential.'
    : `Report ${currentMatch() ? currentMatch().person.name : 'this member'} to the safety team. Your report is kept confidential.`;
  reportForm.reset();
  document.querySelector('[data-report-status]').textContent = '';
  reportDialog.showModal();
}

async function submitReport(event) {
  event.preventDefault();
  if (!reportTarget || !currentMatchId) return;
  const formData = new FormData(reportForm);
  const endpoint = reportTarget.type === 'message'
    ? `/api/messages/${encodeURIComponent(currentMatchId)}/${encodeURIComponent(reportTarget.messageId)}/report`
    : `/api/profiles/${encodeURIComponent(currentMatch().person.id)}/report`;
  const submitButton = reportForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        reason: formData.get('reason'),
        details: formData.get('details'),
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The report could not be sent.');
    document.querySelector('[data-report-status]').textContent = 'Thank you. Your report was sent to the safety team.';
    window.setTimeout(() => reportDialog.close(), 900);
  } catch (error) {
    document.querySelector('[data-report-status]').textContent = error.message || 'The report could not be sent.';
  } finally {
    submitButton.disabled = false;
  }
}

async function blockCurrentMember() {
  const match = currentMatch();
  if (!match) return;
  if (!window.confirm(`Block ${match.person.name}? They will no longer be able to message or call you.`)) return;
  const button = document.querySelector('[data-block-user]');
  button.disabled = true;
  try {
    const response = await fetch(`/api/profiles/${encodeURIComponent(match.person.id)}/block`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) throw new Error(result.error || 'This member could not be blocked.');
    if (result.callHistorySaved === false) {
      chatFeedback.textContent = 'The member was blocked, but call history could not be saved.';
    }
    matches = matches.filter((item) => item.id !== match.id);
    currentMatchId = '';
    if (isChatInAppShell) renderAppConversations();
    else {
      window.location.assign('/pages/matches.html');
    }
  } catch (error) {
    chatFeedback.textContent = error.message || 'This member could not be blocked.';
    button.disabled = false;
  }
}

function setTyping(typing) {
  if (!socket || !socket.connected || !currentMatchId) return;
  socket.emit('typing', { matchId: currentMatchId, typing });
}

function recordingElapsedMilliseconds() {
  const endTime = recordingPausedAt || Date.now();
  return Math.max(0, endTime - recordingStartedAt - recordingPausedDuration);
}

function resetVoiceRecordingUi() {
  chatForm.classList.remove('is-recording');
  voiceRecordingBar.hidden = true;
  voiceRecordingBar.classList.remove('is-paused');
  recordingTimer.textContent = '0:00';
  recordingPauseButton.setAttribute('aria-label', 'Pause recording');
  recordingPauseButton.title = 'Pause recording';
  recordingPauseButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h3v14H8zM15 5h3v14h-3z"></path></svg>';
  recordButton.setAttribute('aria-label', 'Record voice note');
  recordButton.title = 'Record voice note';
  recordButton.setAttribute('aria-pressed', 'false');
}

function stopVoiceRecording() {
  if (recorder && (recorder.state === 'recording' || recorder.state === 'paused')) recorder.stop();
}

function cancelVoiceRecording() {
  if (!recorder || (recorder.state !== 'recording' && recorder.state !== 'paused')) return;
  discardRecording = true;
  stopVoiceRecording();
}

function toggleVoiceRecordingPause() {
  if (!recorder) return;
  if (recorder.state === 'recording') {
    recorder.pause();
    recordingPausedAt = Date.now();
    voiceRecordingBar.classList.add('is-paused');
    recordingPauseButton.setAttribute('aria-label', 'Resume recording');
    recordingPauseButton.title = 'Resume recording';
    recordingPauseButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7z"></path></svg>';
  } else if (recorder.state === 'paused') {
    recorder.resume();
    recordingPausedDuration += Date.now() - recordingPausedAt;
    recordingPausedAt = 0;
    voiceRecordingBar.classList.remove('is-paused');
    recordingPauseButton.setAttribute('aria-label', 'Pause recording');
    recordingPauseButton.title = 'Pause recording';
    recordingPauseButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h3v14H8zM15 5h3v14h-3z"></path></svg>';
  }
}

async function recordVoiceNote() {
  if (recorder && (recorder.state === 'recording' || recorder.state === 'paused')) {
    stopVoiceRecording();
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder !== 'function') {
    attachmentStatus.textContent = 'Voice recording is not available in this browser. Try a supported browser.';
    return;
  }
  const targetMatchId = currentMatchId;
  try {
    recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const supportedType = [
      'audio/webm;codecs=opus',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ].find((type) => MediaRecorder.isTypeSupported(type));
    recorder = supportedType ? new MediaRecorder(recordingStream, { mimeType: supportedType }) : new MediaRecorder(recordingStream);
    recordingChunks = [];
    recordingStartedAt = Date.now();
    recordingPausedAt = 0;
    recordingPausedDuration = 0;
    recordingMatchId = targetMatchId;
    discardRecording = false;
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data && event.data.size) recordingChunks.push(event.data);
    });
    recorder.addEventListener('stop', () => {
      window.clearInterval(recordingLimitTimer);
      if (recordingStream) recordingStream.getTracks().forEach((track) => track.stop());
      const duration = Math.min(300, Math.round(recordingElapsedMilliseconds() / 1000));
      const blob = new Blob(recordingChunks, { type: recorder.mimeType });
      recordingChunks = [];
      recordingStream = null;
      const targetMatchId = recordingMatchId;
      recordingMatchId = '';
      resetVoiceRecordingUi();
      if (discardRecording) {
        discardRecording = false;
        return;
      }
      if (!blob.size) {
        attachmentStatus.textContent = 'The voice note was empty. Try recording again.';
        return;
      }
      const extension = recorder.mimeType.startsWith('audio/mp4') ? 'm4a'
        : recorder.mimeType.startsWith('audio/ogg') ? 'ogg' : 'webm';
      uploadMedia(new File([blob], `voice-note.${extension}`, { type: recorder.mimeType }), duration, targetMatchId);
    }, { once: true });
    recorder.start();
    chatForm.classList.add('is-recording');
    voiceRecordingBar.hidden = false;
    recordingTimer.textContent = '0:00';
    recordingLimitTimer = window.setInterval(() => {
      const elapsed = recordingElapsedMilliseconds();
      recordingTimer.textContent = formatVoiceTime(elapsed / 1000);
      if (elapsed >= 5 * 60 * 1000) stopVoiceRecording();
    }, 250);
    recordButton.setAttribute('aria-label', 'Stop recording');
    recordButton.title = 'Stop recording';
    recordButton.setAttribute('aria-pressed', 'true');
    attachmentStatus.textContent = '';
  } catch (error) {
    if (recordingStream) recordingStream.getTracks().forEach((track) => track.stop());
    recordingStream = null;
    window.clearInterval(recordingLimitTimer);
    resetVoiceRecordingUi();
    attachmentStatus.textContent = error.name === 'NotAllowedError'
      ? 'Microphone access was not allowed.'
      : 'The microphone could not be started.';
  }
}

async function prepareCallMedia(type) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof RTCPeerConnection !== 'function') {
    throw new Error('Calls are not available in this browser. Try a supported browser.');
  }
  let acquiredStream = null;
  const localStreamPromise = navigator.mediaDevices.getUserMedia({
    audio: true,
    video: type === 'video' ? { facingMode: 'user' } : false,
  }).then((stream) => {
    acquiredStream = stream;
    return stream;
  });
  const configPromise = fetch('/api/messages/call-config', {
    credentials: 'same-origin',
    cache: 'no-store',
  }).then(async (response) => {
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'We could not start the call. Please try again.');
    return result;
  });
  let stream;
  let config;
  try {
    [stream, config] = await Promise.all([localStreamPromise, configPromise]);
  } catch (error) {
    if (acquiredStream) acquiredStream.getTracks().forEach((track) => track.stop());
    throw error;
  }
  if (callSetupCancelled) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error('Call setup was cancelled.');
  }
  localCallStream = stream;
  callLocalVideo.hidden = type !== 'video';
  callLocalVideo.srcObject = stream;
  callRemoteVideo.hidden = type !== 'video';
  callRemoteAudio.srcObject = null;
  callPeer = new RTCPeerConnection({ iceServers: config.iceServers });
  stream.getTracks().forEach((track) => callPeer.addTrack(track, stream));
  callPeer.ontrack = (event) => {
    const stream = event.streams[0] || new MediaStream([event.track]);
    if (type === 'video') callRemoteVideo.srcObject = stream;
    else callRemoteAudio.srcObject = stream;
  };
  callPeer.onicecandidate = (event) => {
    if (event.candidate && socket && socket.connected && callId) {
      socket.emit('call:signal', {
        callId,
        signalType: 'ice',
        signal: event.candidate.toJSON(),
      });
    }
  };
  callPeer.onconnectionstatechange = () => {
    if (callPeer && ['failed', 'disconnected'].includes(callPeer.connectionState)) {
      setCallStatus('Connection interrupted. Trying to reconnect…');
    }
  };
  pendingIceCandidates = [];
}

async function startCall(type) {
  if (!currentMatchId || !socket || !socket.connected) {
    chatFeedback.textContent = 'Live calling is unavailable. Reconnect and try again.';
    return;
  }
  if (callId) {
    setCallStatus('Finish the current call before starting another.');
    return;
  }
  try {
    callType = type;
    callRole = 'caller';
    setCallTitle(`${type === 'audio' ? 'Audio' : 'Video'} call with ${currentMatch().person.name}`);
    setCallStatus('Allow microphone and camera access to start the call…');
    showCallDialog();
    callSetupPending = true;
    callSetupCancelled = false;
    callCloseButton().disabled = true;
    await prepareCallMedia(type);
    callSetupPending = false;
    socket.timeout(10_000).emit('call:initiate', { matchId: currentMatchId, callType: type }, (timeoutError, result) => {
      callCloseButton().disabled = false;
      if (timeoutError || !result) {
        setCallStatus('We could not connect the call. Check your connection and try again.');
        cleanupCallMedia();
        callCloseButton().hidden = false;
        return;
      }
      if (result.error) {
        setCallStatus(result.error);
        cleanupCallMedia();
        callAcceptButton.hidden = true;
        callDeclineButton.hidden = true;
        callEndButton.hidden = true;
        callCloseButton().hidden = false;
        return;
      }
      callId = result.callId;
      callMatchId = currentMatchId;
      setCallStatus(`Calling ${currentMatch().person.name}…`);
      callEndButton.hidden = false;
      callCloseButton().hidden = true;
    });
  } catch (error) {
    callSetupPending = false;
    callCloseButton().disabled = false;
    setCallStatus(error.message || 'We could not start the call. Please try again.');
    cleanupCallMedia();
    callCloseButton().hidden = false;
  }
}

function showIncomingCall(incoming) {
  const match = matches.find((item) => item.id === incoming.matchId);
  if (!match) {
    socket.emit('call:respond', { callId: incoming.callId, accept: false });
    return;
  }
  if (isChatInAppShell && activeChatTab !== 'conversations') {
    activeChatTab = 'conversations';
    chatTabs.forEach((tab) => tab.setAttribute('aria-selected', String(tab.dataset.chatTab === activeChatTab)));
    document.querySelector('.chat-view').setAttribute('aria-labelledby', 'chat-conversations-tab');
  }
  const messagesLink = document.querySelector('[data-section="chat"]');
  if (messagesLink && isChatInAppShell) messagesLink.click();
  if (currentMatchId !== match.id || !isConversationVisible()) selectMatch(match);
  callId = incoming.callId;
  callMatchId = incoming.matchId;
  callType = incoming.callType;
  callRole = 'recipient';
  setCallTitle(`Incoming ${callType} call from ${match.person.name}`);
  setCallStatus(`${match.person.name} is calling…`);
  callAcceptButton.hidden = false;
  callDeclineButton.hidden = false;
  callEndButton.hidden = true;
  callMuteButton.hidden = true;
  callCameraButton.hidden = true;
  callSwitchCameraButton.hidden = true;
  callCloseButton().hidden = true;
  callDialog.showModal();
}

async function acceptCall() {
  if (!callId || !callType) return;
  try {
    setCallStatus('Allow microphone and camera access to answer the call…');
    callSetupPending = true;
    callSetupCancelled = false;
    callAcceptButton.disabled = true;
    callDeclineButton.disabled = true;
    await prepareCallMedia(callType);
    callSetupPending = false;
    socket.timeout(10_000).emit('call:respond', { callId, accept: true }, (timeoutError, result) => {
      callAcceptButton.disabled = false;
      callDeclineButton.disabled = false;
      if (timeoutError || !result) {
        setCallStatus('We could not connect the call. Check your connection and try again.');
        cleanupCall();
        return;
      }
      if (result.error) {
        setCallStatus(result.error);
        cleanupCall();
        return;
      }
      callAcceptButton.hidden = true;
      callDeclineButton.hidden = true;
      callEndButton.hidden = false;
      showCallMediaControls();
      setCallStatus('Connecting…');
    });
  } catch (error) {
    setCallStatus(error.message || 'We could not join the call. Please try again.');
    socket.emit('call:respond', { callId, accept: false });
    cleanupCallMedia();
  }
}

async function createCallOffer() {
  if (!callPeer || !callId) return;
  const offer = await callPeer.createOffer();
  await callPeer.setLocalDescription(offer);
  socket.emit('call:signal', {
    callId,
    signalType: 'offer',
    signal: callPeer.localDescription,
  }, (result) => {
    if (result && result.error) setCallStatus(result.error);
  });
  setCallStatus('Connecting…');
}

async function handleCallSignal(payload) {
  if (!callPeer || payload.callId !== callId) return;
  if (payload.signalType === 'offer') {
    await callPeer.setRemoteDescription(payload.signal);
    for (const candidate of pendingIceCandidates) await callPeer.addIceCandidate(candidate);
    pendingIceCandidates = [];
    const answer = await callPeer.createAnswer();
    await callPeer.setLocalDescription(answer);
    socket.emit('call:signal', {
      callId,
      signalType: 'answer',
      signal: callPeer.localDescription,
    });
  } else if (payload.signalType === 'answer') {
    await callPeer.setRemoteDescription(payload.signal);
    for (const candidate of pendingIceCandidates) await callPeer.addIceCandidate(candidate);
    pendingIceCandidates = [];
  } else if (payload.signalType === 'ice') {
    if (callPeer.remoteDescription) await callPeer.addIceCandidate(payload.signal);
    else pendingIceCandidates.push(payload.signal);
  }
}

function showCallMediaControls() {
  callMuteButton.hidden = false;
  callEndButton.hidden = false;
  callCameraButton.hidden = callType !== 'video';
  callSwitchCameraButton.hidden = callType !== 'video';
}

function setCallStatus(value) {
  if (callStatus) callStatus.textContent = value;
}

function setCallTitle(value) {
  document.querySelector('[data-call-title]').textContent = value;
}

function callCloseButton() {
  return document.querySelector('[data-call-close]');
}

function showCallDialog() {
  callAcceptButton.hidden = true;
  callDeclineButton.hidden = true;
  callEndButton.hidden = true;
  callMuteButton.hidden = true;
  callCameraButton.hidden = true;
  callSwitchCameraButton.hidden = true;
  callCloseButton().hidden = false;
  callDialog.showModal();
}

function cleanupCallMedia() {
  if (callPeer) callPeer.close();
  callPeer = null;
  if (localCallStream) localCallStream.getTracks().forEach((track) => track.stop());
  localCallStream = null;
  callLocalVideo.srcObject = null;
  callRemoteVideo.srcObject = null;
  callRemoteAudio.srcObject = null;
  pendingIceCandidates = [];
}

function cleanupCall() {
  callSetupPending = false;
  callSetupCancelled = true;
  cleanupCallMedia();
  callId = '';
  callMatchId = '';
  callType = '';
  callRole = '';
  callAcceptButton.hidden = true;
  callDeclineButton.hidden = true;
  callEndButton.hidden = true;
  callMuteButton.hidden = true;
  callCameraButton.hidden = true;
  callSwitchCameraButton.hidden = true;
  callCloseButton().hidden = false;
}

function endCall() {
  if (socket && socket.connected && callId) {
    socket.emit('call:end', { callId });
  }
  cleanupCall();
  if (callDialog.open) callDialog.close();
}

async function switchCamera() {
  if (!localCallStream || !callPeer || callType !== 'video') return;
  let stream;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cameras = devices.filter((device) => device.kind === 'videoinput');
    if (cameras.length < 2) {
      setCallStatus('No other camera is available on this device.');
      return;
    }
    const currentTrack = localCallStream.getVideoTracks()[0];
    const currentId = currentTrack && currentTrack.getSettings().deviceId;
    const next = cameras.find((device) => device.deviceId !== (selectedVideoDeviceId || currentId)) || cameras[0];
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { deviceId: { exact: next.deviceId } },
    });
    const nextTrack = stream.getVideoTracks()[0];
    const sender = callPeer.getSenders().find((item) => item.track && item.track.kind === 'video');
    if (!sender || !nextTrack) throw new Error('The selected camera could not be started.');
    await sender.replaceTrack(nextTrack);
    localCallStream.removeTrack(currentTrack);
    currentTrack.stop();
    localCallStream.addTrack(nextTrack);
    stream.getAudioTracks().forEach((track) => track.stop());
    selectedVideoDeviceId = next.deviceId;
    callLocalVideo.srcObject = localCallStream;
  } catch (error) {
    if (stream) stream.getTracks().forEach((track) => track.stop());
    setCallStatus(error.message || 'We could not switch cameras. Please try again.');
  }
}

function appendText(parent, tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  parent.append(element);
  return element;
}

chatForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (composerSubmissionPending) return;
  if (pendingMediaFiles.length) {
    sendPreviewedImage();
    return;
  }
  const body = messageInput.value.trim();
  if (!currentMatchId || !body) return;
  const submittedMatchId = currentMatchId;
  composerSubmissionPending = true;
  syncComposerControls();
  chatFeedback.textContent = '';
  const finishSubmission = () => {
    composerSubmissionPending = false;
    syncComposerControls();
  };
  const onSent = (result) => {
    if (result.error) {
      chatFeedback.textContent = result.error;
    } else {
      appendMessage(result.message);
      refreshConversationPreview(result.message);
      if (currentMatchId === submittedMatchId && messageInput.value.trim() === body) {
        messageInput.value = '';
        syncComposerControls();
      }
      if (selectedReplyMessage?.id === submittedReplyId) renderReplyPreview(null);
    }
    finishSubmission();
  };
  const submittedReplyId = selectedReplyMessage
    && selectedReplyMessage.matchId === submittedMatchId
    ? selectedReplyMessage.id
    : '';
  if (socket && socket.connected) {
    socket.emit('send-message', { matchId: submittedMatchId, body, replyToId: submittedReplyId }, onSent);
    return;
  }
  fetch(`/api/messages/${encodeURIComponent(submittedMatchId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ body, replyToId: submittedReplyId }),
  }).then(async (response) => {
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The message could not be sent.');
    onSent({ message: result.message });
  }).catch((error) => {
    chatFeedback.textContent = error.message || 'The message could not be sent.';
    finishSubmission();
  });
});

pickImageButton.addEventListener('click', () => mediaInput.click());
mediaInput.addEventListener('change', () => {
  previewAttachments(mediaInput.files ? [...mediaInput.files] : []);
});
sendImageButton.addEventListener('click', sendPreviewedImage);
cancelImageButton.addEventListener('click', clearImagePreview);
recordButton.addEventListener('click', recordVoiceNote);
recordingCancelButton.addEventListener('click', cancelVoiceRecording);
recordingPauseButton.addEventListener('click', toggleVoiceRecordingPause);
recordingSendButton.addEventListener('click', stopVoiceRecording);
chatMoreToggle.addEventListener('click', () => {
  chatMoreMenu.hidden = !chatMoreMenu.hidden;
  chatMoreToggle.setAttribute('aria-expanded', String(!chatMoreMenu.hidden));
});
chatMoreMenu.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const menuButton = event.target.closest('button');
  if (!menuButton) return;
  closeChatMoreMenu();
  if (menuButton.matches('[data-chat-search]')) {
    setChatConversationOpen(false);
    if (mobileConversationSearchMedia.matches) setConversationSearchExpanded(true);
    else conversationSearch.focus();
  }
});
chatBackButton.addEventListener('click', () => {
  setChatConversationOpen(false);
  const selectedConversation = [...conversationList.querySelectorAll('[data-match-id]')]
    .find((link) => link.dataset.matchId === currentMatchId);
  if (selectedConversation) selectedConversation.focus();
});
chatMoreToggle.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeChatMoreMenu();
});
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Node)) return;
  if (!chatMoreMenu.contains(event.target) && !chatMoreToggle.contains(event.target)) closeChatMoreMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeChatMoreMenu();
});
document.querySelector('[data-start-audio-call]').addEventListener('click', () => startCall('audio'));
document.querySelector('[data-start-video-call]').addEventListener('click', () => startCall('video'));
document.querySelector('[data-report-user]').addEventListener('click', () => {
  if (currentMatch()) openReportDialog({ type: 'user' });
});
document.querySelector('[data-block-user]').addEventListener('click', blockCurrentMember);
document.querySelector('[data-close-report]').addEventListener('click', () => reportDialog.close());
reportForm.addEventListener('submit', submitReport);
callAcceptButton.addEventListener('click', acceptCall);
callDeclineButton.addEventListener('click', () => {
  if (socket && socket.connected && callId) socket.emit('call:respond', { callId, accept: false });
  cleanupCall();
  callDialog.close();
});
callEndButton.addEventListener('click', endCall);
callCloseButton().addEventListener('click', () => {
  if (callId && callRole === 'caller') endCall();
  else callDialog.close();
});
callMuteButton.addEventListener('click', () => {
  if (!localCallStream) return;
  const track = localCallStream.getAudioTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  callMuteButton.textContent = track.enabled ? 'Mute' : 'Unmute';
});
callCameraButton.addEventListener('click', () => {
  if (!localCallStream) return;
  const track = localCallStream.getVideoTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  callCameraButton.textContent = track.enabled ? 'Turn camera off' : 'Turn camera on';
});
callSwitchCameraButton.addEventListener('click', switchCamera);

chatForm.addEventListener('input', () => {
  syncComposerControls();
  setTyping(Boolean(messageInput.value.trim()));
  window.clearTimeout(typingTimer);
  typingTimer = window.setTimeout(() => setTyping(false), 1400);
});
messageInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing
    || !window.matchMedia('(pointer: fine)').matches) return;
  event.preventDefault();
  if (messageInput.value.trim() || pendingMediaFiles.length) chatForm.requestSubmit(sendMessageButton);
});
chatForm.addEventListener('focusout', () => {
  window.clearTimeout(typingTimer);
  setTyping(false);
});

if (typeof window.io === 'function') {
  socket = window.AppRealtime && typeof window.AppRealtime.getSocket === 'function'
    ? window.AppRealtime.getSocket()
    : window.io();
  socket.on('connect', () => {
    if (currentMatch()) updatePresence(currentMatch());
  });
  socket.on('new-message', (message) => {
    if (message.recipientId === currentUserId && socket.connected) {
      socket.emit('message-delivered', { matchId: message.matchId, messageId: message.id });
    }
    appendMessage(message);
    refreshConversationPreview(message);
    if (message.recipientId !== currentUserId) return;
    if (message.matchId === currentMatchId && isConversationVisible()) {
      markMessagesRead(message.matchId).catch((error) => {
        chatFeedback.textContent = error.message || 'We could not update this conversation.';
      });
      return;
    }
    const match = matches.find((item) => item.id === message.matchId);
    if (match && message.matchId !== currentMatchId) {
      updateUnreadCount(match.id, (Number(match.unreadCount) || 0) + 1);
    }
  });
  socket.on('message-delivery', (event) => {
    if (event.matchId === currentMatchId) updateMessageDelivery(event.messageId, null, event.deliveredAt);
  });
  socket.on('message-read', (event) => {
    readReceiptsByMatch.set(event.matchId, event.readAt);
    if (event.matchId !== currentMatchId) return;
    chatMessages.querySelectorAll('.chat-message-row.mine [data-delivery-status]').forEach((status) => {
      const message = messageCache.get(status.dataset.messageId);
      if (!message || new Date(message.createdAt) > new Date(event.readAt)) return;
      message.readAt = event.readAt;
      renderDeliveryStatus(status, message);
    });
  });
  socket.on('message-deleted', (message) => {
    if (message.matchId !== currentMatchId) return;
    applyDeletedMessage(message);
  });
  socket.on('message-pinned', (message) => {
    if (message.matchId !== currentMatchId) return;
    applyPinnedMessage(message);
  });
  socket.on('message-reply-target-deleted', (event) => {
    if (event.matchId !== currentMatchId) return;
    applyReplyTargetDeleted(event.messageId);
  });
  socket.on('typing', (event) => {
    if (event.matchId !== currentMatchId || event.userId === currentUserId) return;
    const status = document.querySelector('[data-typing-status]');
    status.hidden = !event.typing;
    status.textContent = event.typing ? `${currentMatch().person.name} is typing…` : '';
  });
  socket.on('incoming-call', showIncomingCall);
  socket.on('call:accepted', async (event) => {
    if (event.callId !== callId) return;
    showCallMediaControls();
    callAcceptButton.hidden = true;
    callDeclineButton.hidden = true;
    callCloseButton().hidden = true;
    setCallStatus('Connected');
    if (callRole === 'caller') {
      try {
        await createCallOffer();
      } catch (error) {
        setCallStatus(error.message || 'We could not start the call. Please try again.');
        endCall();
      }
    }
  });
  socket.on('call:accepted-elsewhere', (event) => {
    if (event.callId !== callId || callRole !== 'recipient') return;
    setCallStatus('This call was answered on another device.');
    cleanupCall();
    if (callDialog.open) callDialog.close();
  });
  socket.on('call:signal', (event) => {
    handleCallSignal(event).catch((error) => {
      setCallStatus(error.message || 'We could not start the call. Please try again.');
      endCall();
    });
  });
  socket.on('call:ended', (event) => {
    if (event.callId !== callId) return;
    const status = event.status === 'missed' ? 'Missed call'
      : event.status === 'declined' ? 'Call declined'
        : 'Call ended';
    setCallStatus(status);
    cleanupCall();
    if (callDialog.open) callDialog.close();
  });
  socket.on('conversation-blocked', (event) => {
    const match = currentMatch();
    if (!match || (event.userId !== match.person.id && event.blockedBy !== match.person.id)) return;
    if (callId) endCall();
    chatFeedback.textContent = 'This conversation is no longer available.';
    chatForm.querySelectorAll('input,textarea,button').forEach((control) => { control.disabled = true; });
  });
  socket.on('connect_error', () => {
    chatFeedback.textContent = 'Live chat is reconnecting. Text messages can still be sent.';
  });
}

loadConversations().catch((error) => {
  console.error('Unable to load conversations.', error);
  if (isChatInAppShell) {
    conversationsLoaded = true;
    chatLayout.hidden = true;
    chatEmptyState.hidden = false;
    document.querySelector('[data-chat-empty-title]').textContent = 'Messages are unavailable';
    document.querySelector('[data-chat-empty-copy]').textContent = 'We could not load your messages right now. Please try again.';
    return;
  }
  conversationList.replaceChildren();
  appendText(conversationList, 'p', 'empty-conversations', 'We could not load your messages right now. Please try again.');
});

chatTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    activeChatTab = tab.dataset.chatTab;
    chatTabs.forEach((item) => item.setAttribute('aria-selected', String(item === tab)));
    if (activeChatTab === 'sent') {
      document.querySelector('.chat-view').setAttribute('aria-labelledby', 'chat-sent-tab');
    } else {
      document.querySelector('.chat-view').setAttribute('aria-labelledby', 'chat-conversations-tab');
    }
    renderAppConversations();
  });
});

conversationSearch.addEventListener('input', () => {
  if (!conversationsLoaded) return;
  const visibleMatches = activeChatTab === 'sent'
    ? matches.filter((match) => match.lastSentMessage)
    : matches;
  renderConversationButtons(visibleMatches);
});

conversationSearchToggle.addEventListener('click', () => {
  if (conversationSearchHeading.classList.contains('is-search-expanded')) closeConversationSearch();
  else setConversationSearchExpanded(true);
});

conversationSearch.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && conversationSearchHeading.classList.contains('is-search-expanded')) {
    event.preventDefault();
    closeConversationSearch();
  }
});

document.addEventListener('app:section-change', (event) => {
  if (event.detail.section !== 'chat') setChatConversationOpen(false);
  if (event.detail.section === 'chat' && conversationsLoaded) renderAppConversations();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && currentMatchId && isConversationVisible()) {
    markMessagesRead(currentMatchId).catch((error) => {
      chatFeedback.textContent = error.message || 'We could not update this conversation.';
    });
  }
});

presenceTimer = window.setInterval(() => {
  if (currentMatch()) updatePresence(currentMatch());
}, 30_000);

if (!isChatInAppShell) {
  const logoutButton = document.querySelector('[data-logout]');
  logoutButton.addEventListener('click', async () => {
    if (socket) socket.disconnect();
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    window.location.assign('/');
  });
}

window.addEventListener('beforeunload', () => {
  window.clearInterval(presenceTimer);
  window.clearTimeout(typingTimer);
  if (recorder && recorder.state === 'recording') recorder.stop();
  if (recordingStream) recordingStream.getTracks().forEach((track) => track.stop());
  if (callId && socket && socket.connected) socket.emit('call:end', { callId });
  cleanupCallMedia();
});
