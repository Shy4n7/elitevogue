import { all, one, run, getSettings, type Env } from './db';
import { nowIst, todayIst, addDays, pretty, toMin } from './time';

// WhatsApp templates. Bodies here are what the customer reads; in live mode the same
// variables go to Meta as template parameters (template names must match approved ones).
type Vars = Record<string, string | number>;

const TEMPLATES: Record<string, (v: Vars) => string> = {
  opt_in: v => `Hi ${v.name}, this is ${v.shop}. We will send your bills and appointment reminders on this number. Reply STOP anytime to stop these messages.`,
  bill: v => `Hi ${v.name}, here is your bill from ${v.shop}.\nBill ${v.bill_no} | ${v.date}\n${v.lines}\n${v.discount_line}Total: Rs ${v.total} (${v.mode})\n${v.next_line}${v.thanks}\nPh: ${v.phone}`,
  booking_confirmed: v => `Hi ${v.name}, your appointment at ${v.shop} is confirmed for ${v.when} with ${v.stylist}.\nServices: ${v.services}\nPlease pay at the salon. To cancel: ${v.cancel_url}`,
  appointment_reminder: v => `Hi ${v.name}, a reminder of your appointment at ${v.shop} tomorrow, ${v.when}, with ${v.stylist}. To cancel: ${v.cancel_url}`,
  birthday: v => `Happy birthday, ${v.name}! Warm wishes from all of us at ${v.shop}.${v.offer ? ` ${v.offer}` : ''}`,
  service_due: v => `Hi ${v.name}, it has been ${v.days} days since your ${v.service} at ${v.shop}. Book your next visit at ${v.site_url} or call ${v.phone}.`,
};

// Messages that wait for a set time are held to quiet hours; bills and confirmations go at once.
const TIMED = new Set(['appointment_reminder', 'service_due', 'birthday']);

function fitQuietHours(local: string, s: Record<string, string>): string {
  const date = local.slice(0, 10);
  const t = toMin(local.slice(11));
  if (t < toMin(s.quiet_start)) return `${date}T${s.quiet_start}`;
  if (t > toMin(s.quiet_end)) return `${addDays(date, 1)}T${s.quiet_start}`;
  return local;
}

type Template = keyof typeof TEMPLATES;
type MessageCustomer = { phone: string; name: string; whatsapp_opt_in: number };

// The message row, worked out without touching the database, so callers can put the insert in a batch.
export function composeMessage(s: Record<string, string>, c: MessageCustomer, template: Template, extra: Vars, scheduledFor?: string) {
  const vars: Vars = { shop: s.shop_short, name: firstName(c.name), phone: s.phone, address: s.address, site_url: s.site_url, ...extra };
  let when = scheduledFor ?? nowIst();
  if (TIMED.has(template)) when = fitQuietHours(when, s);
  // No opt-in, no message: it is still logged so the counter can see why nothing went out.
  const status = c.whatsapp_opt_in || template === 'opt_in' ? 'scheduled' : 'skipped';
  return { phone: c.phone, template, body: TEMPLATES[template](vars), params: JSON.stringify(vars), when, status };
}

export const MESSAGE_INSERT = `INSERT INTO messages (customer_id, phone, template, body, params, scheduled_for, status, ref_type, ref_id, created_at)`;

export async function queueMessage(
  db: D1Database,
  opts: { customerId: number; template: Template; vars: Vars; scheduledFor?: string; refType?: string; refId?: number },
) {
  const s = await getSettings(db);
  const c = await one<MessageCustomer>(db, 'SELECT phone, name, whatsapp_opt_in FROM customers WHERE id = ?', opts.customerId);
  if (!c) return null;
  const m = composeMessage(s, c, opts.template, opts.vars, opts.scheduledFor);
  const res = await run(db, `${MESSAGE_INSERT} VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    opts.customerId, m.phone, m.template, m.body, m.params, m.when, m.status, opts.refType ?? null, opts.refId ?? null, nowIst());
  return res.meta.last_row_id as number;
}

// Birthday greetings for today, once a year, for customers who agreed to WhatsApp. 29 Feb birthdays are greeted on 28 Feb in other years.
export async function queueBirthdays(env: Env) {
  const today = todayIst();
  const year = today.slice(0, 4);
  const md = today.slice(5);
  const leap = Number(year) % 4 === 0 && (Number(year) % 100 !== 0 || Number(year) % 400 === 0);
  const days = md === '02-28' && !leap ? ['02-28', '02-29'] : [md];
  const people = await all<any>(env.DB,
    `SELECT id, name, phone, whatsapp_opt_in FROM customers cu
     WHERE whatsapp_opt_in = 1 AND reminders_paused = 0 AND substr(birthday, 6, 5) IN (${days.map(() => '?').join(',')})
       AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.customer_id = cu.id AND m.template = 'birthday' AND substr(m.created_at, 1, 4) = ?)`,
    ...days, year);
  if (!people.length) return 0;
  const s = await getSettings(env.DB);
  const now = nowIst();
  const when = `${today}T${s.service_due_time}`;
  await env.DB.batch(people.map(c => {
    const m = composeMessage(s, c, 'birthday', { offer: s.birthday_offer ?? '' }, when < now ? now : when);
    return env.DB.prepare(`${MESSAGE_INSERT} VALUES (?, ?, ?, ?, ?, ?, ?, 'customer', ?, ?)`).bind(c.id, m.phone, m.template, m.body, m.params, m.when, m.status, c.id, now);
  }));
  return people.length;
}

export async function cancelMessages(db: D1Database, where: { refType: string; refId: number; customerId?: number; template?: string }) {
  let sql = `UPDATE messages SET status = 'cancelled' WHERE status = 'scheduled' AND ref_type = ? AND ref_id = ?`;
  const params: unknown[] = [where.refType, where.refId];
  if (where.customerId) { sql += ' AND customer_id = ?'; params.push(where.customerId); }
  if (where.template) { sql += ' AND template = ?'; params.push(where.template); }
  await run(db, sql, ...params);
}

function firstName(name: string): string {
  return name.replace(/\s*\(demo\)\s*$/i, '').split(' ')[0];
}

// Sends every message that is due. Runs on the 15-minute cron, and right after a bill.
export async function dispatchDue(env: Env, onlyIds?: number[]) {
  const now = nowIst();
  const due = onlyIds?.length
    ? await all<any>(env.DB, `SELECT * FROM messages WHERE status = 'scheduled' AND id IN (${onlyIds.map(() => '?').join(',')})`, ...onlyIds)
    : await all<any>(env.DB, `SELECT * FROM messages WHERE status = 'scheduled' AND scheduled_for <= ? ORDER BY scheduled_for LIMIT 100`, now);

  // One service-due message per customer per run: several due services are joined into one.
  const serviceDueByCustomer = new Map<number, any[]>();
  const rest: any[] = [];
  for (const m of due) {
    if (m.template === 'service_due') {
      const list = serviceDueByCustomer.get(m.customer_id) ?? [];
      list.push(m);
      serviceDueByCustomer.set(m.customer_id, list);
    } else rest.push(m);
  }
  for (const list of serviceDueByCustomer.values()) {
    const [first, ...others] = list;
    if (others.length) {
      const names = list.map(m => JSON.parse(m.params).service).join(', ');
      const vars = { ...JSON.parse(first.params), service: names };
      first.body = TEMPLATES.service_due(vars);
      first.params = JSON.stringify(vars);
      await run(env.DB, 'UPDATE messages SET body = ?, params = ? WHERE id = ?', first.body, first.params, first.id);
      for (const o of others) await run(env.DB, `UPDATE messages SET status = 'merged', sent_at = ? WHERE id = ?`, now, o.id);
    }
    rest.push(first);
  }

  let sent = 0;
  for (const m of rest) {
    const ok = await send(env, m);
    await run(env.DB, 'UPDATE messages SET status = ?, sent_at = ? WHERE id = ?', ok, now, m.id);
    if (ok !== 'failed') sent++;
  }
  return { due: due.length, sent };
}

async function send(env: Env, m: any): Promise<'mocked' | 'sent' | 'failed'> {
  if (env.WHATSAPP_MODE !== 'live' || !env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_ID) return 'mocked';
  // Live mode: one approved utility template per message type, English, body variables in a fixed order.
  const params = JSON.parse(m.params ?? '{}');
  const order: Record<string, string[]> = {
    opt_in: ['name'],
    bill: ['name', 'bill_no', 'date', 'lines_flat', 'total', 'mode'],
    booking_confirmed: ['name', 'when', 'stylist', 'services', 'cancel_url'],
    appointment_reminder: ['name', 'when', 'stylist', 'cancel_url'],
    service_due: ['name', 'days', 'service'],
    birthday: ['name'],
  };
  const res = await fetch(`https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: `91${m.phone}`,
      type: 'template',
      template: {
        name: `ev_${m.template}`,
        language: { code: 'en' },
        components: [{ type: 'body', parameters: (order[m.template] ?? []).map(k => ({ type: 'text', text: String(params[k] ?? '') })) }],
      },
    }),
  });
  return res.ok ? 'sent' : 'failed';
}

export { pretty };
