// End-to-end checks against a running API (npm run dev). Run: npm test -w api
import { test } from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.API ?? 'http://localhost:8787';
const KEY = process.env.COUNTER_KEY ?? 'local-dev-key';
const call = async (method, path, body, headers = { 'X-Counter-Key': KEY }) => {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  return { status: res.status, data };
};
const phone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
const pad = n => String(n).padStart(2, '0');
const istDate = days => { const d = new Date(Date.now() + 330 * 60000 + days * 86400000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };

// Next date in the window when the salon is open and Stylist One (id 1) works.
async function openDateFor(staffId) {
  const days = (await call('GET', '/api/public/days')).data;
  const staff = (await call('GET', '/api/staff')).data.find(s => s.id === staffId);
  const works = new Set(staff.hours.map(h => h.weekday));
  return days.find(d => d.open && d.date > istDate(0) && works.has(new Date(d.date + 'T00:00:00Z').getUTCDay())).date;
}

test('public menu lists all 113 services', async () => {
  const { data } = await call('GET', '/api/public/services');
  assert.equal(data.length, 113);
});

test('booking takes a slot, the same slot is then refused, and messages are queued', async () => {
  const date = await openDateFor(1);
  const slots = (await call('GET', `/api/public/slots?date=${date}&services=1,3&staff=1`)).data;
  assert.equal(slots.duration, 60);
  const time = slots.slots[0].time;
  const p = phone();
  const b = await call('POST', '/api/public/bookings', { name: 'Test Booker', phone: p, service_ids: [1, 3], staff_id: 1, date, time, whatsapp_opt_in: true });
  assert.equal(b.status, 200, JSON.stringify(b.data));
  const again = await call('POST', '/api/public/bookings', { name: 'Other', phone: phone(), service_ids: [1], staff_id: 1, date, time, whatsapp_opt_in: true });
  assert.equal(again.status, 409);
  const after = (await call('GET', `/api/public/slots?date=${date}&services=1&staff=1`)).data.slots.map(s => s.time);
  assert.ok(!after.includes(time), 'booked time must disappear');
  const detail = (await call('GET', `/api/public/bookings/${b.data.cancel_token}`)).data;
  assert.equal(detail.services.length, 2);
  const cust = (await call('GET', `/api/customers?q=${p}`)).data[0];
  const msgs = (await call('GET', `/api/customers/${cust.id}`)).data.messages;
  assert.ok(msgs.some(m => m.template === 'booking_confirmed' && m.status === 'mocked'));
  const cancel = await call('POST', `/api/public/bookings/${b.data.cancel_token}/cancel`);
  assert.equal(cancel.status, 200);
  const freed = (await call('GET', `/api/public/slots?date=${date}&services=1&staff=1`)).data.slots.map(s => s.time);
  assert.ok(freed.includes(time), 'cancelled time must come back');
});

test('closed day has no slots', async () => {
  const special = (await call('GET', '/api/public/info')).data.special_days.find(d => d.closed);
  const r = (await call('GET', `/api/public/slots?date=${special.date}&services=1`)).data;
  assert.equal(r.slots.length, 0);
});

test('days marks closed special days as closed and other days open', async () => {
  const closed = new Set((await call('GET', '/api/public/info')).data.special_days.filter(d => d.closed).map(d => d.date));
  const days = (await call('GET', '/api/public/days')).data;
  assert.ok(days.some(d => closed.has(d.date)), 'seed should have a closed day inside the window');
  for (const d of days) assert.equal(d.open, !closed.has(d.date), d.date);
});

test('bill: stock drops, reminder at 25 days, discount flagged, edit logged, void restores stock', async () => {
  const c = (await call('POST', '/api/customers', { phone: phone(), name: 'Bill Tester' })).data;
  const prodBefore = (await call('GET', '/api/products')).data.find(p => p.id === 1).stock_qty;
  const bill = await call('POST', '/api/bills', {
    customer_id: c.id, payment_mode: 'upi', discount: 100,
    items: [{ kind: 'service', service_id: 1, staff_id: 1 }, { kind: 'product', product_id: 1, qty: 2 }],
  });
  assert.equal(bill.status, 200, JSON.stringify(bill.data));
  assert.equal(bill.data.subtotal, 300 + 900);
  assert.equal(bill.data.total, 1100);
  assert.ok(bill.data.flags.includes('discount'));
  assert.equal((await call('GET', '/api/products')).data.find(p => p.id === 1).stock_qty, prodBefore - 2);

  const detail = (await call('GET', `/api/customers/${c.id}`)).data;
  const due = detail.messages.find(m => m.template === 'service_due');
  assert.ok(due, 'service-due reminder scheduled');
  assert.equal(due.scheduled_for.slice(0, 10), istDate(25));
  assert.ok(detail.messages.some(m => m.template === 'bill' && m.status === 'mocked'));
  assert.ok(detail.messages.some(m => m.template === 'opt_in'));

  const edited = await call('PUT', `/api/bills/${bill.data.id}`, { items: [{ kind: 'service', service_id: 1, staff_id: 1, price: 250 }, { kind: 'product', product_id: 1, qty: 1 }], discount: 0 });
  assert.equal(edited.status, 200);
  assert.ok(edited.data.flags.includes('edited'));
  assert.equal((await call('GET', '/api/products')).data.find(p => p.id === 1).stock_qty, prodBefore - 1);

  const voided = await call('POST', `/api/bills/${bill.data.id}/void`, { reason: 'test' });
  assert.ok(voided.data.flags.includes('void'));
  assert.equal((await call('GET', '/api/products')).data.find(p => p.id === 1).stock_qty, prodBefore);
});

test('custom reminder interval re-plans the pending reminder', async () => {
  const c = (await call('POST', '/api/customers', { phone: phone(), name: 'Reminder Tester' })).data;
  await call('POST', '/api/bills', { customer_id: c.id, payment_mode: 'cash', items: [{ kind: 'service', service_id: 14 }] });
  const r = await call('PUT', `/api/customers/${c.id}/reminders/14`, { remind_after_days: 40, paused: false });
  assert.equal(r.data[0].days, 40);
  const msgs = (await call('GET', `/api/customers/${c.id}`)).data.messages.filter(m => m.template === 'service_due');
  assert.ok(msgs.some(m => m.status === 'scheduled' && m.scheduled_for.slice(0, 10) === istDate(40)));
  assert.ok(msgs.some(m => m.status === 'cancelled'));
});

test('bad phone number is refused', async () => {
  const r = await call('POST', '/api/customers', { phone: '12345', name: 'X' });
  assert.equal(r.status, 400);
});

test('counter routes need the counter key; the website does not', async () => {
  assert.equal((await call('GET', '/api/customers', undefined, {})).status, 401);
  assert.equal((await call('GET', '/api/customers', undefined, { 'X-Counter-Key': 'wrong' })).status, 401);
  assert.equal((await call('GET', '/api/public/services', undefined, {})).status, 200);
});

test('offline bill: replay runs once, keeps the time it was made, and adds the new customer by phone', async () => {
  const p = phone();
  const madeAt = `${istDate(-1)}T15:20`;
  const headers = { 'X-Counter-Key': KEY, 'X-Idempotency-Key': `test-${p}`, 'X-Queued-At': madeAt };
  const body = { customer: { name: 'Offline Walk-in', phone: p }, payment_mode: 'cash', items: [{ kind: 'service', service_id: 1, staff_id: 1 }] };
  const first = await call('POST', '/api/bills', body, headers);
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal(first.data.created_at, madeAt);
  assert.equal(first.data.customer, 'Offline Walk-in');
  const again = await call('POST', '/api/bills', body, headers);
  assert.equal(again.data.id, first.data.id, 'replay returns the first bill');
  const bills = (await call('GET', `/api/customers/${first.data.customer_id}`)).data;
  assert.equal(bills.bills.length, 1);

  const second = await call('POST', '/api/bills', { ...body, customer: { name: 'Someone Else', phone: p } });
  assert.equal(second.data.customer_id, first.data.customer_id, 'same phone is the same customer');
  const future = await call('POST', '/api/bills', body, { 'X-Counter-Key': KEY, 'X-Queued-At': '2099-01-01T10:00' });
  assert.notEqual(future.data.created_at, '2099-01-01T10:00', 'a time in the future is ignored');
});

test('anxious biller: bad numbers are refused clearly, never saved as a free or broken bill', async () => {
  const c = (await call('POST', '/api/customers', { phone: phone(), name: 'Anxious Biller' })).data;
  const svc = { kind: 'service', service_id: 1, staff_id: 1 };
  const bill = (extra, items = [svc]) => call('POST', '/api/bills', { customer_id: c.id, payment_mode: 'cash', items, ...extra });
  const refused = async (label, r, status = 400) => { const x = await r; assert.equal(x.status, status, `${label}: ${JSON.stringify(x.data)}`); assert.ok(x.data.error, label); };
  await refused('qty abc', bill({}, [{ ...svc, qty: 'abc' }]));
  await refused('qty 0', bill({}, [{ ...svc, qty: 0 }]));
  await refused('qty -3', bill({}, [{ ...svc, qty: -3 }]));
  await refused('qty 1.5', bill({}, [{ ...svc, qty: 1.5 }]));
  await refused('cleared price box', bill({}, [{ ...svc, price: '' }]));
  await refused('unknown stylist', bill({}, [{ ...svc, staff_id: 999 }]));
  await refused('discount above the bill', bill({ discount: 500 }));
  await refused('negative discount', bill({ discount: -100 }));
  await refused('discount abc', bill({ discount: 'abc' }));
  const stock = (await call('GET', '/api/products')).data.find(p => p.id === 1).stock_qty;
  await refused('more than in stock', bill({}, [{ kind: 'product', product_id: 1, qty: stock + 1 }]));
  assert.equal((await call('GET', `/api/customers/${c.id}`)).data.bills.length, 0, 'nothing was saved');
  assert.equal((await bill({ discount: 300 })).data.total, 0, 'a discount equal to the bill is allowed');
});

test('anxious biller: three quick clicks on Save make one bill; a refused save can be fixed and resent', async () => {
  const c = (await call('POST', '/api/customers', { phone: phone(), name: 'Triple Clicker' })).data;
  const headers = { 'X-Counter-Key': KEY, 'X-Idempotency-Key': `click-${c.id}` };
  const body = { customer_id: c.id, payment_mode: 'upi', items: [{ kind: 'service', service_id: 1, staff_id: 1 }] };
  const bad = await call('POST', '/api/bills', { ...body, discount: 9999 }, headers);
  assert.equal(bad.status, 400);
  const clicks = await Promise.all([1, 2, 3].map(() => call('POST', '/api/bills', body, headers)));
  assert.ok(clicks.some(r => r.status === 200), JSON.stringify(clicks.map(r => r.status)));
  for (const r of clicks) assert.ok(r.status === 200 || (r.status === 409 && r.data.pending), JSON.stringify(r.data));
  assert.equal((await call('GET', `/api/customers/${c.id}`)).data.bills.length, 1);
});

test('anxious biller: a booking is billed once, and a billed booking cannot be cancelled', async () => {
  const c = (await call('POST', '/api/customers', { phone: phone(), name: 'Booking Biller' })).data;
  const date = await openDateFor(1);
  const time = (await call('GET', `/api/slots?date=${date}&services=1&staff=1`)).data.slots.at(-1).time;
  const appt = (await call('POST', '/api/appointments', { customer_id: c.id, service_ids: [1], staff_id: 1, date, time })).data;
  const body = { customer_id: c.id, appointment_id: appt.id, payment_mode: 'cash', items: [{ kind: 'service', service_id: 1, staff_id: 1 }] };
  const first = await call('POST', '/api/bills', body);
  assert.equal(first.status, 200);
  const second = await call('POST', '/api/bills', body);
  assert.equal(second.status, 409);
  assert.match(second.data.error, new RegExp(first.data.bill_no));
  assert.equal((await call('PUT', `/api/appointments/${appt.id}`, { status: 'cancelled' })).status, 409);
});

test('undo a cancelled booking: reminder comes back once, and not if the slot was taken meanwhile', async () => {
  const c = (await call('POST', '/api/customers', { phone: phone(), name: 'Undo Booker' })).data;
  const date = await openDateFor(1);
  const time = (await call('GET', `/api/slots?date=${date}&services=1&staff=1`)).data.slots.at(-2).time;
  const appt = (await call('POST', '/api/appointments', { customer_id: c.id, service_ids: [1], staff_id: 1, date, time })).data;
  await call('PUT', `/api/appointments/${appt.id}`, { status: 'cancelled' });
  assert.equal((await call('PUT', `/api/appointments/${appt.id}`, { status: 'booked' })).status, 200);
  assert.equal((await call('PUT', `/api/appointments/${appt.id}`, { status: 'booked' })).status, 200);
  const msgs = (await call('GET', `/api/customers/${c.id}`)).data.messages;
  assert.equal(msgs.filter(m => m.template === 'booking_confirmed').length, 1, 'confirmation not re-sent');
  assert.equal(msgs.filter(m => m.template === 'appointment_reminder' && m.status === 'scheduled').length, 1);

  await call('PUT', `/api/appointments/${appt.id}`, { status: 'cancelled' });
  const other = (await call('POST', '/api/customers', { phone: phone(), name: 'Slot Taker' })).data;
  assert.equal((await call('POST', '/api/appointments', { customer_id: other.id, service_ids: [1], staff_id: 1, date, time })).status, 200);
  assert.equal((await call('PUT', `/api/appointments/${appt.id}`, { status: 'booked' })).status, 409);
});

test('undo a removed closed day puts it back', async () => {
  const date = istDate(20);
  await call('POST', '/api/special-days', { date, closed: false, open: '11:00', close: '15:00', note: 'Half day' });
  await call('DELETE', `/api/special-days/${date}`);
  await call('POST', '/api/special-days', { date, closed: false, open: '11:00', close: '15:00', note: 'Half day' });
  const day = (await call('GET', '/api/special-days')).data.find(d => d.date === date);
  assert.deepEqual([day.closed, day.open, day.close, day.note], [0, '11:00', '15:00', 'Half day']);
  await call('DELETE', `/api/special-days/${date}`);
});

test('next session: on the WhatsApp bill without the address, one reminder that day, and it can be moved', async () => {
  const c = (await call('POST', '/api/customers', { phone: phone(), name: 'Next Session', whatsapp_opt_in: true })).data;
  const next = istDate(20);
  const items = [{ kind: 'service', service_id: 1, staff_id: 1 }, { kind: 'service', service_id: 3, staff_id: 1 }];
  const bill = (await call('POST', '/api/bills', { customer_id: c.id, payment_mode: 'cash', items, next_visit: next })).data;
  assert.equal(bill.next_visit, next);
  assert.match(bill.message.body, /Next session: \w{3}, \d+ \w{3}/);
  const settings = (await call('GET', '/api/settings')).data;
  assert.ok(!bill.message.body.includes(settings.address), 'no shop address on the bill');

  const due = async () => (await call('GET', `/api/customers/${c.id}`)).data.messages.filter(m => m.template === 'service_due' && m.status === 'scheduled');
  let pending = await due();
  assert.equal(pending.length, 1, 'one reminder for the visit, not one per service');
  assert.ok(pending[0].scheduled_for.startsWith(next));

  const later = istDate(40);
  const moved = await call('PUT', `/api/bills/${bill.id}/next-visit`, { next_visit: later });
  assert.equal(moved.status, 200);
  pending = await due();
  assert.equal(pending.length, 1);
  assert.ok(pending[0].scheduled_for.startsWith(later));

  assert.equal((await call('PUT', `/api/bills/${bill.id}/next-visit`, { next_visit: istDate(0) })).status, 400, 'not on or before the bill day');
  assert.equal((await call('PUT', `/api/bills/${bill.id}/next-visit`, { next_visit: 'soon' })).status, 400);
  assert.equal((await call('PUT', `/api/bills/${bill.id}/next-visit`, { next_visit: null })).data.next_visit, null);
  assert.equal((await due()).length, 2, 'no date: each service reminds on its own interval again');
});

test('customer list can return everyone for instant search on the counter', async () => {
  for (let i = 0; i < 3; i++) await call('POST', '/api/customers', { phone: phone(), name: `Listed ${i}` });
  const some = (await call('GET', '/api/customers?q=')).data;
  const everyone = (await call('GET', '/api/customers?all=1')).data;
  assert.ok(some.length <= 50);
  assert.ok(everyone.length >= some.length);
  assert.equal(new Set(everyone.map(c => c.id)).size, everyone.length);
});

test('today and staff screens keep their shape after batching', async () => {
  const today = (await call('GET', '/api/today')).data;
  for (const k of ['date', 'appointments', 'sales', 'low_stock', 'staff', 'scheduled_messages']) assert.ok(k in today, k);
  for (const a of today.appointments) assert.ok(Array.isArray(a.services) && a.services.every(s => s.name && !('appointment_id' in s)));
  const staff = (await call('GET', '/api/staff')).data;
  assert.ok(staff.length && staff.every(s => Array.isArray(s.service_ids) && Array.isArray(s.hours) && Array.isArray(s.leaves)));
  assert.ok(staff[0].hours.every(h => 'weekday' in h && !('staff_id' in h)));
});

test('bills saved at the same moment get their own numbers, and the save is complete', async () => {
  const c = (await call('POST', '/api/customers', { phone: phone(), name: 'Busy Counter' })).data;
  const saves = await Promise.all([1, 2, 3, 4, 5].map(() => call('POST', '/api/bills', { customer_id: c.id, payment_mode: 'cash', items: [{ kind: 'service', service_id: 1, staff_id: 1 }, { kind: 'product', product_id: 1, qty: 1 }] })));
  assert.ok(saves.every(r => r.status === 200), JSON.stringify(saves.map(r => r.data.error)));
  assert.equal(new Set(saves.map(r => r.data.bill_no)).size, 5);
  for (const r of saves) {
    assert.equal(r.data.items.length, 2);
    assert.ok(r.data.message?.body.includes(r.data.bill_no));
    assert.ok(r.data.message_id);
  }
});

test('day close splits the day by cash, UPI and card and lists bills worth a look', async () => {
  const c = (await call('POST', '/api/customers', { phone: phone(), name: 'Day Closer' })).data;
  const before = (await call('GET', '/api/day-close')).data;
  const svc = [{ kind: 'service', service_id: 1, staff_id: 1 }];
  await call('POST', '/api/bills', { customer_id: c.id, payment_mode: 'cash', items: svc });
  await call('POST', '/api/bills', { customer_id: c.id, payment_mode: 'upi', items: svc, discount: 50 });
  const voided = (await call('POST', '/api/bills', { customer_id: c.id, payment_mode: 'card', items: svc })).data;
  await call('POST', `/api/bills/${voided.id}/void`, { reason: 'test' });
  const after = (await call('GET', '/api/day-close')).data;
  assert.equal(after.modes.cash.total - before.modes.cash.total, 300);
  assert.equal(after.modes.upi.total - before.modes.upi.total, 250);
  assert.equal(after.modes.card.total - before.modes.card.total, 0);
  assert.equal(after.voids.bills - before.voids.bills, 1);
  assert.equal(after.discounts.total - before.discounts.total, 50);
  assert.ok(after.marked.some(b => b.id === voided.id && b.flags.includes('void')));
  assert.equal((await call('GET', '/api/day-close?date=nope')).status, 400);
});

test('birthday wishes go once a year to customers who agreed to WhatsApp', async () => {
  const md = istDate(0).slice(5);
  const yes = (await call('POST', '/api/customers', { phone: phone(), name: 'Birthday Person', birthday: `1990-${md}`, whatsapp_opt_in: true })).data;
  const no = (await call('POST', '/api/customers', { phone: phone(), name: 'Quiet Person', birthday: `1991-${md}`, whatsapp_opt_in: false })).data;
  const wishes = async id => (await call('GET', `/api/customers/${id}`)).data.messages.filter(m => m.template === 'birthday');
  await fetch(`${BASE}/__scheduled`);
  await fetch(`${BASE}/__scheduled`);
  const sent = await wishes(yes.id);
  assert.equal(sent.length, 1);
  assert.match(sent[0].body, /^Happy birthday, Birthday!/);
  assert.equal((await wishes(no.id)).length, 0);
});

test('merging a duplicate customer moves their bills and reminder settings, then removes the duplicate', async () => {
  const keep = (await call('POST', '/api/customers', { phone: phone(), name: 'Meena', notes: 'Likes short hair' })).data;
  const dup = (await call('POST', '/api/customers', { phone: phone(), name: 'Meena K', birthday: '1995-05-05', notes: 'Allergic to henna' })).data;
  const svc = [{ kind: 'service', service_id: 1, staff_id: 1 }];
  await call('POST', '/api/bills', { customer_id: keep.id, payment_mode: 'cash', items: svc });
  await call('POST', '/api/bills', { customer_id: dup.id, payment_mode: 'cash', items: svc });
  await call('PUT', `/api/customers/${dup.id}/reminders/1`, { remind_after_days: 40, paused: false });

  assert.equal((await call('POST', `/api/customers/${keep.id}/merge`, { from_id: keep.id })).status, 400);
  const merged = await call('POST', `/api/customers/${keep.id}/merge`, { from_id: dup.id });
  assert.equal(merged.status, 200);
  assert.equal(merged.data.phone, keep.phone);
  assert.equal(merged.data.birthday, '1995-05-05', 'blank filled from the duplicate');
  assert.equal(merged.data.notes, 'Likes short hair\nAllergic to henna');
  const detail = (await call('GET', `/api/customers/${keep.id}`)).data;
  assert.equal(detail.bills.length, 2);
  assert.equal(detail.reminders.find(r => r.service_id === 1).custom_days, 40);
  assert.equal((await call('GET', `/api/customers/${dup.id}`)).status, 404);
});

test('backup lists the tables and hands them over a page at a time', async () => {
  const { tables } = (await call('GET', '/api/backup')).data;
  assert.ok(tables.includes('bills') && tables.includes('customers') && !tables.includes('idempotency'));
  const page = (await call('GET', '/api/backup/services?after=0&limit=10')).data;
  assert.equal(page.length, 10);
  const next = (await call('GET', `/api/backup/services?after=${page.at(-1)._rowid}&limit=10`)).data;
  assert.ok(next[0]._rowid > page.at(-1)._rowid);
  assert.equal((await call('GET', '/api/backup/sqlite_master')).status, 404);
  assert.equal((await call('GET', '/api/backup/idempotency')).status, 404);
  assert.equal((await call('GET', '/api/backup', undefined, {})).status, 401);
});

// ---------- The public booking form cannot be abused ----------
// Each test books from its own made-up address, so the per-address limit in one does not touch another.
const ip = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join('.')}`;
const freeTimes = async (n, skip = 0) => {
  const out = [];
  for (const d of (await call('GET', '/api/public/days')).data.filter(x => x.open && x.date > istDate(0)).slice(skip)) {
    const { slots } = (await call('GET', `/api/public/slots?date=${d.date}&services=1`)).data;
    out.push(...slots.filter((_, i) => i % 3 === 0).map(s => ({ date: d.date, time: s.time })));
    if (out.length >= n) return out.slice(0, n);
  }
  throw new Error('not enough free times');
};
const book = (body, address) => call('POST', '/api/public/bookings', { name: 'Web Visitor', service_ids: [1], staff_id: 'any', ...body }, { 'CF-Connecting-IP': address });

test('booking with a known number does not reveal the name saved for it', async () => {
  const p = phone();
  await call('POST', '/api/customers', { phone: p, name: 'Priya Private' });
  const [slot] = await freeTimes(1, 3);
  const b = await book({ ...slot, phone: p }, ip());
  assert.equal(b.status, 200, JSON.stringify(b.data));
  const seen = (await call('GET', `/api/public/bookings/${b.data.cancel_token}`, null, {})).data;
  assert.ok(seen.stylist, 'the booking itself still shows');
  assert.ok(!JSON.stringify([b.data, seen]).includes('Priya'), JSON.stringify(seen));
});

test('booking on the website does not turn WhatsApp on for a customer who said no', async () => {
  const p = phone();
  const c = (await call('POST', '/api/customers', { phone: p, name: 'No Messages', whatsapp_opt_in: false })).data;
  const [slot] = await freeTimes(1, 3);
  assert.equal((await book({ ...slot, phone: p, whatsapp_opt_in: true }, ip())).status, 200);
  assert.equal((await call('GET', `/api/customers/${c.id}`)).data.customer.whatsapp_opt_in, 0);
});

test('a new customer who agrees on the website still gets WhatsApp', async () => {
  const p = phone();
  const [slot] = await freeTimes(1, 3);
  assert.equal((await book({ ...slot, phone: p, whatsapp_opt_in: true }, ip())).status, 200);
  assert.equal((await call('GET', `/api/customers?q=${p}`)).data[0].whatsapp_opt_in, 1);
});

test('one number can hold three upcoming website bookings, even when sent all at once', async () => {
  const p = phone();
  const times = await freeTimes(6, 5);
  const made = await Promise.all(times.map(t => book({ ...t, phone: p }, ip())));
  assert.equal(made.filter(m => m.status === 200).length, 3, JSON.stringify(made.map(m => m.status)));
  assert.ok(made.filter(m => m.status !== 200).every(m => m.status === 409 && /call/i.test(m.data.error)));
  await call('POST', `/api/public/bookings/${made.find(m => m.status === 200).data.cancel_token}/cancel`, null, {});
  const [again] = await freeTimes(1, 8);
  assert.equal((await book({ ...again, phone: p }, ip())).status, 200, 'cancelling one frees a place');
});

test('many bookings a minute from one address are turned away', async () => {
  const address = ip();
  const tries = [];
  for (let i = 0; i < 12; i++) tries.push((await book({ phone: phone(), date: '2020-01-01', time: '10:00' }, address)).status);
  assert.ok(tries.includes(429), JSON.stringify(tries));
  assert.notEqual(tries[0], 429);
});

test('a book-again link does not reveal the saved name, and counts towards the three bookings', async () => {
  const p = phone();
  await call('POST', '/api/customers', { phone: p, name: 'Priya Private' });
  const times = await freeTimes(5, 10);
  const first = await book({ ...times[0], phone: p }, ip());
  const link = `/api/public/again/${first.data.cancel_token}`;
  const seen = (await call('GET', link, null, {})).data;
  assert.equal(seen.services.length, 1);
  assert.ok(!JSON.stringify(seen).includes('Priya'), JSON.stringify(seen));
  const more = [];
  for (const t of times.slice(1)) more.push((await call('POST', link, { ...t, staff_id: 'any' }, { 'CF-Connecting-IP': ip() })).status);
  assert.deepEqual(more, [200, 200, 409, 409]);
});

test('many tries a minute on a book-again link are turned away', async () => {
  const address = ip();
  const tries = [];
  for (let i = 0; i < 12; i++) tries.push((await call('POST', '/api/public/again/none', {}, { 'CF-Connecting-IP': address })).status);
  assert.ok(tries.includes(429), JSON.stringify(tries));
});
