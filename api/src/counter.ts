// Routes the counter app calls. Only the local counter on the salon PC holds the key
// these need (see access.ts). There are no logins inside the app.
import { Hono } from 'hono';
import { all, one, run, getSettings, audit, cleanPhone, token, HttpError, type Env } from './db';
import { findSlots, pickStaffForSlot, serviceTotals } from './slots';
import { queueMessage, cancelMessages, dispatchDue } from './messages';
import { queueBookingMessages } from './public';
import { nowIst, todayIst, addDays, addMinutes, isDate, isTime } from './time';
import { madeAt } from './access';
import { MODES, billFlags, billWithItems, checkStock, createBill, nextVisit, priceItems, sendBillMessage, serviceDuePlan, totals } from './billing';

export const counter = new Hono<{ Bindings: Env }>();

// ---------- Today ----------
counter.get('/today', async c => {
  const db = c.env.DB;
  const today = todayIst();
  const [appts, items, sales, lowStock, staff, special, queued] = await db.batch<any>([
    ...appointmentQueries(db, today),
    db.prepare(`SELECT COUNT(*) AS bills, COALESCE(SUM(total), 0) AS total FROM bills WHERE status = 'active' AND substr(created_at, 1, 10) = ?`).bind(today),
    db.prepare('SELECT id, name, stock_qty, low_stock_at FROM products WHERE active = 1 AND stock_qty <= low_stock_at ORDER BY stock_qty'),
    db.prepare('SELECT id, name, color, photo_key FROM staff WHERE active = 1 ORDER BY sort'),
    db.prepare('SELECT * FROM special_days WHERE date = ?').bind(today),
    db.prepare(`SELECT COUNT(*) AS n FROM messages WHERE status = 'scheduled'`),
  ]);
  return c.json({
    date: today, appointments: withServices(appts.results, items.results), sales: sales.results[0], low_stock: lowStock.results,
    staff: staff.results, special_day: special.results[0] ?? null, scheduled_messages: queued.results[0]?.n ?? 0,
  });
});

// The database is far away, so a screen's queries go in one batch: one round trip instead of one per row.
function appointmentQueries(db: D1Database, date: string) {
  return [
    db.prepare(`SELECT a.*, cu.name AS customer, cu.phone, st.name AS stylist, st.color
      FROM appointments a JOIN customers cu ON cu.id = a.customer_id JOIN staff st ON st.id = a.staff_id
      WHERE substr(a.start_at, 1, 10) = ? ORDER BY a.start_at`).bind(date),
    db.prepare(`SELECT ai.appointment_id, ai.service_id, sv.name, ai.price, ai.duration_min
      FROM appointment_items ai JOIN services sv ON sv.id = ai.service_id JOIN appointments a ON a.id = ai.appointment_id
      WHERE substr(a.start_at, 1, 10) = ? ORDER BY ai.rowid`).bind(date),
  ];
}

const withServices = (appts: any[], items: any[]) =>
  appts.map(a => ({ ...a, services: items.filter(i => i.appointment_id === a.id).map(({ appointment_id, ...rest }) => rest) }));

async function appointmentsOn(db: D1Database, date: string) {
  const [appts, items] = await db.batch<any>(appointmentQueries(db, date));
  return withServices(appts.results, items.results);
}

// ---------- Customers ----------
counter.get('/customers', async c => {
  const q = (c.req.query('q') ?? '').trim();
  const digits = q.replace(/\D/g, '');
  const rows = await all(c.env.DB,
    `SELECT cu.*, (SELECT MAX(created_at) FROM bills b WHERE b.customer_id = cu.id AND b.status = 'active') AS last_visit,
            (SELECT COUNT(*) FROM bills b WHERE b.customer_id = cu.id AND b.status = 'active') AS visits
     FROM customers cu
     WHERE (? = '' OR cu.phone LIKE ? OR cu.name LIKE ?)
     ORDER BY last_visit IS NULL, last_visit DESC, cu.name LIMIT ?`,
    q, digits ? `%${digits}%` : '-', `%${q}%`, c.req.query('all') ? -1 : 50);
  return c.json(rows);
});

counter.get('/customers/:id', async c => {
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const customer = await one(db, 'SELECT * FROM customers WHERE id = ?', id);
  if (!customer) throw new HttpError(404, 'Customer not found');
  const bills = await all<any>(db, 'SELECT * FROM bills WHERE customer_id = ? ORDER BY created_at DESC LIMIT 50', id);
  for (const b of bills) b.items = await all(db, 'SELECT * FROM bill_items WHERE bill_id = ?', b.id);
  const appointments = await all(db, `SELECT a.*, st.name AS stylist FROM appointments a JOIN staff st ON st.id = a.staff_id WHERE customer_id = ? ORDER BY start_at DESC LIMIT 20`, id);
  const reminders = await customerReminders(db, id);
  const messages = await all(db, 'SELECT id, template, body, scheduled_for, status, sent_at FROM messages WHERE customer_id = ? ORDER BY scheduled_for DESC LIMIT 30', id);
  return c.json({ customer, bills, appointments, reminders, messages });
});

// One row per service this customer has had: last date, interval and next due date.
async function customerReminders(db: D1Database, customerId: number) {
  const rows = await all<any>(db,
    `SELECT bi.service_id, sv.name, sv.remind_after_days AS default_days, MAX(b.created_at) AS last_at,
            csr.remind_after_days AS custom_days, COALESCE(csr.paused, 0) AS paused
     FROM bill_items bi JOIN bills b ON b.id = bi.bill_id AND b.status = 'active'
     JOIN services sv ON sv.id = bi.service_id
     LEFT JOIN customer_service_reminders csr ON csr.customer_id = b.customer_id AND csr.service_id = bi.service_id
     WHERE b.customer_id = ? AND bi.kind = 'service'
     GROUP BY bi.service_id ORDER BY last_at DESC`, customerId);
  for (const r of rows) {
    r.days = r.custom_days ?? r.default_days;
    r.next_due = addDays(r.last_at.slice(0, 10), r.days);
  }
  return rows;
}

counter.post('/customers', async c => {
  const b = await c.req.json<any>();
  const phone = cleanPhone(b.phone);
  if (await one(c.env.DB, 'SELECT id FROM customers WHERE phone = ?', phone)) throw new HttpError(409, 'A customer with this number already exists');
  return c.json(await createCustomer(c.env, b, madeAt(c)));
});

async function createCustomer(env: Env, b: any, now: string) {
  const db = env.DB;
  const phone = cleanPhone(b.phone);
  const name = String(b.name ?? '').trim();
  if (name.length < 2) throw new HttpError(400, 'Enter the customer name');
  const optIn = b.whatsapp_opt_in === false ? 0 : 1;
  const res = await run(db, `INSERT INTO customers (phone, name, gender, birthday, notes, whatsapp_opt_in, opt_in_at, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'walk-in', ?)`,
    phone, name, b.gender ?? null, b.birthday || null, b.notes ?? null, optIn, optIn ? now : null, now);
  const id = res.meta.last_row_id as number;
  if (optIn) {
    const mid = await queueMessage(db, { customerId: id, template: 'opt_in', vars: {} });
    if (mid) await dispatchDue(env, [mid]);
  }
  return (await one<any>(db, 'SELECT * FROM customers WHERE id = ?', id))!;
}

// A customer added while the counter was offline has no id yet; it comes as name and phone instead.
async function customerFor(env: Env, b: any, now: string) {
  if (Number(b.customer_id) > 0) return one<any>(env.DB, 'SELECT * FROM customers WHERE id = ?', Number(b.customer_id));
  if (!b.customer) return null;
  const found = await one<any>(env.DB, 'SELECT * FROM customers WHERE phone = ?', cleanPhone(b.customer.phone));
  return found ?? createCustomer(env, b.customer, now);
}

counter.put('/customers/:id', async c => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<any>();
  const db = c.env.DB;
  const cur = await one<any>(db, 'SELECT * FROM customers WHERE id = ?', id);
  if (!cur) throw new HttpError(404, 'Customer not found');
  const phone = b.phone !== undefined ? cleanPhone(b.phone) : cur.phone;
  const optIn = b.whatsapp_opt_in !== undefined ? (b.whatsapp_opt_in ? 1 : 0) : cur.whatsapp_opt_in;
  await run(db, `UPDATE customers SET phone = ?, name = ?, gender = ?, birthday = ?, notes = ?, preferred_staff_id = ?, whatsapp_opt_in = ?, opt_in_at = ?, reminders_paused = ? WHERE id = ?`,
    phone, b.name ?? cur.name, b.gender ?? cur.gender, b.birthday ?? cur.birthday, b.notes ?? cur.notes, b.preferred_staff_id ?? cur.preferred_staff_id,
    optIn, optIn && !cur.whatsapp_opt_in ? nowIst() : cur.opt_in_at, b.reminders_paused !== undefined ? (b.reminders_paused ? 1 : 0) : cur.reminders_paused, id);
  if (b.reminders_paused) await run(db, `UPDATE messages SET status = 'cancelled' WHERE customer_id = ? AND template = 'service_due' AND status = 'scheduled'`, id);
  return c.json(await one(db, 'SELECT * FROM customers WHERE id = ?', id));
});

// Same person added twice: everything of "from" moves to this customer, and "from" is removed.
// This customer keeps its own phone and details; blanks are filled from the other record. A copy of it goes to the audit log.
counter.post('/customers/:id/merge', async c => {
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const fromId = Number((await c.req.json<any>().catch(() => ({}))).from_id);
  if (!fromId || fromId === id) throw new HttpError(400, 'Pick the other record of this customer');
  const [keep, drop] = await Promise.all([one<any>(db, 'SELECT * FROM customers WHERE id = ?', id), one<any>(db, 'SELECT * FROM customers WHERE id = ?', fromId)]);
  if (!keep || !drop) throw new HttpError(404, 'Customer not found');
  const now = madeAt(c);
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO customer_service_reminders (customer_id, service_id, remind_after_days, paused)
      SELECT ?, service_id, remind_after_days, paused FROM customer_service_reminders WHERE customer_id = ?`).bind(id, fromId),
    db.prepare('DELETE FROM customer_service_reminders WHERE customer_id = ?').bind(fromId),
    db.prepare('UPDATE appointments SET customer_id = ? WHERE customer_id = ?').bind(id, fromId),
    db.prepare('UPDATE bills SET customer_id = ? WHERE customer_id = ?').bind(id, fromId),
    db.prepare('UPDATE messages SET customer_id = ? WHERE customer_id = ?').bind(id, fromId),
    db.prepare(`UPDATE customers SET gender = COALESCE(gender, ?), birthday = COALESCE(birthday, ?), preferred_staff_id = COALESCE(preferred_staff_id, ?),
      notes = CASE WHEN ? IS NULL OR ? = '' THEN notes WHEN notes IS NULL OR notes = '' THEN ? ELSE notes || char(10) || ? END WHERE id = ?`)
      .bind(drop.gender, drop.birthday, drop.preferred_staff_id, drop.notes, drop.notes, drop.notes, drop.notes, id),
    db.prepare('DELETE FROM customers WHERE id = ?').bind(fromId),
    db.prepare('INSERT INTO audit_log (at, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)').bind(now, 'customer.merge', 'customer', id, JSON.stringify({ merged: drop })),
  ]);
  return c.json(await one(db, 'SELECT * FROM customers WHERE id = ?', id));
});

counter.put('/customers/:id/reminders/:serviceId', async c => {
  const db = c.env.DB;
  const customerId = Number(c.req.param('id'));
  const serviceId = Number(c.req.param('serviceId'));
  const b = await c.req.json<any>();
  const days = b.remind_after_days === null || b.remind_after_days === '' ? null : Number(b.remind_after_days);
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > 365)) throw new HttpError(400, 'Days must be between 1 and 365');
  await run(db, `INSERT INTO customer_service_reminders (customer_id, service_id, remind_after_days, paused) VALUES (?, ?, ?, ?)
                 ON CONFLICT (customer_id, service_id) DO UPDATE SET remind_after_days = excluded.remind_after_days, paused = excluded.paused`,
    customerId, serviceId, days, b.paused ? 1 : 0);
  // Re-plan the pending reminder for this service from the last visit.
  await cancelMessages(db, { refType: 'service', refId: serviceId, customerId, template: 'service_due' });
  const last = await one<any>(db, `SELECT MAX(b.created_at) AS at FROM bills b JOIN bill_items bi ON bi.bill_id = b.id WHERE b.customer_id = ? AND bi.service_id = ? AND b.status = 'active'`, customerId, serviceId);
  if (last?.at) await scheduleServiceDue(db, customerId, serviceId, last.at);
  return c.json(await customerReminders(db, customerId));
});

async function scheduleServiceDue(db: D1Database, customerId: number, serviceId: number, visitAt: string, on?: string) {
  const [cust, sv, o, settings] = await db.batch<any>([
    db.prepare('SELECT reminders_paused FROM customers WHERE id = ?').bind(customerId),
    db.prepare('SELECT name, remind_after_days FROM services WHERE id = ?').bind(serviceId),
    db.prepare('SELECT remind_after_days, paused FROM customer_service_reminders WHERE customer_id = ? AND service_id = ?').bind(customerId, serviceId),
    db.prepare('SELECT key, value FROM settings'),
  ]);
  if (!cust.results[0] || !sv.results[0]) return;
  const s = Object.fromEntries(settings.results.map((r: any) => [r.key, r.value]));
  const plan = serviceDuePlan(s, cust.results[0], sv.results[0], o.results[0], visitAt, on);
  if (plan) await queueMessage(db, { customerId, template: 'service_due', vars: plan.vars, scheduledFor: plan.when, refType: 'service', refId: serviceId });
}

// ---------- Services ----------
counter.get('/services', async c => c.json(await all(c.env.DB, 'SELECT * FROM services ORDER BY sort')));

counter.post('/services', async c => {
  const b = await c.req.json<any>();
  const db = c.env.DB;
  if (!b.name || !b.category || !(Number(b.price) >= 0)) throw new HttpError(400, 'Name, category and price are needed');
  const max = await one<any>(db, 'SELECT COALESCE(MAX(sort), 0) AS m FROM services');
  const s = await getSettings(db);
  const res = await run(db, `INSERT INTO services (category, name, for_whom, price, price_type, duration_min, remind_after_days, active, sort) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    b.category, b.name, b.for_whom ?? 'All', Number(b.price), b.price_type ?? 'Fixed', Number(b.duration_min ?? s.default_duration_min), Number(b.remind_after_days ?? s.default_remind_days), max.m + 1);
  const id = res.meta.last_row_id as number;
  // New services are done by every stylist until the owner changes it.
  await run(db, 'INSERT INTO staff_services (staff_id, service_id) SELECT id, ? FROM staff', id);
  await audit(db, nowIst(), 'service.create', 'service', id, b);
  return c.json(await one(db, 'SELECT * FROM services WHERE id = ?', id));
});

counter.put('/services/:id', async c => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<any>();
  const db = c.env.DB;
  const cur = await one<any>(db, 'SELECT * FROM services WHERE id = ?', id);
  if (!cur) throw new HttpError(404, 'Service not found');
  const next = { ...cur, ...pick(b, ['category', 'name', 'for_whom', 'price', 'price_type', 'duration_min', 'remind_after_days', 'active']) };
  await run(db, `UPDATE services SET category = ?, name = ?, for_whom = ?, price = ?, price_type = ?, duration_min = ?, remind_after_days = ?, active = ? WHERE id = ?`,
    next.category, next.name, next.for_whom, Number(next.price), next.price_type, Number(next.duration_min), Number(next.remind_after_days), next.active ? 1 : 0, id);
  const changed = Object.keys(next).filter(k => String(next[k]) !== String(cur[k]));
  if (changed.length) await audit(db, nowIst(), 'service.update', 'service', id, Object.fromEntries(changed.map(k => [k, { from: cur[k], to: next[k] }])));
  return c.json(await one(db, 'SELECT * FROM services WHERE id = ?', id));
});

// Set durations or reminder days for many services at once (used after the demo).
counter.put('/services', async c => {
  const b = await c.req.json<any>();
  const db = c.env.DB;
  const ids: number[] = b.ids ?? [];
  for (const field of ['duration_min', 'remind_after_days'] as const) {
    if (b[field] === undefined) continue;
    const v = Number(b[field]);
    if (!Number.isInteger(v) || v < 1) throw new HttpError(400, 'Enter a whole number');
    await run(db, `UPDATE services SET ${field} = ? WHERE id IN (${ids.map(() => '?').join(',')})`, v, ...ids);
  }
  await audit(db, nowIst(), 'service.bulk_update', 'service', null, b);
  return c.json({ ok: true });
});

// ---------- Staff ----------
counter.get('/staff', async c => {
  const db = c.env.DB;
  const [staff, services, hours, leaves] = await db.batch<any>([
    db.prepare('SELECT * FROM staff ORDER BY sort'),
    db.prepare('SELECT staff_id, service_id FROM staff_services'),
    db.prepare('SELECT staff_id, weekday, start, end FROM staff_hours ORDER BY weekday'),
    db.prepare('SELECT staff_id, date FROM staff_leaves WHERE date >= ? ORDER BY date').bind(todayIst()),
  ]);
  const of = (rows: any[], id: number) => rows.filter(r => r.staff_id === id);
  return c.json(staff.results.map(s => ({
    ...s,
    service_ids: of(services.results, s.id).map(r => r.service_id),
    hours: of(hours.results, s.id).map(({ staff_id, ...h }) => h),
    leaves: of(leaves.results, s.id).map(r => r.date),
  })));
});

counter.post('/staff', async c => {
  const b = await c.req.json<any>();
  const db = c.env.DB;
  if (!String(b.name ?? '').trim()) throw new HttpError(400, 'Enter the stylist name');
  const max = await one<any>(db, 'SELECT COALESCE(MAX(sort), 0) AS m FROM staff');
  const res = await run(db, 'INSERT INTO staff (name, role, phone, color, active, sort) VALUES (?, ?, ?, ?, 1, ?)', b.name.trim(), b.role ?? null, b.phone ?? null, b.color ?? '#c9a227', max.m + 1);
  const id = res.meta.last_row_id as number;
  await run(db, 'INSERT INTO staff_services (staff_id, service_id) SELECT ?, id FROM services', id);
  for (let wd = 0; wd < 7; wd++) if (wd !== 2) await run(db, `INSERT INTO staff_hours (staff_id, weekday, start, end) VALUES (?, ?, '09:00', '21:00')`, id, wd);
  return c.json({ id });
});

counter.put('/staff/:id', async c => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<any>();
  const db = c.env.DB;
  const cur = await one<any>(db, 'SELECT * FROM staff WHERE id = ?', id);
  if (!cur) throw new HttpError(404, 'Stylist not found');
  await run(db, 'UPDATE staff SET name = ?, role = ?, phone = ?, color = ?, active = ? WHERE id = ?',
    b.name ?? cur.name, b.role ?? cur.role, b.phone ?? cur.phone, b.color ?? cur.color, b.active === undefined ? cur.active : b.active ? 1 : 0, id);
  if (Array.isArray(b.service_ids)) {
    await run(db, 'DELETE FROM staff_services WHERE staff_id = ?', id);
    for (const sid of b.service_ids) await run(db, 'INSERT INTO staff_services (staff_id, service_id) VALUES (?, ?)', id, Number(sid));
  }
  if (Array.isArray(b.hours)) {
    await run(db, 'DELETE FROM staff_hours WHERE staff_id = ?', id);
    for (const h of b.hours) {
      if (!isTime(h.start) || !isTime(h.end) || h.start >= h.end) throw new HttpError(400, 'Check the working hours');
      await run(db, 'INSERT INTO staff_hours (staff_id, weekday, start, end) VALUES (?, ?, ?, ?)', id, Number(h.weekday), h.start, h.end);
    }
  }
  if (Array.isArray(b.leaves)) {
    await run(db, 'DELETE FROM staff_leaves WHERE staff_id = ? AND date >= ?', id, todayIst());
    for (const d of b.leaves) if (isDate(d)) await run(db, 'INSERT OR IGNORE INTO staff_leaves (staff_id, date) VALUES (?, ?)', id, d);
  }
  return c.json({ ok: true });
});

// Photo upload: the raw image is the request body.
counter.post('/staff/:id/photo', async c => {
  const id = Number(c.req.param('id'));
  const type = c.req.header('content-type') ?? '';
  if (!/^image\/(jpeg|png|webp)$/.test(type)) throw new HttpError(400, 'Use a JPG, PNG or WebP photo');
  const body = await c.req.arrayBuffer();
  if (body.byteLength > 900 * 1024) throw new HttpError(400, 'Photo must be under 900 KB');
  const key = `staff/${id}-${Date.now()}.${type.split('/')[1]}`;
  await run(c.env.DB, 'INSERT INTO media (key, content_type, data, created_at) VALUES (?, ?, ?, ?)', key, type, new Uint8Array(body), nowIst());
  await run(c.env.DB, 'UPDATE staff SET photo_key = ? WHERE id = ?', key, id);
  return c.json({ photo_key: key });
});

// ---------- Products ----------
counter.get('/products', async c => c.json(await all(c.env.DB, 'SELECT * FROM products ORDER BY active DESC, name')));

counter.post('/products', async c => {
  const b = await c.req.json<any>();
  if (!b.name || !(Number(b.price) >= 0)) throw new HttpError(400, 'Name and price are needed');
  const res = await run(c.env.DB, 'INSERT INTO products (name, brand, price, stock_qty, low_stock_at, active) VALUES (?, ?, ?, ?, ?, 1)',
    b.name, b.brand ?? null, Number(b.price), Number(b.stock_qty ?? 0), Number(b.low_stock_at ?? 3));
  const id = res.meta.last_row_id as number;
  if (Number(b.stock_qty) > 0) await run(c.env.DB, `INSERT INTO stock_moves (product_id, qty, reason, note, at) VALUES (?, ?, 'stock-in', 'Opening stock', ?)`, id, Number(b.stock_qty), nowIst());
  return c.json({ id });
});

counter.put('/products/:id', async c => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<any>();
  const cur = await one<any>(c.env.DB, 'SELECT * FROM products WHERE id = ?', id);
  if (!cur) throw new HttpError(404, 'Product not found');
  const n = { ...cur, ...pick(b, ['name', 'brand', 'price', 'low_stock_at', 'active']) };
  await run(c.env.DB, 'UPDATE products SET name = ?, brand = ?, price = ?, low_stock_at = ?, active = ? WHERE id = ?', n.name, n.brand, Number(n.price), Number(n.low_stock_at), n.active ? 1 : 0, id);
  if (Number(n.price) !== cur.price) await audit(c.env.DB, nowIst(), 'product.price', 'product', id, { from: cur.price, to: Number(n.price) });
  return c.json({ ok: true });
});

counter.post('/products/:id/stock', async c => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<any>();
  const qty = Number(b.qty);
  if (!Number.isInteger(qty) || qty === 0) throw new HttpError(400, 'Enter a quantity');
  const reason = b.reason === 'correction' ? 'correction' : 'stock-in';
  await run(c.env.DB, 'UPDATE products SET stock_qty = stock_qty + ? WHERE id = ?', qty, id);
  await run(c.env.DB, 'INSERT INTO stock_moves (product_id, qty, reason, note, at) VALUES (?, ?, ?, ?, ?)', id, qty, reason, b.note ?? null, madeAt(c));
  return c.json(await one(c.env.DB, 'SELECT * FROM products WHERE id = ?', id));
});

counter.get('/products/:id/moves', async c =>
  c.json(await all(c.env.DB, 'SELECT * FROM stock_moves WHERE product_id = ? ORDER BY at DESC LIMIT 50', Number(c.req.param('id')))));

// ---------- Appointments ----------
counter.get('/appointments', async c => {
  const date = c.req.query('date') ?? todayIst();
  if (!isDate(date)) throw new HttpError(400, 'Bad date');
  return c.json(await appointmentsOn(c.env.DB, date));
});

counter.get('/appointments/:id', async c => {
  const db = c.env.DB;
  const a = await one<any>(db, `SELECT a.*, st.name AS stylist FROM appointments a JOIN staff st ON st.id = a.staff_id WHERE a.id = ?`, Number(c.req.param('id')));
  if (!a) throw new HttpError(404, 'Appointment not found');
  a.customer = await one(db, 'SELECT * FROM customers WHERE id = ?', a.customer_id);
  a.services = await all(db, 'SELECT ai.service_id, sv.name, ai.price FROM appointment_items ai JOIN services sv ON sv.id = ai.service_id WHERE ai.appointment_id = ?', a.id);
  return c.json(a);
});

counter.get('/slots', async c => {
  const date = c.req.query('date');
  const serviceIds = (c.req.query('services') ?? '').split(',').map(Number).filter(Boolean);
  const staff = c.req.query('staff');
  if (!isDate(date)) throw new HttpError(400, 'Pick a date');
  return c.json(await findSlots(c.env.DB, {
    date, serviceIds, staffId: staff && staff !== 'any' ? Number(staff) : undefined,
    ignoreAppointmentId: Number(c.req.query('ignore') ?? 0) || undefined, fromCounter: true,
  }));
});

// Booking taken at the counter or over the phone.
counter.post('/appointments', async c => {
  const b = await c.req.json<any>();
  const db = c.env.DB;
  if (!isDate(b.date) || !isTime(b.time)) throw new HttpError(400, 'Pick a date and time');
  const serviceIds: number[] = (b.service_ids ?? []).map(Number);
  const now = madeAt(c);
  const customer = await customerFor(c.env, b, now);
  if (!customer) throw new HttpError(400, 'Pick a customer');
  const customerId = customer.id;
  const wanted = b.staff_id && b.staff_id !== 'any' ? Number(b.staff_id) : undefined;
  const { staffId, duration } = await pickStaffForSlot(db, { date: b.date, time: b.time, serviceIds, staffId: wanted, fromCounter: true });
  const { rows } = await serviceTotals(db, serviceIds);
  const start = `${b.date}T${b.time}`;
  const res = await run(db, `INSERT INTO appointments (customer_id, staff_id, start_at, end_at, status, channel, cancel_token, notes, created_at) VALUES (?, ?, ?, ?, 'booked', 'counter', ?, ?, ?)`,
    customerId, staffId, start, addMinutes(start, duration), token(), b.notes ?? null, now);
  const id = res.meta.last_row_id as number;
  for (const r of rows) await run(db, 'INSERT INTO appointment_items (appointment_id, service_id, duration_min, price) VALUES (?, ?, ?, ?)', id, r.id, r.duration_min, r.price);
  await queueBookingMessages(c.env, id);
  return c.json({ id, staff_id: staffId });
});

counter.put('/appointments/:id', async c => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<any>();
  const db = c.env.DB;
  const a = await one<any>(db, 'SELECT * FROM appointments WHERE id = ?', id);
  if (!a) throw new HttpError(404, 'Appointment not found');
  if (b.status) {
    if (!['booked', 'done', 'cancelled', 'no-show'].includes(b.status)) throw new HttpError(400, 'Bad status');
    if (b.status === 'cancelled' && (await one(db, `SELECT id FROM bills WHERE appointment_id = ? AND status = 'active'`, id))) throw new HttpError(409, 'This booking is already billed. Void the bill if it was a mistake.');
    const reopening = b.status === 'booked' && (a.status === 'cancelled' || a.status === 'no-show');
    if (reopening) {
      const clash = await one(db, `SELECT id FROM appointments WHERE staff_id = ? AND id != ? AND status IN ('booked', 'done') AND start_at < ? AND end_at > ?`, a.staff_id, id, a.end_at, a.start_at);
      if (clash) throw new HttpError(409, 'That time has been booked by someone else since. Make a new booking instead.');
    }
    await run(db, 'UPDATE appointments SET status = ? WHERE id = ?', b.status, id);
    if (b.status !== 'booked') await cancelMessages(db, { refType: 'appointment', refId: id, template: 'appointment_reminder' });
    if (reopening) await queueBookingMessages(c.env, id, undefined, { confirm: false });
  }
  if (b.date && b.time) {
    const serviceIds = (await all<any>(db, 'SELECT service_id FROM appointment_items WHERE appointment_id = ?', id)).map(r => r.service_id);
    const wanted = b.staff_id && b.staff_id !== 'any' ? Number(b.staff_id) : undefined;
    const { staffId, duration } = await pickStaffForSlot(db, { date: b.date, time: b.time, serviceIds, staffId: wanted, ignoreAppointmentId: id, fromCounter: true });
    const start = `${b.date}T${b.time}`;
    await run(db, 'UPDATE appointments SET start_at = ?, end_at = ?, staff_id = ?, status = ? WHERE id = ?', start, addMinutes(start, duration), staffId, 'booked', id);
    await cancelMessages(db, { refType: 'appointment', refId: id });
    await queueBookingMessages(c.env, id);
  }
  return c.json(await one(db, 'SELECT * FROM appointments WHERE id = ?', id));
});

// ---------- Bills ----------
// With an agreed next session there is one reminder, on that day. Without one, each service reminds on its own interval.
async function planReminders(db: D1Database, customerId: number, serviceIds: number[], visitAt: string, next: string | null) {
  for (const sid of serviceIds) await cancelMessages(db, { refType: 'service', refId: sid, customerId, template: 'service_due' });
  const ids = [...new Set(serviceIds)];
  if (next) { if (ids.length) await scheduleServiceDue(db, customerId, ids[0], visitAt, next); }
  else for (const sid of ids) await scheduleServiceDue(db, customerId, sid, visitAt);
}

counter.post('/bills', async c => {
  const b = await c.req.json<any>();
  const now = madeAt(c);
  if (!MODES.includes(b.payment_mode)) throw new HttpError(400, 'Pick cash, UPI or card');
  const customer = await customerFor(c.env, b, now);
  if (!customer) throw new HttpError(400, 'Pick a customer');
  return c.json(await createBill(c.env, { ...b, customer }, now));
});

counter.get('/bills', async c => {
  const from = c.req.query('from') ?? addDays(todayIst(), -30);
  const to = c.req.query('to') ?? todayIst();
  const onlyFlagged = c.req.query('flagged') === '1';
  const rows = await all<any>(c.env.DB,
    `SELECT b.*, cu.name AS customer, cu.phone FROM bills b JOIN customers cu ON cu.id = b.customer_id
     WHERE substr(b.created_at, 1, 10) BETWEEN ? AND ? ORDER BY b.created_at DESC LIMIT 500`, from, to);
  for (const r of rows) { r.flags = billFlags(r); delete r.edit_log; }
  return c.json(onlyFlagged ? rows.filter(r => r.flags.length) : rows);
});

counter.get('/bills/:id', async c => c.json(await billWithItems(c.env.DB, Number(c.req.param('id')))));

// Editing a bill after it is made: stock is corrected and the change is logged and highlighted.
counter.put('/bills/:id', async c => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<any>();
  const db = c.env.DB;
  const old = await billWithItems(db, id);
  if (old.status !== 'active') throw new HttpError(409, 'This bill is void');
  const { items, products } = await priceItems(db, b.items);
  const mode = b.payment_mode ?? old.payment_mode;
  if (!MODES.includes(mode)) throw new HttpError(400, 'Pick cash, UPI or card');
  const t = totals(items, b.discount ?? old.discount);
  checkStock(items, products, old.items.filter((x: any) => x.kind === 'product'));
  const now = madeAt(c);
  const next = b.next_visit === undefined ? old.next_visit : nextVisit(b.next_visit, old.created_at);
  for (const it of old.items) if (it.kind === 'product') await stockMove(db, it.product_id, it.qty, id, now);
  await run(db, 'DELETE FROM bill_items WHERE bill_id = ?', id);
  for (const it of items) {
    await run(db, 'INSERT INTO bill_items (bill_id, kind, service_id, product_id, name, staff_id, qty, price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, it.kind, it.service_id, it.product_id, it.name, it.staff_id, it.qty, it.price);
    if (it.kind === 'product') await stockMove(db, it.product_id!, -it.qty, id, now);
  }
  const change = { at: now, what: 'bill edited', before: { total: old.total, discount: old.discount, mode: old.payment_mode, next_visit: old.next_visit, items: old.items.map((i: any) => `${i.name} x${i.qty} @ ${i.price}`) }, after: { total: t.total, discount: t.discount, mode, next_visit: next } };
  const log = [...old.edit_log, change];
  await run(db, 'UPDATE bills SET subtotal = ?, discount = ?, total = ?, payment_mode = ?, edited_at = ?, edit_log = ?, next_visit = ? WHERE id = ?', t.subtotal, t.discount, t.total, mode, now, JSON.stringify(log), next, id);
  const serviceIds = (list: any[]) => list.filter(x => x.kind === 'service').map(x => x.service_id);
  await cancelReminders(db, old.customer_id, serviceIds(old.items));
  await planReminders(db, old.customer_id, serviceIds(items), old.created_at, next);
  await audit(db, now, 'bill.edit', 'bill', id, change);
  return c.json(await billWithItems(db, id));
});

async function cancelReminders(db: D1Database, customerId: number, serviceIds: number[]) {
  for (const sid of serviceIds) await cancelMessages(db, { refType: 'service', refId: sid, customerId, template: 'service_due' });
}

// Move only the next session, from the bill screen. The reminder moves with it; the bill already sent is not re-sent.
counter.put('/bills/:id/next-visit', async c => {
  const id = Number(c.req.param('id'));
  const db = c.env.DB;
  const bill = await billWithItems(db, id);
  if (bill.status !== 'active') throw new HttpError(409, 'This bill is void');
  const b = await c.req.json<any>().catch(() => ({}));
  const next = nextVisit(b.next_visit, bill.created_at);
  const now = madeAt(c);
  await run(db, 'UPDATE bills SET next_visit = ? WHERE id = ?', next, id);
  await planReminders(db, bill.customer_id, bill.items.filter((x: any) => x.kind === 'service').map((x: any) => x.service_id), bill.created_at, next);
  await audit(db, now, 'bill.next_visit', 'bill', id, { before: bill.next_visit, after: next });
  return c.json(await billWithItems(db, id));
});

async function stockMove(db: D1Database, productId: number, qty: number, billId: number, at: string) {
  await run(db, 'UPDATE products SET stock_qty = stock_qty + ? WHERE id = ?', qty, productId);
  await run(db, `INSERT INTO stock_moves (product_id, qty, reason, bill_id, at) VALUES (?, ?, 'bill-edit', ?, ?)`, productId, qty, billId, at);
}

counter.post('/bills/:id/void', async c => {
  const id = Number(c.req.param('id'));
  const db = c.env.DB;
  const bill = await billWithItems(db, id);
  if (bill.status === 'void') return c.json(bill);
  const b = await c.req.json<any>().catch(() => ({}));
  const now = madeAt(c);
  for (const it of bill.items) if (it.kind === 'product') await stockMove(db, it.product_id, it.qty, id, now);
  const log = [...bill.edit_log, { at: now, what: 'bill voided', reason: b.reason ?? null }];
  await run(db, `UPDATE bills SET status = 'void', edited_at = ?, edit_log = ? WHERE id = ?`, now, JSON.stringify(log), id);
  await audit(db, now, 'bill.void', 'bill', id, { reason: b.reason ?? null, total: bill.total });
  return c.json(await billWithItems(db, id));
});

counter.post('/bills/:id/resend', async c => c.json({ message_id: await sendBillMessage(c.env, Number(c.req.param('id'))) }));

// ---------- Day close: what the drawer and the UPI and card machines should show ----------
counter.get('/day-close', async c => {
  const db = c.env.DB;
  const date = c.req.query('date') ?? todayIst();
  if (!isDate(date)) throw new HttpError(400, 'Pick a date');
  const onDay = 'substr(created_at, 1, 10) = ?';
  const [byMode, voids, bills] = await db.batch<any>([
    db.prepare(`SELECT payment_mode AS mode, COUNT(*) AS bills, SUM(total) AS total FROM bills WHERE status = 'active' AND ${onDay} GROUP BY payment_mode`).bind(date),
    db.prepare(`SELECT COUNT(*) AS bills, COALESCE(SUM(total), 0) AS total FROM bills WHERE status = 'void' AND ${onDay}`).bind(date),
    db.prepare(`SELECT b.id, b.bill_no, b.created_at, b.total, b.discount, b.payment_mode, b.status, b.edited_at, b.edit_log, cu.name AS customer
      FROM bills b JOIN customers cu ON cu.id = b.customer_id WHERE substr(b.created_at, 1, 10) = ? ORDER BY b.created_at`).bind(date),
  ]);
  const modes = Object.fromEntries(['cash', 'upi', 'card'].map(m => [m, byMode.results.find((r: any) => r.mode === m) ?? { mode: m, bills: 0, total: 0 }]));
  const active = bills.results.filter((b: any) => b.status === 'active');
  const marked = bills.results.map((b: any) => ({ ...b, edit_log: undefined, flags: billFlags(b) })).filter((b: any) => b.flags.length);
  return c.json({
    date, modes, total: active.reduce((n: number, b: any) => n + b.total, 0), bills: active.length,
    discounts: { bills: active.filter((b: any) => b.discount > 0).length, total: active.reduce((n: number, b: any) => n + b.discount, 0) },
    voids: voids.results[0], marked,
  });
});

// ---------- Backup: the salon PC copies every table, a page at a time, once a day ----------
const SKIP_IN_BACKUP = ['idempotency', 'd1_migrations'];
counter.get('/backup', async c => {
  const rows = await all<{ name: string }>(c.env.DB, `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name`);
  return c.json({ tables: rows.map(r => r.name).filter(n => !SKIP_IN_BACKUP.includes(n)) });
});

counter.get('/backup/:table', async c => {
  const table = c.req.param('table');
  const known = await one(c.env.DB, `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, table);
  if (!known || SKIP_IN_BACKUP.includes(table) || !/^[a-z_0-9]+$/.test(table)) throw new HttpError(404, 'No such table');
  const after = Number(c.req.query('after') ?? 0);
  const limit = Math.min(Number(c.req.query('limit') ?? 2000), 2000);
  return c.json(await all(c.env.DB, `SELECT rowid AS _rowid, * FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ?`, after, limit));
});

// ---------- Reports ----------
counter.get('/reports', async c => {
  const db = c.env.DB;
  const from = c.req.query('from') ?? addDays(todayIst(), -29);
  const to = c.req.query('to') ?? todayIst();
  const range = [from, to];
  const where = `b.status = 'active' AND substr(b.created_at, 1, 10) BETWEEN ? AND ?`;
  const summary = await one(db, `SELECT COUNT(*) AS bills, COALESCE(SUM(total), 0) AS revenue, COALESCE(SUM(discount), 0) AS discounts FROM bills b WHERE ${where}`, ...range);
  const byDay = await all(db, `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS bills, SUM(total) AS revenue FROM bills b WHERE ${where} GROUP BY day ORDER BY day`, ...range);
  const byMode = await all(db, `SELECT payment_mode AS mode, COUNT(*) AS bills, SUM(total) AS revenue FROM bills b WHERE ${where} GROUP BY mode ORDER BY revenue DESC`, ...range);
  const byService = await all(db, `SELECT bi.name, COUNT(*) AS count, SUM(bi.qty * bi.price) AS revenue FROM bill_items bi JOIN bills b ON b.id = bi.bill_id WHERE ${where} AND bi.kind = 'service' GROUP BY bi.service_id ORDER BY revenue DESC`, ...range);
  const byStaff = await all(db, `SELECT COALESCE(st.name, 'Not set') AS stylist, COUNT(*) AS services, SUM(bi.qty * bi.price) AS revenue FROM bill_items bi JOIN bills b ON b.id = bi.bill_id LEFT JOIN staff st ON st.id = bi.staff_id WHERE ${where} AND bi.kind = 'service' GROUP BY bi.staff_id ORDER BY revenue DESC`, ...range);
  const products = await all(db, `SELECT bi.name, SUM(bi.qty) AS qty, SUM(bi.qty * bi.price) AS revenue FROM bill_items bi JOIN bills b ON b.id = bi.bill_id WHERE ${where} AND bi.kind = 'product' GROUP BY bi.product_id ORDER BY revenue DESC`, ...range);
  const stock = await all(db, 'SELECT name, stock_qty, low_stock_at FROM products WHERE active = 1 ORDER BY name');
  return c.json({ from, to, summary, by_day: byDay, by_mode: byMode, by_service: byService, by_staff: byStaff, products, stock });
});

// ---------- Settings, closed days, messages, audit ----------
const EDITABLE = ['shop_name', 'shop_short', 'address', 'phone', 'whatsapp', 'maps_url', 'open', 'close', 'slot_step_min', 'gap_min', 'min_notice_min',
  'booking_window_days', 'cancel_before_min', 'default_duration_min', 'default_remind_days', 'service_due_time', 'appointment_reminder_time',
  'quiet_start', 'quiet_end', 'bill_prefix', 'bill_thanks', 'birthday_offer', 'gst_enabled', 'gstin', 'site_url'];

counter.get('/settings', async c => c.json(await getSettings(c.env.DB)));

counter.put('/settings', async c => {
  const b = await c.req.json<Record<string, string>>();
  const now = nowIst();
  for (const [k, v] of Object.entries(b)) {
    if (!EDITABLE.includes(k)) continue;
    await run(c.env.DB, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', k, String(v));
  }
  await audit(c.env.DB, now, 'settings.update', 'settings', null, b);
  return c.json(await getSettings(c.env.DB));
});

counter.get('/special-days', async c => c.json(await all(c.env.DB, 'SELECT * FROM special_days WHERE date >= ? ORDER BY date', todayIst())));

counter.post('/special-days', async c => {
  const b = await c.req.json<any>();
  if (!isDate(b.date)) throw new HttpError(400, 'Pick a date');
  const closed = b.closed === false ? 0 : 1;
  if (!closed && (!isTime(b.open) || !isTime(b.close) || b.open >= b.close)) throw new HttpError(400, 'Enter opening and closing time');
  await run(c.env.DB, `INSERT INTO special_days (date, closed, open, close, note) VALUES (?, ?, ?, ?, ?)
                       ON CONFLICT (date) DO UPDATE SET closed = excluded.closed, open = excluded.open, close = excluded.close, note = excluded.note`,
    b.date, closed, closed ? null : b.open, closed ? null : b.close, b.note ?? null);
  const clash = await all(c.env.DB, `SELECT a.id, a.start_at, cu.name AS customer, cu.phone FROM appointments a JOIN customers cu ON cu.id = a.customer_id WHERE a.status = 'booked' AND substr(a.start_at, 1, 10) = ?`, b.date);
  return c.json({ ok: true, bookings_that_day: clash });
});

counter.delete('/special-days/:date', async c => {
  await run(c.env.DB, 'DELETE FROM special_days WHERE date = ?', c.req.param('date'));
  return c.json({ ok: true });
});

counter.get('/messages', async c => {
  const status = c.req.query('status');
  const rows = await all(c.env.DB,
    `SELECT m.*, cu.name AS customer FROM messages m LEFT JOIN customers cu ON cu.id = m.customer_id
     WHERE (? IS NULL OR m.status = ?) ORDER BY CASE WHEN m.status = 'scheduled' THEN 1 ELSE 0 END, m.scheduled_for DESC LIMIT 200`, status ?? null, status ?? null);
  return c.json(rows);
});

// Same work the 15-minute cron does; the counter can press it in the demo.
counter.post('/messages/run-due', async c => c.json(await dispatchDue(c.env)));

counter.get('/audit', async c => c.json(await all(c.env.DB, 'SELECT * FROM audit_log ORDER BY at DESC, id DESC LIMIT 200')));

function pick(obj: Record<string, any>, keys: string[]) {
  return Object.fromEntries(keys.filter(k => obj[k] !== undefined).map(k => [k, obj[k]]));
}
