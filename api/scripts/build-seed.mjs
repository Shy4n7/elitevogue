// Builds seed.sql: settings, the 113 services from the menu, demo staff, demo products,
// demo customers and about a month of demo bills, all dated relative to "now" in India time.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const services = JSON.parse(readFileSync(join(here, 'services.json'), 'utf8'));

const q = v => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const pad = n => String(n).padStart(2, '0');
const istNow = () => new Date(Date.now() + 330 * 60000);
const fmt = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

// Small deterministic random so every reset gives the same demo data.
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = arr => arr[Math.floor(rand() * arr.length)];

const out = [];
const ins = (table, row) => out.push(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);

// Settings
const settings = {
  shop_name: 'Elite Vogue Unisex Salon & Academy Lounge',
  shop_short: 'Elite Vogue',
  address: '1st floor, above Arasan Medical, Coimbatore - Nagapattinam Hwy, opp. Pollachi Fire Station, Pollachi, Tamil Nadu 642001',
  phone: '81242 77462',
  whatsapp: '80726 23080',
  maps_url: 'https://maps.app.goo.gl/u4j52Tnqx1LZhStJA',
  open: '09:00',
  close: '21:00',
  slot_step_min: '15',
  gap_min: '10',
  min_notice_min: '60',
  booking_window_days: '30',
  cancel_before_min: '120',
  default_duration_min: '30',
  default_remind_days: '25',
  service_due_time: '11:00',
  appointment_reminder_time: '18:00',
  quiet_start: '09:00',
  quiet_end: '20:00',
  bill_prefix: 'EV',
  bill_seq: '0',
  bill_thanks: 'Thank you for visiting Elite Vogue. See you again soon!',
  gst_enabled: '0',
  gstin: '',
  site_url: 'https://elitevogue.in',
};

// Services
services.forEach(([category, name, forWhom, price, priceType], i) => {
  ins('services', { id: i + 1, category, name, for_whom: forWhom, price, price_type: priceType, duration_min: 30, remind_after_days: 25, active: 1, sort: i + 1 });
});

// Demo staff: the owner replaces names and photos in the Staff screen.
const staff = [
  { id: 1, name: 'Stylist One', role: 'Senior stylist', photo_key: 'demo/stylist-1.svg', color: '#c9a227', off: 2 },
  { id: 2, name: 'Stylist Two', role: 'Hair and colour', photo_key: 'demo/stylist-2.svg', color: '#8e6bbf', off: 3 },
  { id: 3, name: 'Stylist Three', role: 'Skin and nails', photo_key: 'demo/stylist-3.svg', color: '#3d8f7a', off: 4 },
  { id: 4, name: 'Stylist Four', role: 'Men\'s grooming', photo_key: 'demo/stylist-4.svg', color: '#c0573e', off: 1 },
];
staff.forEach((s, i) => {
  ins('staff', { id: s.id, name: s.name, role: s.role, photo_key: s.photo_key, color: s.color, active: 1, sort: i + 1 });
  for (let wd = 0; wd < 7; wd++) if (wd !== s.off) ins('staff_hours', { staff_id: s.id, weekday: wd, start: '09:00', end: '21:00' });
  services.forEach((_, j) => ins('staff_services', { staff_id: s.id, service_id: j + 1 }));
});

// Demo products
const products = [
  ['Anti-dandruff shampoo 200 ml', 'Demo brand', 450, 12, 3],
  ['Hair serum 100 ml', 'Demo brand', 650, 8, 3],
  ['Keratin conditioner 250 ml', 'Demo brand', 750, 2, 3],
  ['Beard oil 30 ml', 'Demo brand', 299, 15, 4],
  ['Face wash 100 ml', 'Demo brand', 349, 10, 3],
  ['Hair colour kit', 'Demo brand', 550, 6, 2],
];
products.forEach(([name, brand, price, stock, low], i) => ins('products', { id: i + 1, name, brand, price, stock_qty: stock, low_stock_at: low, active: 1 }));

// Demo customers (fake numbers in the 90000 00xxx range)
const names = [['Arun', 'M'], ['Divya', 'F'], ['Karthik', 'M'], ['Meena', 'F'], ['Praveen', 'M'], ['Sangeetha', 'F'], ['Vignesh', 'M'], ['Lakshmi', 'F'], ['Rahul', 'M'], ['Kavya', 'F'], ['Suresh', 'M'], ['Nithya', 'F']];
const now = istNow();
names.forEach(([name, g], i) => {
  ins('customers', { id: i + 1, phone: `90000000${pad(i + 1)}`, name: `${name} (demo)`, gender: g, whatsapp_opt_in: 1, opt_in_at: fmt(addDays(now, -40)), source: 'walk-in', created_at: fmt(addDays(now, -40)) });
});

// Demo bills over the last 30 days
const menServices = [1, 2, 3, 4, 7, 100];
const womenServices = [14, 15, 37, 54, 57, 76, 89, 31];
let billNo = 0;
const lastVisit = new Map();
let itemId = 0;
for (let d = 30; d >= 1; d--) {
  const perDay = 2 + Math.floor(rand() * 3);
  for (let k = 0; k < perDay; k++) {
    const cust = 1 + Math.floor(rand() * names.length);
    const isMan = names[cust - 1][1] === 'M';
    const pool = isMan ? menServices : womenServices;
    const lines = [pick(pool)];
    if (rand() < 0.4) lines.push(pick(pool));
    const staffId = isMan ? pick([1, 4]) : pick([1, 2, 3]);
    const at = addDays(now, -d);
    at.setUTCHours(10 + Math.floor(rand() * 10), pick([0, 15, 30, 45]), 0, 0);
    billNo += 1;
    let subtotal = 0;
    const items = [];
    for (const sid of [...new Set(lines)]) {
      const [, sname, , price] = services[sid - 1];
      subtotal += price;
      items.push({ kind: 'service', service_id: sid, name: sname, price, staff_id: staffId });
    }
    if (rand() < 0.15) {
      const pid = 1 + Math.floor(rand() * products.length);
      subtotal += products[pid - 1][2];
      items.push({ kind: 'product', product_id: pid, name: products[pid - 1][0], price: products[pid - 1][2] });
    }
    const discount = rand() < 0.12 ? 50 * (1 + Math.floor(rand() * 4)) : 0;
    ins('bills', {
      id: billNo, bill_no: `EV-${String(billNo).padStart(4, '0')}`, customer_id: cust, subtotal, discount, tax: 0,
      total: subtotal - discount, payment_mode: pick(['cash', 'upi', 'upi', 'card']), status: 'active', created_at: fmt(at),
    });
    for (const it of items) {
      if (it.kind === 'service') lastVisit.set(`${cust}:${it.service_id}`, { at, name: it.name, cust, sid: it.service_id });
      itemId += 1;
      ins('bill_items', { id: itemId, bill_id: billNo, kind: it.kind, service_id: it.service_id ?? null, product_id: it.product_id ?? null, name: it.name, staff_id: it.staff_id ?? null, qty: 1, price: it.price });
    }
  }
}
settings.bill_seq = String(billNo);

// Pending "time for your next visit" reminders, 25 days after each customer's last visit per service.
for (const v of lastVisit.values()) {
  const due = addDays(v.at, 25);
  if (due <= now) continue;
  const when = `${fmt(due).slice(0, 10)}T11:00`;
  const first = names[v.cust - 1][0];
  const body = `Hi ${first}, it has been 25 days since your ${v.name} at Elite Vogue. Book your next visit at https://elitevogue.in or call 81242 77462.`;
  ins('messages', { customer_id: v.cust, phone: `90000000${pad(v.cust)}`, template: 'service_due', body, params: JSON.stringify({ name: first, days: 25, service: v.name }), scheduled_for: when, status: 'scheduled', ref_type: 'service', ref_id: v.sid, created_at: fmt(v.at) });
}
for (const [key, value] of Object.entries(settings)) ins('settings', { key, value });

// One upcoming holiday as an example of special days
ins('special_days', { date: fmt(addDays(now, 12)).slice(0, 10), closed: 1, note: 'Demo holiday (example)' });

writeFileSync(join(here, '..', 'seed.sql'), out.join('\n') + '\n');
console.log(`seed.sql: ${services.length} services, ${staff.length} staff, ${products.length} products, ${names.length} customers, ${billNo} bills`);
