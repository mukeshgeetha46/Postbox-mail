const { SMTPServer } = require("smtp-server");
const { simpleParser } = require("mailparser");
const { pool } = require("../config/db");
const env = require("../config/env");
const { receiveExternal } = require("./mail");
function startInbound() {
  if (env.MAIL_MODE !== "smtp" || !env.INBOUND_SMTP_PORT) return null;
  if (!env.INBOUND_SMTP_DOMAIN)
    throw new Error("INBOUND_SMTP_DOMAIN is required for inbound SMTP");
  const server = new SMTPServer({
    authOptional: true,
    disabledCommands: ["AUTH", "STARTTLS"],
    size: 40 * 1024 * 1024,
    onRcptTo(address, session, callback) {
      const value = address.address.toLowerCase();
      if (!value.endsWith("@" + env.INBOUND_SMTP_DOMAIN.toLowerCase()))
        return callback(
          Object.assign(new Error("Relaying denied"), { responseCode: 550 }),
        );
      pool
        .query("SELECT 1 FROM users WHERE email=$1 AND NOT mail_suspended", [
          value,
        ])
        .then((result) => {
          if (!result.rowCount)
            return callback(
              Object.assign(new Error("Unknown mailbox"), {
                responseCode: 550,
              }),
            );
          callback();
        })
        .catch(callback);
    },
    onData(stream, session, callback) {
      simpleParser(stream, { skipImageLinks: true })
        .then(async (parsed) => {
          if (stream.sizeExceeded)
            throw Object.assign(new Error("Message too large"), {
              responseCode: 552,
            });
          await receiveExternal(
            parsed,
            session.envelope.rcptTo.map((r) => r.address.toLowerCase()),
          );
        })
        .then(() => callback())
        .catch((error) => {
          console.error("Inbound mail:", error.message);
          callback(
            Object.assign(new Error("Message could not be accepted"), {
              responseCode: error.responseCode || 451,
            }),
          );
        });
    },
  });
  server.on("error", (error) => console.error("Inbound SMTP:", error));
  server.listen(env.INBOUND_SMTP_PORT, env.INBOUND_SMTP_HOST, () =>
    console.log("Inbound SMTP listening on", env.INBOUND_SMTP_PORT),
  );
  return server;
}
module.exports = { startInbound };
