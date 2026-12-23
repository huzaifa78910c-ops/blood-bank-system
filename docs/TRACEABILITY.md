# Requirements traceability and progress

Status values: **Not started**, **In progress**, **Implemented** (code done, tests pending),
**Tested** (implemented and its acceptance tests pass), **Blocked**.
A requirement is only marked Tested when its automated or recorded manual checks pass.

Last updated: Milestone 6 (2026-12-11). All 17 functional requirements (12 Must, 4 Should, 1 Could) are Tested.

## Functional requirements

| ID | Requirement | Priority | Milestone | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| FR-01 | User authentication | Must | M1 | Tested | Login by username or email; 30-min idle expiry (and configurable); lock 15 min after 5 failures, right password refused while locked (`m1.auth.test.ts`) |
| FR-02 | Role-based access control | Must | M1 | Tested | 6 roles; 401 anonymous and 403 for each of 5 non-admin roles on 7 admin endpoints, each denial audited; role change applies on next request (`m1.users.test.ts`). Later modules add their own role checks. |
| FR-03 | Donor registration and profile | Must | M2 | Tested | Donor completes profile (name, date of birth for age, gender, phone, address, city, weight, blood group); unique Donor ID `DNR-000001`; every field validated on client and server (age 16-100, weight 30-250 kg, no future dates); donor and staff updates audited with old/new values; blood group locked for donors after a donation (`m2.donors.test.ts`, `donors.test.tsx`, browser walkthrough) |
| FR-04 | Donor eligibility check | Must | M2 | Tested | Automatic check of age 18-60, weight >= 50 kg, >= 90 days since last donation, no failed screening, using the System Administrator's settings; shows each rule, reasons and next eligible date; result saved on the donor record and audited; boundaries 17/18/60/61 years, 49.9/50 kg, 89/90 days; UC-02 2a staff confirm last donation date; only Blood Bank Administrator clears a screening flag (`m2.eligibility.unit.test.ts`, `m2.donors.test.ts`) |
| FR-05 | Donation and screening records | Must | M3 | Tested | Staff record donor, date, volume (settings range), unit ID and screening result in one transaction; ineligible donor blocked (interval, weight, age, flag); blood group must match donor record; duplicate unit ID refused (also different letter case and concurrent saves via UNIQUE index); Passed unit enters stock with expiry = date + shelf life; Failed unit is Discarded, never in stock, donor flagged; donor last donation date updated and eligibility re-saved; audited (`m3.inventory.test.ts`, browser walkthrough) |
| FR-06 | Blood inventory management | Must | M3 | Tested | Stock per blood group (count, volume, nearest expiry) and per unit (collection/expiry dates, status history); stock is counted from units, never stored; updated on donation, expiry and discard (issue in M4); row-locked discard so two discards of one unit give 200 + 409 and stock never goes negative; shortage when below the per-group minimum set by the Blood Bank Administrator (`m3.inventory.test.ts`, `inventory.test.tsx`) |
| FR-07 | Blood request submission | Must | M4 | Tested | Patients / attendants and hospital staff submit patient name, hospital, blood group, units (1-20), urgency (Normal, Urgent, Critical) and required date (today to 90 days); every field validated with inline errors; hospital staff always request for their own hospital; code REQ-000001; live availability shown on the form; shortage flagged and request kept Pending (UC-05 3a) with staff alerted; Urgent/Critical alert Blood Bank Administrators (`m4.requests.test.ts`, browser walkthrough) |
| FR-08 | Request tracking | Must | M4 | Tested | My requests list and detail with Pending / Approved / Fulfilled / Rejected and a timestamped status history; requester notified in-app (and by email via Mailpit) on approve, reject, partial and full issue; other users get 404 for someone else's request (`m4.requests.test.ts`) |
| FR-09 | Request approval and blood issue | Must | M4 | Tested | Blood Bank Staff / Administrator approve, or reject with a reason; issue picks compatible Available, unexpired units with the earliest expiry first and records unit IDs, date, recipient and issuer; units and request row-locked in one transaction: two simultaneous issues of the last unit give 200 + 409; expired units never issued; over-issue refused (INSUFFICIENT_STOCK); partial issue keeps the request Approved, full issue sets Fulfilled; all audited (`m4.requests.test.ts`) |
| FR-10 | Search blood availability | Must | M4 | Tested | Any signed-in user searches by blood group and units; shows every compatible donor group (exact match first) with units and nearest expiry, "Not available" when none; response checked under 3 seconds in tests (`m4.requests.test.ts`, `requests.test.tsx`) |
| FR-11 | Matching donor search and alerts | Should | M5 | Tested | Blood Bank Staff / Administrator pick the patient's blood group (optionally from a request and a city) and see only donors who are eligible today (rules re-run, not the stored status), active, and of a compatible group, exact group first; incompatible, ineligible, deactivated or unknown donors are refused on send; alert saved with one row per donor and channel in a transaction, then sent by email and SMS (SMS log driver: `server/logs/sms.log`); each delivery marked Sent or Failed with the error; failed deliveries resent (UC-07 5a); donor answers Accept / Decline from a one-time link (token stored only as a SHA-256 hash, no sign-in) or from "Donation requests" when signed in; sender notified in-app when a donor accepts; all audited; 403 for other roles (`m5.shoulds.test.ts`, `m5.test.tsx`, browser walkthrough with Mailpit stopped and restarted) |
| FR-12 | Expiry tracking and alerts | Must | M3 | Tested | Units expiring within 7 days (setting) flagged on the staff dashboard and inventory, earliest first, "No alerts" when none; expiry job marks past-expiry units Expired at start-up, hourly and before every inventory read (idempotent, history row by System); stock view also excludes past-expiry units; Expired units cannot be issued (M4 issue only takes Available) (`m3.inventory.test.ts`) |
| FR-13 | Donation history | Should | M5 | Tested | Donor's "My donations" page: every donation (date, blood bank, volume, accepted / not used) with totals and the next eligible date from the eligibility rules; only the donor's own rows; staff-only details hidden; profile required first; staff get 403 (`m5.shoulds.test.ts`, browser walkthrough) |
| FR-14 | Search and filtering | Should | M5 | Tested | Donors: text, blood group, city, eligibility (M2). Blood units: status, blood group, unit ID, collection date range, expiry date (M3 + M5). Requests: status, urgency, blood group, text, created date range (M4 + M5); requesters filter their own by status and date. Invalid dates give 400 (`m2.donors.test.ts`, `m3.inventory.test.ts`, `m4.requests.test.ts`, `m5.shoulds.test.ts`) |
| FR-15 | Report generation and PDF export | Should | M5 | Tested | Blood Bank Administrator only: stock, donation, request, expiry/wastage and shortage reports for a date range (end not in the future, at most one year); figures compiled from the database and checked against direct SQL counts; no-data message for an empty range (UC-08 3a); the same report exported as an A4 PDF (PDFKit) with summary, tables, repeated headers and page numbers; failed export shows an error with Try again (5a); views and exports audited; 403 for other roles (`m5.shoulds.test.ts`, `m5.test.tsx`, browser walkthrough with PDF download) |
| FR-16 | Donation camp planning | Could | M6 | Tested | Blood Bank Administrator records camps with name, date (today to 365 days ahead), venue, city and target blood groups; planning page shows shortage-report groups (most units needed first) and cities with eligible donors of those groups, and the shortage report links to it with the groups pre-selected (UC-08 step 5); edit only while Planned; Completed only on or after the camp date; Cancelled only with no donations; soft delete only for planned camps with no donations; staff record donations against a camp held that day (other days, cancelled and unknown camps refused, nothing saved); camp page shows donors in the city, donations and units collected; staff read only; every change audited (`m6.camps.test.ts`, `camps.test.tsx`, browser walkthrough) |
| FR-17 | User and data management | Must | M1 | Tested | Create, update, role change, deactivate, soft delete, unlock, reset password; duplicate username rejected; self and last-admin guard; audit log with old/new values, append-only (`m1.users.test.ts`, `m0.foundation.test.ts`) |

## Non-functional requirements

| ID | Attribute | Milestone | Status | Evidence |
| --- | --- | --- | --- | --- |
| NFR-01 | Performance | M7 | Tested | 100 concurrent users for 45 s on 5,000 donors / 20,000 units / 3,000 requests: 22,583 requests, 0 errors, every search and stock query p95 under 380 ms (limit 3 s), pages p95 under 220 ms; full page loads in Chrome under load 0.2 to 1.4 s (limit 2 s). Single-user times checked in `m7.nfr.test.ts`. See `docs/NFR_VERIFICATION.md` |
| NFR-02 | Security | M1, M7 | Tested | TLS 1.3 accepted and TLS 1.0 to 1.2 refused (real handshakes), HSTS; every password hash bcrypt cost 12; HttpOnly SameSite=Strict cookie; CSRF; Helmet headers and CSP; 21 endpoints x 6 roles + anonymous access matrix; other patient's request 404; denied attempts audited; `npm audit --omit=dev` 0 vulnerabilities (`m7.nfr.test.ts`, `m1.*.test.ts`) |
| NFR-03 | Availability | M7 | Partly verified | Mechanisms tested: server keeps running through a MySQL outage (health 503 then 200, no restart); supervisor `ops/windows/run-server.ps1` restarts a killed server in about 6 s; Task Scheduler start-up task; 5-minute health log and `uptime-report.ps1` checked through up, degraded and down states. The 99.5% figure needs weeks of real running to measure |
| NFR-04 | Usability | All, M7 | Tested | Every page for all 6 roles at phone (412 px) and desktop (1280 px): 102 page views, 0 horizontal overflow, 0 axe-core WCAG 2.1 A/AA violations (after fixing keyboard-scrollable tables, stock card names, contrast); also iPhone 13, iPhone SE, Galaxy S9+, iPad Mini profiles |
| NFR-05 | Data integrity and accuracy | M3, M4, M7 | Tested | CHECK constraints, foreign keys RESTRICT, unique unit IDs; stock changes in transactions with row locks (concurrent last-unit issue gives 200 + 409); donation, discard, request, approve and issue each audited with user and time, unit status history names who changed it; audit log append-only (`m7.nfr.test.ts`, `m3`, `m4`, `m0` tests) |
| NFR-06 | Reliability and backup | M7, M8 | Tested | Automatic daily backup run by the server itself (time, on/off and retention in Settings; catches up when the PC was off, so at most about 24 h of data can be lost); Backups page for the System Administrator: back up now, check (restore drill into a temporary database with row counts, deleted afterwards), download, upload, restore into the live database with a safety backup first and maintenance mode, delete; SHA-256 checksum per backup refuses damaged files; newest 3 always kept; all actions audited (`m8.extensions.test.ts`, including a real live restore). `npm run backup` / `npm run restore` use the same engine. M7: 5,000-donor database restored in 1.6 s (limit 4 h) |
| NFR-07 | Scalability and maintainability | All, M7 | Tested | Modular layers (`docs/CODING_STANDARD.md`); `npm run lint` 0 errors (48 visible `any` warnings on DB row mapping); typecheck clean; 215 server + 31 client tests (M9); `blood_banks` table for branches; pool size setting |
| NFR-08 | Compatibility | M7 | Partly verified | Build targets Chrome/Edge 111+, Firefox 114+, Safari 16.4+. Tested in Chrome 158 on desktop, tablet and phone profiles with Edge/Firefox/Safari user agents. Firefox and Safari engines could not be downloaded here: manual checklist in `docs/NFR_VERIFICATION.md` |

## Extensions beyond the SRS (requested by the client, 2026-12-12)

These were asked for after the SRS was complete. They do not change any SRS requirement.

| ID | Feature | Status | Evidence |
| --- | --- | --- | --- |
| EXT-01 | AI assistant chat widget on every page | Tested | `/api/chat`: Claude (Anthropic API, key only on the server, `ANTHROPIC_API_KEY`) with the blood bank's live eligibility rules, role-aware links and stock for signed-in users; built-in FAQ answers when no key is set or the AI service fails; 20 messages/min limit; CSRF; Markdown shown safely (no HTML). `m8.extensions.test.ts`, `m8.chat-ai.test.ts` (SDK mocked: request shape, fallback, refusal), `chat.test.tsx`; browser check desktop and 390 px phone |
| EXT-02 | QR history cards for donors and patients, staff QR scanner | Removed (client request, 2026-12-12) | Built and tested in M8, then removed: API, pages, `qrcode`/`jsqr` packages. Migration 007 drops `users.qr_token`. Previous evidence: `/api/qr`: random 256-bit token per user (`users.qr_token`, migration 005), never the user id; owner and blood bank staff see the full history (donations, or requests and units received), others a masked summary; staff views audited; "Make a new code" revokes the old one; deactivated users' codes stop working; lookups rate-limited. `/app/my-qr` (download, print), `/h/:token` page, `/app/scan` (camera or photo, decoded in the browser with jsQR). Browser check: photo of a patient card scanned by staff opened the right history |
| EXT-03 | Backups page | Tested | See NFR-06 |
| EXT-04 | Public website and contact | Tested | Pages: Home (interactive blood match, rules from Settings), About, Donate (private eligibility check with the shared rules engine, nothing sent), FAQ (search), Contact (form saved to `contact_messages`, migration 008, rate-limited, CSRF, audited), Privacy, 404. Organisation name, phones, email, address and hours editable on Settings (`/api/site`, System Administrator, audited). Messages inbox for System and Blood Bank Administrators (`/app/messages`). `m9.site.test.ts`, `public.test.tsx`, `HomePage.test.tsx`; browser sweep of every page for all six roles, desktop and 390 px phone |
| EXT-05 | Sign-up without email verification | Tested | Registration signs the user in at once (new session id, CSRF token); donors land on their profile with a welcome note. `m1.auth.test.ts`, `auth.test.tsx` |
| FIX | Minimum stock levels on new installs | Tested | The seed created blood groups with minimum stock 0 after migration 004 had run, so shortage alerts never showed on a fresh database. Seed now uses 5; migration 006 fixes existing databases where every level is still 0 |

## Milestone log

| Milestone | Date | Result |
| --- | --- | --- |
| M12 Simpler database | 2026-12-16 | Done (client request). 24 tables reduced to 11 in one schema file (`server/src/db/schema.ts`), no migration tables, no views. Every feature kept; 223 server and 31 client tests pass. Old backups (24 tables) are refused with a clear message and the data is left unchanged. |
| M13 New donor notices | 2026-12-17 | Done (client request). Blood Bank Staff and Administrators get a bell notification when a donor signs up and again, with the blood group, when the donor profile is saved. The bell checks every 15 seconds and pops up a card for anything new. The Donors list shows the newest donors first, with a Registered column and a "New" badge for the last 24 hours. No database change. 228 server and 34 client tests pass. |
| M11 Demo data | 2026-12-16 | Done (client request). `npm run db:demo` adds realistic sample data to every table (80 donors, about 150 donations and units, about 40 requests in every status, camps, donor alerts, notifications, audit log, contact messages), built by replaying the app's own rules. Demo accounts use the password `Demo@12345` (`docs/DEMO_DATA.md`). No change to the app's behaviour. 218 server tests pass (new `m11.demo-data.test.ts`); typecheck clean; lint 0 errors; every role's pages and all 5 report PDFs answered with data on MySQL 8.0. |
| M10 One database | 2026-12-15 | Done (client request). The app uses only the database `bbms`. The extra databases `bbms_test`, `bbms_perf` and `bbms_restore_check` are gone; tests, the backup check and the load test create a temporary `bbms_tmp_*` database and delete it when they finish. 217 server tests and 31 client tests pass; a marker row in `bbms` was unchanged after the full test run; `npm run perf` passed (22,352 requests, 0 errors). |
| M9 Website and sign-up | 2026-12-12 | Done. Email verification and QR cards removed (client request); new public website (Home, About, Donate, FAQ, Contact, Privacy), editable organisation details, contact messages inbox, grouped dashboard menu, welcome note, friendlier empty states, new visual identity (serif headings, warm palette). 215 server tests and 31 client tests pass on MySQL 8.0; lint 0 errors; typecheck clean; browser sweep of every page for all six roles with no errors. |
| M8 Extensions | 2026-12-12 | Done. AI assistant, QR history cards and scanner, Backups page with automatic daily backups, dashboard quick actions. 217 server tests and 28 client tests pass on MySQL 8.0; lint 0 errors; typecheck clean; browser walkthrough of chat (desktop and phone), donor QR card, owner and public history views, staff photo scan, print preview, backup now. |
| M7 NFR hardening | 2026-12-11 | Done. 180 server tests and 24 client tests pass; lint 0 errors; 100-user load test passed; backup and restore drill; outage and crash recovery; 102-page mobile and accessibility sweep with 0 WCAG 2.1 AA violations. NFR-01, 02, 04, 05, 06, 07 Tested; NFR-03 and NFR-08 partly verified (see `docs/NFR_VERIFICATION.md`). |
| M6 Donation camps | 2026-12-11 | Done. 150 server tests and 24 client tests pass on MySQL 8.0; browser walkthrough of shortage report to Plan a camp, form validation, shortage suggestions, plan, record a donation at the camp, camp results, staff read-only and blocked from planning, Cancel disabled after donations, mark completed with a note, mobile 390 px. All functional requirements are Tested. |
| M5 Should Have features | 2026-12-11 | Done. 141 server tests and 21 client tests pass on MySQL 8.0; browser walkthrough of find donors from a request, send email + SMS alert, failed email with Mailpit stopped and retry after restart, accept from the email link, decline when signed in, My donations, unit and request date filters, Reports blocked for staff, all five reports, PDF download, empty range message. All Must and Should requirements are Tested. |
| M4 Requests and issue (Must gate) | 2026-12-11 | Done. 122 server tests and 16 client tests pass on MySQL 8.0; browser walkthrough of availability search, request validation, shortage request, admin urgent alert, staff queue, approve, over-issue refused, partial issue, reject, requester tracking and notifications, mobile 390 px. All Must Have requirements are Tested. |
| M3 Donations, inventory, expiry | 2026-12-11 | Done. 106 server tests and 13 client tests pass on MySQL 8.0; browser walkthrough of record donation, validation, duplicate unit ID, failed screening, blocked ineligible donors, inventory, expiry alert, discard, shortage levels, mobile dashboard. |
| M2 Donors and eligibility | 2026-12-11 | Done. 92 server tests and 11 client tests pass on MySQL 8.0; browser walkthrough of donor profile, not-eligible result, staff search, confirm last donation, weight correction, screening flag cleared by Blood Bank Administrator, audit log, mobile 390 px. |
| M1 Access, roles, users | 2026-12-11 | Done. 62 server tests and 7 client tests pass on MySQL 8.0; browser walkthrough of register, verify, login, lockout, unlock, create user, settings, audit log. |
| M0 Foundation | 2026-12-11 | Done. 17 server tests and 2 client tests pass on MySQL 8.0. |

## Decisions and deviations from the proposal

- **ORM:** the proposal named Prisma. Prisma's current npm release is a release candidate
  (8.0.0-rc), and its engines download from a host that can be blocked, so the data layer
  uses **Knex.js** (query builder + migrations + transactions) with the mysql2 driver.
  Architecture, schema and layering are unchanged.
- **Sessions:** server-side sessions are kept in the server's memory (since M12), so restarting
  the server signs everyone out. The 30-minute idle timeout and immediate sign-out on
  deactivation work as before.
- **Database simplified to 11 tables (client request, 2026-12-16):** roles and blood groups are
  ENUM columns, compatibility is a code constant, hospital staff details are on `users`,
  issue details are on `blood_units`, donor alerts are `notifications` rows, unit and request
  status history is read from `audit_logs`, minimum stock levels are in `settings`, and the
  separate blood bank table was dropped (one blood bank). See `docs/DATABASE.md`.
- **Email verification (user-requested change, 2026-12-12):** UC-01 step 4 (confirm the email
  link before the first sign-in) was built in M1 and then **removed at the client's request**.
  New accounts are signed in straight away after registration. Migration 007 marks existing
  accounts as verified and drops the token table. Email is still used for donor alerts and
  request updates.
- **MySQL 8 trigger permission:** `ops/sql/create-database.sql` sets
  `log_bin_trust_function_creators` so the app user can create the audit-log triggers.
- **Donor age (gap 2):** the profile stores date of birth, and age is calculated on the day of
  each check, so eligibility never goes stale as the donor gets older.
- **Donor profile:** a Donor account (FR-01) completes the profile after first sign-in. A profile
  accepts ages 16-100 so that under-age people get a clear "not eligible until" date instead of an
  error. Donors cannot change their blood group after a donation has been recorded; staff can.
- **UC-02 2a:** a last donation date entered by a donor counts for eligibility but is shown as
  "not confirmed" until staff confirm it (or confirm "never donated"); after that the donor cannot change it.
- **Screening flag (gap 3):** only a Blood Bank Administrator can clear it, with a written reason.
  The flag is set automatically when a donation fails screening (M3).
- **Donor data visibility (NFR-02):** donor search and records are open to Blood Bank Staff and
  Blood Bank Administrators only; other roles get 403.
- **Shortage (gap 5):** a group is in shortage when its available units are below its minimum
  stock level (default 5 per group, editable by the Blood Bank Administrator).
- **Donations:** Blood Bank Staff and Blood Bank Administrators can record donations. Staff
  confirm the blood group against the donor record; a mismatch must be fixed on the donor
  profile first. A back-dated donation older than the shelf life is stored as Expired.
- **Failed screening unit:** saved as a Discarded unit (reason "Failed screening: ...") so the
  unit ID stays reserved and the history is complete.
- **Partial issue (gap 4):** issuing fewer units than requested keeps the request Approved;
  it becomes Fulfilled when every unit is issued. A request with issued units cannot be rejected.
- **Approvers (gap 7):** both Blood Bank Staff and Blood Bank Administrators can approve, reject and issue.
- **Unit selection:** compatible units are taken strictly by earliest expiry (FR-09); on the same
  expiry date the patient's own group is used first.
- **Notifications:** in-app notifications (bell) for new requests, shortages, urgent requests
  and requester status updates; the requester also gets an email copy when SMTP is running.
  Donor email/SMS alerts on shortage are FR-11 (Should, Milestone 5).
- **SMS (FR-11):** no SMS gateway account is configured, so SMS uses a log driver that writes
  each message to `server/logs/sms.log`. Email uses SMTP (Mailpit locally). A real gateway can
  be added in `server/src/lib/sms.ts` without other changes.
- **Alert answers (FR-11):** a donor answers once per alert (it applies to every channel) and can
  change the answer later. The link token is random (256 bits) and only its hash is stored;
  retrying a failed delivery issues a new link for that channel.
- **Reports (FR-15):** only the Blood Bank Administrator (UC-08 actor) sees Reports. Stock figures
  in the range are counted from status history (collected, issued, expired, discarded) plus stock
  available today. The shortage report suggests units to collect = minimum stock + units owed to
  open requests - units available now, for planning camps (FR-16). Detail lists stop at 500 rows;
  totals always include every row.
- **Camps (FR-16):** only the Blood Bank Administrator plans and changes camps; Blood Bank Staff
  can see them and choose a camp when recording a donation on the camp's date (stored in
  `donations.camp_id`), which gives each camp its results. Camps are not announced to donors
  automatically; staff can use donor alerts (FR-11) for that.
