-- One-time MySQL setup for the Blood Bank Management System.
-- Run it as the MySQL root user, for example in a Command Prompt:
--   mysql -u root -p < ops\sql\create-database.sql
-- or open it in MySQL Workbench and execute it (lightning-bolt button).
--
-- Before running: replace change_me below with your own password, and put
-- the same password in server/.env (DB_PASSWORD).
--
-- The app keeps ALL its data in ONE database: bbms.
-- Running this file again is safe: it never deletes or changes data in bbms.

CREATE DATABASE IF NOT EXISTS bbms CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE USER IF NOT EXISTS 'bbms'@'localhost' IDENTIFIED BY 'change_me';
GRANT ALL PRIVILEGES ON bbms.* TO 'bbms'@'localhost';

-- Temporary databases. These are NOT created here and normally do not exist.
-- The app creates one for a few minutes when it needs an empty copy, and deletes
-- it straight away when the job ends:
--   bbms_tmp_test   while the automated tests run (npm test)
--   bbms_tmp_check  while the Backups page "Check" button checks a backup
--   bbms_tmp_perf   while the load test runs (npm run perf -w server)
-- These lines only give the app permission to create and delete them.
GRANT ALL PRIVILEGES ON bbms_tmp_test.* TO 'bbms'@'localhost';
GRANT ALL PRIVILEGES ON bbms_tmp_check.* TO 'bbms'@'localhost';
GRANT ALL PRIVILEGES ON bbms_tmp_perf.* TO 'bbms'@'localhost';

-- Needed by mysqldump for consistent backups (NFR-06).
GRANT PROCESS ON *.* TO 'bbms'@'localhost';

-- Clean-up for older versions of this app, which kept three extra databases.
-- They never held real data (only test and practice copies), so they are removed.
DROP DATABASE IF EXISTS bbms_test;
DROP DATABASE IF EXISTS bbms_perf;
DROP DATABASE IF EXISTS bbms_restore_check;
REVOKE IF EXISTS ALL PRIVILEGES ON bbms_test.* FROM 'bbms'@'localhost';
REVOKE IF EXISTS ALL PRIVILEGES ON bbms_perf.* FROM 'bbms'@'localhost';
REVOKE IF EXISTS ALL PRIVILEGES ON bbms_restore_check.* FROM 'bbms'@'localhost';
FLUSH PRIVILEGES;

-- The audit log is made append-only with database triggers (created by npm run db:setup).
-- MySQL has binary logging on by default, and then only accounts with SUPER may
-- create triggers unless this option is on. It is a server-wide setting that
-- PERSIST keeps across MySQL restarts. It is safe on a single-user localhost server.
SET PERSIST log_bin_trust_function_creators = 1;
