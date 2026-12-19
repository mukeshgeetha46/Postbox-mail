const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const request = require("supertest");
const bcrypt = require("bcryptjs");
// Use a dedicated PostgreSQL database. Test users are isolated by unique addresses.
if (!process.env.TEST_DATABASE_URL)
  throw new Error("Set TEST_DATABASE_URL to a dedicated test database");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.JWT_ACCESS_SECRET = "test-access-secret-only-for-test";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-only-for-test";
process.env.NODE_ENV = "test";
process.env.MAIL_MODE = "internal";
process.env.SMTP_HOST = "";
process.env.UPLOAD_DIR = path.join(__dirname, ".test-uploads");
const app = require("../src/app");
const { pool } = require("../src/config/db");
const {
  dispatchNext,
  cleanOrphans,
  receiveExternal,
} = require("../src/services/mail");
const { UPLOAD_DIR } = require("../src/config/env");
let administrator, alice, bob, other;
const companyIds = [],
  mailboxIds = [];
const suffix = crypto.randomUUID();
const adminAddress = "admin-" + suffix + "@mk.com";
const addresses = [
  "alice-" + suffix + "@mk.com",
  "bob-" + suffix + "@mail.com",
  "other-" + suffix + "@custom.test",
];
const password = "TestMail123!";
const bearer = (chain, session) =>
  chain.set("Authorization", "Bearer " + session.accessToken);
beforeAll(async () => {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await pool.query("SELECT 1 FROM users LIMIT 1");
  await pool.query(
    "INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,'admin')",
    ["Test administrator", adminAddress, await bcrypt.hash(password, 12)],
  );
});
afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email=ANY($1::text[])", [
    [...addresses, adminAddress],
  ]);
  await pool.query("DELETE FROM mailboxes WHERE company_id=ANY($1::uuid[])", [
    companyIds,
  ]);
  await pool.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
    companyIds,
  ]);
  await cleanOrphans();
  await pool.end();
});
test("only administrators can create mailboxes; login and token rotation work", async () => {
  const adminLogin = await request(app)
    .post("/api/auth/login")
    .send({ email: adminAddress, password })
    .expect(200);
  administrator = adminLogin.body;
  expect(administrator.user.role).toBe("admin");
  await request(app)
    .post("/api/auth/register")
    .send({ name: "Unauthorized", email: addresses[0], password })
    .expect(401);
  const sessions = [];
  for (let i = 0; i < addresses.length; i++) {
    const [local_part, domain] = addresses[i].split("@");
    const { body: company } = await bearer(
      request(app).post("/api/admin/companies"),
      administrator,
    )
      .send({ name: "Test company " + i, domain })
      .expect(201);
    companyIds.push(company.id);
    const { body: mailbox } = await bearer(
      request(app).post("/api/admin/companies/" + company.id + "/mailboxes"),
      administrator,
    )
      .send({ local_part })
      .expect(201);
    mailboxIds.push(mailbox.id);
    expect(mailbox.status).toBe("unassigned");
    const response = await bearer(
      request(app).post("/api/admin/mailboxes/" + mailbox.id + "/assign"),
      administrator,
    )
      .send({ name: "Test " + i, password, role: "admin" })
      .expect(201);
    expect(response.body.password_hash).toBeUndefined();
    expect(response.body.accessToken).toBeUndefined();
    expect(response.body.role).toBe("user");
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: addresses[i], password })
      .expect(200);
    sessions.push(login.body);
  }
  [alice, bob, other] = sessions;
  const company = await bearer(
    request(app).get("/api/admin/companies/" + companyIds[0]),
    administrator,
  ).expect(200);
  expect(company.body.mailboxes[0].status).toBe("active");
  await bearer(request(app).post("/api/admin/companies"), alice)
    .send({ name: "Forbidden", domain: "forbidden.test" })
    .expect(403);
  expect(alice.user.email).toBe(addresses[0]);
  expect(bob.user.email).toBe(addresses[1]);
  await bearer(request(app).post("/api/auth/register"), alice)
    .send({
      name: "Unauthorized",
      email: "blocked-" + suffix + "@mk.com",
      password,
    })
    .expect(403);
  await bearer(request(app).get("/api/admin/users"), alice).expect(403);
  const directory = await bearer(
    request(app).get("/api/admin/users"),
    administrator,
  ).expect(200);
  expect(directory.body.find((user) => user.email === addresses[1]).role).toBe(
    "user",
  );
  expect(directory.body.every((user) => !("password_hash" in user))).toBe(true);
  await request(app)
    .post("/api/auth/login")
    .send({ email: addresses[0], password: "wrong" })
    .expect(401);
  const login = await request(app)
    .post("/api/auth/login")
    .send({ email: addresses[0], password })
    .expect(200);
  await bearer(request(app).get("/api/auth/me"), login.body).expect(200);
  const rotated = await request(app)
    .post("/api/auth/refresh")
    .send({ refreshToken: login.body.refreshToken })
    .expect(200);
  await request(app)
    .post("/api/auth/refresh")
    .send({ refreshToken: login.body.refreshToken })
    .expect(401);
  await request(app)
    .post("/api/auth/logout")
    .send({ refreshToken: rotated.body.refreshToken })
    .expect(204);
  await request(app)
    .post("/api/auth/refresh")
    .send({ refreshToken: rotated.body.refreshToken })
    .expect(401);
});
test("internal directory finds custom addresses and rejects unknown recipients", async () => {
  const config = await request(app).get("/api/config").expect(200);
  expect(config.body.mailMode).toBe("internal");
  const directory = await bearer(
    request(app).get("/api/contacts/suggest").query({ q: "@mail.com" }),
    alice,
  ).expect(200);
  expect(directory.body).toContainEqual({
    name: bob.user.name,
    email: addresses[1],
  });
  const unknown = "unknown-" + suffix + "@mk.com";
  const pending = await bearer(
    request(app).post("/api/admin/companies/" + companyIds[0] + "/mailboxes"),
    administrator,
  )
    .send({ local_part: "pending-" + suffix })
    .expect(201);
  const unavailable = await bearer(request(app).post("/api/mail/send"), alice)
    .send({ to: [pending.body.email], subject: "Unassigned" })
    .expect(400);
  expect(unavailable.body.error).toContain("no assigned user");
  const draft = await bearer(request(app).post("/api/mail/drafts"), alice)
    .send({ to: [addresses[1], unknown], subject: "Unknown recipient test" })
    .expect(201);
  const response = await bearer(
    request(app).post("/api/mail/drafts/" + draft.body.id + "/send"),
    alice,
  )
    .send({})
    .expect(400);
  expect(response.body.error).toContain(unknown);
  expect(response.body.error).toContain("Postbox account");
  const saved = await bearer(
    request(app).get("/api/mail/" + draft.body.id),
    alice,
  ).expect(200);
  expect(saved.body.status).toBe("draft");
});
test("draft, attachment, delivery, thread permissions, search and bulk actions", async () => {
  const draft = (
    await bearer(request(app).post("/api/mail/drafts"), alice)
      .send({
        to: [addresses[1]],
        bcc: [addresses[2]],
        subject: "Quarterly report",
        body_html: "<p>Budget discussion</p><script>alert(1)</script>",
      })
      .expect(201)
  ).body;
  const uploaded = (
    await bearer(request(app).post("/api/attachments/" + draft.id), alice)
      .attach("file", Buffer.from("report"), "report.txt")
      .expect(201)
  ).body;
  await bearer(request(app).get("/api/attachments/" + uploaded.id), bob).expect(
    404,
  );
  await bearer(
    request(app).post("/api/mail/drafts/" + draft.id + "/send"),
    alice,
  )
    .send({ scheduled_at: new Date(Date.now() + 3600000).toISOString() })
    .expect(202);
  await bearer(
    request(app).post("/api/mail/" + draft.id + "/undo"),
    alice,
  ).expect(200);
  const sent = await bearer(
    request(app).post("/api/mail/drafts/" + draft.id + "/send"),
    alice,
  )
    .send({})
    .expect(200);
  expect(sent.body.status).toBe("sent");
  const inbox = (
    await bearer(
      request(app).get("/api/mail?folder=inbox&q=budget"),
      bob,
    ).expect(200)
  ).body;
  expect(inbox.items.map((item) => item.id)).toContain(draft.id);
  const counts = (
    await bearer(request(app).get("/api/mail/counts"), bob).expect(200)
  ).body;
  expect(counts.inbox).toBe(1);
  expect(counts.all).toBe(1);
  const message = (
    await bearer(request(app).get("/api/mail/" + draft.id), bob).expect(200)
  ).body;
  expect(message.body_html).not.toContain("script");
  expect(message.recipients.some((recipient) => recipient.type === "bcc")).toBe(
    false,
  );
  await bearer(request(app).get("/api/attachments/" + uploaded.id), bob).expect(
    200,
  );
  const reply = (
    await bearer(request(app).post("/api/mail/drafts"), bob)
      .send({
        to: [addresses[0]],
        subject: "Re: Quarterly report",
        parent_id: draft.id,
        body_html: "<p>Thanks</p>",
      })
      .expect(201)
  ).body;
  expect(reply.thread_id).toBe(message.thread_id);
  await bearer(request(app).get("/api/mail/" + reply.id), alice).expect(404);
  const label = (
    await bearer(request(app).post("/api/labels"), bob)
      .send({ name: "Finance", color: "#25654a" })
      .expect(201)
  ).body;
  await bearer(request(app).post("/api/mail/actions/bulk"), bob)
    .send({ ids: [draft.id], action: "label", label_id: label.id })
    .expect(200);
  await bearer(request(app).post("/api/mail/actions/bulk"), bob)
    .send({ ids: [draft.id], action: "read", value: true })
    .expect(200);
  await bearer(request(app).post("/api/mail/actions/bulk"), bob)
    .send({ ids: [draft.id], action: "trash" })
    .expect(200);
  await bearer(request(app).post("/api/mail/actions/bulk"), bob)
    .send({ ids: [draft.id], action: "restore" })
    .expect(200);
  const thread = (
    await bearer(
      request(app).get("/api/mail/" + draft.id + "/thread"),
      bob,
    ).expect(200)
  ).body;
  expect(thread).toHaveLength(2);
  expect(thread[0].is_read).toBe(true);
  expect(thread[0].labels[0].name).toBe("Finance");
});

test("contacts, incoming rules, vacation response, and inbound conversation", async () => {
  await bearer(request(app).post("/api/contacts/import"), alice)
    .send({ csv: "name,email,phone\nJamie,jamie@example.test,5550101" })
    .expect(200);
  const contacts = await bearer(
    request(app).get("/api/contacts?q=jamie"),
    alice,
  ).expect(200);
  expect(contacts.body[0].email).toBe("jamie@example.test");
  await bearer(request(app).get("/api/contacts/export"), alice).expect(200);
  await bearer(request(app).post("/api/filters"), alice)
    .send({
      subject_contains: "Incoming project",
      archive: true,
      mark_read: true,
    })
    .expect(201);
  await bearer(request(app).put("/api/vacation"), alice)
    .send({ enabled: true, subject: "Away", message: "<p>Back soon.</p>" })
    .expect(200);
  const queued = await bearer(request(app).post("/api/mail/send"), bob)
    .send({ to: [addresses[0]], subject: "Incoming project" })
    .expect(200);
  expect(queued.body.status).toBe("sent");
  const delivered = await bearer(
    request(app).get("/api/mail/" + queued.body.id),
    alice,
  ).expect(200);
  expect(delivered.body.folder).toBe("archive");
  expect(delivered.body.is_read).toBe(true);
  expect(await dispatchNext()).toBe(true);
  const automatic = await bearer(
    request(app).get("/api/mail?folder=inbox&subject=Away"),
    bob,
  ).expect(200);
  expect(automatic.body.items[0].is_auto_reply).toBe(true);

  await receiveExternal(
    {
      from: {
        value: [{ address: "external@example.test", name: "External sender" }],
      },
      to: { value: [{ address: addresses[0] }] },
      subject: "External reply",
      text: "An incoming response.",
      messageId: "<external-message@example.test>",
      inReplyTo: "<" + queued.body.id + "@mail-app.local>",
    },
    [addresses[0]],
  );
  const thread = await bearer(
    request(app).get("/api/mail/" + queued.body.id + "/thread"),
    alice,
  ).expect(200);
  expect(
    thread.body.some(
      (message) => message.message_id === "<external-message@example.test>",
    ),
  ).toBe(true);
});

test("mail to your own custom address appears in Inbox and Sent", async () => {
  const queued = await bearer(request(app).post("/api/mail/send"), bob)
    .send({ to: [addresses[1]], subject: "Note to myself" })
    .expect(200);
  for (const folder of ["inbox", "sent"]) {
    const result = await bearer(
      request(app)
        .get("/api/mail")
        .query({ folder, subject: "Note to myself" }),
      bob,
    ).expect(200);
    expect(result.body.items.map((mail) => mail.id)).toContain(queued.body.id);
  }
});

test("scheduled internal messages wait for their chosen delivery time", async () => {
  const future = new Date(Date.now() + 3600000).toISOString();
  const { body: queued } = await bearer(
    request(app).post("/api/mail/send"),
    alice,
  )
    .send({
      to: [addresses[1]],
      subject: "Scheduled note",
      scheduled_at: future,
    })
    .expect(202);
  expect(queued.status).toBe("queued");
  await bearer(request(app).get("/api/mail/" + queued.id), bob).expect(404);
  await pool.query("UPDATE emails SET scheduled_at=now() WHERE id=$1", [
    queued.id,
  ]);
  expect(await dispatchNext()).toBe(true);
  const delivered = await bearer(
    request(app).get("/api/mail/" + queued.id),
    bob,
  ).expect(200);
  expect(delivered.body.status).toBe("sent");
});

test("suspension blocks access and delivery, and reactivation preserves mail", async () => {
  const { body: scheduled } = await bearer(
    request(app).post("/api/mail/send"),
    alice,
  )
    .send({
      to: [addresses[1]],
      subject: "Cancelled scheduled mail",
      scheduled_at: new Date(Date.now() + 3600000).toISOString(),
    })
    .expect(202);
  const statusUrl = "/api/admin/mailboxes/" + mailboxIds[0] + "/status";
  await bearer(request(app).patch(statusUrl), bob)
    .send({ suspended: true })
    .expect(403);
  await bearer(request(app).patch(statusUrl), administrator)
    .send({ suspended: true })
    .expect(200);
  await request(app)
    .post("/api/auth/login")
    .send({ email: addresses[0], password })
    .expect(403);
  await bearer(request(app).get("/api/auth/me"), alice).expect(401);
  await request(app)
    .post("/api/auth/refresh")
    .send({ refreshToken: alice.refreshToken })
    .expect(401);
  await bearer(request(app).post("/api/mail/send"), alice)
    .send({ to: [addresses[1]], subject: "Blocked outgoing" })
    .expect(401);
  const blocked = await bearer(request(app).post("/api/mail/send"), bob)
    .send({ to: [addresses[0]], subject: "Blocked incoming" })
    .expect(400);
  expect(blocked.body.error).toContain("suspended");
  const company = await bearer(
    request(app).get("/api/admin/companies/" + companyIds[0]),
    administrator,
  ).expect(200);
  expect(
    company.body.mailboxes.find((mailbox) => mailbox.id === mailboxIds[0])
      .status,
  ).toBe("suspended");
  const {
    rows: [cancelled],
  } = await pool.query("SELECT status,scheduled_at FROM emails WHERE id=$1", [
    scheduled.id,
  ]);
  expect(cancelled).toEqual({ status: "failed", scheduled_at: null });
  await bearer(request(app).patch(statusUrl), administrator)
    .send({ suspended: false })
    .expect(200);
  const login = await request(app)
    .post("/api/auth/login")
    .send({ email: addresses[0], password })
    .expect(200);
  await bearer(
    request(app).get("/api/mail/" + scheduled.id),
    login.body,
  ).expect(200);
  const sent = await bearer(request(app).post("/api/mail/send"), bob)
    .send({ to: [addresses[0]], subject: "Reactivated" })
    .expect(200);
  await bearer(
    request(app).get("/api/mail/" + sent.body.id),
    login.body,
  ).expect(200);
});

test("company and personal branding can be selected, omitted and kept with sent mail", async () => {
  const companyUrl = "/api/admin/companies/" + companyIds[0] + "/banner";
  const image =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP9sAAAAASUVORK5CYII=";
  await bearer(request(app).put(companyUrl), alice).send({ image }).expect(403);
  await bearer(request(app).put(companyUrl), administrator)
    .send({ image: "data:image/svg+xml;base64,PHN2Zz4=" })
    .expect(400);
  const { body: company } = await bearer(
    request(app).put(companyUrl),
    administrator,
  )
    .send({ image })
    .expect(200);
  const { body: personal } = await bearer(
    request(app).put("/api/branding/personal"),
    alice,
  )
    .send({ image })
    .expect(200);
  const { body: branding } = await bearer(
    request(app).get("/api/branding"),
    alice,
  ).expect(200);
  expect(branding.company_banner_id).toBe(company.banner_id);
  expect(branding.personal_banner_id).toBe(personal.personal_banner_id);
  expect(branding.company_image).toBe(image);
  const { body: bobBranding } = await bearer(
    request(app).get("/api/branding"),
    bob,
  ).expect(200);
  expect(bobBranding.company_banner_id).toBeNull();
  await bearer(request(app).post("/api/mail/send"), bob)
    .send({ to: [addresses[0]], banner_id: company.banner_id })
    .expect(400);
  const send = async (banner_id, subject) => {
    const { body: sent } = await bearer(
      request(app).post("/api/mail/send"),
      alice,
    )
      .send({ to: [addresses[1]], subject, banner_id })
      .expect(200);
    const { body: received } = await bearer(
      request(app).get("/api/mail/" + sent.id),
      bob,
    ).expect(200);
    return received;
  };
  const branded = await send(undefined, "Company banner");
  expect(branded.banner_id).toBe(company.banner_id);
  expect(branded.banner_image).toBe(image);
  const individual = await send(personal.personal_banner_id, "Personal banner");
  expect(individual.banner_id).toBe(personal.personal_banner_id);
  expect((await send(null, "No banner")).banner_image).toBeNull();
  const { body: draft } = await bearer(
    request(app).post("/api/mail/drafts"),
    alice,
  )
    .send({
      to: [addresses[1]],
      subject: "Draft branding",
      banner_id: company.banner_id,
    })
    .expect(201);
  await bearer(request(app).put(companyUrl), administrator)
    .send({ image: null })
    .expect(200);
  const { body: oldDraftBranding } = await bearer(
    request(app).get("/api/branding").query({ draft_id: draft.id }),
    alice,
  ).expect(200);
  expect(oldDraftBranding.saved_banner.id).toBe(company.banner_id);
  await bearer(request(app).put("/api/mail/drafts/" + draft.id), alice)
    .send({
      to: [addresses[1]],
      subject: "Edited draft",
      banner_id: company.banner_id,
    })
    .expect(200);
  const { body: preserved } = await bearer(
    request(app).get("/api/mail/" + branded.id),
    bob,
  ).expect(200);
  expect(preserved.banner_image).toBe(image);
  expect((await send(undefined, "Personal fallback")).banner_id).toBe(
    personal.personal_banner_id,
  );
  await bearer(request(app).put("/api/branding/personal"), alice)
    .send({ image: null })
    .expect(200);
});
