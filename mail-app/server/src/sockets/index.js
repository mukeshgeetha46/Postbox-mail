const { Server } = require("socket.io");
const { verifyAccess } = require("../services/auth");
const { counts } = require("../models/queries/mail");
const { pool } = require("../config/db");
const env = require("../config/env");
let io;
function initSockets(server) {
  io = new Server(server, { cors: { origin: env.CLIENT_URL } });
  io.use(async (socket, next) => {
    try {
      socket.userId = verifyAccess(socket.handshake.auth.token);
      const active = await pool.query(
        "SELECT id FROM users WHERE id=$1 AND NOT mail_suspended",
        [socket.userId],
      );
      if (!active.rowCount) throw new Error("Mailbox is suspended");
      next();
    } catch {
      next(new Error("Authentication required"));
    }
  });
  io.on("connection", async (socket) => {
    await socket.join(socket.userId);
    try {
      socket.emit("unread_count_update", await counts(socket.userId));
    } catch (error) {
      console.error("Could not load initial unread counts:", error.message);
    }
  });
}
async function notify(userId, event, payload = {}) {
  if (!io) return;
  io.to(userId).emit(event, payload);
  io.to(userId).emit("unread_count_update", await counts(userId));
}
function suspendUser(userId) {
  if (!io) return;
  io.to(userId).emit("mailbox_suspended");
  io.in(userId).disconnectSockets(true);
}
module.exports = { initSockets, notify, suspendUser };
