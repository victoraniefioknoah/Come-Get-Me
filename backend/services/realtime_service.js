// Centralizes Socket.IO access and safe room broadcasts across controllers and services.
let sharedIo = null;

function setIo(io) {
  sharedIo = io || null;
}

function getIo(req) {
  if (req && req.app && typeof req.app.get === 'function') {
    const appIo = req.app.get('io');
    if (appIo) return appIo;
  }
  return sharedIo;
}

function emitToUser(ioOrReq, userId, event, payload = {}) {
  const io = ioOrReq && typeof ioOrReq.to === 'function' ? ioOrReq : getIo(ioOrReq);
  if (!io || !userId) return;
  io.to(`user:${String(userId)}`).emit(event, payload);
}

function emitToAdmin(ioOrReq, event, payload = {}) {
  const io = ioOrReq && typeof ioOrReq.to === 'function' ? ioOrReq : getIo(ioOrReq);
  if (!io) return;
  io.to('admin').emit(event, payload);
}

function emitToMembers(ioOrReq, event, payload = {}) {
  const io = ioOrReq && typeof ioOrReq.to === 'function' ? ioOrReq : getIo(ioOrReq);
  if (!io) return;
  io.to('members').emit(event, payload);
}

module.exports = {
  setIo,
  getIo,
  emitToUser,
  emitToAdmin,
  emitToMembers,
};
