/**
 * /api/settings: eligibility, expiry, session and lockout settings
 * (System Administrator, SRS section 2.2).
 *   GET /   all settings with their allowed ranges
 *   PUT /   change one or more settings (validated, audited)
 */
import { Router } from 'express';
import { DEFAULT_SETTINGS, SETTING_RULES, updateSettingsSchema } from '@bbms/shared';
import { db } from '../../db/knex.js';
import { requireRole } from '../../middleware/auth.js';
import { parseBody } from '../../middleware/validate.js';
import { getSettings, invalidateSettingsCache } from '../../lib/settings.js';
import { recordAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';

export const settingsRouter = Router();
settingsRouter.use(requireRole('SYS_ADMIN'));

async function describe() {
  const values = await getSettings();
  return Object.entries(SETTING_RULES).map(([key, rule]) => ({
    key,
    ...rule,
    value: Number(values[key as keyof typeof DEFAULT_SETTINGS]),
    defaultValue: Number(DEFAULT_SETTINGS[key as keyof typeof DEFAULT_SETTINGS]),
  }));
}

settingsRouter.get('/', async (_req, res) => {
  res.json({ data: await describe() });
});

settingsRouter.put('/', async (req, res) => {
  const input = parseBody(updateSettingsSchema, req.body);
  const current = await getSettings();
  const merged = { ...current, ...Object.fromEntries(Object.entries(input).map(([k, v]) => [k, String(v)])) };
  // Cross-field checks against the stored values too.
  if (Number(merged.min_donor_age) >= Number(merged.max_donor_age)) {
    throw AppError.badRequest('Maximum donor age must be above minimum donor age.');
  }
  if (Number(merged.min_volume_ml) >= Number(merged.max_volume_ml)) {
    throw AppError.badRequest('Maximum volume must be above minimum volume.');
  }
  const dv = Number(merged.default_volume_ml);
  if (dv < Number(merged.min_volume_ml) || dv > Number(merged.max_volume_ml)) {
    throw AppError.badRequest('Default volume must be between the minimum and maximum volume.');
  }

  const changed = Object.entries(input).filter(([k, v]) => String(v) !== current[k as keyof typeof current]);
  await db.transaction(async (trx) => {
    for (const [key, value] of changed) {
      await trx('settings')
        .insert({ setting_key: key, value: String(value), updated_by: req.user!.id })
        .onConflict('setting_key')
        .merge(['value', 'updated_by']);
    }
    if (changed.length) {
      await recordAudit(
        {
          req,
          action: 'SETTINGS_UPDATED',
          entityType: 'settings',
          oldValues: Object.fromEntries(changed.map(([k]) => [k, current[k as keyof typeof current]])),
          newValues: Object.fromEntries(changed.map(([k, v]) => [k, String(v)])),
        },
        trx,
      );
    }
  });
  invalidateSettingsCache();
  res.json({ data: await describe() });
});
