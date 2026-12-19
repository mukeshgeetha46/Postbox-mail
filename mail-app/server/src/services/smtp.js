const nodemailer = require("nodemailer");
const env = require("../config/env");
const { HttpError } = require("../utils/http");
const transport = env.MAIL_MODE === "smtp" && env.SMTP_HOST
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER
        ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
        : undefined,
      connectionTimeout: 15000,
      socketTimeout: 30000,
    })
  : null;
async function sendExternal(message) {
  if (!transport) throw new HttpError(503, "External SMTP is not configured");
  return transport.sendMail({
    ...message,
    from: env.SMTP_FROM || message.from,
  });
}
module.exports = { sendExternal, smtpConfigured: Boolean(transport) };
