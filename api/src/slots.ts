import { all, one, getSettings, HttpError } from './db';
import { todayIst, nowIst, addDays, weekday, toMin, fromMin, minutesBetween } from './time';

export type Slot = { time: string; staff_ids: number[] };

type SpecialDay = { closed: number; open: string | null; close: string | null };

// Opening hours for a date, or null if the salon is closed that day.
function shopHours(special: SpecialDay | null, s: Record<string, string>) {
  if (special?.closed) return null;
  return { open: special?.open ?? s.open, close: special?.close ?? s.close };
}

export async function serviceTotals(db: D1Database, serviceIds: number[]) {
  if (!serviceIds.length) throw new HttpError(400, 'Pick at least one service');
  const rows = await all<{ id: number; name: string; price: number; duration_min: number; price_type: string }>(
    db, `SELECT id, name, price, duration_min, price_type FROM services WHERE active = 1 AND id IN (${serviceIds.map(() => '?').join(',')})`, ...serviceIds,
  );
  if (rows.length !== new Set(serviceIds).size) throw new HttpError(400, 'One of the services is not available');
  return { rows, duration: rows.reduce((n, r) => n + r.duration_min, 0) };
}

// Staff who are active and do every one of the picked services.
async function capableStaff(db: D1Database, serviceIds: number[], staffId?: number) {
  const ids = [...new Set(serviceIds)];
  const rows = await all<{ id: number }>(
    db,
    `SELECT s.id FROM staff s JOIN staff_services ss ON ss.staff_id = s.id
     WHERE s.active = 1 AND ss.service_id IN (${ids.map(() => '?').join(',')}) ${staffId ? 'AND s.id = ?' : ''}
     GROUP BY s.id HAVING COUNT(DISTINCT ss.service_id) = ? ORDER BY s.sort`,
    ...ids, ...(staffId ? [staffId] : []), ids.length,
  );
  return rows.map(r => r.id);
}

export async function findSlots(
  db: D1Database,
  opts: { date: string; serviceIds: number[]; staffId?: number; ignoreAppointmentId?: number; fromCounter?: boolean },
): Promise<{ slots: Slot[]; duration: number; closed?: string }> {
  const wd = weekday(opts.date);
  // One parallel round: each query is a cross-region round trip to D1.
  const [s, { duration }, special, staffIds, staffHours, leaves, busy] = await Promise.all([
    getSettings(db),
    serviceTotals(db, opts.serviceIds),
    one<SpecialDay>(db, 'SELECT closed, open, close FROM special_days WHERE date = ?', opts.date),
    capableStaff(db, opts.serviceIds, opts.staffId),
    all<{ staff_id: number; start: string; end: string }>(db, 'SELECT staff_id, start, end FROM staff_hours WHERE weekday = ?', wd),
    all<{ staff_id: number }>(db, 'SELECT staff_id FROM staff_leaves WHERE date = ?', opts.date),
    all<{ staff_id: number; start_at: string; end_at: string }>(
      db,
      `SELECT staff_id, start_at, end_at FROM appointments
       WHERE status IN ('booked', 'done') AND substr(start_at, 1, 10) = ? AND id != ?`,
      opts.date, opts.ignoreAppointmentId ?? 0,
    ),
  ]);
  const today = todayIst();
  if (opts.date < today) return { slots: [], duration, closed: 'That date has passed' };
  if (!opts.fromCounter && opts.date > addDays(today, Number(s.booking_window_days))) return { slots: [], duration, closed: `Bookings open ${s.booking_window_days} days ahead` };
  const hours = shopHours(special, s);
  if (!hours) return { slots: [], duration, closed: 'The salon is closed on this day' };

  const step = Number(s.slot_step_min);
  const gap = Number(s.gap_min);
  // The counter can book walk-ins right away; the website needs the minimum notice.
  const notice = opts.fromCounter ? 0 : Number(s.min_notice_min);
  const earliest = opts.date === today ? toMin(nowIst().slice(11)) + notice : 0;

  const onLeave = new Set(leaves.map(l => l.staff_id));
  const byTime = new Map<string, number[]>();

  for (const sid of staffIds) {
    const h = staffHours.find(x => x.staff_id === sid);
    if (!h || onLeave.has(sid)) continue;
    const startMin = Math.max(toMin(h.start), toMin(hours.open));
    const endMin = Math.min(toMin(h.end), toMin(hours.close));
    const busyMin = busy.filter(b => b.staff_id === sid).map(b => [toMin(b.start_at.slice(11)), toMin(b.end_at.slice(11))]);
    for (let t = Math.ceil(startMin / step) * step; t + duration <= endMin; t += step) {
      if (t < earliest) continue;
      const clash = busyMin.some(([bs, be]) => t < be + gap && t + duration + gap > bs);
      if (clash) continue;
      const key = fromMin(t);
      byTime.set(key, [...(byTime.get(key) ?? []), sid]);
    }
  }
  const slots = [...byTime.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([time, ids]) => ({ time, staff_ids: ids }));
  return { slots, duration };
}

// Checks one exact start time and returns the stylist to use ("any" picks the first free one).
export async function pickStaffForSlot(db: D1Database, opts: { date: string; time: string; serviceIds: number[]; staffId?: number; ignoreAppointmentId?: number; fromCounter?: boolean }) {
  const { slots, duration } = await findSlots(db, opts);
  const slot = slots.find(x => x.time === opts.time);
  if (!slot) throw new HttpError(409, 'That time was just taken. Please pick another slot.');
  return { staffId: opts.staffId ?? slot.staff_ids[0], duration };
}

export { minutesBetween };
