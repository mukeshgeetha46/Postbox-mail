const http = require("node:http");
const fs = require("node:fs");
const cron = require("node-cron");
const env = require("./config/env");
const { pool } = require("./config/db");
const { initSockets, notify } = require("./sockets");
const { dispatchNext, cleanOrphans } = require("./services/mail");
const { startInbound } = require("./services/inbound");
const app = require("./app");
async function start() {
  fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });
  await pool.query("SELECT 1");
  const server = http.createServer(app);
  initSockets(server);
  const inbound = startInbound();
  let running = false;
  const worker = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      for (let i = 0; i < 20; i++) if (!(await dispatchNext())) break;
    } catch (error) {
      console.error("Delivery worker:", error);
    } finally {
      running = false;
    }
  }, 1000);
  const cleanup = cron.schedule("0 * * * *", async () => {
    try {
      await pool.query(
        "DELETE FROM user_emails WHERE folder='trash' AND deleted_at<now()-interval '30 days'",
      );
      await pool.query("DELETE FROM refresh_tokens WHERE expires_at<now()");
      await pool.query("DELETE FROM password_resets WHERE expires_at<now()");
      await cleanOrphans();
    } catch (error) {
      console.error("Cleanup:", error);
    }
  });
  const wakeSnoozed = cron.schedule("* * * * *", async () => {
    try {
      const { rows } = await pool.query(
        "UPDATE user_emails SET snoozed_until=NULL WHERE snoozed_until<=now() RETURNING user_id",
      );
      await Promise.allSettled(
        [...new Set(rows.map((row) => row.user_id))].map((id) =>
          notify(id, "mail_updated"),
        ),
      );
    } catch (error) {
      console.error("Snooze cleanup:", error);
    }
  });
  server.listen(env.PORT, () =>
    console.log("Mail API listening on port", env.PORT),
  );
  function shutdown() {
    clearInterval(worker);
    cleanup.stop();
    wakeSnoozed.stop();
    inbound?.close();
    server.close(() => pool.end().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
start().catch((error) => {
  console.error(error);
  process.exit(1);
});
