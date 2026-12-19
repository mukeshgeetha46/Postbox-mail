const { pool } = require("../../config/db");
const { requireRow } = require("../../utils/http");
const projection = `e.*, m.folder,m.previous_folder,m.is_read,m.is_starred,m.is_important,m.snoozed_until,
  COALESCE((SELECT json_agg(json_build_object('address',r.address,'type',r.type))
    FROM email_recipients r WHERE r.email_id=e.id AND (r.type<>'bcc' OR e.sender_id=m.user_id OR r.user_id=m.user_id)),'[]') AS recipients,
  COALESCE((SELECT json_agg(json_build_object('id',a.id,'filename',a.filename,'size',a.size,'mime_type',a.mime_type))
    FROM attachments a WHERE a.email_id=e.id),'[]') AS attachments,
  COALESCE((SELECT json_agg(json_build_object('id',l.id,'name',l.name,'color',l.color))
    FROM email_labels el JOIN labels l ON l.id=el.label_id WHERE el.email_id=e.id AND el.user_id=m.user_id),'[]') AS labels`;
const bannerProjection =
  ", (SELECT image FROM mail_banners WHERE id=e.banner_id) AS banner_image";
async function getMail(userId, id, db = pool, includeBanner = true) {
  return requireRow(
    await db.query(
      `SELECT ${projection}${includeBanner ? bannerProjection : ""} FROM user_emails m JOIN emails e ON e.id=m.email_id WHERE m.user_id=$1 AND e.id=$2`,
      [userId, id],
    ),
  );
}
async function getThread(userId, id) {
  const mail = await getMail(userId, id, pool, false);
  const { rows } = await pool.query(
    `SELECT ${projection}${bannerProjection} FROM user_emails m JOIN emails e ON e.id=m.email_id WHERE m.user_id=$1 AND e.thread_id=$2 ORDER BY COALESCE(e.sent_at,e.created_at)`,
    [userId, mail.thread_id],
  );
  return rows;
}
async function listMail(userId, filters) {
  const params = [userId];
  const where = ["m.user_id=$1"];
  const bind = (value) => {
    params.push(value);
    return "$" + params.length;
  };
  const folder = filters.folder;
  if (folder === "starred")
    where.push("m.is_starred AND m.folder NOT IN ('trash','spam')");
  else if (folder === "important")
    where.push("m.is_important AND m.folder NOT IN ('trash','spam')");
  else if (folder === "snoozed") where.push("m.snoozed_until>now()");
  else if (folder === "all")
    where.push("m.folder NOT IN ('trash','spam','drafts')");
  else if (folder === "scheduled")
    where.push("m.folder='drafts' AND e.status='queued'");
  else if (folder === "drafts")
    where.push("m.folder='drafts' AND e.status<>'queued'");
  else if (folder === "sent")
    where.push(
      "(m.folder='sent' OR (m.folder='inbox' AND e.sender_id=m.user_id AND e.status='sent' AND EXISTS(SELECT 1 FROM email_recipients r WHERE r.email_id=e.id AND r.user_id=m.user_id)))",
    );
  else where.push("m.folder=" + bind(folder));
  if (folder === "inbox")
    where.push("(m.snoozed_until IS NULL OR m.snoozed_until<=now())");
  if (filters.q)
    where.push(
      "to_tsvector('simple',e.subject || ' ' || e.body_text) @@ websearch_to_tsquery('simple'," +
        bind(filters.q) +
        ")",
    );
  if (filters.from)
    where.push("e.sender_address ILIKE " + bind("%" + filters.from + "%"));
  if (filters.to)
    where.push(
      "EXISTS(SELECT 1 FROM email_recipients r WHERE r.email_id=e.id AND (r.type<>'bcc' OR e.sender_id=m.user_id OR r.user_id=m.user_id) AND r.address ILIKE " +
        bind("%" + filters.to + "%") +
        ")",
    );
  if (filters.subject)
    where.push("e.subject ILIKE " + bind("%" + filters.subject + "%"));
  if (filters.attachment)
    where.push("EXISTS(SELECT 1 FROM attachments a WHERE a.email_id=e.id)");
  if (filters.unread) where.push("NOT m.is_read");
  if (filters.after)
    where.push("COALESCE(e.sent_at,e.created_at)>=" + bind(filters.after));
  if (filters.before)
    where.push("COALESCE(e.sent_at,e.created_at)<" + bind(filters.before));
  if (filters.label)
    where.push(
      "EXISTS(SELECT 1 FROM email_labels el WHERE el.email_id=e.id AND el.user_id=m.user_id AND el.label_id=" +
        bind(filters.label) +
        ")",
    );
  const base =
    " FROM user_emails m JOIN emails e ON e.id=m.email_id WHERE " +
    where.join(" AND ");
  const count = await pool.query(
    "SELECT count(*)::int AS total" + base,
    params,
  );
  const limit = bind(filters.limit);
  const offset = bind((filters.page - 1) * filters.limit);
  const order = filters.sort === "oldest" ? "ASC" : "DESC";
  const { rows } = await pool.query(
    `SELECT ${projection}${base} ORDER BY COALESCE(e.sent_at,e.created_at) ${order},e.id ${order} LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  return {
    items: rows,
    total: count.rows[0].total,
    page: filters.page,
    limit: filters.limit,
  };
}
async function counts(userId) {
  const {
    rows: [row],
  } = await pool.query(
    `SELECT
    count(*) FILTER(WHERE folder='inbox' AND NOT is_read AND (snoozed_until IS NULL OR snoozed_until<=now()))::int AS inbox,
    count(*) FILTER(WHERE (folder='sent' OR (folder='inbox' AND sender_id=m.user_id AND status='sent' AND EXISTS(SELECT 1 FROM email_recipients r WHERE r.email_id=e.id AND r.user_id=m.user_id))) AND NOT is_read)::int AS sent,
    count(*) FILTER(WHERE folder='drafts' AND status<>'queued' AND NOT is_read)::int AS drafts,
    count(*) FILTER(WHERE folder='drafts' AND status='queued' AND NOT is_read)::int AS scheduled,
    count(*) FILTER(WHERE folder='spam' AND NOT is_read)::int AS spam,
    count(*) FILTER(WHERE folder='trash' AND NOT is_read)::int AS trash,
    count(*) FILTER(WHERE folder='archive' AND NOT is_read)::int AS archive,
    count(*) FILTER(WHERE is_starred AND folder NOT IN ('trash','spam') AND NOT is_read)::int AS starred,
    count(*) FILTER(WHERE is_important AND folder NOT IN ('trash','spam') AND NOT is_read)::int AS important,
    count(*) FILTER(WHERE folder NOT IN ('trash','spam','drafts') AND NOT is_read)::int AS "all",
    count(*) FILTER(WHERE snoozed_until>now() AND NOT is_read)::int AS snoozed
    FROM user_emails m JOIN emails e ON e.id=m.email_id WHERE m.user_id=$1`,
    [userId],
  );
  return row;
}
module.exports = { getMail, getThread, listMail, counts };
