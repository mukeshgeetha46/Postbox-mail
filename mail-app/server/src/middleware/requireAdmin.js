const { pool } = require("../config/db");
const { route, HttpError } = require("../utils/http");

module.exports = route(async (req, res, next) => {
  const { rows: [user] } = await pool.query(
    "SELECT role FROM users WHERE id=$1",
    [req.userId],
  );
  if (user?.role !== "admin") throw new HttpError(403, "Administrator access required");
  next();
});
