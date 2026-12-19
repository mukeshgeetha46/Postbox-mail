const { pool, transaction } = require("../config/db");
const { cleanHtml, plainText } = require("../utils/content");
const { HttpError, requireRow } = require("../utils/http");
const { getMail } = require("../models/queries/mail");
const { sendExternal, smtpConfigured } = require("./smtp");
const { selectBanner, getBanner } = require("./banners");
const { notify } = require("../sockets");
const env = require("../config/env");
const path = require("node:path");
const fs = require("node:fs/promises");
const crypto = require("node:crypto");
async function replaceRecipients(db, id, data) {
  await db.query("DELETE FROM email_recipients WHERE email_id=$1", [id]);
  const seen = new Set();
  for (const type of ["to", "cc", "bcc"]) {
    for (const address of data[type]) {
      if (seen.has(address)) continue;
      seen.add(address);
      await db.query(
        `INSERT INTO email_recipients(email_id,user_id,external_email,address,type)
        SELECT $1,u.id,CASE WHEN u.id IS NULL THEN $2 ELSE NULL END,$2,$3 FROM (SELECT 1) x LEFT JOIN users u ON u.email=$2`,
        [id, address, type],
      );
    }
  }
}
async function saveDraft(userId, data, id) {
  return transaction(async (db) => {
    const html = cleanHtml(data.body_html);
    if (id) {
      const existing = requireRow(
        await db.query(
          "SELECT e.banner_id FROM emails e JOIN user_emails m ON m.email_id=e.id AND m.user_id=$2 WHERE e.id=$1 AND e.sender_id=$2 AND e.status IN ('draft','failed') AND m.folder='drafts' FOR UPDATE OF e",
          [id, userId],
        ),
      );
      const banner = await selectBanner(
        db,
        userId,
        data.banner_id,
        existing.banner_id,
      );
      requireRow(
        await db.query(
          `UPDATE emails SET subject=$3,body_html=$4,body_text=$5,status='draft',send_error=NULL,banner_id=$6
        WHERE id=$1 AND sender_id=$2 AND status IN ('draft','failed') AND EXISTS(SELECT 1 FROM user_emails m WHERE m.email_id=emails.id AND m.user_id=$2 AND m.folder='drafts') RETURNING id`,
          [id, userId, data.subject, html, plainText(html), banner],
        ),
      );
    } else {
      const user = requireRow(
        await db.query("SELECT * FROM users WHERE id=$1", [userId]),
      );
      const parent = data.parent_id
        ? await getMail(userId, data.parent_id, db, false)
        : null;
      const banner = await selectBanner(db, userId, data.banner_id);
      const result = await db.query(
        `INSERT INTO emails(sender_id,sender_address,sender_name,subject,body_html,body_text,parent_id,thread_id,banner_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,COALESCE($8,gen_random_uuid()),$9) RETURNING id`,
        [
          userId,
          user.email,
          user.name,
          data.subject,
          html,
          plainText(html),
          parent?.id || null,
          parent?.thread_id || null,
          banner,
        ],
      );
      id = result.rows[0].id;
      await db.query(
        "INSERT INTO user_emails(user_id,email_id,folder,is_read) VALUES($1,$2,'drafts',true)",
        [userId, id],
      );
    }
    await replaceRecipients(db, id, data);
    return getMail(userId, id, db, false);
  });
}
async function resolveDelivery(db, message) {
  const { rows: recipients } = await db.query(
    "SELECT * FROM email_recipients WHERE email_id=$1",
    [message.id],
  );
  if (!recipients.length)
    throw new HttpError(400, "Add at least one recipient");
  const addresses = recipients.map((recipient) => recipient.address);
  // Lock participating accounts until delivery commits, coordinating with suspension.
  const { rows: users } = await db.query(
    "SELECT id,email,mail_suspended FROM users WHERE id=$1 OR email=ANY($2::text[]) ORDER BY id FOR SHARE",
    [message.sender_id, addresses],
  );
  const sender = users.find((user) => user.id === message.sender_id);
  if (!sender || sender.mail_suspended)
    throw new HttpError(403, "Sender mailbox is suspended or unavailable");
  const accounts = new Map(users.map((user) => [user.email, user]));
  const suspended = addresses.filter(
    (address) => accounts.get(address)?.mail_suspended,
  );
  if (suspended.length)
    throw new HttpError(
      400,
      "These mailboxes are suspended: " + suspended.join(", "),
    );
  const unknown = addresses.filter((address) => !accounts.has(address));
  if (unknown.length) {
    const { rows: reserved } = await db.query(
      "SELECT email FROM mailboxes WHERE email=ANY($1::text[])",
      [unknown],
    );
    if (reserved.length)
      throw new HttpError(
        400,
        "These company mailboxes have no assigned user: " +
          reserved.map((row) => row.email).join(", "),
      );
    if (env.MAIL_MODE === "internal")
      throw new HttpError(
        400,
        "These addresses have no Postbox account: " +
          unknown.join(", ") +
          ". Ask the administrator to create their mailboxes first.",
      );
    if (!smtpConfigured)
      throw new HttpError(503, "External SMTP is not configured");
  }
  return recipients.map((recipient) => ({
    ...recipient,
    actual_user_id: accounts.get(recipient.address)?.id || null,
  }));
}
async function queueDraft(userId, id, scheduledAt) {
  if (scheduledAt && Date.parse(scheduledAt) <= Date.now())
    throw new HttpError(400, "Choose a future delivery time");
  const result = await transaction(async (db) => {
    const draft = requireRow(
      await db.query(
        "SELECT e.* FROM emails e JOIN user_emails m ON m.email_id=e.id AND m.user_id=$2 WHERE e.id=$1 AND e.sender_id=$2 AND e.status IN ('draft','failed') AND m.folder='drafts' FOR UPDATE OF e",
        [id, userId],
      ),
    );
    const recipients = await resolveDelivery(db, draft);
    if (env.MAIL_MODE === "internal" && !scheduledAt) {
      // Commit all mailbox copies in this same transaction, so internal Send is immediate.
      const delivery = await dispatchMessage(db, draft, recipients);
      return { mail: await getMail(userId, id, db, false), delivery };
    }
    const deliveryTime = new Date(
      Math.max(
        Date.now() + (env.MAIL_MODE === "smtp" ? env.UNDO_SECONDS * 1000 : 0),
        scheduledAt ? Date.parse(scheduledAt) : 0,
      ),
    );
    await db.query(
      "UPDATE emails SET status='queued',scheduled_at=$2,send_error=NULL WHERE id=$1",
      [draft.id, deliveryTime],
    );
    return { mail: await getMail(userId, id, db, false) };
  });
  if (result.delivery) await notifyDelivery(result.delivery);
  if (result.mail.status === "failed")
    throw new HttpError(400, result.mail.send_error);
  return result.mail;
}
async function undo(userId, id) {
  requireRow(
    await pool.query(
      "UPDATE emails SET status='draft',scheduled_at=NULL WHERE id=$1 AND sender_id=$2 AND status='queued' RETURNING id",
      [id, userId],
    ),
  );
  return getMail(userId, id);
}
async function deliverInternal(db, message, userId) {
  const blocked = await db.query(
    "SELECT 1 FROM blocked_senders WHERE user_id=$1 AND address=$2",
    [userId, message.sender_address],
  );
  const { rows: rules } = await db.query(
    `SELECT * FROM filters WHERE user_id=$1 AND strpos(lower($2),lower(from_contains))>0 AND strpos(lower($3),lower(subject_contains))>0`,
    [userId, message.sender_address, message.subject],
  );
  const folder = blocked.rowCount
    ? "spam"
    : rules.some((rule) => rule.archive)
      ? "archive"
      : "inbox";
  await db.query(
    `INSERT INTO user_emails(user_id,email_id,folder,is_read) VALUES($1,$2,$3,$4)
    ON CONFLICT(user_id,email_id) DO UPDATE SET folder=EXCLUDED.folder,is_read=EXCLUDED.is_read
    WHERE $5 AND user_emails.folder='sent'`,
    [
      userId,
      message.id,
      folder,
      rules.some((rule) => rule.mark_read),
      userId === message.sender_id,
    ],
  );
  for (const rule of rules.filter((rule) => rule.label_id)) {
    await db.query(
      "INSERT INTO email_labels(email_id,label_id,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [message.id, rule.label_id, userId],
    );
  }
  if (
    folder === "spam" ||
    message.is_auto_reply ||
    userId === message.sender_id
  )
    return;
  const user = requireRow(
    await db.query("SELECT * FROM users WHERE id=$1", [userId]),
  );
  const vacation = user.vacation;
  if (
    !vacation.enabled ||
    (vacation.start && Date.parse(vacation.start) > Date.now()) ||
    (vacation.end && Date.parse(vacation.end) < Date.now())
  )
    return;
  if (!message.sender_id && !smtpConfigured) return;
  const allowed = await db.query(
    `INSERT INTO vacation_replies(user_id,address) VALUES($1,$2)
    ON CONFLICT(user_id,address) DO UPDATE SET replied_at=now() WHERE vacation_replies.replied_at<now()-interval '4 days' RETURNING user_id`,
    [userId, message.sender_address],
  );
  if (!allowed.rowCount) return;
  const html = cleanHtml(vacation.message);
  const banner = await selectBanner(db, userId);
  const automatic = requireRow(
    await db.query(
      `INSERT INTO emails(sender_id,sender_address,sender_name,subject,body_html,body_text,parent_id,thread_id,status,scheduled_at,is_auto_reply,banner_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,'queued',now(),true,$9) RETURNING id`,
      [
        userId,
        user.email,
        user.name,
        vacation.subject,
        html,
        plainText(html),
        message.id,
        message.thread_id,
        banner,
      ],
    ),
  );
  await db.query(
    "INSERT INTO user_emails(user_id,email_id,folder,is_read) VALUES($1,$2,'drafts',true)",
    [userId, automatic.id],
  );
  await replaceRecipients(db, automatic.id, {
    to: [message.sender_address],
    cc: [],
    bcc: [],
  });
}
async function dispatchMessage(db, message, validatedRecipients) {
  let recipients;
  try {
    recipients = validatedRecipients || (await resolveDelivery(db, message));
    const external = recipients.filter(
      (recipient) => !recipient.actual_user_id,
    );
    if (external.length) {
      if (env.MAIL_MODE === "internal")
        throw new HttpError(
          400,
          "Recipient account no longer exists in Postbox: " +
            external.map((recipient) => recipient.address).join(", "),
        );
      const { rows: files } = await db.query(
        "SELECT * FROM attachments WHERE email_id=$1",
        [message.id],
      );
      const {
        rows: [parent],
      } = await db.query(
        "SELECT id,message_id,sender_id FROM emails WHERE id=$1",
        [message.parent_id],
      );
      const parentMessageId =
        parent?.message_id ||
        (parent?.sender_id ? "<" + parent.id + "@mail-app.local>" : undefined);
      const banner = await getBanner(db, message.banner_id);
      const bannerPart = banner
        ? /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(banner)
        : null;
      const bannerCid = "banner-" + message.id + "@mail-app.local";
      // Envelope recipients control SMTP delivery while all visible To/Cc remain in headers.
      await sendExternal({
        from: { name: message.sender_name, address: message.sender_address },
        replyTo: message.sender_address,
        envelope: {
          from: env.SMTP_FROM || message.sender_address,
          to: external.map((r) => r.address),
        },
        to: recipients.filter((r) => r.type === "to").map((r) => r.address),
        cc: recipients.filter((r) => r.type === "cc").map((r) => r.address),
        subject: message.subject,
        html:
          (bannerPart
            ? '<p><img src="cid:' +
              bannerCid +
              '" alt="Sender banner" width="600" style="max-width:100%;height:auto"></p>'
            : "") + message.body_html,
        text: message.body_text,
        messageId: "<" + message.id + "@mail-app.local>",
        inReplyTo: parentMessageId,
        references: parentMessageId,
        headers: message.is_auto_reply
          ? { "Auto-Submitted": "auto-replied" }
          : undefined,
        attachments: [
          ...files.map((file) => ({
            filename: file.filename,
            path: path.join(env.UPLOAD_DIR, file.path),
            contentType: file.mime_type,
          })),
          ...(bannerPart
            ? [
                {
                  filename:
                    "banner." +
                    (bannerPart[1] === "image/jpeg"
                      ? "jpg"
                      : bannerPart[1].split("/")[1]),
                  content: Buffer.from(bannerPart[2], "base64"),
                  contentType: bannerPart[1],
                  cid: bannerCid,
                  contentDisposition: "inline",
                },
              ]
            : []),
        ],
      });
    }
  } catch (error) {
    await db.query(
      "UPDATE emails SET status='failed',send_error=$2 WHERE id=$1",
      [message.id, String(error.message).slice(0, 500)],
    );
    return {
      sender: message.sender_id,
      recipients: [],
      id: message.id,
      failed: true,
    };
  }
  await db.query(
    "UPDATE emails SET status='sent',is_draft=false,sent_at=now(),send_error=NULL WHERE id=$1",
    [message.id],
  );
  await db.query(
    "UPDATE user_emails SET folder='sent',is_read=true WHERE user_id=$1 AND email_id=$2",
    [message.sender_id, message.id],
  );
  const internal = [
    ...new Set(recipients.map((r) => r.actual_user_id).filter(Boolean)),
  ];
  for (const id of internal) {
    await db.query(
      "UPDATE email_recipients SET user_id=$2,external_email=NULL WHERE email_id=$1 AND address=(SELECT email FROM users WHERE id=$2)",
      [message.id, id],
    );
    await deliverInternal(db, message, id);
  }
  return { sender: message.sender_id, recipients: internal, id: message.id };
}
async function dispatchNext() {
  const delivery = await transaction(async (db) => {
    const {
      rows: [message],
    } = await db.query(
      "SELECT * FROM emails WHERE status='queued' AND scheduled_at<=now() ORDER BY scheduled_at LIMIT 1 FOR UPDATE SKIP LOCKED",
    );
    if (!message) return null;
    return dispatchMessage(db, message);
  });
  if (!delivery) return false;
  await notifyDelivery(delivery);
  return true;
}
async function notifyDelivery(delivery) {
  await Promise.allSettled([
    notify(delivery.sender, "mail_updated", {
      id: delivery.id,
      failed: delivery.failed,
    }),
    ...delivery.recipients.map((id) =>
      notify(id, "new_mail", { id: delivery.id }),
    ),
  ]);
}
async function cleanOrphans() {
  const files = await transaction(async (db) => {
    const { rows } = await db.query(
      "SELECT id FROM emails e WHERE NOT EXISTS(SELECT 1 FROM user_emails m WHERE m.email_id=e.id) FOR UPDATE",
    );
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const files = await db.query(
      "SELECT path FROM attachments WHERE email_id=ANY($1::uuid[])",
      [ids],
    );
    await db.query("DELETE FROM emails WHERE id=ANY($1::uuid[])", [ids]);
    return files.rows;
  });
  await Promise.all(
    files.map((file) =>
      fs.unlink(path.join(env.UPLOAD_DIR, file.path)).catch((error) => {
        if (error.code !== "ENOENT") console.error(error);
      }),
    ),
  );
}
async function receiveExternal(parsed, addresses) {
  const sender = parsed.from?.value?.[0];
  if (!sender?.address) throw new HttpError(400, "Missing sender");
  const html = cleanHtml(
    parsed.html ||
      "<p>" +
        String(parsed.text || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;") +
        "</p>",
  );
  const files = [];
  const delivered = await transaction(async (db) => {
    const { rows: users } = await db.query(
      "SELECT id,email,mail_suspended FROM users WHERE email=ANY($1::text[]) ORDER BY id FOR SHARE",
      [addresses],
    );
    if (
      !users.length ||
      users.length !== new Set(addresses).size ||
      users.some((user) => user.mail_suspended)
    )
      throw new HttpError(
        400,
        "A local recipient mailbox is suspended or unavailable",
      );
    const replyHeaders = [
      parsed.inReplyTo,
      ...(Array.isArray(parsed.references)
        ? parsed.references
        : [parsed.references]),
    ].filter(Boolean);
    const {
      rows: [parent],
    } = replyHeaders.length
      ? await db.query(
          "SELECT e.id,e.thread_id FROM emails e JOIN user_emails m ON m.email_id=e.id WHERE (e.message_id=ANY($1::text[]) OR ('<'||e.id||'@mail-app.local>')=ANY($1::text[])) AND m.user_id=ANY($2::uuid[]) ORDER BY e.created_at DESC LIMIT 1",
          [replyHeaders, users.map((u) => u.id)],
        )
      : { rows: [] };
    const message = requireRow(
      await db.query(
        `INSERT INTO emails(sender_address,sender_name,subject,body_html,body_text,parent_id,thread_id,is_draft,status,sent_at,message_id,is_auto_reply)
      VALUES($1,$2,$3,$4,$5,$6,COALESCE($7,gen_random_uuid()),false,'sent',now(),$8,$9) RETURNING *`,
        [
          sender.address.toLowerCase(),
          sender.name || sender.address,
          (parsed.subject || "").slice(0, 500),
          html,
          plainText(html),
          parent?.id || null,
          parent?.thread_id || null,
          parsed.messageId || null,
          Boolean(
            parsed.headers?.get("auto-submitted") &&
            parsed.headers.get("auto-submitted") !== "no",
          ),
        ],
      ),
    );
    const to = (parsed.to?.value || [])
      .map((r) => r.address?.toLowerCase())
      .filter(Boolean);
    const cc = (parsed.cc?.value || [])
      .map((r) => r.address?.toLowerCase())
      .filter(Boolean);
    await replaceRecipients(db, message.id, {
      to,
      cc,
      bcc: addresses.filter((a) => !to.includes(a) && !cc.includes(a)),
    });
    for (const attachment of parsed.attachments || []) {
      if (attachment.size > 26214400)
        throw new HttpError(400, "Attachment too large");
      const key = crypto.randomUUID();
      await fs.writeFile(path.join(env.UPLOAD_DIR, key), attachment.content, {
        flag: "wx",
      });
      files.push(key);
      await db.query(
        "INSERT INTO attachments(email_id,filename,path,size,mime_type) VALUES($1,$2,$3,$4,$5)",
        [
          message.id,
          path.basename(attachment.filename || "attachment"),
          key,
          attachment.size,
          attachment.contentType || "application/octet-stream",
        ],
      );
    }
    for (const user of users) await deliverInternal(db, message, user.id);
    return { id: message.id, users };
  }).catch(async (error) => {
    await Promise.allSettled(
      files.map((key) => fs.unlink(path.join(env.UPLOAD_DIR, key))),
    );
    throw error;
  });
  await Promise.allSettled(
    delivered.users.map((user) =>
      notify(user.id, "new_mail", { id: delivered.id }),
    ),
  );
}
module.exports = {
  saveDraft,
  queueDraft,
  undo,
  dispatchNext,
  cleanOrphans,
  receiveExternal,
};
