import { HttpError, getSettings, type Env } from './db';
import { composeMessage, dispatchDue, MESSAGE_INSERT } from './messages';
import { nowIst, addDays, isDate, pretty, weekday } from './time';

// Bills. The database is far from the counter, so each step is one batch: reads together, then writes together.
export type BillItemIn = { kind: 'service' | 'product'; service_id?: number; product_id?: number; staff_id?: number; qty?: number; price?: number };
export type PricedItem = { kind: 'service' | 'product'; service_id: number | null; product_id: number | null; name: string; staff_id: number | null; qty: number; price: number; list_price: number };
type Settings = Record<string, string>;

export const MODES = ['cash', 'upi', 'card'];

const inList = (db: D1Database, sql: string, ids: number[]) =>
  db.prepare(`${sql} (${ids.map(() => '?').join(',') || 'NULL'})`).bind(...ids);

function checkLines(items: BillItemIn[]) {
  if (!items?.length) throw new HttpError(400, 'Add at least one service or product');
  for (const it of items) {
    const qty = Number(it.qty ?? 1);
    if (!Number.isInteger(qty) || qty < 1 || qty > 1000) throw new HttpError(400, 'Check the quantities');
    if (it.price === null || (typeof it.price === 'string' && (it.price as string).trim() === '')) throw new HttpError(400, 'Enter a price for every line');
  }
  const ids = (key: 'staff_id' | 'service_id' | 'product_id', kind?: string) =>
    [...new Set(items.filter(it => it[key] && (!kind || it.kind === kind)).map(it => Number(it[key])))];
  return { staffIds: ids('staff_id'), serviceIds: ids('service_id', 'service'), productIds: ids('product_id', 'product') };
}

function itemQueries(db: D1Database, ids: ReturnType<typeof checkLines>) {
  return [
    inList(db, 'SELECT id FROM staff WHERE id IN', ids.staffIds),
    inList(db, 'SELECT id, name, price, remind_after_days FROM services WHERE id IN', ids.serviceIds),
    inList(db, 'SELECT id, name, price, stock_qty FROM products WHERE id IN', ids.productIds),
  ];
}

function priceLines(items: BillItemIn[], staff: any[], services: any[], products: any[]): PricedItem[] {
  const out = items.map(it => {
    const qty = Number(it.qty ?? 1);
    if (it.staff_id && !staff.some(s => s.id === Number(it.staff_id))) throw new HttpError(400, 'Pick a stylist from the list');
    if (it.kind === 'service') {
      const sv = services.find(s => s.id === Number(it.service_id));
      if (!sv) throw new HttpError(400, 'Unknown service');
      const price = it.price === undefined ? sv.price : Number(it.price);
      return { kind: 'service' as const, service_id: sv.id, product_id: null, name: sv.name, staff_id: it.staff_id ? Number(it.staff_id) : null, qty, price, list_price: sv.price };
    }
    const p = products.find(x => x.id === Number(it.product_id));
    if (!p) throw new HttpError(400, 'Unknown product');
    const price = it.price === undefined ? p.price : Number(it.price);
    return { kind: 'product' as const, service_id: null, product_id: p.id, name: p.name, staff_id: null, qty, price, list_price: p.price };
  });
  for (const it of out) if (!Number.isFinite(it.price) || it.price < 0) throw new HttpError(400, 'Check the prices');
  return out;
}

export async function priceItems(db: D1Database, items: BillItemIn[]) {
  const ids = checkLines(items);
  const [staff, services, products] = await db.batch<any>(itemQueries(db, ids));
  return { items: priceLines(items, staff.results, services.results, products.results), products: products.results };
}

export function totals(items: { qty: number; price: number }[], discount: unknown) {
  const subtotal = items.reduce((n, it) => n + it.qty * it.price, 0);
  const d = discount === '' || discount === null || discount === undefined ? 0 : Number(discount);
  if (!Number.isFinite(d) || d < 0) throw new HttpError(400, 'Check the discount');
  if (d > subtotal) throw new HttpError(400, 'The discount is more than the bill');
  return { subtotal, discount: Math.round(d), total: subtotal - Math.round(d) };
}

// Products sold must be on the shelf. On an edit, what the bill already took counts as available.
export function checkStock(items: PricedItem[], products: { id: number; stock_qty: number }[], alreadyTaken: { product_id: number; qty: number }[] = []) {
  for (const it of items.filter(x => x.kind === 'product')) {
    const p = products.find(x => x.id === it.product_id);
    const held = alreadyTaken.filter(x => x.product_id === it.product_id).reduce((n, x) => n + x.qty, 0);
    const wanted = items.filter(x => x.product_id === it.product_id).reduce((n, x) => n + x.qty, 0);
    if (p && wanted > p.stock_qty + held) throw new HttpError(400, `Only ${p.stock_qty + held} of ${it.name} in stock`);
  }
}

export function nextVisit(raw: unknown, billAt: string): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const day = billAt.slice(0, 10);
  if (!isDate(raw) || raw <= day || raw > addDays(day, 366)) throw new HttpError(400, 'Pick a next session date after the bill date, within a year');
  return raw;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const niceDay = (date: string) => `${DAYS[weekday(date)]}, ${pretty(date)}`;

// When the "time for your next visit" reminder goes, or null when none should.
export function serviceDuePlan(
  s: Settings, customer: { reminders_paused: number }, sv: { name: string; remind_after_days: number },
  override: { remind_after_days: number | null; paused: number } | null | undefined, visitAt: string, on?: string,
) {
  if (customer.reminders_paused || override?.paused) return null;
  const days = on ? Math.round((Date.parse(on) - Date.parse(visitAt.slice(0, 10))) / 86400000) : override?.remind_after_days ?? sv.remind_after_days;
  const when = `${on ?? addDays(visitAt.slice(0, 10), days)}T${s.service_due_time}`;
  if (when <= nowIst()) return null;
  return { when, vars: { days, service: sv.name } };
}

function billVars(s: Settings, bill: { bill_no: string; created_at: string; discount: number; total: number; payment_mode: string; next_visit: string | null }, items: { name: string; qty: number; price: number }[]) {
  const lines = items.map(it => `${it.name}${it.qty > 1 ? ` x${it.qty}` : ''} - Rs ${it.qty * it.price}`);
  return {
    bill_no: bill.bill_no, date: pretty(bill.created_at), lines: lines.join('\n'), lines_flat: lines.join(' | '),
    discount_line: bill.discount ? `Discount: Rs ${bill.discount}\n` : '', total: bill.total,
    mode: bill.payment_mode.toUpperCase(), thanks: s.bill_thanks,
    next_line: bill.next_visit ? `Next session: ${niceDay(bill.next_visit)}\n` : '',
  };
}

export function billFlags(b: any) {
  const log = typeof b.edit_log === 'string' ? JSON.parse(b.edit_log || '[]') : b.edit_log ?? [];
  const flags: string[] = [];
  if (b.discount > 0) flags.push('discount');
  if (log.some((l: any) => l.what === 'price changed at billing')) flags.push('price changed');
  if (b.edited_at) flags.push('edited');
  if (b.status === 'void') flags.push('void');
  return flags;
}

export async function billWithItems(db: D1Database, id: number) {
  const [bill, items, message] = await db.batch<any>([
    db.prepare(`SELECT b.*, cu.name AS customer, cu.phone, cu.whatsapp_opt_in FROM bills b JOIN customers cu ON cu.id = b.customer_id WHERE b.id = ?`).bind(id),
    db.prepare('SELECT bi.*, st.name AS stylist FROM bill_items bi LEFT JOIN staff st ON st.id = bi.staff_id WHERE bill_id = ? ORDER BY bi.id').bind(id),
    db.prepare(`SELECT id, body, status, sent_at FROM messages WHERE ref_type = 'bill' AND ref_id = ? ORDER BY id DESC LIMIT 1`).bind(id),
  ]);
  const b = bill.results[0];
  if (!b) throw new HttpError(404, 'Bill not found');
  return { ...b, items: items.results, edit_log: b.edit_log ? JSON.parse(b.edit_log) : [], flags: billFlags(b), message: message.results[0] ?? null };
}

export async function sendBillMessage(env: Env, billId: number) {
  const [s, bill] = await Promise.all([getSettings(env.DB), billWithItems(env.DB, billId)]);
  const m = composeMessage(s, { phone: bill.phone, name: bill.customer, whatsapp_opt_in: bill.whatsapp_opt_in }, 'bill', billVars(s, bill, bill.items));
  const res = await env.DB.prepare(`${MESSAGE_INSERT} VALUES (?, ?, ?, ?, ?, ?, ?, 'bill', ?, ?)`)
    .bind(bill.customer_id, m.phone, m.template, m.body, m.params, m.when, m.status, billId, nowIst()).run();
  const id = res.meta.last_row_id as number;
  if (m.status === 'scheduled') await dispatchDue(env, [id]);
  return id;
}

type NewBill = { customer: any; items: BillItemIn[]; discount: unknown; payment_mode: string; appointment_id?: number; next_visit?: unknown };

// A new bill: one batch of reads, one batch of writes (all or nothing), then the WhatsApp send and the read-back.
export async function createBill(env: Env, b: NewBill, now: string) {
  const db = env.DB;
  if (!MODES.includes(b.payment_mode)) throw new HttpError(400, 'Pick cash, UPI or card');
  const ids = checkLines(b.items);
  const next = nextVisit(b.next_visit, now);
  const customer = b.customer;
  for (let attempt = 1; ; attempt++) {
    const [settings, staff, services, products, overrides, billed] = await db.batch<any>([
      db.prepare('SELECT key, value FROM settings'),
      ...itemQueries(db, ids),
      db.prepare('SELECT service_id, remind_after_days, paused FROM customer_service_reminders WHERE customer_id = ?').bind(customer.id),
      db.prepare(`SELECT bill_no FROM bills WHERE appointment_id = ? AND status = 'active'`).bind(Number(b.appointment_id) || 0),
    ]);
    const s: Settings = Object.fromEntries(settings.results.map((r: any) => [r.key, r.value]));
    const items = priceLines(b.items, staff.results, services.results, products.results);
    const t = totals(items, b.discount);
    checkStock(items, products.results);
    if (b.appointment_id && billed.results[0]) throw new HttpError(409, `This booking is already billed as ${billed.results[0].bill_no}`);

    const seq = Number(s.bill_seq) + 1;
    const billNo = `${s.bill_prefix}-${String(seq).padStart(4, '0')}`;
    const billId = '(SELECT id FROM bills WHERE bill_no = ?)';
    // Price changes at the counter are allowed; they are recorded so bill history can highlight them.
    const priceChanges = items.filter(it => it.price !== it.list_price).map(it => ({ item: it.name, list: it.list_price, charged: it.price }));
    const log = priceChanges.length ? JSON.stringify([{ at: now, what: 'price changed at billing', changes: priceChanges }]) : null;

    const serviceIds = [...new Set(items.filter(x => x.kind === 'service').map(x => x.service_id!))];
    const dueFor = next ? serviceIds.slice(0, 1) : serviceIds;
    const reminders = dueFor.flatMap(sid => {
      const plan = serviceDuePlan(s, customer, services.results.find((x: any) => x.id === sid), overrides.results.find((o: any) => o.service_id === sid), now, next ?? undefined);
      return plan ? [{ sid, m: composeMessage(s, customer, 'service_due', plan.vars, plan.when) }] : [];
    });
    const bill = { bill_no: billNo, created_at: now, discount: t.discount, total: t.total, payment_mode: b.payment_mode, next_visit: next };
    const billMsg = composeMessage(s, customer, 'bill', billVars(s, bill, items));

    const writes = [
      db.prepare(`UPDATE settings SET value = ? WHERE key = 'bill_seq'`).bind(String(seq)),
      db.prepare(`INSERT INTO bills (bill_no, customer_id, appointment_id, subtotal, discount, tax, total, payment_mode, status, created_at, edit_log, next_visit)
        VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'active', ?, ?, ?) RETURNING id`)
        .bind(billNo, customer.id, b.appointment_id ?? null, t.subtotal, t.discount, t.total, b.payment_mode, now, log, next),
      ...items.flatMap(it => [
        db.prepare(`INSERT INTO bill_items (bill_id, kind, service_id, product_id, name, staff_id, qty, price) VALUES (${billId}, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(billNo, it.kind, it.service_id, it.product_id, it.name, it.staff_id, it.qty, it.price),
        ...(it.kind === 'product' ? [
          db.prepare('UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?').bind(it.qty, it.product_id),
          db.prepare(`INSERT INTO stock_moves (product_id, qty, reason, bill_id, at) VALUES (?, ?, 'sale', ${billId}, ?)`).bind(it.product_id, -it.qty, billNo, now),
        ] : []),
      ]),
      ...(b.appointment_id ? [db.prepare(`UPDATE appointments SET status = 'done' WHERE id = ?`).bind(Number(b.appointment_id))] : []),
      // A new visit replaces any pending "time for your next visit" reminder for the same services.
      ...serviceIds.map(sid => db.prepare(`UPDATE messages SET status = 'cancelled' WHERE status = 'scheduled' AND ref_type = 'service' AND ref_id = ? AND customer_id = ? AND template = 'service_due'`).bind(sid, customer.id)),
      ...reminders.map(({ sid, m }) => db.prepare(`${MESSAGE_INSERT} VALUES (?, ?, ?, ?, ?, ?, ?, 'service', ?, ?)`).bind(customer.id, m.phone, m.template, m.body, m.params, m.when, m.status, sid, nowIst())),
      db.prepare(`${MESSAGE_INSERT} VALUES (?, ?, ?, ?, ?, ?, ?, 'bill', ${billId}, ?) RETURNING id`)
        .bind(customer.id, billMsg.phone, billMsg.template, billMsg.body, billMsg.params, billMsg.when, billMsg.status, billNo, nowIst()),
    ];
    let done: D1Result<any>[];
    try {
      done = await db.batch<any>(writes);
    } catch (err) {
      // Another bill took this number at the same moment: read again and take the next one.
      if (attempt < 3 && /UNIQUE/i.test(String(err))) continue;
      throw err;
    }
    const id = done[1].results[0].id as number;
    const messageId = done[done.length - 1].results[0].id as number;
    if (billMsg.status === 'scheduled') await dispatchDue(env, [messageId]);
    return { ...(await billWithItems(db, id)), message_id: messageId };
  }
}
