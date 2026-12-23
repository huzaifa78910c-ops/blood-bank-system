/**
 * FR-15 / UC-08: stock, donation, request, expiry/wastage and shortage
 * reports for a date range. Every figure is compiled from the database at
 * request time; the same report object feeds the screen and the PDF.
 *
 * Date ranges are inclusive calendar days. Timestamps are compared with
 * [from 00:00:00, to + 1 day) so the whole last day counts.
 */
import { BLOOD_GROUPS, REPORT_LABELS, localToday, type ReportType } from '@bbms/shared';
import type { Knex } from 'knex';
import { db } from '../../db/knex.js';
import { expireUnits } from '../inventory/expiry.js';
import { getMinStockLevels } from '../../lib/settings.js';

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}
export interface ReportTable {
  title: string;
  columns: ReportColumn[];
  rows: Record<string, string | number | null>[];
  note?: string;
}
export interface Report {
  type: ReportType;
  title: string;
  from: string;
  to: string;
  generatedAt: string;
  empty: boolean;
  emptyMessage: string;
  summary: { label: string; value: string | number }[];
  tables: ReportTable[];
}

/** Longest detail list kept in a report; totals always cover every row. */
export const DETAIL_LIMIT = 500;

const n = (v: unknown) => Number(v ?? 0);
function inRange(q: Knex.QueryBuilder, column: string, from: string, to: string) {
  q.where(column, '>=', `${from} 00:00:00`).where(column, '<', db.raw('DATE_ADD(?, INTERVAL 1 DAY)', [to]));
}
function base(type: ReportType, from: string, to: string): Omit<Report, 'empty' | 'emptyMessage' | 'summary' | 'tables'> {
  return { type, title: REPORT_LABELS[type], from, to, generatedAt: new Date().toISOString() };
}
const groupCol: ReportColumn = { key: 'bloodGroup', label: 'Blood group' };
const num = (key: string, label: string): ReportColumn => ({ key, label, align: 'right' });
function byGroup<T extends Record<string, unknown>>(rows: T[], key = 'code') {
  return new Map(rows.map((r) => [String(r[key]), r]));
}
const detailNote = (count: number) => (count > DETAIL_LIMIT ? `Showing the first ${DETAIL_LIMIT} of ${count} rows. Totals above include every row.` : undefined);

/**
 * Unit status changes, read from the audit log (each change is one audit row
 * for the unit with new_values.status). Columns: h.to_status, h.reason,
 * h.changed_at, h.id, plus the unit row as u.
 */
const TO_STATUS = "JSON_UNQUOTE(JSON_EXTRACT(h.new_values, '$.status'))";
function unitStatusChanges(statuses: string[]) {
  return db('audit_logs as h')
    .joinRaw('JOIN blood_units u ON u.id = h.entity_id')
    .where('h.entity_type', 'blood_unit')
    .whereRaw(`${TO_STATUS} IN (${statuses.map(() => '?').join(',')})`, statuses);
}

/** Current available units and volume per blood group, with each group's minimum stock level. */
async function currentStock(today: string) {
  const counted: any[] = await db('blood_units')
    .where('status', 'Available')
    .where('expiry_date', '>=', today)
    .groupBy('blood_group')
    .select('blood_group as code', db.raw('COUNT(*) as available'), db.raw('COALESCE(SUM(volume_ml),0) as volume'));
  const minLevels = await getMinStockLevels();
  const byCode = byGroup(counted);
  return new Map(BLOOD_GROUPS.map((code) => [code, { ...(byCode.get(code) ?? { available: 0, volume: 0 }), min_stock_level: minLevels[code] }]));
}

/** Units counted by status change (Issued / Expired / Discarded) inside the range. */
async function movements(from: string, to: string) {
  const q = unitStatusChanges(['Issued', 'Expired', 'Discarded'])
    .groupBy('u.blood_group', db.raw(TO_STATUS))
    .select('u.blood_group as code', db.raw(`${TO_STATUS} as to_status`), db.raw('COUNT(DISTINCT u.id) as c'));
  inRange(q, 'h.created_at', from, to);
  const out = new Map<string, { Issued: number; Expired: number; Discarded: number }>();
  for (const r of (await q) as any[]) {
    const m = out.get(r.code) ?? { Issued: 0, Expired: 0, Discarded: 0 };
    m[r.to_status as 'Issued'] = n(r.c);
    out.set(r.code, m);
  }
  return out;
}

async function stock(from: string, to: string): Promise<Report> {
  const today = localToday();
  const current = await currentStock(today);
  const collected = byGroup(
    await db('blood_units as u').whereBetween('u.collection_date', [from, to]).groupBy('u.blood_group').select('u.blood_group as code', db.raw('COUNT(*) as c')),
  );
  const moves = await movements(from, to);
  const rows = BLOOD_GROUPS.map((code) => {
    const c = current.get(code) as any;
    const m = moves.get(code) ?? { Issued: 0, Expired: 0, Discarded: 0 };
    const available = n(c?.available);
    const min = n(c?.min_stock_level);
    return {
      bloodGroup: code,
      collected: n((collected.get(code) as any)?.c),
      issued: m.Issued,
      expired: m.Expired,
      discarded: m.Discarded,
      available,
      volumeMl: n(c?.volume),
      minStock: min,
      level: available < min ? 'Below minimum' : 'OK',
    };
  });
  const total = (k: keyof (typeof rows)[number]) => rows.reduce((s, r) => s + Number(r[k]), 0);
  const movement = total('collected') + total('issued') + total('expired') + total('discarded');
  return {
    ...base('stock', from, to),
    empty: movement === 0 && total('available') === 0,
    emptyMessage: 'No stock or stock movement in this date range.',
    summary: [
      { label: 'Units collected', value: total('collected') },
      { label: 'Units issued', value: total('issued') },
      { label: 'Units expired', value: total('expired') },
      { label: 'Units discarded', value: total('discarded') },
      { label: `Available today (${today})`, value: total('available') },
      { label: 'Groups below minimum', value: rows.filter((r) => r.level !== 'OK').length },
    ],
    tables: [
      {
        title: 'Stock by blood group',
        columns: [groupCol, num('collected', 'Collected'), num('issued', 'Issued'), num('expired', 'Expired'), num('discarded', 'Discarded'), num('available', 'Available now'), num('volumeMl', 'Volume (mL)'), num('minStock', 'Minimum'), { key: 'level', label: 'Level' }],
        rows,
      },
    ],
  };
}

async function donations(from: string, to: string): Promise<Report> {
  const detail = db('donations as dn')
    .join('donors as d', 'd.id', 'dn.donor_id')
    .leftJoin('blood_units as u', 'u.donation_id', 'dn.id')
    .whereBetween('dn.donation_date', [from, to]);
  const grouped = byGroup(
    await detail
      .clone()
      .groupBy('d.blood_group')
      .select(
        'd.blood_group as code',
        db.raw('COUNT(*) as total'),
        db.raw("SUM(dn.screening_result = 'Passed') as passed"),
        db.raw("SUM(dn.screening_result = 'Failed') as failed"),
        db.raw('COALESCE(SUM(dn.volume_ml),0) as volume'),
        db.raw('COUNT(DISTINCT dn.donor_id) as donors'),
      ),
  );
  const rows = BLOOD_GROUPS.map((code) => {
    const g = grouped.get(code) as any;
    return { bloodGroup: code, total: n(g?.total), passed: n(g?.passed), failed: n(g?.failed), donors: n(g?.donors), volumeMl: n(g?.volume) };
  });
  const sum = (k: 'total' | 'passed' | 'failed' | 'volumeMl') => rows.reduce((s, r) => s + r[k], 0);
  const donorsTotal = n((await detail.clone().countDistinct({ c: 'dn.donor_id' }).first())?.c);
  const list = await detail
    .clone()
    .join('users as us', 'us.id', 'd.user_id')
    .orderBy('dn.donation_date')
    .orderBy('dn.id')
    .limit(DETAIL_LIMIT)
    .select('dn.donation_date', 'd.donor_code', 'us.full_name', 'd.blood_group as code', 'dn.volume_ml', 'dn.screening_result', 'u.unit_code');
  return {
    ...base('donations', from, to),
    empty: sum('total') === 0,
    emptyMessage: 'No donations were recorded in this date range.',
    summary: [
      { label: 'Donations', value: sum('total') },
      { label: 'Screening passed', value: sum('passed') },
      { label: 'Screening failed', value: sum('failed') },
      { label: 'Different donors', value: donorsTotal },
      { label: 'Volume collected (mL)', value: sum('volumeMl') },
    ],
    tables: [
      { title: 'Donations by blood group', columns: [groupCol, num('total', 'Donations'), num('passed', 'Passed'), num('failed', 'Failed'), num('donors', 'Donors'), num('volumeMl', 'Volume (mL)')], rows },
      {
        title: 'Donation list',
        columns: [{ key: 'date', label: 'Date' }, { key: 'donor', label: 'Donor' }, groupCol, num('volumeMl', 'mL'), { key: 'screening', label: 'Screening' }, { key: 'unit', label: 'Unit ID' }],
        rows: list.map((r: any) => ({ date: r.donation_date, donor: `${r.donor_code} ${r.full_name}`, bloodGroup: r.code, volumeMl: r.volume_ml, screening: r.screening_result, unit: r.unit_code ?? '-' })),
        note: detailNote(sum('total')),
      },
    ],
  };
}

async function requests(from: string, to: string): Promise<Report> {
  const q = db('blood_requests as br')
    .join('hospitals as h', 'h.id', 'br.hospital_id')
    .whereNull('br.deleted_at');
  inRange(q, 'br.created_at', from, to);
  const grouped = byGroup(
    await q
      .clone()
      .groupBy('br.blood_group')
      .select(
        'br.blood_group as code',
        db.raw('COUNT(*) as total'),
        db.raw('SUM(br.units_requested) as unitsRequested'),
        db.raw('SUM(br.units_issued) as unitsIssued'),
        db.raw("SUM(br.status = 'Pending') as pending"),
        db.raw("SUM(br.status = 'Approved') as approved"),
        db.raw("SUM(br.status = 'Fulfilled') as fulfilled"),
        db.raw("SUM(br.status = 'Rejected') as rejected"),
        db.raw("SUM(br.urgency <> 'Normal') as urgent"),
      ),
  );
  const keys = ['total', 'unitsRequested', 'unitsIssued', 'pending', 'approved', 'fulfilled', 'rejected', 'urgent'] as const;
  const rows = BLOOD_GROUPS.map((code) => {
    const g = grouped.get(code) as any;
    return { bloodGroup: code, ...Object.fromEntries(keys.map((k) => [k, n(g?.[k])])) } as { bloodGroup: string } & Record<(typeof keys)[number], number>;
  });
  const sum = (k: (typeof keys)[number]) => rows.reduce((s, r) => s + r[k], 0);
  const list = await q
    .clone()
    .orderBy('br.created_at')
    .orderBy('br.id')
    .limit(DETAIL_LIMIT)
    .select('br.request_code', 'br.created_at', 'h.name as hospital', 'br.blood_group as code', 'br.units_requested', 'br.units_issued', 'br.urgency', 'br.status');
  const requested = sum('unitsRequested');
  return {
    ...base('requests', from, to),
    empty: sum('total') === 0,
    emptyMessage: 'No blood requests were made in this date range.',
    summary: [
      { label: 'Requests', value: sum('total') },
      { label: 'Fulfilled', value: sum('fulfilled') },
      { label: 'Approved (open)', value: sum('approved') },
      { label: 'Pending', value: sum('pending') },
      { label: 'Rejected', value: sum('rejected') },
      { label: 'Units requested / issued', value: `${requested} / ${sum('unitsIssued')}` },
      { label: 'Fill rate', value: requested ? `${Math.round((sum('unitsIssued') / requested) * 100)}%` : '-' },
    ],
    tables: [
      {
        title: 'Requests by blood group',
        columns: [groupCol, num('total', 'Requests'), num('unitsRequested', 'Units asked'), num('unitsIssued', 'Units issued'), num('pending', 'Pending'), num('approved', 'Approved'), num('fulfilled', 'Fulfilled'), num('rejected', 'Rejected'), num('urgent', 'Urgent/Critical')],
        rows,
      },
      {
        title: 'Request list',
        columns: [{ key: 'code', label: 'Request' }, { key: 'date', label: 'Date' }, { key: 'hospital', label: 'Hospital' }, groupCol, num('units', 'Units (issued/asked)'), { key: 'urgency', label: 'Urgency' }, { key: 'status', label: 'Status' }],
        rows: list.map((r: any) => ({
          code: r.request_code,
          date: new Date(r.created_at).toISOString().slice(0, 10),
          hospital: r.hospital,
          bloodGroup: r.code,
          units: `${r.units_issued}/${r.units_requested}`,
          urgency: r.urgency,
          status: r.status,
        })),
        note: detailNote(sum('total')),
      },
    ],
  };
}

async function wastage(from: string, to: string): Promise<Report> {
  const q = unitStatusChanges(['Expired', 'Discarded']);
  inRange(q, 'h.created_at', from, to);
  const grouped = new Map<string, { expired: number; discarded: number; volume: number }>();
  for (const r of (await q
    .clone()
    .groupBy('u.blood_group', db.raw(TO_STATUS))
    .select('u.blood_group as code', db.raw(`${TO_STATUS} as to_status`), db.raw('COUNT(*) as c'), db.raw('SUM(u.volume_ml) as v'))) as any[]) {
    const m = grouped.get(r.code) ?? { expired: 0, discarded: 0, volume: 0 };
    if (r.to_status === 'Expired') m.expired += n(r.c);
    else m.discarded += n(r.c);
    m.volume += n(r.v);
    grouped.set(r.code, m);
  }
  const collected = byGroup(
    await db('blood_units as u').whereBetween('u.collection_date', [from, to]).groupBy('u.blood_group').select('u.blood_group as code', db.raw('COUNT(*) as c')),
  );
  const rows = BLOOD_GROUPS.map((code) => {
    const m = grouped.get(code) ?? { expired: 0, discarded: 0, volume: 0 };
    return { bloodGroup: code, expired: m.expired, discarded: m.discarded, wasted: m.expired + m.discarded, volumeMl: m.volume, collected: n((collected.get(code) as any)?.c) };
  });
  const sum = (k: 'expired' | 'discarded' | 'wasted' | 'volumeMl' | 'collected') => rows.reduce((s, r) => s + r[k], 0);
  const list = await q
    .clone()
    .orderBy('h.created_at')
    .orderBy('h.id')
    .limit(DETAIL_LIMIT)
    .select(
      'u.unit_code',
      'u.blood_group as code',
      'u.collection_date',
      'u.expiry_date',
      db.raw(`${TO_STATUS} as to_status`),
      db.raw("JSON_UNQUOTE(JSON_EXTRACT(h.new_values, '$.reason')) as reason"),
      'h.created_at as changed_at',
    );
  return {
    ...base('wastage', from, to),
    empty: sum('wasted') === 0,
    emptyMessage: 'No units expired or were discarded in this date range.',
    summary: [
      { label: 'Units expired', value: sum('expired') },
      { label: 'Units discarded', value: sum('discarded') },
      { label: 'Volume lost (mL)', value: sum('volumeMl') },
      { label: 'Units collected in range', value: sum('collected') },
      { label: 'Wastage rate', value: sum('collected') ? `${Math.round((sum('wasted') / sum('collected')) * 100)}%` : '-' },
    ],
    tables: [
      { title: 'Wastage by blood group', columns: [groupCol, num('expired', 'Expired'), num('discarded', 'Discarded'), num('wasted', 'Total lost'), num('volumeMl', 'Volume (mL)'), num('collected', 'Collected')], rows },
      {
        title: 'Expired and discarded units',
        columns: [{ key: 'unit', label: 'Unit ID' }, groupCol, { key: 'collected', label: 'Collected' }, { key: 'expiry', label: 'Expiry' }, { key: 'status', label: 'Outcome' }, { key: 'date', label: 'Date' }, { key: 'reason', label: 'Reason' }],
        rows: list.map((r: any) => ({
          unit: r.unit_code,
          bloodGroup: r.code,
          collected: r.collection_date,
          expiry: r.expiry_date,
          status: r.to_status,
          date: new Date(r.changed_at).toISOString().slice(0, 10),
          reason: r.reason ?? '-',
        })),
        note: detailNote(sum('wasted')),
      },
    ],
  };
}

/**
 * Shortage = available units below the group's minimum stock level today,
 * plus demand in the range that stock could not cover (requests flagged
 * as shortage and units asked but not issued). Used to plan camps (FR-16).
 */
async function shortage(from: string, to: string): Promise<Report> {
  const today = localToday();
  const current = await currentStock(today);
  const rq = db('blood_requests as br').whereNull('br.deleted_at');
  inRange(rq, 'br.created_at', from, to);
  const demand = byGroup(
    await rq
      .groupBy('br.blood_group')
      .select(
        'br.blood_group as code',
        db.raw('SUM(br.shortage_flagged) as flagged'),
        db.raw('SUM(br.units_requested) as asked'),
        db.raw("SUM(CASE WHEN br.status IN ('Pending','Approved') THEN br.units_requested - br.units_issued ELSE 0 END) as unmet"),
      ),
  );
  const rows = BLOOD_GROUPS.map((code) => {
    const c = current.get(code) as any;
    const d = demand.get(code) as any;
    const available = n(c?.available);
    const min = n(c?.min_stock_level);
    const gap = Math.max(0, min - available);
    const unmet = n(d?.unmet);
    return {
      bloodGroup: code,
      available,
      minStock: min,
      belowMin: gap,
      flagged: n(d?.flagged),
      asked: n(d?.asked),
      unmet,
      needed: Math.max(0, min + unmet - available),
      status: gap > 0 || unmet > available || n(d?.flagged) > 0 ? 'Shortage' : 'OK',
    };
  });
  const short = rows.filter((r) => r.status === 'Shortage');
  return {
    ...base('shortage', from, to),
    empty: short.length === 0,
    emptyMessage: 'No shortages: every blood group is at or above its minimum and no request in this range was flagged for shortage.',
    summary: [
      { label: 'Groups in shortage', value: short.length },
      { label: 'Groups', value: short.map((r) => r.bloodGroup).join(', ') || '-' },
      { label: 'Requests flagged for shortage', value: rows.reduce((s, r) => s + r.flagged, 0) },
      { label: 'Units still owed to open requests', value: rows.reduce((s, r) => s + r.unmet, 0) },
      { label: 'Units to collect', value: rows.reduce((s, r) => s + r.needed, 0) },
    ],
    tables: [
      {
        title: 'Shortage by blood group',
        columns: [groupCol, num('available', 'Available now'), num('minStock', 'Minimum'), num('belowMin', 'Below minimum by'), num('flagged', 'Flagged requests'), num('asked', 'Units asked'), num('unmet', 'Units owed'), num('needed', 'Units to collect'), { key: 'status', label: 'Status' }],
        rows,
        note: 'Units to collect = minimum stock + units owed to open requests - units available now (never below 0). Use it to choose target groups for a donation camp.',
      },
    ],
  };
}

const builders: Record<ReportType, (from: string, to: string) => Promise<Report>> = { stock, donations, requests, wastage, shortage };

export async function buildReport(type: ReportType, from: string, to: string): Promise<Report> {
  await expireUnits(); // so expired units are counted as expired, not available
  return builders[type](from, to);
}
