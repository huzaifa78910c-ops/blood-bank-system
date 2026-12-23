# Database: 11 tables

The whole app keeps its data in **one MySQL database, `bbms`, with 11 tables**. They are all
created by one readable file, `server/src/db/schema.ts`, when you run `npm run db:setup`.
Open MySQL Workbench, expand `bbms` > Tables, and these 11 are all you will see.

| # | Table | What one row is | Main links |
|---|---|---|---|
| 1 | `users` | One account. Its `role` column says which of the 6 roles it has (System Administrator, Blood Bank Administrator, Blood Bank Staff, Hospital Staff, Patient, Donor). Hospital Staff rows also have `hospital_id` and `designation`. Lockout fields (`failed_login_count`, `locked_until`) are here too. | `hospital_id` to `hospitals` |
| 2 | `hospitals` | One hospital that can request blood. | |
| 3 | `donors` | The donor profile of a Donor account: gender, date of birth, weight, `blood_group`, city, last donation, screening flag and saved eligibility. | `user_id` to `users` |
| 4 | `donation_camps` | One planned blood donation camp. `target_groups` holds the blood groups it aims to collect, for example `A-,O-`. | `created_by` to `users` |
| 5 | `donations` | One donation event: date, volume and screening result (Passed or Failed). | `donor_id` to `donors`, `camp_id` to `donation_camps` |
| 6 | `blood_units` | One bag of blood made from a donation: unit ID, blood group, expiry date and status (Available, Issued, Expired, Discarded). When a unit is issued, `request_id`, `issued_by`, `issued_at` and `issued_to` say for which request, by whom, when and to whom. | `donation_id` to `donations`, `request_id` to `blood_requests` |
| 7 | `blood_requests` | One blood request from a hospital or patient: blood group, units, urgency, required date, status (Pending, Approved, Fulfilled, Rejected). | `requester_id` to `users`, `hospital_id` to `hospitals` |
| 8 | `notifications` | One message in a user's bell. A **donor alert** (FR-11) is also a notification: one row per alerted donor, with the email and SMS delivery status, the donor's response (Accepted / Declined) and the hashed link token. Rows sent together share one `alert_id`. | `user_id` to `users`, `request_id` to `blood_requests` |
| 9 | `contact_messages` | One message sent from the public Contact page. | `handled_by` to `users` |
| 10 | `audit_logs` | One record of a critical action: who, what, which record, old and new values, IP address and time. It is append-only (database triggers block changes and deletes). It also holds the **status history** of every blood unit and request. | `user_id` to `users` |
| 11 | `settings` | One setting (key and value): eligibility rules, session and lockout rules, backup schedule, website details, the minimum stock level of each blood group (`min_stock_A+` ... `min_stock_O-`) and `schema_version`. | |

## Why 11 and not more

Simple values are stored directly instead of in extra lookup tables:

- **Roles** are a fixed list of 6, so `users.role` is a MySQL `ENUM`.
- **Blood groups** are a fixed list of 8 (A+, A-, B+, B-, AB+, AB-, O+, O-), so every
  `blood_group` column is an `ENUM`. MySQL rejects any other value.
- **Blood compatibility** (which donor groups a patient can receive) never changes, so it is a
  constant in the code: `COMPATIBLE_DONORS` in `packages/shared/src/constants.ts` (SRS 1.5).
- **Status history** of units and requests is read from `audit_logs`, which already records
  every status change with the user and time.
- **Login sessions** are kept in the server's memory. Restarting the server signs everyone out.

## Rules the database itself enforces

- A unit ID can only be used once (`UNIQUE` on `blood_units.unit_code`): duplicate unit IDs are rejected.
- A unit's expiry date must be after its collection date.
- A Discarded unit must have a reason; an Issued unit must name its request.
- A Hospital Staff account must name its hospital.
- A request needs at least 1 unit, can never have more units issued than requested, and a Rejected request needs a reason.
- Donation volume must be 100 to 1000 mL; donor weight must be between 0 and 300 kg.
- Foreign keys use `RESTRICT`, so records that others point to cannot be deleted. People,
  donors, requests and camps are soft-deleted (`deleted_at`) instead.
- Stock is never stored as a number: it is counted from Available, unexpired rows of
  `blood_units`, so it can never go negative.

## Which table each screen uses

| Screen | Tables |
|---|---|
| Register, sign in, Users | `users`, `hospitals`, `audit_logs` |
| My donor profile, Donors | `donors`, `users`, `settings` (eligibility rules) |
| Record donation, Donations | `donations`, `blood_units`, `donors`, `donation_camps`, `audit_logs` |
| Inventory, expiry alerts | `blood_units`, `settings` (minimum stock, alert days), `audit_logs` (unit history) |
| Request blood, Requests, issue | `blood_requests`, `blood_units`, `hospitals`, `notifications`, `audit_logs` (timeline) |
| Donor alerts, My alerts | `notifications`, `donors`, `blood_requests` |
| Donation camps | `donation_camps`, `donations`, `donors` |
| Reports and PDF | `blood_units`, `donations`, `blood_requests`, `audit_logs`, `settings` |
| Messages (Contact page) | `contact_messages` |
| Settings, website details | `settings` |
| Audit log | `audit_logs` |
| Bell icon | `notifications` |
