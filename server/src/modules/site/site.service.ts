/**
 * Public website content: organisation details (stored in settings
 * under site_* keys, edited by the System Administrator) and the messages
 * people send from the Contact page.
 */
import type { Request } from 'express';
import {
  DEFAULT_SITE_INFO,
  type ContactMessageInput,
  type ContactStatus,
  type SiteInfo,
  type SiteInfoInput,
  type SiteInfoKey,
} from '@bbms/shared';
import { db } from '../../db/knex.js';
import { AppError } from '../../lib/errors.js';
import { recordAudit } from '../../lib/audit.js';
import { getNumberSetting } from '../../lib/settings.js';

const FIELD_TO_KEY: Record<keyof SiteInfoInput, SiteInfoKey> = {
  orgName: 'site_org_name',
  tagline: 'site_tagline',
  phone: 'site_phone',
  emergencyPhone: 'site_emergency_phone',
  email: 'site_email',
  address: 'site_address',
  hours: 'site_hours',
};

async function readSiteValues(): Promise<Record<SiteInfoKey, string>> {
  const rows: { setting_key: string; value: string }[] = await db('settings')
    .whereIn('setting_key', Object.keys(DEFAULT_SITE_INFO))
    .select('setting_key', 'value');
  return { ...DEFAULT_SITE_INFO, ...Object.fromEntries(rows.map((r) => [r.setting_key, r.value])) } as Record<SiteInfoKey, string>;
}

export async function getSiteInfo(): Promise<SiteInfo> {
  const v = await readSiteValues();
  return {
    orgName: v.site_org_name,
    tagline: v.site_tagline,
    phone: v.site_phone,
    emergencyPhone: v.site_emergency_phone,
    email: v.site_email,
    address: v.site_address,
    hours: v.site_hours,
    rules: {
      minAge: await getNumberSetting('min_donor_age'),
      maxAge: await getNumberSetting('max_donor_age'),
      minWeightKg: await getNumberSetting('min_donor_weight_kg'),
      intervalDays: await getNumberSetting('min_donation_interval_days'),
    },
  };
}

export async function updateSiteInfo(input: SiteInfoInput, req: Request): Promise<SiteInfo> {
  const current = await readSiteValues();
  const changed = (Object.keys(FIELD_TO_KEY) as (keyof SiteInfoInput)[]).filter((f) => input[f] !== current[FIELD_TO_KEY[f]]);
  if (changed.length) {
    await db.transaction(async (trx) => {
      for (const field of changed) {
        await trx('settings')
          .insert({ setting_key: FIELD_TO_KEY[field], value: input[field], updated_by: req.user!.id })
          .onConflict('setting_key')
          .merge(['value', 'updated_by']);
      }
      await recordAudit(
        {
          req,
          action: 'SITE_INFO_UPDATED',
          entityType: 'settings',
          oldValues: Object.fromEntries(changed.map((f) => [f, current[FIELD_TO_KEY[f]]])),
          newValues: Object.fromEntries(changed.map((f) => [f, input[f]])),
        },
        trx,
      );
    });
  }
  return getSiteInfo();
}

const toMessage = (r: any) => ({
  id: r.id,
  name: r.name,
  email: r.email,
  phone: r.phone,
  topic: r.topic,
  message: r.message,
  status: r.status as ContactStatus,
  createdAt: r.created_at,
  handledAt: r.handled_at,
  handledBy: r.handled_by_name ?? null,
});

export async function createMessage(input: ContactMessageInput, req: Request) {
  const [id] = await db('contact_messages').insert({
    name: input.name,
    email: input.email,
    phone: input.phone ?? null,
    topic: input.topic,
    message: input.message,
  });
  await recordAudit({ req, userId: req.user?.id ?? null, action: 'CONTACT_MESSAGE_RECEIVED', entityType: 'contact_message', entityId: id!, newValues: { topic: input.topic } });
  return id!;
}

export async function listMessages(f: { status?: ContactStatus; page: number; pageSize: number }) {
  const base = db('contact_messages as m').modify((q) => {
    if (f.status) q.where('m.status', f.status);
  });
  const [countRow] = await base.clone().count({ total: '*' });
  const rows = await base
    .clone()
    .leftJoin('users as u', 'u.id', 'm.handled_by')
    .select('m.*', 'u.full_name as handled_by_name')
    .orderBy('m.created_at', 'desc')
    .orderBy('m.id', 'desc')
    .limit(f.pageSize)
    .offset((f.page - 1) * f.pageSize);
  const [newRow] = await db('contact_messages').where({ status: 'New' }).count({ total: '*' });
  return {
    data: rows.map(toMessage),
    total: Number(countRow?.total ?? 0),
    page: f.page,
    pageSize: f.pageSize,
    newCount: Number(newRow?.total ?? 0),
  };
}

export async function setMessageStatus(id: number, status: ContactStatus, req: Request) {
  const row = await db('contact_messages').where({ id }).first();
  if (!row) throw AppError.notFound('Message not found.');
  if (row.status === status) return;
  await db.transaction(async (trx) => {
    await trx('contact_messages').where({ id }).update({ status, handled_by: req.user!.id, handled_at: trx.fn.now() });
    await recordAudit(
      { req, action: 'CONTACT_MESSAGE_STATUS', entityType: 'contact_message', entityId: id, oldValues: { status: row.status }, newValues: { status } },
      trx,
    );
  });
}
