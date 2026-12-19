const express = require("express");
const multer = require("multer");
const path = require("node:path");
const fs = require("node:fs/promises");
const crypto = require("node:crypto");
const { z } = require("zod");
const { pool, transaction } = require("../config/db");
const env = require("../config/env");
const { uuid } = require("../utils/content");
const { route, requireRow, HttpError, validate } = require("../utils/http");
const router = express.Router();
const params = validate(z.object({ id: uuid }), "params");
const permitted = new Set([
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".txt",
  ".csv",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".zip",
  ".mp3",
  ".mp4",
  ".wav",
  ".json",
  ".md",
  ".odt",
  ".ods",
]);
const prohibitedMime = new Set([
  "text/html",
  "application/xhtml+xml",
  "application/javascript",
  "text/javascript",
  "application/x-msdownload",
  "application/x-executable",
  "image/svg+xml",
]);
const upload = multer({
  storage: multer.diskStorage({
    destination: env.UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomUUID()),
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const allowed =
      permitted.has(path.extname(file.originalname).toLowerCase()) &&
      !prohibitedMime.has(file.mimetype.toLowerCase());
    cb(
      allowed ? null : new HttpError(400, "File type is not permitted"),
      allowed,
    );
  },
});
async function editable(db, userId, id) {
  requireRow(
    await db.query(
      "SELECT e.id FROM emails e JOIN user_emails m ON m.email_id=e.id AND m.user_id=$1 WHERE e.id=$2 AND e.sender_id=$1 AND e.status IN ('draft','failed') AND m.folder='drafts' FOR UPDATE OF e",
      [userId, id],
    ),
  );
}
router.post(
  "/:id",
  params,
  route(async (req, res, next) => {
    await editable(pool, req.userId, req.params.id);
    next();
  }),
  upload.single("file"),
  route(async (req, res) => {
    if (!req.file) throw new HttpError(400, "Select a file");
    try {
      const row = await transaction(async (db) => {
        await editable(db, req.userId, req.params.id);
        return requireRow(
          await db.query(
            "INSERT INTO attachments(email_id,filename,path,size,mime_type) VALUES($1,$2,$3,$4,$5) RETURNING id,filename,size,mime_type",
            [
              req.params.id,
              path.basename(req.file.originalname),
              req.file.filename,
              req.file.size,
              req.file.mimetype,
            ],
          ),
        );
      });
      res.status(201).json(row);
    } catch (error) {
      await fs.unlink(req.file.path).catch(() => {});
      throw error;
    }
  }),
);
router.get(
  "/:id",
  params,
  route(async (req, res) => {
    const file = requireRow(
      await pool.query(
        "SELECT a.* FROM attachments a JOIN user_emails m ON m.email_id=a.email_id WHERE a.id=$1 AND m.user_id=$2",
        [req.params.id, req.userId],
      ),
    );
    res.download(path.join(env.UPLOAD_DIR, file.path), file.filename);
  }),
);
router.delete(
  "/:id",
  params,
  route(async (req, res) => {
    const file = await transaction(async (db) => {
      const item = requireRow(
        await db.query("SELECT * FROM attachments WHERE id=$1", [
          req.params.id,
        ]),
      );
      await editable(db, req.userId, item.email_id);
      return requireRow(
        await db.query("DELETE FROM attachments WHERE id=$1 RETURNING *", [
          req.params.id,
        ]),
      );
    });
    await fs.unlink(path.join(env.UPLOAD_DIR, file.path)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    res.sendStatus(204);
  }),
);
module.exports = router;
