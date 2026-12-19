require("dotenv").config();
const path = require("node:path");
const { z } = require("zod");
const schema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  CLIENT_URL: z.string().url().default("http://localhost:5173"),
  JWT_ACCESS_SECRET: z.string().min(24),
  JWT_REFRESH_SECRET: z.string().min(24),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  REFRESH_TOKEN_DAYS: z.coerce.number().positive().default(30),
  UPLOAD_DIR: z.string().default("uploads"),
  MAIL_MODE: z.enum(["internal", "smtp"]).default("internal"),
  SMTP_HOST: z.string().default(""),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_SECURE: z
    .string()
    .default("false")
    .transform((value) => value === "true"),
  SMTP_USER: z.string().default(""),
  SMTP_PASS: z.string().default(""),
  SMTP_FROM: z.string().default(""),
  INBOUND_SMTP_PORT: z.coerce.number().default(0),
  INBOUND_SMTP_HOST: z.string().default("127.0.0.1"),
  INBOUND_SMTP_DOMAIN: z.string().default(""),
  UNDO_SECONDS: z.coerce.number().int().min(5).max(10).default(8),
});
const env = schema.parse(process.env);
if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET)
  throw new Error("JWT secrets must differ");
env.UPLOAD_DIR = path.resolve(env.UPLOAD_DIR);
module.exports = env;
