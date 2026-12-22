// Routes the public booking website calls. No payment: customers pay at the salon.
import { Hono, type Context } from 'hono';
import { all, one, run, getSettings, cleanPhone, token, HttpError, type Env } from './db';
import { findSlots, pickStaffForSlot, serviceTotals } from './slots';
import { queueMessage, cancelMessages, dispatchDue } from './messages';
import { isHuman, turnstileOn } from './turnstile';
import { nowIst, todayIst, addDays, addMinutes, isDate, isTime, pretty, minutesBetween } from './time';

export const pub = new Hono<{ Bindings: Env }>();

// Upcoming website bookings one mobile number can hold. The counter can add more.
const MAX_OPEN_PER_PHONE = 3;

// Stops scripts from filling the calendar: a limit per address, then the Turnstile check when its keys are set.
async function guardBooking(c: Context<{ Bindings: Env }>, token: unknown) {
  const ip = c.req.header('CF-Connecting-IP') ?? '';
  if (c.env.BOOKING_LIMIT && !(await c.env.BOOKING_LIMIT.limit({ key: ip })).success) {
    throw new HttpError(429, 'Too many tries. Please wait a minute and try again.');
  }
  if (turnstileOn(c.env) && !(await isHuman(c.env, token, ip))) {
    throw new HttpError(403, 'We could not confirm you are a person. Please try again, or call the salon.');
  }
}

pub.get('/info', async c => {
  const s = await getSettings(c.env.DB);
  const special = await all(c.env.DB, 'SELECT date, closed, open, close, note FROM special_days WHERE date >= ? ORDER BY date LIMIT 20', todayIst());
  return c.json({
    shop_name: s.shop_name, shop_short: s.shop_short, address: s.address, phone: s.phone, whatsapp: s.whatsapp,
    maps_url: s.maps_url, open: s.open, close: s.close, booking_window_days: Number(s.booking_window_days), special_days: special,
    turnstile_site_key: turnstileOn(c.env) ? c.env.TURNSTILE_SITE_KEY : null,
  });
});

pub.get('/services', async c => {
  const rows = await all(c.env.DB, 'SELECT id, category, name, for_whom, price, price_type, duration_min FROM services WHERE active = 1 ORDER BY sort');
  return c.json(rows);
});

pub.get('/staff', async c => {
  const rows = await all(c.env.DB, 'SELECT id, name, role, photo_key FROM staff WHERE active = 1 ORDER BY sort');
  return c.json(rows);
});

pub.get('/slots', async c => {
  const date = c.req.query('date');
  const serviceIds = (c.req.query('services') ?? '').split(',').map(Number).filter(Boolean);
  const staff = c.req.query('staff');
  if (!isDate(date)) throw new HttpError(400, 'Pick a date');
  const result = await findSlots(c.env.DB, { date, serviceIds, staffId: staff && staff !== 'any' ? Number(staff) : undefined });
  return c.json(result);
});

// Dates in the booking window and whether the salon is open, for the date picker.
pub.get('/days', async c => {
  const s = await getSettings(c.env.DB);
  const today = todayIst();
  const windowDays = Number(s.booking_window_days);
  const closed = new Set((await all<{ date: string }>(
    c.env.DB, 'SELECT date FROM special_days WHERE closed = 1 AND date BETWEEN ? AND ?', today, addDays(today, windowDays),
  )).map(r => r.date));
  const days = Array.from({ length: windowDays + 1 }, (_, i) => addDays(today, i)).map(date => ({ date, open: !closed.has(date) }));
  return c.json(days);
});

pub.post('/bookings', async c => {
  const b = await c.req.json<any>();
  await guardBooking(c, b.turnstile_token);
  const db = c.env.DB;
  const name = String(b.name ?? '').trim();
  if (name.length < 2) throw new HttpError(400, 'Enter your name');
  const phone = cleanPhone(b.phone);
  if (!isDate(b.date) || !isTime(b.time)) throw new HttpError(400, 'Pick a date and time');
  const serviceIds: number[] = (b.service_ids ?? []).map(Number);
  const wantedStaff = b.staff_id && b.staff_id !== 'any' ? Number(b.staff_id) : undefined;
  const { staffId, duration } = await pickStaffForSlot(db, { date: b.date, time: b.time, serviceIds, staffId: wantedStaff });
  const { rows } = await serviceTotals(db, serviceIds);
  const now = nowIst();

  // Anyone can type any number here, so a customer we already have is not changed: WhatsApp for them is turned on at the counter.
  await run(db, `INSERT INTO customers (phone, name, source, whatsapp_opt_in, opt_in_at, created_at) VALUES (?, ?, 'website', ?, ?, ?) ON CONFLICT (phone) DO NOTHING`,
    phone, name, b.whatsapp_opt_in ? 1 : 0, b.whatsapp_opt_in ? now : null, now);
  const customer = (await one<{ id: number }>(db, 'SELECT id FROM customers WHERE phone = ?', phone))!;

  return c.json(await insertAppointment(c.env, { customerId: customer.id, staffId, date: b.date, time: b.time, duration, rows }, c.req.header('origin')));
});

async function insertAppointment(env: Env, a: { customerId: number; staffId: number; date: string; time: string; duration: number; rows: { id: number; duration_min: number; price: number }[] }, origin?: string) {
  const db = env.DB;
  const start = `${a.date}T${a.time}`;
  const cancelToken = token();
  const now = nowIst();
  // Counted inside the insert, so bookings sent at the same moment cannot slip past the limit.
  const appt = await run(db, `INSERT INTO appointments (customer_id, staff_id, start_at, end_at, status, channel, cancel_token, created_at)
    SELECT ?, ?, ?, ?, 'booked', 'website', ?, ?
    WHERE (SELECT COUNT(*) FROM appointments WHERE customer_id = ? AND channel = 'website' AND status = 'booked' AND start_at >= ?) < ?`,
    a.customerId, a.staffId, start, addMinutes(start, a.duration), cancelToken, now, a.customerId, now, MAX_OPEN_PER_PHONE);
  if (!appt.meta.changes) throw new HttpError(409, `This number already has ${MAX_OPEN_PER_PHONE} upcoming bookings. Please call the salon to add more.`);
  const apptId = appt.meta.last_row_id as number;
  for (const r of a.rows) await run(db, 'INSERT INTO appointment_items (appointment_id, service_id, duration_min, price) VALUES (?, ?, ?, ?)', apptId, r.id, r.duration_min, r.price);
  await queueBookingMessages(env, apptId, origin);
  return { id: apptId, cancel_token: cancelToken, start_at: start, staff_id: a.staffId };
}

// One-tap re-book: a link carrying an earlier booking's token offers the same services with the same stylist.
// The token already identifies the booking (it is the cancel link), so no phone number is asked for again.
async function earlierVisit(db: D1Database, tok: string) {
  const a = await one<any>(db,
    `SELECT a.id, a.customer_id, a.staff_id AS stylist_id, a.start_at, s.name AS stylist
     FROM appointments a JOIN staff s ON s.id = a.staff_id WHERE a.cancel_token = ?`, tok);
  if (!a) throw new HttpError(404, 'This link has expired. Please book from the price list.');
  a.services = await all(db, 'SELECT sv.id, sv.name, sv.price FROM appointment_items ai JOIN services sv ON sv.id = ai.service_id WHERE ai.appointment_id = ? AND sv.active = 1', a.id);
  return a;
}

pub.get('/again/:token', async c => {
  const a = await earlierVisit(c.env.DB, c.req.param('token'));
  return c.json({
    stylist: a.stylist, stylist_id: a.stylist_id, start_at: a.start_at,
    services: a.services, days_ago: Math.max(0, Math.round(minutesBetween(a.start_at, nowIst()) / 1440)),
  });
});

pub.post('/again/:token', async c => {
  const db = c.env.DB;
  const b = await c.req.json<any>();
  await guardBooking(c, b.turnstile_token);
  const a = await earlierVisit(db, c.req.param('token'));
  if (!a.services.length) throw new HttpError(409, 'These services are no longer offered. Please book from the price list.');
  if (!isDate(b.date) || !isTime(b.time)) throw new HttpError(400, 'Pick a date and time');
  const serviceIds = a.services.map((s: { id: number }) => s.id);
  const wantedStaff = b.staff_id && b.staff_id !== 'any' ? Number(b.staff_id) : undefined;
  const { staffId, duration } = await pickStaffForSlot(db, { date: b.date, time: b.time, serviceIds, staffId: wantedStaff });
  const { rows } = await serviceTotals(db, serviceIds);
  return c.json(await insertAppointment(c.env, { customerId: a.customer_id, staffId, date: b.date, time: b.time, duration, rows }, c.req.header('origin')));
});

// No customer name here: whoever booked may have typed someone else's number.
pub.get('/bookings/:token', async c => {
  const a = await one<any>(c.env.DB,
    `SELECT a.id, a.start_at, a.end_at, a.status, s.name AS stylist
     FROM appointments a JOIN staff s ON s.id = a.staff_id WHERE a.cancel_token = ?`, c.req.param('token'));
  if (!a) throw new HttpError(404, 'Booking not found');
  a.services = await all(c.env.DB, 'SELECT sv.name, ai.price FROM appointment_items ai JOIN services sv ON sv.id = ai.service_id WHERE ai.appointment_id = ?', a.id);
  const s = await getSettings(c.env.DB);
  a.can_cancel = a.status === 'booked' && minutesBetween(nowIst(), a.start_at) >= Number(s.cancel_before_min);
  a.cancel_before_min = Number(s.cancel_before_min);
  return c.json(a);
});

pub.post('/bookings/:token/cancel', async c => {
  const db = c.env.DB;
  const s = await getSettings(db);
  const a = await one<any>(db, 'SELECT id, start_at, status FROM appointments WHERE cancel_token = ?', c.req.param('token'));
  if (!a) throw new HttpError(404, 'Booking not found');
  if (a.status !== 'booked') throw new HttpError(409, 'This booking is already closed');
  if (minutesBetween(nowIst(), a.start_at) < Number(s.cancel_before_min)) throw new HttpError(409, `Online cancel closes ${Number(s.cancel_before_min) / 60} hours before. Please call ${s.phone}.`);
  await run(db, `UPDATE appointments SET status = 'cancelled' WHERE id = ?`, a.id);
  await cancelMessages(db, { refType: 'appointment', refId: a.id });
  return c.json({ ok: true });
});

// Confirmation now, reminder the evening before. Shared with counter bookings.
export async function queueBookingMessages(env: Env, apptId: number, origin?: string, { confirm = true } = {}) {
  const db = env.DB;
  const s = await getSettings(db);
  const a = await one<any>(db, `SELECT a.*, st.name AS stylist FROM appointments a JOIN staff st ON st.id = a.staff_id WHERE a.id = ?`, apptId);
  const services = await all<{ name: string }>(db, 'SELECT sv.name FROM appointment_items ai JOIN services sv ON sv.id = ai.service_id WHERE ai.appointment_id = ?', apptId);
  const base = env.SITE_URL || s.site_url;
  const vars = { when: pretty(a.start_at), stylist: a.stylist, services: services.map(x => x.name).join(', '), cancel_url: `${base}/booking/${a.cancel_token}` };
  const confirmId = confirm ? await queueMessage(db, { customerId: a.customer_id, template: 'booking_confirmed', vars, refType: 'appointment', refId: apptId }) : null;
  const remindAt = `${addDays(a.start_at.slice(0, 10), -1)}T${s.appointment_reminder_time}`;
  if (remindAt > nowIst()) await queueMessage(db, { customerId: a.customer_id, template: 'appointment_reminder', vars, scheduledFor: remindAt, refType: 'appointment', refId: apptId });
  if (confirmId) await dispatchDue(env, [confirmId]);
}
