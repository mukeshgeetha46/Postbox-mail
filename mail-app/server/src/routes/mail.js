const express = require("express");
const { z } = require("zod");
const { pool, transaction } = require("../config/db");
const { route, validate, requireRow, HttpError } = require("../utils/http");
const { email, uuid } = require("../utils/content");
const controller = require("../controllers/mail");
const { cleanOrphans } = require("../services/mail");
const { notify } = require("../sockets");
const router = express.Router();
const folders = ["inbox", "sent", "drafts", "spam", "trash", "archive"];
const views = [
  ...folders,
  "starred",
  "important",
  "all",
  "scheduled",
  "snoozed",
];
const draftSchema = z.object({
  to: z.array(email).max(100).default([]),
  cc: z.array(email).max(100).default([]),
  bcc: z.array(email).max(100).default([]),
  subject: z.string().max(500).default(""),
  body_html: z.string().max(500000).default(""),
  parent_id: uuid.optional(),
  banner_id: uuid.nullable().optional(),
});
const idParams = validate(z.object({ id: uuid }), "params");
const dateTime = z.string().datetime({ offset: true });
const flag = z
  .enum(["true", "false"])
  .transform((value) => value === "true")
  .optional();
const search = z.object({
  folder: z.enum(views).default("inbox"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.enum(["newest", "oldest"]).default("newest"),
  q: z.string().max(300).optional(),
  from: z.string().max(254).optional(),
  to: z.string().max(254).optional(),
  subject: z.string().max(500).optional(),
  attachment: flag,
  unread: flag,
  after: dateTime.optional(),
  before: dateTime.optional(),
  label: uuid.optional(),
});
router.get("/", validate(search, "query"), route(controller.list));
router.get("/counts", route(controller.unreadCounts));
router.post("/drafts", validate(draftSchema), route(controller.createDraft));
router.post(
  "/send",
  validate(draftSchema.extend({ scheduled_at: dateTime.optional() })),
  route(controller.send),
);
router.put(
  "/drafts/:id",
  idParams,
  validate(draftSchema),
  route(controller.updateDraft),
);
router.delete(
  "/drafts/:id",
  idParams,
  route(async (req, res) => {
    await transaction(async (db) => {
      requireRow(
        await db.query(
          "SELECT id FROM emails WHERE id=$1 AND sender_id=$2 AND status IN ('draft','failed') FOR UPDATE",
          [req.params.id, req.userId],
        ),
      );
      await db.query(
        "DELETE FROM user_emails WHERE user_id=$1 AND email_id=$2",
        [req.userId, req.params.id],
      );
    });
    await cleanOrphans();
    res.sendStatus(204);
  }),
);
router.post(
  "/drafts/:id/send",
  idParams,
  validate(z.object({ scheduled_at: dateTime.optional() })),
  route(controller.sendDraft),
);
router.post("/:id/undo", idParams, route(controller.undoSend));
router.get("/:id/thread", idParams, route(controller.thread));
router.get("/:id", idParams, route(controller.detail));
const action = z
  .object({
    ids: z.array(uuid).min(1).max(200),
    action: z.enum([
      "read",
      "star",
      "important",
      "move",
      "trash",
      "restore",
      "delete",
      "snooze",
      "unsnooze",
      "label",
      "unlabel",
    ]),
    value: z.boolean().optional(),
    folder: z.enum(folders).optional(),
    until: dateTime.optional(),
    label_id: uuid.optional(),
  })
  .superRefine((data, ctx) => {
    if (
      ["read", "star", "important"].includes(data.action) &&
      typeof data.value !== "boolean"
    )
      ctx.addIssue({ code: "custom", message: "value is required" });
    if (data.action === "move" && !data.folder)
      ctx.addIssue({ code: "custom", message: "folder is required" });
    if (
      data.action === "snooze" &&
      (!data.until || Date.parse(data.until) <= Date.now())
    )
      ctx.addIssue({ code: "custom", message: "Future snooze time required" });
    if (["label", "unlabel"].includes(data.action) && !data.label_id)
      ctx.addIssue({ code: "custom", message: "label_id required" });
  });
router.post(
  "/actions/bulk",
  validate(action),
  route(async (req, res) => {
    const { ids, action, value, folder, until, label_id } = req.body;
    const args = [req.userId, ids];
    await transaction(async (db) => {
      const owned = await db.query(
        "SELECT m.email_id,m.folder,e.status FROM user_emails m JOIN emails e ON e.id=m.email_id WHERE m.user_id=$1 AND m.email_id=ANY($2::uuid[]) FOR UPDATE OF e,m",
        args,
      );
      if (owned.rowCount !== new Set(ids).size)
        throw new HttpError(404, "One or more messages not found");
      const where = " WHERE user_id=$1 AND email_id=ANY($2::uuid[])";
      const columns = {
        read: "is_read",
        star: "is_starred",
        important: "is_important",
      };
      if (columns[action])
        await db.query(
          "UPDATE user_emails SET " + columns[action] + "=$3" + where,
          [...args, value],
        );
      else if (action === "delete") {
        if (owned.rows.some((row) => row.folder !== "trash"))
          throw new HttpError(400, "Move messages to trash first");
        await db.query("DELETE FROM user_emails" + where, args);
      } else if (action === "move" || action === "trash") {
        const target = action === "trash" ? "trash" : folder;
        if (target === "drafts" || target === "sent")
          throw new HttpError(
            400,
            "This folder is assigned by sending or drafting",
          );
        if (
          owned.rows.some((row) =>
            ["draft", "failed", "queued"].includes(row.status),
          ) &&
          target !== "trash"
        )
          throw new HttpError(400, "Drafts can only be moved to trash");
        if (target === "trash")
          await db.query(
            "UPDATE emails SET status='draft',scheduled_at=NULL WHERE sender_id=$1 AND id=ANY($2::uuid[]) AND status='queued'",
            args,
          );
        await db.query(
          "UPDATE user_emails SET previous_folder=CASE WHEN $3='trash' AND folder<>'trash' THEN folder ELSE previous_folder END,folder=$3,deleted_at=CASE WHEN $3='trash' THEN COALESCE(deleted_at,now()) ELSE NULL END,snoozed_until=NULL" +
            where,
          [...args, target],
        );
      } else if (action === "restore") {
        await db.query(
          "UPDATE user_emails SET folder=CASE WHEN folder='spam' THEN 'inbox' ELSE COALESCE(previous_folder,'inbox') END,deleted_at=NULL,previous_folder=NULL" +
            where +
            " AND folder IN ('trash','spam')",
          args,
        );
      } else if (action === "snooze" || action === "unsnooze") {
        await db.query("UPDATE user_emails SET snoozed_until=$3" + where, [
          ...args,
          action === "snooze" ? until : null,
        ]);
      } else {
        requireRow(
          await db.query("SELECT id FROM labels WHERE user_id=$1 AND id=$2", [
            req.userId,
            label_id,
          ]),
        );
        if (action === "label")
          await db.query(
            "INSERT INTO email_labels(user_id,email_id,label_id) SELECT $1,unnest($2::uuid[]),$3 ON CONFLICT DO NOTHING",
            [...args, label_id],
          );
        else
          await db.query(
            "DELETE FROM email_labels" + where + " AND label_id=$3",
            [...args, label_id],
          );
      }
    });
    if (action === "delete") await cleanOrphans();
    await notify(req.userId, action === "read" ? "mail_read" : "mail_updated", {
      ids,
    });
    res.json({ updated: ids.length });
  }),
);
router.delete(
  "/actions/trash",
  route(async (req, res) => {
    await pool.query(
      "DELETE FROM user_emails WHERE user_id=$1 AND folder='trash'",
      [req.userId],
    );
    await cleanOrphans();
    await notify(req.userId, "mail_updated");
    res.sendStatus(204);
  }),
);
module.exports = router;
