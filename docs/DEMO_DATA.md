# Demo (sample) data

`npm run db:demo` fills every table with realistic sample records, so each page, dashboard,
report and PDF has something to show during a demo or viva. It does not change any code
or page: the app reads the rows from MySQL exactly like real data.

## Load it

In the project folder (VS Code Command Prompt), with MySQL running:

```bat
npm run db:demo
```

It takes a few seconds and prints how many rows each table now has. Then start the app
as usual (`npm start`, or `npm run dev`).

- Safe to run again: if the demo accounts already exist it prints
  "Demo data is already loaded" and changes nothing.
- It never removes or changes your own records. It only adds new ones.
- Everything is written in one transaction: if anything goes wrong, nothing is saved.

## Demo accounts

Every demo account uses the password **Demo@12345**. Your System Administrator
(from `server\.env`) is not changed.

| Username | Role | Good for showing |
| --- | --- | --- |
| `bb.admin` | Blood Bank Administrator | Dashboard, approvals, reports and PDFs, camps, donor alerts, contact inbox |
| `staff.bilal` (also `staff.sana`, `staff.usman`) | Blood Bank Staff | Request queue, issuing units, recording donations, inventory |
| `hs.greencrescent` (also `hs.citycare`, `hs.ravi`, `hs.margalla`, `hs.potohar`) | Hospital Staff | Hospital's own requests, the Critical O- request |
| `patient.zainab` (also `patient.hamza`, `patient.maryam`, `patient.faisal`, `patient.noor`) | Patient / Attendant | Own requests and status notifications |
| `donor.ali` | Blood Donor | Profile, eligibility, donation history, an alert he accepted |

The other 79 donors use the username shown on the Donors page (for example
`adeel.akhtar`) and the same password.

## What is in it

All dates are relative to the day you run the command, so the data always looks current.

| Area | Sample data |
| --- | --- |
| Hospitals | 7 (one inactive) and a second blood bank branch in Rawalpindi |
| Users | 1 Blood Bank Admin, 3 staff, 5 hospital staff, 5 patients, 80 donors (one deactivated) |
| Donors | Every blood group; Eligible and Not Eligible for each rule: too soon after a donation, underweight, over 60, under 18, a failed-screening flag still under review, and a self-declared donation not yet confirmed |
| Donations | About 150 over the past year, including 2 camps; 4 failed screening |
| Blood units | Available, Issued, Expired and Discarded; some expire within 7 days (expiry alerts); some groups below the minimum stock level (shortages) |
| Requests | About 40: Pending (one Critical with a shortage), Approved, partly issued, Fulfilled and Rejected, with full status history |
| Issues | Units issued earliest expiry first, only compatible and in-date units |
| Camps | 2 completed (with donations), 1 cancelled, 2 planned with target groups |
| Donor alerts | 3 alerts by email and SMS, with sent and failed deliveries and Accepted, Declined and Pending replies |
| Notifications | Bell notifications for every role (older ones marked read) |
| Audit log | Sign-ins, failed sign-ins, every recorded action, in date order |
| Contact messages | 6 messages from the public Contact page, New, Read and Closed |

All 11 tables get rows (see [DATABASE.md](DATABASE.md)). Donor alerts are rows in
`notifications`, and the status history of units and requests is in `audit_logs`.
Backups are files in `server\backups`, made from the Backups page.

## How it stays consistent

`server/src/db/demo-data.ts` builds the data by replaying the app's own rules: the same
eligibility engine checks every donation on its date, failed screening discards the unit
and flags the donor, units are issued only when compatible and in date, and units past
their expiry date are expired the way the hourly expiry job does it. The automated test
`server/tests/m11.demo-data.test.ts` checks these rules on every `npm test`.

## Start again from an empty database

Only if you want to remove everything (your own records too). In MySQL Workbench run:

```sql
DROP DATABASE bbms;
CREATE DATABASE bbms CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
```

Then in the project folder:

```bat
npm run db:setup
npm run db:demo
```
