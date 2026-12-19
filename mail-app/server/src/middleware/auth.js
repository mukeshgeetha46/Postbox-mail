const { verifyAccess } = require("../services/auth");
const { pool } = require("../config/db");
const { HttpError, route } = require("../utils/http");
module.exports = route(async (req, res, next) => {
  try {
    const [scheme, token] = (req.headers.authorization || "").split(" ");
    if (scheme !== "Bearer" || !token) throw new Error("Missing token");
    req.userId = verifyAccess(token);
  } catch {
    throw new HttpError(401, "Authentication required");
  }
  const active = await pool.query(
    "SELECT id FROM users WHERE id=$1 AND NOT mail_suspended",
    [req.userId],
  );
  if (!active.rowCount)
    throw new HttpError(401, "Mailbox is suspended or unavailable");
  next();
});
