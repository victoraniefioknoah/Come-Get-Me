// Provides a shared singleton Socket.IO connection and cross-tab sync for live updates across member and admin pages.
(function initAppRealtime(globalScope) {
  let sharedSocket = null;
  const listenersByEvent = new Map();
  let channel = null;

  function ensureChannel() {
    if (channel || typeof globalScope.BroadcastChannel !== 'function') return channel;
    try {
      channel = new globalScope.BroadcastChannel('cgm_realtime');
      channel.addEventListener('message', (event) => {
        const data = event && event.data;
        if (!data || typeof data.eventName !== 'string') return;
        dispatchLocal(data.eventName, data.payload || {});
      });
    } catch {
      channel = null;
    }
    return channel;
  }

  function dispatchLocal(eventName, payload) {
    const handlers = listenersByEvent.get(eventName);
    if (!handlers) return;
    handlers.forEach((handler) => {
      try {
        handler(payload);
      } catch {
        // Keep other listeners running if one handler fails.
      }
    });
  }

  function getSocket() {
    if (sharedSocket) return sharedSocket;
    if (typeof globalScope.io !== 'function') return null;
    sharedSocket = globalScope.io();
    sharedSocket.onAny((eventName, payload) => {
      dispatchLocal(eventName, payload);
    });
    return sharedSocket;
  }

  function on(eventName, handler) {
    if (typeof eventName !== 'string' || typeof handler !== 'function') return () => {};
    ensureChannel();
    getSocket();
    let handlers = listenersByEvent.get(eventName);
    if (!handlers) {
      handlers = new Set();
      listenersByEvent.set(eventName, handlers);
    }
    handlers.add(handler);
    return () => off(eventName, handler);
  }

  function off(eventName, handler) {
    const handlers = listenersByEvent.get(eventName);
    if (!handlers) return;
    handlers.delete(handler);
  }

  function emitLocal(eventName, payload = {}) {
    dispatchLocal(eventName, payload);
    const bc = ensureChannel();
    if (bc) {
      try {
        bc.postMessage({ eventName, payload });
      } catch {
        // Ignore cross-tab broadcast errors.
      }
    }
  }

  globalScope.AppRealtime = {
    getSocket,
    on,
    off,
    emitLocal,
  };
}(window));
