# Postbox

A full-stack internal mail workspace with custom mail addresses, a React interface, PostgreSQL persistence, and real-time updates. SMTP is an optional deployment mode.

## Stack

- React 18, Vite, React Router, Axios, Zustand, Tailwind CSS, TipTap, DOMPurify and Socket.IO client.
- Node.js 22 LTS recommended, Express, pg with parameterized plain SQL migrations, bcryptjs, JWT, Zod, Nodemailer, Multer, sanitize-html, node-cron and Socket.IO.
- PostgreSQL 14+ with pgcrypto, managed through pgAdmin. No ORM is required.

## Project structure

```text
mail-app/
├── .gitignore
├── README.md
├── Postbox.postman_collection.json
├── client/
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   ├── vite.config.js
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   └── src/
│       ├── main.jsx
│       ├── styles.css
│       ├── api/http.js
│       ├── components/
│       │   ├── Common.jsx
│       │   ├── Layout.jsx
│       │   ├── Compose.jsx
│       │   └── Thread.jsx
│       ├── hooks/useRealtime.js
│       ├── pages/
│       │   ├── Auth.jsx
│       │   ├── Admin.jsx
│       │   ├── Mailbox.jsx
│       │   ├── Organize.jsx
│       │   └── Settings.jsx
│       ├── store/
│       │   ├── auth.js
│       │   └── ui.js
│       └── utils/mail.js
└── server/
    ├── .env.example
    ├── package.json
    ├── package-lock.json
    ├── jest.config.cjs
    ├── tests/integration.test.js
    └── src/
        ├── app.js
        ├── index.js
        ├── config/{db,env}.js
        ├── controllers/mail.js
        ├── middleware/{auth,requireAdmin}.js
        ├── models/queries/mail.js
        ├── routes/{auth,mail,attachments,organize,admin}.js
        ├── scripts/setup-admin.js
        ├── services/{auth,mail,smtp,inbound}.js
        ├── sockets/index.js
        ├── utils/{http,content}.js
        └── migrations/
            ├── 001_initial.sql
            ├── 002_message_ids.sql
            ├── 003_user_roles.sql
            ├── 004_companies_mailboxes.sql
            ├── 005_mail_banners.sql
            ├── seed.sql
            └── run.js
```

The backend creates the local uploads directory on startup. npm creates package-lock.json files during installation.

## Local setup on Windows / pgAdmin

### 1. Install prerequisites

Install Node.js 22 LTS, PostgreSQL 14 or newer, and pgAdmin. Check that the PostgreSQL service is running.

### 2. Create the database

1. Open pgAdmin and connect to your local PostgreSQL server.
2. Right-click **Databases → Create → Database**.
3. Set the database name to `mail_app`, select the database owner and save.
4. The account used in DATABASE_URL must be able to create tables and the pgcrypto extension in this database. A dedicated database role is preferred for a deployment.

### 3. Configure and start the backend

In a PowerShell terminal opened in `mail-app`:

```powershell
cd server
Copy-Item .env.example .env
npm install
```

Edit `server/.env`:

```dotenv
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/mail_app
CLIENT_URL=http://localhost:5173
JWT_ACCESS_SECRET=YOUR_RANDOM_ACCESS_SECRET
JWT_REFRESH_SECRET=YOUR_DIFFERENT_RANDOM_REFRESH_SECRET
```

URL-encode special characters in the database password. Generate two independent random secrets with this command, once for each secret:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Run migrations and optionally seed the demo data.

```powershell
npm run migrate
npm run seed
```

Create your first administrator from the server terminal. Choose your own email address and enter the password at the prompt:

```powershell
$securePassword = Read-Host 'Administrator password' -AsSecureString
$env:POSTBOX_ADMIN_PASSWORD = [Net.NetworkCredential]::new('', $securePassword).Password
node src/scripts/setup-admin.js 'admin@mk.com' 'Mail Administrator'
Remove-Item Env:POSTBOX_ADMIN_PASSWORD
npm run dev
```

To promote an existing mailbox instead, run `node src/scripts/setup-admin.js 'existing@mk.com'`. Its password is preserved. This command requires direct access to the backend and database configuration. Public signup is disabled, and only authenticated administrators can create mailboxes.

The migration runner tracks applied migrations in `schema_migrations`. In pgAdmin, refresh the database's public schema tables to inspect the result. The API should return `{"status":"ok"}` at http://localhost:4000/health.

After seeding, sign in as either:

| Email | Password |
|---|---|
| alex@example.test | MailDemo123! |
| jamie@example.test | MailDemo123! |

Use these accounts only for local development. They are ordinary mailboxes.

### 4. Configure and start the frontend

In another PowerShell terminal:

```powershell
cd E:\Mail\mail-app\client
Copy-Item .env.example .env
npm install
npm run dev
```

Open http://localhost:5173 in your browser. Two different browser profiles or an incognito window can be used to sign in as different users and test live internal delivery. The Vite production bundle is built with `npm run build`; configure your web server to serve `dist/index.html` for client-side routes.

### Inbox appearance

The inbox fills the main workspace with a compact message list. Opening a message replaces the list with a full-width reading view and inline quick reply editor. Use the previous and next controls or J/K to move through messages, including across pages. The theme button switches between light lavender and dark violet surfaces.

The icons beside an opened message's subject print the full conversation or open it in a separate reader window. The reader uses the same signed-in account and supports attachment downloads and printing. Print output includes message bodies, sender and recipient information, timestamps, and attachment names.

The color tokens are defined at the top of `client/src/styles.css`.

| Token | Light | Dark |
|---|---|---|
| Sidebar | `#F5EEFB` | `#1C1626` |
| Message list | `#FCF7FD` | `#221B2E` |
| Reading pane | `#F7F0FC` | `#251D32` |
| Primary button | `#6734D1` | `#7544D3` |
| Text | `#191527` | `#F3EDFA` |

## Create and use your own internal email addresses

Postbox defaults to `MAIL_MODE=internal` in the backend `.env`. You can leave all SMTP credentials empty. You do not need to purchase or configure a domain.

1. Sign in with the administrator account at http://localhost:5173/login.
2. Open **Admin companies** in the sidebar and click **Create company**. Enter a company name and domain, such as MK Technologies and `mk.com`.
3. Inside the company, click **Create mailbox**, enter `alice` to reserve `alice@mk.com`, then click **Add user** to assign a name and initial password. Create another mailbox in the same or a different company. Open each user's mailbox in separate browser profiles or incognito windows.
4. Sign in to Alice's mailbox, click Compose and search for Bob by name or address. Send a message.
5. Bob receives the message immediately in Inbox and Alice can find it in Sent. Bob can reply directly to Alice. Open inboxes and threads update automatically in the background.

Companies may use any syntactically valid domain. Each domain and mailbox address is unique within this Postbox database. Administrators create companies, reserve addresses, and assign users. Ordinary users sign in with their assigned address and password. Both sender and recipient must have active accounts. The application reports an unavailable recipient at send time and keeps the draft editable. All mail is delivered through PostgreSQL, including between different custom domains. The browser updates through Socket.IO.

An administrator can suspend an assigned mailbox to block login, incoming mail, and outgoing mail, sign out existing sessions, and cancel scheduled outgoing messages into editable failed drafts. Reactivating the mailbox restores access with the same password and existing messages. Existing ordinary accounts are automatically grouped by domain when migration 004 runs. The administrator can rename these companies.

Internal mail addresses are local account identifiers. Email-based password recovery is unavailable in this mode. Signed-in users can change their passwords in Settings.

### Company and personal mail banners

Open an individual company in **Admin companies** and upload its company mail banner. Users can upload their own image under **Settings → Personal mail banner**. Supported formats are PNG, JPEG and WebP, up to 1 MB. A wide image (for example 1200 × 400 pixels) is recommended.

Compose defaults to the company banner, or the personal banner if the company has none. Use the Banner selector to choose a personal banner or no banner for an individual message. A preview appears above the message body. Drafts retain their selection, and sent messages keep their original banner in the inbox, message window and print view, including after a banner is replaced or removed.

## Optional external SMTP deployment

To enable public email delivery and email password resets in a deployment, explicitly select SMTP mode and configure credentials from a mail provider.

```dotenv
MAIL_MODE=smtp
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=mailer@example.com
SMTP_PASS=provider-app-password
SMTP_FROM=mailer@example.com
```

For port 465 set SMTP_SECURE=true. Use a verified sender address and an SMTP provider authorized to send on your behalf. The app uses the author as Reply-To when sending external mail.

To receive internet mail, register mailboxes using a domain that you control. The optional inbound SMTP service accepts mail addressed to existing users on that domain and persists it, including attachments, subject, text and sanitized HTML.

```dotenv
INBOUND_SMTP_PORT=2525
INBOUND_SMTP_HOST=127.0.0.1
INBOUND_SMTP_DOMAIN=mail.example.com
```

Restart the API. For public delivery, configure your domain's MX records and a trusted SMTP gateway to accept port 25 and forward accepted mail to the listener. The gateway handles TLS, spam screening, authentication checks, message size limits, and network access controls. The built-in listener is intended for a private gateway connection and declines relay destinations. External mail cannot arrive from the internet until the domain and gateway are configured.

## Mail features and delivery behavior

- Drafts save automatically during composition. Draft files are stored with random names and downloaded through authenticated endpoints.
- Ordinary internal sends are delivered in one database transaction immediately when Send is clicked. The Scheduled folder holds future sends, which can be cancelled and edited. The configured undo interval applies to SMTP-mode sends.
- The database-backed worker uses row locks to serialize dispatch. Internal recipient mailboxes, rules, labels and sent status update within a transaction. Failed SMTP sends remain editable in Drafts with an error message. External SMTP acceptance and PostgreSQL commits are separate systems, so a process failure after SMTP acceptance can result in duplicate delivery on retry.
- Mail is shared by reference while folder, read, starred, importance and labels belong to each mailbox owner. Trash is restorable for 30 days. The hourly cleanup removes expired trash, tokens, and attachments whose parent email no longer has mailbox owners.
- Attachments accept common document, image, media, archive and text extensions with a 25 MiB per-file limit. Downloads use Content-Disposition attachment. Images and PDFs can be previewed in the reading pane.
- Filters match sender and subject and may archive, mark read, or assign a label. Blocked-sender messages go to spam. Vacation replies are throttled to one per sender per four days.
- The advanced search includes attachment, date, unread, sender, recipient and subject criteria. Labels are accessible in the sidebar.
- Keyboard shortcuts: C compose, / search, R reply, E archive, # trash, J/K message navigation.

## API and automated tests

Import [Postbox.postman_collection.json](Postbox.postman_collection.json) in Postman. Set the collection's baseUrl if the backend port changes. Use Administrator login before creating a mailbox, or ordinary Login before mail operations. Login captures tokens automatically. Run the create draft request to capture a draft ID. The CSV and file upload requests include sample fields.

For the integration tests, create a separate `mail_app_test` database in pgAdmin. Set the backend database URL temporarily in PowerShell:

```powershell
cd server
$env:TEST_DATABASE_URL = 'postgresql://postgres:YOUR_PASSWORD@localhost:5432/mail_app_test'
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npm run migrate
npm test
Remove-Item Env:DATABASE_URL
Remove-Item Env:TEST_DATABASE_URL
```

The tests create unique users on different custom domains through an administrator account and remove their test records afterward. They exercise administrator-only mailbox creation and listing, rejection of unauthorized account creation, the internal directory, rejection of unregistered recipients, login, refresh rotation, logout, drafts, recipient privacy, upload permissions, internal sending, undo send, search, threads, labels, mailbox actions, contact CSV, filters, vacation replies, and inbound message threading. They do not require SMTP credentials.

## Deployment configuration

Set unique strong JWT secrets, NODE_ENV=production, HTTPS origins and TLS at the reverse proxy. Restrict access to the PostgreSQL database and SMTP gateway, use a persistent uploads directory, and back up the database and attachments together. Password reset and outgoing SMTP require provider credentials. Browser notifications require browser permission and a secure context (localhost works for development).

For a public deployment, provide mail-domain verification, an inbound gateway with SPF/DKIM/DMARC validation, malware scanning for attachments, monitoring and provider-appropriate mail quotas. The included SMTP listener and local file storage support development and controlled deployments.
