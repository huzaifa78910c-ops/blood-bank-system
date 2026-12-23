# File guide

What each major file and folder is for. Updated at every milestone.

## Root

| Path | Purpose |
| --- | --- |
| `package.json` | npm workspaces (shared, server, client) and the top-level commands: `dev`, `build`, `start`, `test`, `db:setup`, `typecheck`. |
| `README.md` | Project overview and quick start. |
| `docs/SETUP_WINDOWS.md` | Step-by-step install and run guide for Windows localhost. |
| `docs/TRACEABILITY.md` | Requirements traceability and progress checklist (FR-01..FR-17, NFR-01..NFR-08). |
| `docs/DEMO_DATA.md` | `npm run db:demo`: what sample data it adds and the demo accounts (password `Demo@12345`). |
| `ops/sql/create-database.sql` | One-time MySQL setup: the one database `bbms`, the app user, permission to create and delete the temporary databases `bbms_tmp_*`, trigger and backup permissions. Removes the extra databases of older versions. |
| `ops/windows/run-server.ps1` | NFR-03 supervisor: runs the server and restarts it within 5 s if it stops; logs to `server/logs/`. |
| `ops/windows/install-tasks.ps1` | Registers Task Scheduler jobs: server at start-up, health check every 5 min, backup daily 02:00. `-Uninstall` removes them. |
| `ops/windows/health-check.ps1` | Calls `/api/health` and appends UP / DEGRADED / DOWN to `server/logs/uptime.log`. |
| `ops/windows/uptime-report.ps1` | Availability percentage from the uptime log against the 99.5% target. |
| `ops/windows/backup.ps1` | Runs `npm run backup` for the scheduled task. |
| `eslint.config.mjs` | NFR-07 lint rules (type-aware TypeScript, React hooks). |
| `.prettierrc.json` | Editor formatting settings. |
| `docs/NFR_VERIFICATION.md` | How each NFR was tested, with measured results and the manual browser checklist. |
| `docs/CODING_STANDARD.md` | Architecture layers, how to add a feature, code rules. |

Hosting files (root): `Dockerfile` builds the app image for Railway or any Docker host and starts it with `npm run start:hosted`; `.dockerignore` keeps secrets, `node_modules` and build output out of the image. Guide: `docs/DEPLOY_RAILWAY.md`.

## packages/shared (used by both server and client)

| Path | Purpose |
| --- | --- |
| `src/constants.ts` | Single source of truth for blood groups, compatibility matrix, role codes, statuses, urgency levels and default settings from the SRS. |
| `src/schemas.ts` | Zod validation rules shared by API and web app (registration, login, users, hospitals, settings, audit filters, donor profile). |
| `src/eligibility.ts` | FR-04 eligibility rules as one pure function (age, weight, interval, screening, next eligible date). |
| `src/index.ts` | Re-exports both files. |

## server (Express API, TypeScript)

| Path | Purpose |
| --- | --- |
| `.env.example` | Template for `server/.env` (database, session secret, first admin, HTTPS files, hosting options: MYSQL_URL, TRUST_PROXY, MAIL_DRIVER/BREVO_API_KEY). |
| `src/server.ts` | Entry point. Starts the web server, session purge and expiry job; logs unhandled rejections and exits on uncaught exceptions so the supervisor restarts it. |
| `src/lib/httpServer.ts` | Creates the HTTP server, or HTTPS with TLS 1.3 only (and HSTS) when certificate files are set. |
| `scripts/backup.ts` | NFR-06 `npm run backup`: one backup now from the command line (same engine as the Backups page). |
| `scripts/restore.ts` | NFR-06 `npm run restore`: drill into a temporary database (`bbms_tmp_check`, deleted afterwards) with row-count comparison, or `--into bbms --yes` for real recovery. Prints the time taken. |
| `src/lib/mysqlTools.ts` | Finds `mysqldump` / `mysql` (MYSQL_BIN_DIR, PATH, or the MySQL Server folder in Program Files). |
| `src/lib/scratchDb.ts` | Creates and deletes the temporary databases (`bbms_tmp_test`, `bbms_tmp_check`, `bbms_tmp_perf`); refuses any other name, so it can never delete `bbms`. |
| `scripts/perf.ts` | NFR-01 `npm run perf`: creates `bbms_tmp_perf`, seeds it, starts a second API on port 4100, runs the load test, then stops it and deletes the database. |
| `scripts/perf-seed.ts` | NFR-01 test data for `bbms_tmp_perf` only: 5,000 donors, 20,000 units, 3,000 requests, 20 staff accounts. |
| `scripts/loadtest.ts` | NFR-01 load test: 100 concurrent users, p50/p95/p99 per request type against the SRS limits. |
| `tests/m7.nfr.test.ts` | NFR tests: TLS versions, bcrypt cost, headers and cookies, role x endpoint matrix, audit trail, response times. |
| `src/app.ts` | Builds the Express app: security headers (Helmet), JSON parsing, API routes, serves the built web app, error handling. |
| `src/config/env.ts` | Loads and validates `server/.env`; stops with a clear message if a setting is wrong. |
| `src/db/knex.ts` | The database connection pool (Knex + mysql2). |
| `src/db/schema.ts` | Creates the 11 tables, their CHECK rules and the triggers that make `audit_logs` append-only, in one file. See `docs/DATABASE.md`. |
| `src/db/seed.ts` | Seeds settings, the minimum stock level per blood group and the first System Admin. Safe to re-run. |
| `src/db/cli.ts` | `db:migrate` (create the tables if missing), `db:seed`, `db:demo` commands. |
| `src/db/demo-data.ts` | `npm run db:demo`: realistic sample data for every table, built by replaying the app's rules (eligibility, screening, expiry, compatible earliest-expiry issue). Skips if already loaded. |
| `src/lib/errors.ts` | `AppError` with HTTP status and error code. |
| `src/lib/password.ts` | bcrypt hashing (cost 12). |
| `src/lib/audit.ts` | Audit log writer; strips passwords and tokens before saving. |
| `src/lib/mailer.ts` | Email: SMTP (Mailpit locally) or the Brevo HTTPS API when hosted (`MAIL_DRIVER`); test outbox in tests. |
| `src/lib/sms.ts` | SMS sender for donor alerts. `SMS_DRIVER=log` writes each SMS to `server/logs/sms.log` (no gateway needed). |
| `src/lib/notify.ts` | Writes in-app notifications in the caller's transaction and sends best-effort email copies. |
| `src/lib/settings.ts` | Reads the `settings` table with a 30-second cache; minimum stock levels and the organisation name. |
| `src/lib/history.ts` | Writes unit and request status changes to `audit_logs` and reads them back as the status timeline. |
| `src/types/express.d.ts` | Adds `req.user` and session fields to the Express types. |
| `src/middleware/session.ts` | Server-side sessions kept in server memory (`MemorySessionStore`); httpOnly SameSite=Strict cookie. Restarting the server signs everyone out. |
| `src/middleware/auth.ts` | 30-minute idle timeout, reloads the user every request, `requireAuth`, `requireRole` (logs denied attempts). |
| `src/middleware/csrf.ts` | CSRF token check on every POST, PUT, PATCH and DELETE. |
| `src/middleware/validate.ts` | Parses request bodies, queries and ids with Zod. |
| `src/middleware/errorHandler.ts` | Turns errors into consistent JSON; hides internal details. |
| `src/modules/health/` | `GET /api/health`: API and database status. |
| `src/modules/meta/` | `GET /api/meta/blood-groups`: blood groups and compatibility from the database. |
| `src/modules/auth/` | Registration (signs the new user in), login with lockout, logout, current user (UC-01, FR-01). |
| `src/modules/users/` | User management for the System Administrator: create, edit, role change, deactivate, unlock, reset password, soft delete, last-admin guard (UC-09, FR-17). |
| `src/modules/hospitals/` | Hospital list (public) and management (System Administrator). |
| `src/modules/settings/` | Eligibility, expiry, session and lockout settings with allowed ranges. |
| `src/modules/audit/` | Read-only audit log viewer with filters. |
| `src/modules/donations/` | Record donations with screening in one transaction (FR-05, UC-03): eligibility, blood group, volume and duplicate unit ID checks, unit creation, donor update. |
| `src/modules/inventory/` | Stock summary, units, expiry alerts, discard, minimum stock levels (FR-06, FR-12, UC-04); `expiry.ts` is the job that marks expired units. |
| `src/modules/requests/` | Blood requests: submit, track, approve, reject, issue earliest-expiry units in one locked transaction (FR-07 to FR-09); `availability.service.ts` is the compatible-stock search (FR-10). |
| `src/modules/alerts/` | Donor alerts (FR-11, UC-07): eligible compatible donor search, send by email / SMS, delivery status and retry, accept / decline by link or by the signed-in donor. |
| `src/modules/reports/` | Reports (FR-15, UC-08): `reports.service.ts` compiles the five reports from the database, `reports.pdf.ts` draws the PDF with PDFKit, `reports.routes.ts` is Blood Bank Administrator only. |
| `src/modules/camps/` | Donation camps (FR-16): plan, edit, complete, cancel, delete, shortage-based suggestions, camp results from donations recorded at the camp. |
| `src/modules/notifications/` | The signed-in user's in-app notifications (list, mark read). |
| `src/modules/backups/` | NFR-06 backups: `backup.core.ts` (mysqldump / mysql, manifest with SHA-256, retention, integrity check), `backups.service.ts` (Backups page actions, one job at a time, maintenance mode during a live restore, safety backup, audit), `backups.scheduler.ts` (automatic daily backup with catch-up), `backups.routes.ts` (System Administrator only). |
| `src/modules/site/` | EXT-04 website: organisation details (`/api/site`, edited on Settings) and Contact page messages. |
| `src/modules/chat/` | EXT-01 AI assistant: `chat.service.ts` calls Claude with the Anthropic SDK (or falls back), `chat.knowledge.ts` builds the system prompt from live settings and the screen list, `chat.faq.ts` built-in answers, `chat.routes.ts` with a rate limit. |
| `src/modules/donors/` | Donor profiles and eligibility (FR-03, FR-04, UC-02): own profile for donors, search and record for blood bank staff, last-donation confirmation, screening-flag clearing. |
| `tests/globalSetup.ts` | Creates the temporary test database `bbms_tmp_test` before the tests and deletes it after them. |
| `tests/m0.foundation.test.ts` | Milestone 0 tests (API, seed data, database integrity rules). |
| `tests/helpers.ts` | Creates test users and signed-in agents. |
| `tests/m1.auth.test.ts` | Registration (signed in at once), login, lockout, idle timeout, CSRF, logout. |
| `tests/m1.users.test.ts` | 401/403 for every role on admin endpoints, user management edge cases, settings, hospitals, audit viewer. |
| `tests/m2.donors.test.ts`, `tests/m2.eligibility.unit.test.ts` | Donor profiles, eligibility rules and boundaries. |
| `tests/m3.inventory.test.ts` | Donations, duplicate unit IDs, inventory, expiry, discard. |
| `tests/m4.requests.test.ts` | Requests, approval, issue, stock shortage, availability. |
| `tests/m5.shoulds.test.ts` | Donor alerts and delivery retry, donation history, date filters, reports and PDF. |
| `tests/m6.camps.test.ts` | Donation camps: rules, donations at a camp, shortage suggestions, roles. |
| `tests/m8.extensions.test.ts` | Chat endpoint (built-in answers), Backups API including a real live restore, retention and schedule. |
| `tests/m9.site.test.ts` | Website details (public read, admin-only change, validation, audit) and Contact messages (validation, CSRF, roles, status changes). |
| `tests/m11.demo-data.test.ts` | Demo data set obeys the API's rules (90-day interval, compatible in-date issue, no expired stock, camp dates); built in a rolled-back transaction. |
| `tests/m8.chat-ai.test.ts` | Chat with an API key (Anthropic SDK mocked): request shape, fallback to built-in answers, refusals. |

Each business module (from Milestone 1) has the same files: `*.routes.ts` (URLs and role
guards), `*.controller.ts` (request/response), `*.service.ts` (business rules),
`*.repository.ts` (SQL), and its tests.

## client (React web app, TypeScript)

| Path | Purpose |
| --- | --- |
| `index.html` | HTML shell. |
| `vite.config.ts` | Build and dev server; forwards `/api` to the API in development; test setup. |
| `src/main.tsx` | Starts React with the router and data-fetching client. |
| `src/index.css` | Tailwind CSS and the colour palette (design tokens). |
| `src/api/client.ts` | `fetch` wrapper: session cookie, CSRF token, error handling, session-expired event. |
| `src/auth/AuthContext.tsx` | Signed-in user, `login`, `logout`; redirects to sign-in when the session expires. |
| `src/routes/ProtectedRoute.tsx` | Hides pages from signed-out users and from roles without access. |
| `src/lib/forms.ts` | Runs shared Zod schemas on forms; maps server field errors to inputs. |
| `src/lib/navigation.ts` | Sidebar menu per role and the dashboard quick actions per role. |
| `src/components/ui/index.tsx` | UI kit: Button, TextField, TextAreaField, SelectField, Alert, Card, Badge, Pagination, ConfirmDialog. |
| `src/components/motion.tsx` | Motion helpers: `Reveal` (fade in on scroll) and `CountUp` (animated numbers). Both show the final state at once when the user prefers reduced motion. |
| `src/components/HeroArt.tsx` | Decorative brand art (glow blobs, beating blood drop, heart-rate line) for the home hero, sign-in pages and dashboard banner. Hidden from screen readers. |
| `src/layouts/DashboardLayout.tsx` | Signed-in layout: sidebar, mobile menu, user and sign-out. |
| `src/pages/auth/` | Sign in and register (with the split-screen `AuthCard`). |
| `src/pages/public/` | Website pages: About, Donate (eligibility check), FAQ, Contact, Privacy, and the shared `PageHero`. |
| `src/lib/site.ts`, `src/lib/faq.ts` | Organisation details from `/api/site` (with defaults) and the FAQ answers built from live rules. |
| `src/pages/admin/MessagesPage.tsx`, `SiteInfoCard.tsx` | Contact messages inbox; Website details form on Settings. |
| `src/pages/app/DashboardHome.tsx` | Role dashboard. |
| `src/pages/admin/` | Users list, user create/edit with account actions, hospitals, settings, audit log, Backups page (NFR-06). |
| `src/components/chat/` | EXT-01 chat widget (`ChatWidget.tsx`, on every page) and `RichText.tsx`, which shows the assistant's Markdown safely without HTML. |
| `src/pages/donations/` | Record donation (find donor, eligibility gate, screening), donations list and detail. |
| `src/pages/inventory/` | Inventory dashboard, stock cards, expiry alerts, unit detail with discard, minimum stock levels, staff dashboard overview. |
| `src/pages/requests/` | Request blood (with live availability), My requests / staff request queue, request detail with timeline and staff approve / reject / issue, availability search. |
| `src/pages/alerts/` | Find donors and send alerts, alert list and detail with retry (staff); Donation requests (donor); public Respond page opened from the email / SMS link. |
| `src/pages/camps/` | Donation camps list, plan / edit form with shortage data, camp page with results and status actions. |
| `src/pages/reports/ReportsPage.tsx` | Reports with date range, summary tables and Export PDF. |
| `src/components/NotificationBell.tsx` | Bell in the top bar with unread count and notification list. Checks every 15 seconds and pops up a card when a new notification arrives. |
| `src/pages/donors/` | My donor profile, My donations (history and next eligible date), donor dashboard summary, staff donor search and donor record, shared profile form and eligibility panel. |
| `src/routes/AppRoutes.tsx` | Route table. |
| `src/layouts/PublicLayout.tsx` | Header and footer for public pages. |
| `src/pages/HomePage.tsx` | Home page: live system status and compatibility chart from the API. |
| `src/pages/NotFoundPage.tsx` | 404 page. |
| `src/components/Logo.tsx` | Brand mark. |
