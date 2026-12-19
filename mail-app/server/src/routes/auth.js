const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");
const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");
const { pool, transaction } = require("../config/db");
const env = require("../config/env");
const auth = require("../middleware/auth");
const requireAdmin = require("../middleware/requireAdmin");
const { issueTokens, hash, publicUser } = require("../services/auth");
const { sendExternal, smtpConfigured } = require("../services/smtp");
const { email, cleanHtml } = require("../utils/content");
const { route, validate, HttpError, requireRow } = require("../utils/http");
const {
  password,
  mailboxUser,
  assignMailbox,
} = require("../services/accounts");
const router = express.Router();
const tokenBody = z.object({ refreshToken: z.string().min(1).max(4096) });
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
});
router.post(
  "/register",
  auth,
  requireAdmin,
  limiter,
  validate(mailboxUser.extend({ mailbox_id: z.string().uuid() })),
  route(async (req, res) => {
    res.status(201).json(await assignMailbox(req.body.mailbox_id, req.body));
  }),
);
router.post(
  "/login",
  limiter,
  validate(z.object({ email, password: z.string().min(1).max(72) })),
  route(async (req, res) => {
    const {
      rows: [user],
    } = await pool.query("SELECT * FROM users WHERE email=$1", [
      req.body.email,
    ]);
    if (!user || !(await bcrypt.compare(req.body.password, user.password_hash)))
      throw new HttpError(401, "Invalid email or password");
    const tokens = await transaction(async (db) => {
      const current = requireRow(
        await db.query("SELECT * FROM users WHERE id=$1 FOR SHARE", [user.id]),
      );
      if (current.mail_suspended)
        throw new HttpError(
          403,
          "Mailbox is suspended. Contact your administrator.",
        );
      if (current.password_hash !== user.password_hash)
        throw new HttpError(401, "Invalid email or password");
      return issueTokens(db, current);
    });
    res.json(tokens);
  }),
);
router.post(
  "/refresh",
  validate(tokenBody),
  route(async (req, res) => {
    let payload;
    try {
      payload = jwt.verify(req.body.refreshToken, env.JWT_REFRESH_SECRET);
    } catch {
      throw new HttpError(401, "Refresh token expired");
    }
    if (payload.type !== "refresh")
      throw new HttpError(401, "Invalid refresh token");
    const tokens = await transaction(async (db) => {
      const current = requireRow(
        await db.query("SELECT * FROM users WHERE id=$1 FOR SHARE", [
          payload.sub,
        ]),
      );
      if (current.mail_suspended)
        throw new HttpError(401, "Mailbox is suspended");
      const removed = await db.query(
        "DELETE FROM refresh_tokens WHERE token=$1 AND user_id=$2 AND expires_at>now() RETURNING user_id",
        [hash(req.body.refreshToken), payload.sub],
      );
      if (!removed.rowCount) throw new HttpError(401, "Refresh token invalid");
      return issueTokens(db, current);
    });
    res.json(tokens);
  }),
);
router.post(
  "/logout",
  validate(tokenBody),
  route(async (req, res) => {
    await pool.query("DELETE FROM refresh_tokens WHERE token=$1", [
      hash(req.body.refreshToken),
    ]);
    res.sendStatus(204);
  }),
);
router.get(
  "/me",
  auth,
  route(async (req, res) =>
    res.json(
      publicUser(
        requireRow(
          await pool.query("SELECT * FROM users WHERE id=$1", [req.userId]),
        ),
      ),
    ),
  ),
);
router.patch(
  "/profile",
  auth,
  validate(
    z.object({
      name: z.string().trim().min(1).max(100).optional(),
      avatar_url: z.string().url().max(2048).nullable().optional(),
      signature: z.string().max(10000).optional(),
    }),
  ),
  route(async (req, res) => {
    const user = requireRow(
      await pool.query(
        "UPDATE users SET name=COALESCE($2,name), avatar_url=CASE WHEN $3 THEN $4 ELSE avatar_url END, signature=COALESCE($5,signature) WHERE id=$1 RETURNING *",
        [
          req.userId,
          req.body.name,
          "avatar_url" in req.body,
          req.body.avatar_url,
          req.body.signature === undefined
            ? null
            : cleanHtml(req.body.signature),
        ],
      ),
    );
    res.json(publicUser(user));
  }),
);
router.post(
  "/forgot-password",
  limiter,
  validate(z.object({ email })),
  route(async (req, res) => {
    if (env.MAIL_MODE === "internal")
      throw new HttpError(
        400,
        "Email password recovery is unavailable for internal mailboxes. Contact your Postbox administrator.",
      );
    if (!smtpConfigured)
      throw new HttpError(
        503,
        "Password reset email is unavailable until SMTP is configured",
      );
    const {
      rows: [user],
    } = await pool.query("SELECT * FROM users WHERE email=$1", [
      req.body.email,
    ]);
    if (user) {
      const token = crypto.randomBytes(32).toString("hex");
      await pool.query(
        "INSERT INTO password_resets(user_id,token,expires_at) VALUES($1,$2,now()+interval '30 minutes')",
        [user.id, hash(token)],
      );
      await sendExternal({
        from: env.SMTP_FROM,
        to: user.email,
        subject: "Reset your password",
        text: "Open " + env.CLIENT_URL + "/reset-password?token=" + token,
      });
    }
    res.json({ message: "If the address exists, a reset link will be sent." });
  }),
);
router.post(
  "/reset-password",
  limiter,
  validate(z.object({ token: z.string().length(64), password })),
  route(async (req, res) => {
    const encrypted = await bcrypt.hash(req.body.password, 12);
    await transaction(async (db) => {
      const found = await db.query(
        "DELETE FROM password_resets WHERE token=$1 AND expires_at>now() RETURNING user_id",
        [hash(req.body.token)],
      );
      if (!found.rowCount)
        throw new HttpError(400, "Invalid or expired reset link");
      const id = found.rows[0].user_id;
      await db.query("UPDATE users SET password_hash=$2 WHERE id=$1", [
        id,
        encrypted,
      ]);
      await db.query("DELETE FROM refresh_tokens WHERE user_id=$1", [id]);
      await db.query("DELETE FROM password_resets WHERE user_id=$1", [id]);
    });
    res.sendStatus(204);
  }),
);
router.post(
  "/change-password",
  auth,
  limiter,
  validate(z.object({ currentPassword: z.string().min(1).max(72), password })),
  route(async (req, res) => {
    const tokens = await transaction(async (db) => {
      const user = requireRow(
        await db.query("SELECT * FROM users WHERE id=$1 FOR UPDATE", [
          req.userId,
        ]),
      );
      if (user.mail_suspended) throw new HttpError(403, "Mailbox is suspended");
      if (!(await bcrypt.compare(req.body.currentPassword, user.password_hash)))
        throw new HttpError(400, "Incorrect current password");
      await db.query("UPDATE users SET password_hash=$2 WHERE id=$1", [
        req.userId,
        await bcrypt.hash(req.body.password, 12),
      ]);
      await db.query("DELETE FROM refresh_tokens WHERE user_id=$1", [
        req.userId,
      ]);
      return issueTokens(db, user);
    });
    res.json(tokens);
  }),
);
module.exports = router;
