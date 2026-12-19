const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");
const env = require("../config/env");
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const publicUser = (user) => {
  const { password_hash, ...safe } = user;
  return safe;
};
function accessToken(id) {
  return jwt.sign({ sub: id, type: "access" }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.ACCESS_TOKEN_TTL,
  });
}
async function issueTokens(db, user) {
  const expires = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 86400000);
  const refreshToken = jwt.sign(
    { sub: user.id, type: "refresh", jti: crypto.randomUUID() },
    env.JWT_REFRESH_SECRET,
    { expiresIn: Math.floor(env.REFRESH_TOKEN_DAYS * 86400) },
  );
  await db.query(
    "INSERT INTO refresh_tokens(user_id,token,expires_at) VALUES($1,$2,$3)",
    [user.id, hash(refreshToken), expires],
  );
  return {
    user: publicUser(user),
    accessToken: accessToken(user.id),
    refreshToken,
  };
}
function verifyAccess(token) {
  const data = jwt.verify(token, env.JWT_ACCESS_SECRET);
  if (data.type !== "access") throw new Error("Invalid token");
  return data.sub;
}
module.exports = { hash, publicUser, issueTokens, verifyAccess };
