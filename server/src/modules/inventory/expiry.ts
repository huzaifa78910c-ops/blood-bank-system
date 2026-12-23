/**
 * FR-12 / UC-04 step 5: marks Available units past their expiry date as
 * Expired, so they leave stock and can never be issued. Runs when the
 * server starts, every hour, and before every inventory read, so the result
 * never depends on a missed schedule. Each expired unit gets its own audit
 * entry, which is also its status history.
 */
import { localToday } from '@bbms/shared';
import { db } from '../../db/knex.js';
import { recordStatusChange } from '../../lib/history.js';

export async function expireUnits(today: string = localToday()): Promise<number> {
  // Cheap check first (indexed, no locks): most reads find nothing to expire,
  // so they skip the locking transaction. Keeps stock reads fast under load (NFR-01).
  const any = await db('blood_units').where('status', 'Available').where('expiry_date', '<', today).first('id');
  if (!any) return 0;
  return db.transaction(async (trx) => {
    const due: { id: number; unit_code: string }[] = await trx('blood_units')
      .where('status', 'Available')
      .where('expiry_date', '<', today)
      .forUpdate()
      .select('id', 'unit_code');
    if (due.length === 0) return 0;
    const ids = due.map((u) => u.id);
    await trx('blood_units').whereIn('id', ids).update({ status: 'Expired' });
    for (const u of due) {
      await recordStatusChange(
        { userId: null, action: 'UNIT_EXPIRED', entityType: 'blood_unit', entityId: u.id, from: 'Available', to: 'Expired', reason: 'Passed expiry date', oldExtra: { unitCode: u.unit_code } },
        trx,
      );
    }
    return ids.length;
  });
}

export function startExpiryJob(): NodeJS.Timeout {
  const run = () => void expireUnits().catch((err) => console.error('[expiry] failed', err));
  run();
  const timer = setInterval(run, 60 * 60_000);
  timer.unref();
  return timer;
}
