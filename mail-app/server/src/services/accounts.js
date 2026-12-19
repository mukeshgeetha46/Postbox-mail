const bcrypt = require("bcryptjs");
const { z } = require("zod");
const { transaction } = require("../config/db");
const { HttpError, requireRow } = require("../utils/http");

const password = z
  .string()
  .min(8)
  .max(72)
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
    message: "Password may contain at most 72 UTF-8 bytes",
  });
const mailboxUser = z.object({
  name: z.string().trim().min(1).max(100),
  password,
});

async function assignMailbox(mailboxId, credentials) {
  const passwordHash = await bcrypt.hash(credentials.password, 12);
  return transaction(async (db) => {
    const mailbox = requireRow(
      await db.query("SELECT id,email FROM mailboxes WHERE id=$1 FOR UPDATE", [
        mailboxId,
      ]),
    );
    const assigned = await db.query(
      "SELECT id FROM users WHERE mailbox_id=$1",
      [mailboxId],
    );
    if (assigned.rowCount)
      throw new HttpError(409, "This mailbox already has an assigned user");
    return requireRow(
      await db.query(
        "INSERT INTO users(name,email,password_hash,mailbox_id,role) VALUES($1,$2,$3,$4,'user') RETURNING id,name,email,role,mailbox_id,mail_suspended,created_at",
        [credentials.name, mailbox.email, passwordHash, mailbox.id],
      ),
    );
  });
}

module.exports = { password, mailboxUser, assignMailbox };
