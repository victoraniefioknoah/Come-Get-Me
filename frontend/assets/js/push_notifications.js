// Manages explicit browser push permission, service worker registration, and live browser alerts.
(function initPushNotifications(globalScope) {
  let swRegistration = null;

  function isSupported() {
    return typeof globalScope !== 'undefined'
      && 'Notification' in globalScope
      && 'serviceWorker' in navigator
      && (globalScope.isSecureContext || globalScope.location.hostname === 'localhost' || globalScope.location.hostname === '127.0.0.1');
  }

  async function ensureServiceWorker() {
    if (!isSupported()) return null;
    if (swRegistration) return swRegistration;
    try {
      swRegistration = await navigator.serviceWorker.register('/sw.js');
      return swRegistration;
    } catch {
      return null;
    }
  }

  async function enableBrowserNotifications() {
    if (!isSupported()) {
      return {
        supported: false,
        permission: 'unsupported',
        message: 'Browser notifications are not supported in this browser or require HTTPS.',
      };
    }
    const permission = await globalScope.Notification.requestPermission();
    if (permission !== 'granted') {
      return {
        supported: true,
        permission,
        message: permission === 'denied'
          ? 'Browser notifications are blocked in your browser settings.'
          : 'Browser notification permission was not granted.',
      };
    }
    const reg = await ensureServiceWorker();
    if (reg && 'pushManager' in reg) {
      try {
        const existingSub = await reg.pushManager.getSubscription();
        if (existingSub) {
          await fetch('/api/notifications/push-subscription', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ subscription: existingSub.toJSON() }),
          }).catch(() => {});
        }
      } catch {
        // Active Socket.IO + Service Worker notification display still works without VAPID pushManager.
      }
    }
    return {
      supported: true,
      permission: 'granted',
      message: 'Browser notifications are enabled.',
    };
  }

  async function showLiveBrowserNotification(payload) {
    if (!payload || !payload.triggerPush || !isSupported()) return;
    if (globalScope.Notification.permission !== 'granted') return;
    const item = payload.notification || {};
    const title = item.title || 'Come & Get Me';
    const body = item.body || 'You have new activity.';
    const icon = window.CGMImages.resolveImageUrl(
      item.actor && window.CGMImages.getProfilePhotoUrl(item.actor),
    ) || window.CGMImages.resolveImageUrl(window.CGMImages.placeholderPhoto);
    const url = payload.deepLink || item.deepLink || '/pages/app.html?section=notifications';

    const reg = await ensureServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      try {
        await reg.showNotification(title, {
          body,
          icon,
          badge: '/assets/images/profile_placeholder.svg',
          data: { url },
          tag: `cgm-${item.type || 'activity'}-${item.postId || item.id || 'item'}`,
        });
        return;
      } catch {
        // Fall back to standard Notification constructor if needed.
      }
    }
    try {
      const note = new globalScope.Notification(title, { body, icon });
      note.onclick = () => {
        globalScope.focus();
        if (url) globalScope.location.assign(url);
        note.close();
      };
    } catch {
      // Ignore browser notification display errors.
    }
  }

  if (globalScope.AppRealtime && typeof globalScope.AppRealtime.on === 'function') {
    globalScope.AppRealtime.on('notification:created', (payload) => {
      showLiveBrowserNotification(payload);
    });
  }

  if (isSupported() && globalScope.Notification.permission === 'granted') {
    ensureServiceWorker();
  }

  globalScope.CGMPushNotifications = {
    isSupported,
    enableBrowserNotifications,
    showLiveBrowserNotification,
  };
}(window));
