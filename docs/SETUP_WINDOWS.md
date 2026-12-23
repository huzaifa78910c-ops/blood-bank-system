# Setup guide: run on Windows localhost

This guide takes a Windows 10 or 11 PC from nothing to the running app at
http://localhost:4000 (or https://localhost:4000 with the optional certificate).
It takes about 20 minutes, most of it installing MySQL.

## 1. Install the tools (once)

1. **Node.js 24 LTS**: download the Windows Installer (.msi) from https://nodejs.org and
   accept the defaults. Check in a new Command Prompt: `node -v` should print v24 or newer
   (v22 also works).
2. **MySQL 8 Community Server** (8.0 or 8.4 LTS): download *MySQL Installer for Windows*
   from https://dev.mysql.com/downloads/installer/ and choose **Server only**.
   - Keep the default port **3306**.
   - Keep *Use Strong Password Encryption* (the default).
   - Set a root password you will remember.
   - Let it run MySQL as a Windows Service that starts automatically.
3. Optional: **MySQL Workbench** (same installer) if you prefer a graphical tool.
4. **Mailpit** (optional local test inbox for donor alert and request emails, no real mail account needed):
   download `mailpit-windows-amd64.zip` from https://github.com/axllent/mailpit/releases,
   unzip it (for example to `C:\Tools\mailpit`) and double-click `mailpit.exe` whenever you
   run the app. Read the emails at http://localhost:8025.
   If Mailpit is not running, everything else still works; emails are just not delivered.

> If `mysql` is not recognised in Command Prompt, use the *MySQL 8.x Command Line Client*
> from the Start menu, or add `C:\Program Files\MySQL\MySQL Server 8.0\bin` (8.4 for 8.4)
> to your PATH.

## 2. Create the database and app user (once)

1. Open `ops\sql\create-database.sql` in Notepad and replace `change_me` with a password
   for the app's database user. Save.
2. Run it as root, from the project folder:

   ```bat
   mysql -u root -p < ops\sql\create-database.sql
   ```

   (or open the file in MySQL Workbench and click *Execute*).

This creates ONE database, `bbms`, which holds all the app's data, plus the `bbms` user.
If you used an older version of this app, it also deletes the old extra databases
`bbms_test`, `bbms_perf` and `bbms_restore_check` (they only ever held test copies) and
never touches the data in `bbms`, so it is safe to run again.

A few jobs need an empty database for a short time: the automated tests, the **Check**
button on the Backups page and the load test. Each one creates a temporary database
(`bbms_tmp_test`, `bbms_tmp_check` or `bbms_tmp_perf`) when it starts and deletes it when it
finishes. You may see one appear in MySQL Workbench while such a job runs; after a refresh it
is gone again. The setup script only gives the app permission to do this. It also turns on `log_bin_trust_function_creators`, which
MySQL needs before it lets a normal user create the triggers that keep the audit log
append-only.

## 3. Configure the app (once)

```bat
copy server\.env.example server\.env
notepad server\.env
```

Set at least:

| Setting | Value |
| --- | --- |
| `DB_PASSWORD` | the password you put in `create-database.sql` |
| `SESSION_SECRET` | a long random string; generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `SEED_ADMIN_PASSWORD` | the password for the first System Administrator account |
| `SMTP_HOST`, `SMTP_PORT` | leave `127.0.0.1` and `1025` for Mailpit, or use a real SMTP provider |
| `APP_URL` | the address you open the app at, used in email and SMS links (for example `http://localhost:5173` with `npm run dev`, or `https://localhost:4000` with `npm start`) |
| `SMS_DRIVER` | leave `log`: donor alert SMS messages are written to `server\logs\sms.log` instead of being sent |

## 4. Install packages and build the database

From the project folder:

```bat
npm install
npm run db:setup
```

`db:setup` creates the 11 tables and the audit-log triggers (see [DATABASE.md](DATABASE.md))
and seeds the reference data (settings, the minimum stock level of each blood group and your
System Administrator).

**Coming from an older version (24 tables)?** Start with an empty database. In MySQL
Workbench run `DROP DATABASE bbms; CREATE DATABASE bbms;` (this deletes the old data), then
run `npm run db:setup` again. Backups made by the old version cannot be restored into this one.

**Optional: sample data.** To fill every table with realistic demo records (donors,
donations, stock, requests, camps, alerts, notifications, audit log), run:

```bat
npm run db:demo
```

All demo accounts use the password `Demo@12345` (for example `bb.admin`, `staff.bilal`,
`hs.greencrescent`, `patient.zainab`, `donor.ali`). See [DEMO_DATA.md](DEMO_DATA.md).

## 5. Run it

**Development** (auto-reload when code changes):

```bat
npm run dev
```

Open http://localhost:5173. The API runs on port 4000 behind it.

Sign in with the System Administrator account from `server\.env`
(`SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD`). Then:

1. **Hospitals**: add the hospitals that requests will come from.
2. **Users**: create Blood Bank Administrator and Blood Bank Staff accounts.
3. Donors, patients and hospital staff register themselves from the *Register* page and are
   signed in straight away (no email confirmation).

**Normal use** (one server, built web app):

```bat
npm run build
npm start
```

Open http://localhost:4000.

## 6. Run the tests

```bat
npm test
```

Server tests never touch `bbms`. They create a temporary database `bbms_tmp_test`, run
in it, and delete it at the end. If a test run is stopped half way (for example by closing
the window), the leftover `bbms_tmp_test` is replaced at the start of the next run; you can
also delete it in Workbench (it holds only test data).

## 7. Optional: HTTPS on localhost (NFR-02, TLS 1.3)

1. Install mkcert: `winget install FiloSottile.mkcert`
2. Trust its local certificate authority (once): `mkcert -install`
3. Create a certificate for localhost:

   ```bat
   mkdir server\certs
   mkcert -cert-file server\certs\localhost.pem -key-file server\certs\localhost-key.pem localhost 127.0.0.1 ::1
   ```

4. In `server\.env` set:

   ```
   TLS_CERT_FILE=certs/localhost.pem
   TLS_KEY_FILE=certs/localhost-key.pem
   ```

5. `npm start`, then open https://localhost:4000. The server accepts TLS 1.3 only.

## 8. Backups (NFR-06)

The server backs up the database **by itself every day** (02:00 by default). If the PC was off
at that time, the backup runs as soon as you start the server again. Sign in as the System
Administrator and open **Backups** to:

- see when the last backup ran and when the next one will run,
- **Back up now**, **Check** a backup (it is restored into a temporary database, the row counts are
  compared with the live data, and the temporary database is deleted again), **Download** it, or **Upload** one from another PC,
- **Restore** a backup into the live database (type RESTORE to confirm). A safety backup of the
  current data is taken first, the app pauses for a moment, and everyone signs in again,
- change the time, switch it off, or change how many days backups are kept (the newest 3 are always kept).

Backups are saved in `server\backups` (each `.sql.gz` file has a `.json` file next to it with a
checksum). Copy the newest one to a USB drive or cloud folder now and then, so a disk failure
does not take the backups too. To use another folder, set `BACKUP_DIR` in `server\.env`.

`mysqldump.exe` and `mysql.exe` are found automatically in
`C:\Program Files\MySQL\MySQL Server 8.x\bin`. If the Backups page says it cannot find them,
set `MYSQL_BIN_DIR` in `server\.env` to that `bin` folder and restart the server.

The same engine works from the command line:

```bat
npm run backup                 & rem backup now
npm run restore -- latest      & rem check: restores into a temporary copy, compares row counts, deletes the copy
npm run restore -- bbms-20261211-020000.sql.gz --into bbms --yes   & rem replace live data (stop the app first)
```

## 8a. AI assistant (optional)

The round chat button at the bottom right answers questions about donating, requesting blood
and using the app. Without any setup it uses built-in answers. To let Claude answer (better
answers, any wording, any language):

1. Sign in at https://platform.claude.com, add a payment method or credits, and create an API key
   under **API keys**.
2. Add it to `server\.env`: `ANTHROPIC_API_KEY=sk-ant-...` (keep it secret; it never reaches the browser).
3. Restart the server. The console prints `AI assistant: on (claude-opus-5-5)`.

Cost with the default model (Claude Opus 5.5, $4 per million input tokens, $20 per million output
tokens): about 2 US cents per question, less for follow-up questions because the instructions are
cached. For a cheaper assistant set `ANTHROPIC_MODEL=claude-haiku-5-5` (about 20 times cheaper).
Each device can ask at most 20 questions a minute.

## 8b. Website details and messages

Sign in as the System Administrator, open **Settings** and scroll to **Website details** to set the
organisation name, tagline, phone, emergency number, email, address and opening hours. They appear in
the header, footer, About and Contact pages straight away.

Messages sent from the **Contact** page appear under **Messages** for the System Administrator and
the Blood Bank Administrator. Mark each one *Read* or *Closed* once handled.

## 9. Keep it running (NFR-03)

Open PowerShell **as administrator** in the project folder and run:

```powershell
powershell -ExecutionPolicy Bypass -File ops\windows\install-tasks.ps1
```

It asks for your Windows password (so the tasks run when you are signed out) and registers:

| Task | When | What |
| --- | --- | --- |
| BloodBank-Server | At Windows start-up | Runs the server and restarts it if it stops |
| BloodBank-HealthCheck | Every 5 minutes | Writes UP / DEGRADED / DOWN to `server\logs\uptime.log` |
| BloodBank-Backup | Daily at 02:00 | `npm run backup` |

Run `npm run build` once before, because the server task serves the built web app.
See availability with `ops\windows\uptime-report.ps1 -Days 30`. Remove the tasks with
`install-tasks.ps1 -Uninstall`. Also set MySQL's Windows service to start automatically
(it does by default).

## 10. Performance test (optional, NFR-01)

```bat
npm run build
npm run perf
```

One command does everything: it creates the temporary database `bbms_tmp_perf`, fills it with
5,000 donors, 20,000 blood units and 3,000 requests, starts a second copy of the app on port
4100 that uses only that database, runs 100 users for 60 seconds, prints the results (also
saved in `server\perf-results.json`), stops the second copy and deletes `bbms_tmp_perf`. Your
real data in `bbms` is not touched and the normal app on port 4000 can keep running.
Shorter run: `npm run perf -- --users 50 --seconds 20`.

`DB_POOL_MAX` in `server\.env` sets how many database connections the server may open (default 20).

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Invalid configuration in server/.env` | The message lists the missing or wrong setting. Compare with `server/.env.example`. |
| `Access denied for user 'bbms'@'localhost'` | `DB_PASSWORD` in `server\.env` does not match the password in `create-database.sql`. |
| `Access denied ... to database 'bbms_tmp_test'` (or `_check`, `_perf`) | Run `ops\sql\create-database.sql` again (from this version) as root. It adds the permission for the temporary databases. |
| `ECONNREFUSED 127.0.0.1:3306` | MySQL is not running. Open *Services*, find *MySQL80* (or *MySQL84*) and start it. |
| `MySQL refused to create the audit-log triggers` | Run `SET PERSIST log_bin_trust_function_creators = 1;` as root, then `npm run db:migrate` again. |
| Donor alert emails do not arrive | Start `mailpit.exe` and open http://localhost:8025. |
| "Your session has expired" | You were idle for 30 minutes (FR-01). Sign in again. The timeout is in *Settings*. |
| Account locked after wrong passwords | Wait 15 minutes, or the System Administrator clicks *Unlock* on the user's page. |
| `mysqldump was not found` | Set `MYSQL_BIN_DIR=C:\Program Files\MySQL\MySQL Server 8.4\bin` (your version) in `server\.env`. |
| `running scripts is disabled on this system` | Run PowerShell scripts with `powershell -ExecutionPolicy Bypass -File ...` as shown. |
| Port 4000 or 5173 already in use | Change `PORT` in `server\.env`, or close the other program. |
