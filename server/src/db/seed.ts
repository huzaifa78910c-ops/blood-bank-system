/**
 * Reference data every installation needs. Safe to run more than once:
 * rows that already exist are left untouched (no demo or fake records).
 *
 * Seeds: default settings, the minimum stock level of each blood group
 * (settings keys min_stock_A+, min_stock_O-, ...) and the first
 * System Administrator account from server/.env.
 */
import type { Knex } from 'knex';
import { BLOOD_GROUPS, DEFAULT_SETTINGS, ROLES } from '@bbms/shared';
import { env } from '../config/env.js';
import { hashPassword } from '../lib/password.js';
import { DEFAULT_MIN_STOCK, minStockKey } from '../lib/settings.js';

export async function seedReferenceData(knex: Knex): Promise<void> {
  await knex.transaction(async (trx) => {
    // Settings
    for (const [setting_key, value] of Object.entries(DEFAULT_SETTINGS)) {
      await trx('settings').insert({ setting_key, value }).onConflict('setting_key').ignore();
    }
    // Minimum stock level per blood group (below it = shortage, FR-06)
    for (const group of BLOOD_GROUPS) {
      await trx('settings').insert({ setting_key: minStockKey(group), value: String(DEFAULT_MIN_STOCK) }).onConflict('setting_key').ignore();
    }

    // First System Administrator
    const existingAdmin = await trx('users')
      .where({ username: env.SEED_ADMIN_USERNAME })
      .orWhere({ email: env.SEED_ADMIN_EMAIL })
      .first();
    if (!existingAdmin) {
      await trx('users').insert({
        role: ROLES.SYS_ADMIN,
        username: env.SEED_ADMIN_USERNAME,
        email: env.SEED_ADMIN_EMAIL,
        password_hash: await hashPassword(env.SEED_ADMIN_PASSWORD),
        full_name: env.SEED_ADMIN_FULL_NAME,
        is_active: true,
      });
    }
  });
}
