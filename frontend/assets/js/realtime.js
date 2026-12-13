// Provides a shared singleton Socket.IO connection for live updates across member and admin pages.
(function initAppRealtime(globalScope) {
  let sharedSocket = null;

  function getSocket() {
    if (sharedSocket) return sharedSocket;
    if (typeof globalScope.io !== 'function') return null;
    sharedSocket = globalScope.io();
    return sharedSocket;
  }

  function on(eventName, handler) {
    const socket = getSocket();
    if (!socket || typeof handler !== 'function') return () => {};
    socket.on(eventName, handler);
    return () => socket.off(eventName, handler);
  }

  function off(eventName, handler) {
    if (!sharedSocket || typeof handler !== 'function') return;
    sharedSocket.off(eventName, handler);
  }

  globalScope.AppRealtime = {
    getSocket,
    on,
    off,
  };
}(window));
