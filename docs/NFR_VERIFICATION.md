# NFR verification report (Milestone 7)

How each non-functional requirement (NFR-01 to NFR-08) was checked, with the measured
results. Measured on 2026-12-11 in the development container (Linux, MySQL 8.0, Node 22,
Chrome 158). Re-run the same commands on your PC to get figures for your hardware.

## NFR-01 Performance

**Requirement:** pages load within 2 seconds; searches and stock queries return within
3 seconds with up to 100 concurrent users.

**How it was tested**

1. `npm run perf` (scripts/perf.ts) creates a temporary database `bbms_tmp_perf` and fills it
   (scripts/perf-seed.ts) with 5,000 donors, 20,000 donations and blood units, 3,000 requests
   and 20 staff accounts. The seed script refuses to run unless the database name ends in
   `_tmp_perf`, so the real database is never touched.
2. It starts a second copy of the API on port 4100 using only that database and runs
   scripts/loadtest.ts: 100 concurrent users (60 seconds by default). Each user loops over
   pages, page assets, stock queries and searches, sharing 20 signed-in sessions.
   It prints p50 / p95 / p99 per request type and writes `server/perf-results.json`.
   Afterwards the copy is stopped and `bbms_tmp_perf` is deleted, even if a step fails.
3. `server/tests/m7.nfr.test.ts` also checks single-user response times on every test run.

**Result: PASS.** 22,583 requests in 45 s (about 500 requests per second), 0 errors.
Re-run on 2026-12-15 with the one-command version (`npm run perf`, 100 users, 60 s):
22,352 requests, 0 errors, every request type PASS; the slowest p95 was 600 ms
(inventory summary), pages p95 under 50 ms. `bbms_tmp_perf` was gone afterwards.

| Request | p50 ms | p95 ms | p99 ms | Limit ms |
| --- | ---: | ---: | ---: | ---: |
| Page: home (index.html) | 29 | 53 | 75 | 2000 |
| Page: inventory (index.html) | 29 | 54 | 71 | 2000 |
| Page asset: main JavaScript | 127 | 215 | 427 | 2000 |
| Page asset: CSS | 37 | 69 | 95 | 2000 |
| Stock: inventory summary | 258 | 338 | 499 | 3000 |
| Stock: expiry alerts | 293 | 378 | 562 | 3000 |
| Stock: units by group | 285 | 374 | 557 | 3000 |
| Search: availability | 192 | 251 | 443 | 3000 |
| Search: donors | 235 | 312 | 491 | 3000 |
| Search: donor by name | 285 | 361 | 540 | 3000 |
| Search: request queue | 249 | 324 | 505 | 3000 |
| Search: donations list | 285 | 376 | 567 | 3000 |

Full page loads in Chrome while the load test ran (cold cache, page fully drawn with data):
home 357 to 533 ms, sign-in page 168 to 180 ms, sign in to dashboard 858 to 1,386 ms,
inventory about 1,000 ms, donors about 940 ms, requests about 955 ms. All under 2 s.

**Changes made to reach this:** gzip compression; one-year cache for hashed assets;
pages split into lazy-loaded chunks (main bundle 137 KB gzipped); configurable DB pool
(`DB_POOL_MAX`, default 20); donations list counts and pages on the donations table first
(one request went from 115 ms to 7 ms); the expiry check skips its locking transaction
when nothing is due.

## NFR-02 Security

**Result: PASS** (automated, `server/tests/m7.nfr.test.ts` and earlier milestone tests).

- HTTPS accepts TLS 1.3 and refuses TLS 1.2, 1.1 and 1.0 (real handshakes in the test).
  HSTS header present on HTTPS.
- Every stored password hash is bcrypt with cost 12. Passwords never appear in logs or API responses.
- Session cookie is HttpOnly and SameSite=Strict; CSRF token required on every change.
- Security headers (Helmet: CSP, X-Frame-Options, nosniff, Referrer-Policy) on every response.
- Role matrix: 21 protected endpoints x 6 roles plus anonymous. Every role gets exactly the
  access in the design; anonymous users get 401. A patient cannot see another patient's request (404).
- Every refused attempt is written to the audit log as `ACCESS_DENIED`.
- `npm audit --omit=dev`: 0 known vulnerabilities in runtime packages.
- The browser blocks inline scripts (Content Security Policy) - the accessibility scanner had to
  bypass it, which confirms it is active.

## NFR-03 Availability

**Requirement:** 99.5% uptime.

**What is in place**

- The server keeps serving when MySQL goes away. Tested: with the server running, MySQL was
  stopped. `/api/health` answered `503 degraded`. MySQL was started again and `/api/health`
  answered `200 ok` within 3 seconds, with no server restart.
- Unhandled promise rejections are logged and do not stop the server. An uncaught exception
  is logged and the process exits so the supervisor starts a clean one.
- `ops/windows/run-server.ps1` restarts the server within 5 seconds whenever it stops. Tested by
  killing the server process: it was serving again about 6 seconds later
  (`server/logs/supervisor.log` records each restart).
- `ops/windows/install-tasks.ps1` registers the supervisor to start with Windows, a health check
  every 5 minutes and the daily backup.
- `ops/windows/health-check.ps1` appends `UP`, `DEGRADED` or `DOWN` to `server/logs/uptime.log`;
  `ops/windows/uptime-report.ps1 -Days 30` prints the availability percentage against 99.5%.
  Both were run against a live server through an up, MySQL-down, up, server-down sequence and
  logged each state correctly.

**Result: mechanisms tested; the 99.5% figure itself can only be measured over weeks of real
running.** Run `uptime-report.ps1` after the system has been in use to get the number.
On a single PC, uptime also depends on the PC being on.

## NFR-04 Usability (responsive, accessible)

**How it was tested:** a browser script signed in as each of the 6 roles (plus signed-out pages)
and opened every page and one detail page of each kind, on a phone (Pixel 7, 412 px) and a
desktop (1280 px), 102 page views in total. On each page it checked that nothing was wider
than the screen and ran axe-core 4.14 against WCAG 2.1 A and AA.

**Result: PASS.** 0 pages wider than the screen; 0 WCAG 2.1 A/AA violations after these fixes:

- Tables that scroll sideways on small screens can now be focused and scrolled with the keyboard.
- Blood group stock cards: the screen-reader name now matches the visible text.
- Small grey text on tinted cards darkened to meet 4.5:1 contrast.

Device profiles also checked: iPhone 13 (390 px), iPhone SE (320 px), Galaxy S9+ (320 px),
iPad Mini (768 px): no overflow and no script errors.

## NFR-05 Data integrity and accuracy

**Result: PASS.** Foreign keys, CHECK constraints and unique unit IDs in the schema; every stock
change runs in one transaction with row locks (two simultaneous issues of the last unit give
one success and one 409). `m7.nfr.test.ts` records a donation, discards a unit, creates,
approves and issues a request, then checks that each step is in the audit log with the user
and time, and that each unit status change has a history row naming who changed it.
The audit log cannot be edited or deleted (database triggers, M0 test).

## NFR-06 Reliability and backup

**Requirement:** daily backups; restore within 4 hours.

- `npm run backup` dumps the database with `mysqldump --single-transaction` (consistent
  without stopping the app), including triggers and routines, gzips it into `server/backups/`
  and deletes backups older than 14 days (`BACKUP_KEEP_DAYS`).
- `ops/windows/backup.ps1` is scheduled daily at 02:00 by `install-tasks.ps1`.
- `npm run restore -- latest` is a restore drill: it loads the newest backup into a temporary
  database (`bbms_tmp_check`), compares every table's row count with the live database, then
  deletes the temporary database. The Backups page **Check** button does the same.
  `--into bbms --yes` restores over the live database for real recovery.

**Result: PASS.** Drill on the load-test data (5,021 users, 20,000 units, 3,000 requests):
backup 542 KB in 0.2 s; restore in 1.6 s; all tables matched row for row.

## NFR-07 Scalability and maintainability

**Result: PASS.**

- Modular layout: each feature is a module (`routes`, `service`, `repository`) with shared
  validation in `packages/shared`. See [CODING_STANDARD.md](CODING_STANDARD.md).
- `npm run lint` (ESLint with type-aware TypeScript rules and React hooks rules): 0 errors.
  48 warnings remain, all `no-explicit-any` where untyped database rows are mapped to API
  shapes; they are kept visible rather than switched off.
- `npm run typecheck`: clean. Automated tests: 180 server tests, 24 client tests.
- One blood bank: the M12 simplification removed the separate blood bank table (client request); a branch column can be added later if needed.
- Database pool size is set in `server/.env` (`DB_POOL_MAX`).

## NFR-08 Compatibility

**Requirement:** latest Chrome, Firefox, Edge and Safari; desktop, tablet and mobile.

- The build targets Chrome 111+, Edge 111+, Firefox 114+ and Safari 16.4+ (Vite default
  "baseline widely available"), which covers the latest version of every listed browser.
- Tested in Chrome 158: every page for every role (desktop and phone sizes), plus the device
  profiles above, and with Edge, Firefox and Safari desktop window sizes and user agents.
- Not tested here: the Firefox and Safari (WebKit) engines themselves, because their test
  browsers could not be downloaded in this environment.

**Result: partly verified.** Please run the 5-minute manual check below on your PC
(Edge and Chrome are on Windows already; install Firefox; Safari needs a Mac or iPhone).

| Step | Chrome | Edge | Firefox | Safari (iPhone/Mac) |
| --- | --- | --- | --- | --- |
| Open http://localhost:4000, home page shows stock card | | | | |
| Sign in as Blood Bank Staff | | | | |
| Inventory: stock cards, unit list filters | | | | |
| Record a donation (date picker works) | | | | |
| Requests: approve and issue one unit | | | | |
| Reports (Blood Bank Administrator): download a PDF | | | | |
| Phone width: menu button opens the side menu | | | | |
