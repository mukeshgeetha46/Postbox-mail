const express = require("express");
const { z } = require("zod");
const { pool, transaction } = require("../config/db");
const { route, validate, requireRow, HttpError } = require("../utils/http");
const { email, uuid } = require("../utils/content");
const requireAdmin = require("../middleware/requireAdmin");
const { mailboxUser, assignMailbox } = require("../services/accounts");
const { suspendUser } = require("../sockets");
const { bannerImage, createBanner, getBanner } = require("../services/banners");
const router = express.Router();

const companySchema = z.object({
  name: z.string().trim().min(1).max(100),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .regex(
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
      "Enter a domain such as mk.com",
    ),
});
const idParams = validate(z.object({ id: uuid }), "params");
const mailboxProjection = `b.id,b.company_id,b.email,b.created_at,
  u.id AS user_id,u.name AS user_name,u.role,
  CASE WHEN u.id IS NULL THEN 'unassigned' WHEN u.mail_suspended THEN 'suspended' ELSE 'active' END AS status`;

router.use(requireAdmin);
router.get(
  "/companies",
  route(async (req, res) => {
    const { rows } = await pool.query(`
    SELECT c.*,count(b.id)::int AS mailbox_count,
      count(u.id)::int AS user_count,
      count(u.id) FILTER(WHERE u.mail_suspended)::int AS suspended_count
    FROM companies c LEFT JOIN mailboxes b ON b.company_id=c.id
      LEFT JOIN users u ON u.mailbox_id=b.id
    GROUP BY c.id ORDER BY c.name,c.domain`);
    res.json(rows);
  }),
);
router.post(
  "/companies",
  validate(companySchema),
  route(async (req, res) => {
    const { name, domain } = req.body;
    res
      .status(201)
      .json(
        requireRow(
          await pool.query(
            "INSERT INTO companies(name,domain) VALUES($1,$2) RETURNING *",
            [name, domain],
          ),
        ),
      );
  }),
);
router.get(
  "/companies/:id",
  idParams,
  route(async (req, res) => {
    const company = requireRow(
      await pool.query("SELECT * FROM companies WHERE id=$1", [req.params.id]),
    );
    const { rows: mailboxes } = await pool.query(
      `SELECT ${mailboxProjection} FROM mailboxes b LEFT JOIN users u ON u.mailbox_id=b.id
    WHERE b.company_id=$1 ORDER BY b.email`,
      [company.id],
    );
    res.json({
      company: {
        ...company,
        banner_image: await getBanner(pool, company.banner_id),
      },
      mailboxes,
    });
  }),
);
router.patch(
  "/companies/:id",
  idParams,
  validate(z.object({ name: z.string().trim().min(1).max(100) })),
  route(async (req, res) => {
    res.json(
      requireRow(
        await pool.query(
          "UPDATE companies SET name=$2 WHERE id=$1 RETURNING *",
          [req.params.id, req.body.name],
        ),
      ),
    );
  }),
);
router.put(
  "/companies/:id/banner",
  idParams,
  validate(z.object({ image: bannerImage.nullable() })),
  route(async (req, res) => {
    const company = await transaction(async (db) => {
      requireRow(
        await db.query("SELECT id FROM companies WHERE id=$1 FOR UPDATE", [
          req.params.id,
        ]),
      );
      const bannerId = await createBanner(db, req.body.image);
      return requireRow(
        await db.query(
          "UPDATE companies SET banner_id=$2 WHERE id=$1 RETURNING *",
          [req.params.id, bannerId],
        ),
      );
    });
    res.json({ ...company, banner_image: req.body.image });
  }),
);
router.post(
  "/companies/:id/mailboxes",
  idParams,
  validate(
    z.object({ local_part: z.string().trim().toLowerCase().min(1).max(64) }),
  ),
  route(async (req, res) => {
    const mailbox = await transaction(async (db) => {
      const company = requireRow(
        await db.query("SELECT * FROM companies WHERE id=$1", [req.params.id]),
      );
      const address = email.safeParse(
        req.body.local_part + "@" + company.domain,
      );
      if (!address.success)
        throw new HttpError(
          400,
          "Enter a valid mailbox name before the @ sign",
        );
      const existing = await db.query("SELECT id FROM users WHERE email=$1", [
        address.data,
      ]);
      if (existing.rowCount)
        throw new HttpError(
          409,
          "This email address already belongs to a user",
        );
      return requireRow(
        await db.query(
          "INSERT INTO mailboxes(company_id,email) VALUES($1,$2) RETURNING *",
          [company.id, address.data],
        ),
      );
    });
    res.status(201).json({
      ...mailbox,
      status: "unassigned",
      user_id: null,
      user_name: null,
    });
  }),
);
router.post(
  "/mailboxes/:id/assign",
  idParams,
  validate(mailboxUser),
  route(async (req, res) => {
    res.status(201).json(await assignMailbox(req.params.id, req.body));
  }),
);
router.patch(
  "/mailboxes/:id/status",
  idParams,
  validate(z.object({ suspended: z.boolean() })),
  route(async (req, res) => {
    const user = await transaction(async (db) => {
      const assigned = requireRow(
        await db.query(
          "SELECT u.id,u.role,u.email FROM users u JOIN mailboxes b ON b.id=u.mailbox_id WHERE b.id=$1 FOR UPDATE OF u",
          [req.params.id],
        ),
      );
      if (assigned.role === "admin")
        throw new HttpError(
          400,
          "Administrator access cannot be suspended here",
        );
      await db.query("UPDATE users SET mail_suspended=$2 WHERE id=$1", [
        assigned.id,
        req.body.suspended,
      ]);
      if (req.body.suspended) {
        await db.query("DELETE FROM refresh_tokens WHERE user_id=$1", [
          assigned.id,
        ]);
        // Skip rows currently being delivered; their delivery guard checks the suspended account.
        await db.query(
          `UPDATE emails SET status='failed',scheduled_at=NULL,send_error='Sender mailbox was suspended'
        WHERE id IN (SELECT id FROM emails WHERE sender_id=$1 AND status='queued' FOR UPDATE SKIP LOCKED)`,
          [assigned.id],
        );
      }
      return { ...assigned, mail_suspended: req.body.suspended };
    });
    if (user.mail_suspended) suspendUser(user.id);
    res.json(user);
  }),
);
router.get(
  "/users",
  route(async (req, res) => {
    const { rows } =
      await pool.query(`SELECT u.id,u.name,u.email,u.role,u.created_at,u.mail_suspended,
    u.mailbox_id,c.id AS company_id,c.name AS company_name
    FROM users u LEFT JOIN mailboxes b ON b.id=u.mailbox_id LEFT JOIN companies c ON c.id=b.company_id
    ORDER BY u.created_at DESC,u.email`);
    res.json(rows);
  }),
);

module.exports = router;
