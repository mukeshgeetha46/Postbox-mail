const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const { rateLimit } = require("express-rate-limit");
const env = require("./config/env");
const auth = require("./middleware/auth");
const { HttpError, errorHandler } = require("./utils/http");
const app = express();
app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({ origin: env.CLIENT_URL, exposedHeaders: ["Content-Disposition"] }),
);
app.use(morgan("dev"));
app.use(express.json({ limit: "2mb" }));
app.use(
  rateLimit({
    windowMs: 60000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);
app.get("/health", (req, res) => res.json({ status: "ok" }));
app.get("/api/config", (req, res) =>
  res.json({
    mailMode: env.MAIL_MODE,
    passwordResetByEmail: env.MAIL_MODE === "smtp" && Boolean(env.SMTP_HOST),
  }),
);
app.use("/api/auth", require("./routes/auth"));
app.use("/api/mail", auth, require("./routes/mail"));
app.use("/api/attachments", auth, require("./routes/attachments"));
app.use("/api/branding", auth, require("./routes/branding"));
app.use("/api/admin", auth, require("./routes/admin"));
app.use("/api", auth, require("./routes/organize"));
app.use((req, res, next) => next(new HttpError(404, "Endpoint not found")));
app.use(errorHandler);
module.exports = app;
