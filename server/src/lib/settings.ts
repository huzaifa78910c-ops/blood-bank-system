/**
 * Reads configurable settings (the settings table) with a short cache, so the
 * session timeout, lockout rules and eligibility rules can change at runtime
 * without restarting the server.
 *
 * The same table also holds the minimum stock level of each blood group
 * (keys min_stock_A+, min_stock_O-, ...) and the public site details.
 */
import type { Knex } from 'knex';
import { BLOOD_GROUPS, DEFAULT_SETTINGS, DEFAULT_SITE_INFO, type BloodGroup, type SettingKey } from '@bbms/shared';
import { db } from '../db/knex.js';

const CACHE_MS = 30_000;
let cache: { values: Record<string, string>; loadedAt: number } | null = null;

/** Default minimum stock level per blood group (shortage threshold). */
export const DEFAULT_MIN_STOCK = 5;
export const minStockKey = (group: BloodGroup | string) => `min_stock_${group}`;

async function allValues(): Promise<Record<string, string>> {
  if (!cache || Date.now() - cache.loadedAt > CACHE_MS) {
    const rows: { setting_key: string; value: string }[] = await db('settings').select('setting_key', 'value');
    cache = { values: Object.fromEntries(rows.map((r) => [r.setting_key, r.value])), loadedAt: Date.now() };
  }
  return cache.values;
}

export async function getSettings(): Promise<Record<SettingKey, string>> {
  return { ...DEFAULT_SETTINGS, ...(await allValues()) } as Record<SettingKey, string>;
}

export async function getNumberSetting(key: SettingKey): Promise<number> {
  const value = Number((await getSettings())[key]);
  return Number.isFinite(value) ? value : Number(DEFAULT_SETTINGS[key]);
}

/** Minimum stock level of every blood group, read fresh from the database. */
export async function getMinStockLevels(executor: Knex | Knex.Transaction = db): Promise<Record<BloodGroup, number>> {
  const rows: { setting_key: string; value: string }[] = await executor('settings').where('setting_key', 'like', 'min\\_stock\\_%').select('setting_key', 'value');
  const byKey = new Map(rows.map((r) => [r.setting_key, Number(r.value)]));
  return Object.fromEntries(BLOOD_GROUPS.map((g) => [g, byKey.get(minStockKey(g)) ?? DEFAULT_MIN_STOCK])) as Record<BloodGroup, number>;
}

/** The organisation name shown on the website, reports and donor history. */
export async function getOrgName(): Promise<string> {
  return (await allValues()).site_org_name || DEFAULT_SITE_INFO.site_org_name;
}

/** Call after settings are changed so the next read sees the new values. */
export function invalidateSettingsCache(): void {
  cache = null;
}
