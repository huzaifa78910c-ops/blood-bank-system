/**
 * The complete database schema: 11 tables, in one readable file.
 *
 *   1. users             every account; role, hospital link and lockout fields
 *   2. hospitals         hospitals that request blood
 *   3. donors            donor profile and eligibility (one per donor user)
 *   4. donation_camps    planned blood donation camps and their target groups
 *   5. donations         each donation event and its screening result
 *   6. blood_units       each bag of blood: stock, expiry, discard and issue
 *   7. blood_requests    blood requests from hospitals and patients
 *   8. notifications     in-app notifications, including donor alerts and replies
 *   9. contact_messages  messages sent from the public Contact page
 *  10. audit_logs        append-only log of every critical action and status change
 *  11. settings          system settings, minimum stock levels, site details
 *
 * Simple values are stored directly instead of in lookup tables: a user's role
 * and every blood group are MySQL ENUM columns, and a camp's target groups are a
 * MySQL SET column. The blood compatibility chart is a constant in
 * packages/shared/src/constants.ts (COMPATIBLE_DONORS).
 *
 * Stock is never stored as a counter: it is counted from blood_units rows, so it
 * can never go negative (FR-06). Foreign keys use RESTRICT so referenced records
 * cannot be hard-deleted; user-facing records are soft-deleted through deleted_at.
 *
 * Login sessions are kept in the server's memory (middleware/session.ts), so there
 * is no sessions table. The schema is created once by `npm run db:setup`; there are
 * no migration bookkeeping tables.
 */
import type { Knex } from 'knex';
import {
  ALERT_RESPONSES,
  BLOOD_GROUPS,
  CAMP_STATUSES,
  CONTACT_STATUSES,
  DELIVERY_STATUSES,
  ELIGIBILITY_STATUSES,
  GENDERS,
  REQUEST_STATUSES,
  ROLES,
  SCREENING_RESULTS,
  UNIT_STATUSES,
} from '@bbms/shared';

/**
 * Version of this table layout, saved in settings (key schema_version).
 * Backups record it, so a backup made by an older layout is never restored over this one.
 */
export const SCHEMA_VERSION = 'm12-11-tables';

/** The 11 tables, in the order they are created (parents before children). */
export const TABLES = [
  'users',
  'hospitals',
  'donors',
  'donation_camps',
  'donations',
  'blood_units',
  'blood_requests',
  'notifications',
  'contact_messages',
  'audit_logs',
  'settings',
] as const;

const bloodGroup = (t: Knex.CreateTableBuilder, name: string) => t.enu(name, [...BLOOD_GROUPS]);

/** created_at / updated_at maintained by MySQL itself. */
function timestamps(knex: Knex, t: Knex.CreateTableBuilder) {
  t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
  t.timestamp('updated_at').notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
}

function userFk(t: Knex.CreateTableBuilder, column: string, nullable = true) {
  const col = t.integer(column).unsigned();
  if (!nullable) col.notNullable();
  else col.nullable();
  t.foreign(column).references('users.id').onDelete('RESTRICT');
}

/** True when the schema already exists in the connected database. */
export async function schemaExists(knex: Knex): Promise<boolean> {
  return knex.schema.hasTable('users');
}

/** Creates all 11 tables, their CHECK rules and the audit-log protection triggers. */
export async function createSchema(knex: Knex): Promise<void> {
  // ---------- 1. users ----------
  await knex.schema.createTable('users', (t) => {
    t.increments('id').primary();
    t.enu('role', Object.values(ROLES)).notNullable();
    t.string('username', 50).notNullable().unique();
    t.string('email', 191).notNullable().unique();
    t.string('password_hash', 100).notNullable();
    t.string('full_name', 120).notNullable();
    t.string('phone', 20).nullable();
    t.boolean('is_active').notNullable().defaultTo(true);
    t.integer('failed_login_count').unsigned().notNullable().defaultTo(0);
    t.timestamp('locked_until').nullable();
    t.timestamp('last_login_at').nullable();
    // Hospital Staff only: the hospital they work for (UC-05).
    t.integer('hospital_id').unsigned().nullable();
    t.string('designation', 80).nullable();
    timestamps(knex, t);
    t.timestamp('deleted_at').nullable();
    t.index(['role', 'is_active']);
  });

  // ---------- 2. hospitals ----------
  await knex.schema.createTable('hospitals', (t) => {
    t.increments('id').primary();
    t.string('name', 150).notNullable().unique();
    t.string('city', 80).notNullable();
    t.string('address', 255).nullable();
    t.string('phone', 20).nullable();
    t.boolean('is_active').notNullable().defaultTo(true);
    timestamps(knex, t);
  });
  await knex.schema.alterTable('users', (t) => {
    t.foreign('hospital_id').references('hospitals.id').onDelete('RESTRICT');
  });

  // ---------- 3. donors ----------
  await knex.schema.createTable('donors', (t) => {
    t.increments('id').primary();
    t.integer('user_id').unsigned().notNullable().unique().references('users.id').onDelete('RESTRICT');
    t.string('donor_code', 20).notNullable().unique();
    t.enu('gender', [...GENDERS]).notNullable();
    t.date('date_of_birth').notNullable();
    t.decimal('weight_kg', 5, 1).notNullable();
    bloodGroup(t, 'blood_group').notNullable();
    t.string('phone', 20).notNullable();
    t.string('address', 255).notNullable();
    t.string('city', 80).notNullable();
    t.date('last_donation_date').nullable();
    t.boolean('last_donation_confirmed').notNullable().defaultTo(false);
    t.boolean('screening_flagged').notNullable().defaultTo(false);
    t.timestamp('screening_flagged_at').nullable();
    t.string('screening_flag_cleared_reason', 255).nullable();
    userFk(t, 'screening_flag_cleared_by');
    t.timestamp('screening_flag_cleared_at').nullable();
    t.enu('eligibility_status', [...ELIGIBILITY_STATUSES]).notNullable().defaultTo('Unknown');
    t.string('eligibility_reason', 255).nullable();
    t.date('next_eligible_date').nullable();
    t.timestamp('eligibility_checked_at').nullable();
    timestamps(knex, t);
    t.timestamp('deleted_at').nullable();
    t.index(['blood_group', 'city', 'eligibility_status']);
    t.index(['city']);
  });

  // ---------- 4. donation_camps ----------
  await knex.schema.createTable('donation_camps', (t) => {
    t.increments('id').primary();
    t.string('name', 150).notNullable();
    t.date('camp_date').notNullable();
    t.string('location', 255).notNullable();
    t.string('city', 80).notNullable();
    // Blood groups the camp aims to collect, e.g. 'O-,A-' (MySQL SET).
    t.specificType('target_groups', `SET(${BLOOD_GROUPS.map((g) => `'${g}'`).join(',')})`).nullable();
    t.enu('status', [...CAMP_STATUSES]).notNullable().defaultTo('Planned');
    t.text('notes').nullable();
    userFk(t, 'created_by', false);
    timestamps(knex, t);
    t.timestamp('deleted_at').nullable();
    t.index(['camp_date']);
  });

  // ---------- 5. donations ----------
  await knex.schema.createTable('donations', (t) => {
    t.increments('id').primary();
    t.integer('donor_id').unsigned().notNullable().references('donors.id').onDelete('RESTRICT');
    t.integer('camp_id').unsigned().nullable().references('donation_camps.id').onDelete('RESTRICT');
    t.date('donation_date').notNullable();
    t.integer('volume_ml').unsigned().notNullable();
    t.enu('screening_result', [...SCREENING_RESULTS]).notNullable();
    t.string('screening_notes', 500).nullable();
    userFk(t, 'recorded_by', false);
    userFk(t, 'screened_by', false);
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['donor_id', 'donation_date']);
    t.index(['donation_date']);
  });

  // ---------- 7. blood_requests (created before blood_units, which point to it) ----------
  await knex.schema.createTable('blood_requests', (t) => {
    t.increments('id').primary();
    t.string('request_code', 20).notNullable().unique();
    userFk(t, 'requester_id', false);
    t.string('patient_name', 120).notNullable();
    t.integer('hospital_id').unsigned().notNullable().references('hospitals.id').onDelete('RESTRICT');
    bloodGroup(t, 'blood_group').notNullable();
    t.integer('units_requested').unsigned().notNullable();
    t.integer('units_issued').unsigned().notNullable().defaultTo(0);
    // Stored low to high, so ORDER BY urgency DESC puts Critical first.
    t.enu('urgency', ['Normal', 'Urgent', 'Critical']).notNullable();
    t.date('required_date').notNullable();
    t.enu('status', [...REQUEST_STATUSES]).notNullable().defaultTo('Pending');
    t.string('rejection_reason', 255).nullable();
    t.string('notes', 500).nullable();
    t.boolean('shortage_flagged').notNullable().defaultTo(false);
    timestamps(knex, t);
    t.timestamp('deleted_at').nullable();
    t.index(['status', 'urgency', 'required_date'], 'idx_requests_queue');
    t.index(['requester_id', 'created_at']);
    t.index(['created_at']);
  });

  // ---------- 6. blood_units ----------
  await knex.schema.createTable('blood_units', (t) => {
    t.increments('id').primary();
    t.string('unit_code', 40).notNullable().unique(); // duplicate unit IDs rejected by MySQL
    t.integer('donation_id').unsigned().notNullable().unique().references('donations.id').onDelete('RESTRICT');
    bloodGroup(t, 'blood_group').notNullable();
    t.date('collection_date').notNullable();
    t.date('expiry_date').notNullable();
    t.integer('volume_ml').unsigned().notNullable();
    t.enu('status', [...UNIT_STATUSES]).notNullable();
    t.string('discard_reason', 255).nullable();
    // Filled in when the unit is issued against a request (FR-09).
    t.integer('request_id').unsigned().nullable().references('blood_requests.id').onDelete('RESTRICT');
    userFk(t, 'issued_by');
    t.timestamp('issued_at').nullable();
    t.string('issued_to', 120).nullable();
    timestamps(knex, t);
    t.index(['status', 'blood_group', 'expiry_date'], 'idx_units_stock');
    t.index(['expiry_date']);
    t.index(['request_id', 'issued_at']);
    t.index(['issued_at']);
  });

  // ---------- 8. notifications (bell messages and donor alerts) ----------
  await knex.schema.createTable('notifications', (t) => {
    t.increments('id').primary();
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('RESTRICT');
    t.string('type', 40).notNullable();
    t.string('title', 150).notNullable();
    t.string('body', 500).nullable();
    t.string('link', 255).nullable();
    t.timestamp('read_at').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    // Donor alert fields (FR-11), filled only when type = 'DONOR_ALERT'.
    // All donors alerted together share one alert_id (the id of the first row).
    t.integer('alert_id').unsigned().nullable();
    t.integer('request_id').unsigned().nullable().references('blood_requests.id').onDelete('RESTRICT');
    bloodGroup(t, 'blood_group').nullable();
    userFk(t, 'sent_by');
    t.enu('email_status', [...DELIVERY_STATUSES]).nullable(); // null = not sent by email
    t.enu('sms_status', [...DELIVERY_STATUSES]).nullable(); // null = not sent by SMS
    t.string('delivery_error', 255).nullable();
    t.timestamp('delivered_at').nullable();
    t.enu('response', [...ALERT_RESPONSES]).nullable();
    t.timestamp('responded_at').nullable();
    t.string('response_token_hash', 64).nullable().unique();
    t.index(['user_id', 'read_at']);
    t.index(['alert_id']);
    t.index(['request_id']);
  });

  // ---------- 9. contact_messages ----------
  await knex.schema.createTable('contact_messages', (t) => {
    t.increments('id').primary();
    t.string('name', 120).notNullable();
    t.string('email', 255).notNullable();
    t.string('phone', 30).nullable();
    t.string('topic', 40).notNullable();
    t.text('message').notNullable();
    t.enu('status', [...CONTACT_STATUSES]).notNullable().defaultTo('New');
    t.integer('handled_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('handled_at').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['status', 'created_at']);
  });

  // ---------- 10. audit_logs ----------
  await knex.schema.createTable('audit_logs', (t) => {
    t.bigIncrements('id').primary();
    userFk(t, 'user_id'); // null = system or anonymous (e.g. failed login)
    t.string('action', 64).notNullable();
    t.string('entity_type', 64).notNullable();
    t.string('entity_id', 64).nullable();
    t.json('old_values').nullable();
    t.json('new_values').nullable();
    t.string('ip_address', 45).nullable();
    t.string('user_agent', 255).nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['entity_type', 'entity_id']);
    t.index(['user_id', 'created_at']);
    t.index(['created_at']);
  });

  // ---------- 11. settings ----------
  await knex.schema.createTable('settings', (t) => {
    t.string('setting_key', 64).primary();
    t.string('value', 255).notNullable();
    userFk(t, 'updated_by');
    t.timestamp('updated_at').notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
  });

  await knex('settings').insert({ setting_key: 'schema_version', value: SCHEMA_VERSION });

  // ---------- CHECK rules (MySQL 8.0.16+) ----------
  const checks: [string, string, string][] = [
    ['users', 'chk_user_hospital', "role <> 'HOSPITAL_STAFF' OR hospital_id IS NOT NULL"],
    ['donors', 'chk_donor_weight', 'weight_kg > 0 AND weight_kg < 300'],
    ['donations', 'chk_donation_volume', 'volume_ml BETWEEN 100 AND 1000'],
    ['blood_units', 'chk_unit_dates', 'expiry_date > collection_date'],
    ['blood_units', 'chk_unit_discard_reason', "status <> 'Discarded' OR discard_reason IS NOT NULL"],
    ['blood_units', 'chk_unit_issue', "status <> 'Issued' OR request_id IS NOT NULL"],
    ['blood_requests', 'chk_request_units', 'units_requested >= 1 AND units_issued <= units_requested'],
    ['blood_requests', 'chk_request_rejection_reason', "status <> 'Rejected' OR rejection_reason IS NOT NULL"],
  ];
  for (const [table, name, expr] of checks) {
    await knex.raw(`ALTER TABLE ?? ADD CONSTRAINT ?? CHECK (${expr})`, [table, name]);
  }

  // ---------- audit_logs is append-only (FR-17, NFR-05) ----------
  try {
    await knex.raw(`
      CREATE TRIGGER trg_audit_logs_no_update BEFORE UPDATE ON audit_logs
      FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only'
    `);
    await knex.raw(`
      CREATE TRIGGER trg_audit_logs_no_delete BEFORE DELETE ON audit_logs
      FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only'
    `);
  } catch (err: any) {
    if (err?.code === 'ER_BINLOG_CREATE_ROUTINE_NEED_SUPER') {
      throw new Error(
        'MySQL refused to create the audit-log triggers. Run this once as the MySQL root user, then run setup again:\n' +
          '  SET PERSIST log_bin_trust_function_creators = 1;\n(It is included in ops/sql/create-database.sql.)',
      );
    }
    throw err;
  }
}

/** Removes every table (used only by tests and the restore drill on temporary databases). */
export async function dropSchema(knex: Knex): Promise<void> {
  await knex.raw('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const table of [...TABLES].reverse()) await knex.schema.dropTableIfExists(table);
  } finally {
    await knex.raw('SET FOREIGN_KEY_CHECKS = 1');
  }
}
