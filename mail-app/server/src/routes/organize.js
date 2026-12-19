const express = require("express");
const { z } = require("zod");
const { parse } = require("csv-parse/sync");
const { stringify } = require("csv-stringify/sync");
const { pool, transaction } = require("../config/db");
const env = require("../config/env");
const { route, validate, requireRow, HttpError } = require("../utils/http");
const { email, uuid, cleanHtml } = require("../utils/content");
const router = express.Router();
const idParams = validate(z.object({ id: uuid }), "params");
const label = z.object({
  name: z.string().trim().min(1).max(80),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#64748b"),
});
const contact = z.object({
  name: z.string().trim().min(1).max(100),
  email,
  phone: z.string().max(40).default(""),
});
const filter = z
  .object({
    from_contains: z.string().trim().max(254).default(""),
    subject_contains: z.string().trim().max(500).default(""),
    label_id: uuid.nullable().default(null),
    archive: z.boolean().default(false),
    mark_read: z.boolean().default(false),
  })
  .refine((data) => data.from_contains || data.subject_contains, {
    message: "Enter a matching condition",
  })
  .refine((data) => data.label_id || data.archive || data.mark_read, {
    message: "Choose an action",
  });
router.get(
  "/labels",
  route(async (req, res) =>
    res.json(
      (
        await pool.query(
          "SELECT * FROM labels WHERE user_id=$1 ORDER BY name",
          [req.userId],
        )
      ).rows,
    ),
  ),
);
router.post(
  "/labels",
  validate(label),
  route(async (req, res) =>
    res
      .status(201)
      .json(
        requireRow(
          await pool.query(
            "INSERT INTO labels(user_id,name,color) VALUES($1,$2,$3) RETURNING *",
            [req.userId, req.body.name, req.body.color],
          ),
        ),
      ),
  ),
);
router.put(
  "/labels/:id",
  idParams,
  validate(label),
  route(async (req, res) =>
    res.json(
      requireRow(
        await pool.query(
          "UPDATE labels SET name=$3,color=$4 WHERE user_id=$1 AND id=$2 RETURNING *",
          [req.userId, req.params.id, req.body.name, req.body.color],
        ),
      ),
    ),
  ),
);
router.delete(
  "/labels/:id",
  idParams,
  route(async (req, res) => {
    requireRow(
      await pool.query(
        "DELETE FROM labels WHERE user_id=$1 AND id=$2 RETURNING id",
        [req.userId, req.params.id],
      ),
    );
    res.sendStatus(204);
  }),
);
router.get(
  "/contacts",
  validate(z.object({ q: z.string().max(254).default("") }), "query"),
  route(async (req, res) => {
    res.json(
      (
        await pool.query(
          "SELECT * FROM contacts WHERE user_id=$1 AND (name ILIKE $2 OR email ILIKE $2) ORDER BY name",
          [req.userId, "%" + req.query.q + "%"],
        )
      ).rows,
    );
  }),
);
router.get(
  "/contacts/suggest",
  validate(z.object({ q: z.string().trim().max(254).default("") }), "query"),
  route(async (req, res) => {
    // Internal delivery accepts only registered mailboxes, so offer the user directory.
    if (env.MAIL_MODE === "internal") {
      const { rows } = await pool.query(
        `SELECT name,email FROM users
         WHERE NOT mail_suspended AND (strpos(lower(name),lower($1))>0 OR strpos(email,lower($1))>0)
         ORDER BY CASE WHEN email=lower($1) THEN 0 ELSE 1 END,
           CASE WHEN id=$2 THEN 1 ELSE 0 END,name,email LIMIT 12`,
        [req.query.q, req.userId],
      );
      return res.json(rows);
    }
    // SMTP mode also suggests saved contacts and previously used addresses.
    res.json(
      (
        await pool.query(
          `SELECT DISTINCT ON(email) name,email FROM (
    SELECT name,email FROM users WHERE NOT mail_suspended
    UNION ALL SELECT name,email FROM contacts WHERE user_id=$1
    UNION ALL SELECT e.sender_name,e.sender_address FROM emails e JOIN user_emails m ON m.email_id=e.id WHERE m.user_id=$1
    UNION ALL SELECT r.address,r.address FROM email_recipients r JOIN emails e ON e.id=r.email_id WHERE e.sender_id=$1
    ) s WHERE name ILIKE $2 OR email ILIKE $2 ORDER BY email LIMIT 10`,
          [req.userId, "%" + req.query.q + "%"],
        )
      ).rows,
    );
  }),
);
router.post(
  "/contacts",
  validate(contact),
  route(async (req, res) =>
    res
      .status(201)
      .json(
        requireRow(
          await pool.query(
            "INSERT INTO contacts(user_id,name,email,phone) VALUES($1,$2,$3,$4) RETURNING *",
            [req.userId, req.body.name, req.body.email, req.body.phone],
          ),
        ),
      ),
  ),
);
router.put(
  "/contacts/:id",
  idParams,
  validate(contact),
  route(async (req, res) =>
    res.json(
      requireRow(
        await pool.query(
          "UPDATE contacts SET name=$3,email=$4,phone=$5 WHERE user_id=$1 AND id=$2 RETURNING *",
          [
            req.userId,
            req.params.id,
            req.body.name,
            req.body.email,
            req.body.phone,
          ],
        ),
      ),
    ),
  ),
);
router.delete(
  "/contacts/:id",
  idParams,
  route(async (req, res) => {
    requireRow(
      await pool.query(
        "DELETE FROM contacts WHERE user_id=$1 AND id=$2 RETURNING id",
        [req.userId, req.params.id],
      ),
    );
    res.sendStatus(204);
  }),
);
router.get(
  "/contacts/export",
  route(async (req, res) => {
    const { rows } = await pool.query(
      "SELECT name,email,phone FROM contacts WHERE user_id=$1 ORDER BY name",
      [req.userId],
    );
    const safe = rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, val]) => [
          key,
          /^[=+\-@\t\r]/.test(val) ? "'" + val : val,
        ]),
      ),
    );
    res
      .attachment("contacts.csv")
      .type("text/csv")
      .send(
        stringify(safe, { header: true, columns: ["name", "email", "phone"] }),
      );
  }),
);
router.post(
  "/contacts/import",
  validate(z.object({ csv: z.string().min(1).max(1000000) })),
  route(async (req, res) => {
    let records;
    try {
      records = parse(req.body.csv, {
        columns: true,
        skip_empty_lines: true,
        bom: true,
        trim: true,
      });
    } catch {
      throw new HttpError(400, "Invalid CSV");
    }
    if (records.length > 5000)
      throw new HttpError(400, "Maximum 5000 contacts");
    const result = z.array(contact).safeParse(records);
    if (!result.success)
      throw new HttpError(
        400,
        "CSV must contain valid name,email,phone columns",
      );
    await transaction(async (db) => {
      for (const row of result.data)
        await db.query(
          "INSERT INTO contacts(user_id,name,email,phone) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,email) DO UPDATE SET name=EXCLUDED.name,phone=EXCLUDED.phone",
          [req.userId, row.name, row.email, row.phone],
        );
    });
    res.json({ imported: records.length });
  }),
);
router.get(
  "/filters",
  route(async (req, res) =>
    res.json(
      (
        await pool.query("SELECT * FROM filters WHERE user_id=$1 ORDER BY id", [
          req.userId,
        ])
      ).rows,
    ),
  ),
);
async function checkLabel(userId, labelId) {
  if (labelId)
    requireRow(
      await pool.query("SELECT id FROM labels WHERE user_id=$1 AND id=$2", [
        userId,
        labelId,
      ]),
    );
}
router.post(
  "/filters",
  validate(filter),
  route(async (req, res) => {
    const d = req.body;
    await checkLabel(req.userId, d.label_id);
    res
      .status(201)
      .json(
        requireRow(
          await pool.query(
            "INSERT INTO filters(user_id,from_contains,subject_contains,label_id,archive,mark_read) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
            [
              req.userId,
              d.from_contains,
              d.subject_contains,
              d.label_id,
              d.archive,
              d.mark_read,
            ],
          ),
        ),
      );
  }),
);
router.put(
  "/filters/:id",
  idParams,
  validate(filter),
  route(async (req, res) => {
    const d = req.body;
    await checkLabel(req.userId, d.label_id);
    res.json(
      requireRow(
        await pool.query(
          "UPDATE filters SET from_contains=$3,subject_contains=$4,label_id=$5,archive=$6,mark_read=$7 WHERE user_id=$1 AND id=$2 RETURNING *",
          [
            req.userId,
            req.params.id,
            d.from_contains,
            d.subject_contains,
            d.label_id,
            d.archive,
            d.mark_read,
          ],
        ),
      ),
    );
  }),
);
router.delete(
  "/filters/:id",
  idParams,
  route(async (req, res) => {
    requireRow(
      await pool.query(
        "DELETE FROM filters WHERE user_id=$1 AND id=$2 RETURNING id",
        [req.userId, req.params.id],
      ),
    );
    res.sendStatus(204);
  }),
);
router.get(
  "/blocked",
  route(async (req, res) =>
    res.json(
      (
        await pool.query(
          "SELECT address FROM blocked_senders WHERE user_id=$1 ORDER BY address",
          [req.userId],
        )
      ).rows.map((row) => row.address),
    ),
  ),
);
router.post(
  "/blocked",
  validate(z.object({ email })),
  route(async (req, res) => {
    await pool.query(
      "INSERT INTO blocked_senders(user_id,address) VALUES($1,$2) ON CONFLICT DO NOTHING",
      [req.userId, req.body.email],
    );
    res.sendStatus(204);
  }),
);
router.delete(
  "/blocked",
  validate(z.object({ email })),
  route(async (req, res) => {
    await pool.query(
      "DELETE FROM blocked_senders WHERE user_id=$1 AND address=$2",
      [req.userId, req.body.email],
    );
    res.sendStatus(204);
  }),
);
const settings = z.object({
  theme: z.enum(["light", "dark", "system"]),
  pageSize: z.number().int().min(10).max(100),
  notifications: z.boolean(),
});
const vacation = z
  .object({
    enabled: z.boolean(),
    subject: z.string().max(500),
    message: z.string().max(500000),
    start: z.string().datetime({ offset: true }).nullable().optional(),
    end: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .refine(
    (data) =>
      !data.start ||
      !data.end ||
      Date.parse(data.start) <= Date.parse(data.end),
    { message: "End date must follow start date" },
  );
router.get(
  "/settings",
  route(async (req, res) =>
    res.json(
      requireRow(
        await pool.query("SELECT settings,vacation FROM users WHERE id=$1", [
          req.userId,
        ]),
      ),
    ),
  ),
);
router.put(
  "/settings",
  validate(settings),
  route(async (req, res) =>
    res.json(
      requireRow(
        await pool.query(
          "UPDATE users SET settings=$2 WHERE id=$1 RETURNING settings",
          [req.userId, JSON.stringify(req.body)],
        ),
      ),
    ),
  ),
);
router.put(
  "/vacation",
  validate(vacation),
  route(async (req, res) =>
    res.json(
      requireRow(
        await pool.query(
          "UPDATE users SET vacation=$2 WHERE id=$1 RETURNING vacation",
          [
            req.userId,
            JSON.stringify({
              ...req.body,
              message: cleanHtml(req.body.message),
            }),
          ],
        ),
      ),
    ),
  ),
);
module.exports = router;
