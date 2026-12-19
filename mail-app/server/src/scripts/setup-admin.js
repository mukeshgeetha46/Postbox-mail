const bcrypt = require("bcryptjs");
const { pool, transaction } = require("../config/db");
const { email } = require("../utils/content");

async function setup() {
  const address = email.parse(process.argv[2] || "");
  const name = (process.argv[3] || "Postbox Administrator").trim();
  await transaction(async (db) => {
    const existing = await db.query(
      "SELECT id FROM users WHERE email=$1 FOR UPDATE",
      [address],
    );
    if (existing.rowCount) {
      await db.query(
        "UPDATE users SET role='admin',mail_suspended=false WHERE id=$1",
        [existing.rows[0].id],
      );
      console.log("Administrator access enabled for", address);
      return;
    }
    const password = process.env.POSTBOX_ADMIN_PASSWORD;
    if (
      !password ||
      password.length < 8 ||
      Buffer.byteLength(password, "utf8") > 72
    ) {
      throw new Error(
        "For a new administrator, set POSTBOX_ADMIN_PASSWORD temporarily to a password of 8 to 72 UTF-8 bytes.",
      );
    }
    if (!name || name.length > 100)
      throw new Error("Enter a valid administrator name.");
    const reserved = await db.query("SELECT id FROM mailboxes WHERE email=$1", [
      address,
    ]);
    if (reserved.rowCount)
      throw new Error(
        "This address is reserved as a company mailbox. Assign its user before promoting it.",
      );
    await db.query(
      "INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,'admin')",
      [name, address, await bcrypt.hash(password, 12)],
    );
    console.log("Administrator account created for", address);
  });
}
setup()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
