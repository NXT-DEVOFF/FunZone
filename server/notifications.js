'use strict';

// Pont léger entre les routes et Socket.IO : évite les imports circulaires entre
// realtime.js et game.js. Sans serveur Socket.IO (tests unitaires, scripts), les
// émissions ne font simplement rien.

let io = null;

function userChannel(userId) {
  return `user:${userId}`;
}

function setNotificationServer(server) {
  io = server;
}

function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(userChannel(userId)).emit(event, payload);
}

function emitToAll(event, payload) {
  if (!io) return;
  io.emit(event, payload);
}

module.exports = {
  userChannel,
  setNotificationServer,
  emitToUser,
  emitToAll,
};
