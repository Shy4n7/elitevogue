// Sample answers for the self-contained preview build (VITE_DEMO=1). Nothing here reaches the real API.
import raw from '../../../api/scripts/services.json';
import type { Service, Stylist, Info } from './api';

const services: Service[] = (raw as [string, string, 'Men' | 'Women' | 'All', number, 'Fixed' | 'From'][]).map(
  ([category, name, for_whom, price, price_type], i) => ({ id: i + 1, category, name, for_whom, price, price_type, duration_min: 30 }),
);
const staff: Stylist[] = ['Stylist One', 'Stylist Two', 'Stylist Three', 'Stylist Four'].map((name, i) => ({
  id: i + 1, name, role: i < 2 ? 'Hair' : 'Skin and nails', photo_key: null,
}));
const info: Info = {
  shop_name: 'Elite Vogue Unisex Salon & Academy Lounge', shop_short: 'Elite Vogue',
  address: '1st floor, above Arasan Medical, Coimbatore - Nagapattinam Hwy, opp. Pollachi Fire Station, Pollachi, Tamil Nadu 642001',
  phone: '81242 77462', whatsapp: '80726 23080', maps_url: 'https://maps.app.goo.gl/u4j52Tnqx1LZhStJA',
  open: '09:00', close: '21:00', booking_window_days: 14, special_days: [],
};

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (date: string, n: number) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
const today = () => ymd(new Date());
const nowHm = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

type Appt = { token: string; customer: string; staffId: number; start: string; end: string; status: string; ids: number[] };
const appts = new Map<string, Appt>();
const lastVisit = addDays(today(), -26);
appts.set('demo-last-visit', { token: 'demo-last-visit', customer: 'Arun (sample)', staffId: 2, start: `${lastVisit}T11:00`, end: `${lastVisit}T12:00`, status: 'done', ids: [1, 3] });

// A stylist is busy at a time when this simple pattern says so, so the times look realistic.
const busy = (date: string, mins: number, id: number) => (Number(date.slice(8)) * 7 + mins / 30 + id * 3) % 4 === 0;

function slots(date: string, staffId?: number) {
  const out: { time: string; staff_ids: number[] }[] = [];
  const earliest = date === today() ? nowHm() + 30 : 0;
  for (let m = 9 * 60; m <= 20 * 60 + 30; m += 30) {
    if (m < earliest) continue;
    const free = staff.filter(s => (!staffId || s.id === staffId) && !busy(date, m, s.id)).map(s => s.id);
    if (free.length) out.push({ time: `${pad(Math.floor(m / 60))}:${pad(m % 60)}`, staff_ids: free });
  }
  return out;
}

const plus = (start: string, min: number) => { const [h, m] = start.slice(11).split(':').map(Number); const t = h * 60 + m + min; return `${start.slice(0, 11)}${pad(Math.floor(t / 60))}:${pad(t % 60)}`; };

function book(b: any, customer: string) {
  const ids: number[] = (b.service_ids ?? []).map(Number);
  const free = slots(b.date, b.staff_id && b.staff_id !== 'any' ? Number(b.staff_id) : undefined).find(s => s.time === b.time);
  if (!free) throw new Error('That time was just taken. Please pick another.');
  const token = `demo-${Math.random().toString(36).slice(2, 10)}`;
  const start = `${b.date}T${b.time}`;
  appts.set(token, { token, customer, staffId: free.staff_ids[0], start, end: plus(start, 30 * Math.max(1, ids.length)), status: 'booked', ids });
  return { id: appts.size, cancel_token: token, start_at: start, staff_id: free.staff_ids[0] };
}

function detail(a: Appt) {
  return {
    start_at: a.start, end_at: a.end, status: a.status, customer: a.customer,
    stylist: staff.find(s => s.id === a.staffId)!.name, stylist_id: a.staffId,
    services: a.ids.map(id => services.find(s => s.id === id)!).map(s => ({ id: s.id, name: s.name, price: s.price })),
    can_cancel: a.status === 'booked', cancel_before_min: 120,
  };
}

export async function demoApi(path: string, init?: { method?: string; body?: unknown }): Promise<unknown> {
  await new Promise(r => setTimeout(r, 120));
  const [route, query = ''] = path.split('?');
  const q = new URLSearchParams(query);
  const post = init?.method === 'POST';
  const body = (init?.body ?? {}) as any;
  if (route === '/info') return info;
  if (route === '/services') return services;
  if (route === '/staff') return staff;
  if (route === '/days') return Array.from({ length: 15 }, (_, i) => ({ date: addDays(today(), i), open: true }));
  if (route === '/slots') {
    const st = q.get('staff');
    return { slots: slots(q.get('date') ?? today(), st && st !== 'any' ? Number(st) : undefined), duration: 30 };
  }
  if (route === '/bookings' && post) {
    if (String(body.name ?? '').trim().length < 2) throw new Error('Enter your name');
    if (String(body.phone ?? '').replace(/\D/g, '').length < 10) throw new Error('Enter a 10 digit mobile number');
    return book(body, String(body.name));
  }
  const m = route.match(/^\/(bookings|again)\/([^/]+)(\/cancel)?$/);
  const a = m && appts.get(m[2]);
  if (!m || !a) throw new Error(m?.[1] === 'again' ? 'This link has expired. Please book from the price list.' : 'Booking not found');
  if (m[1] === 'bookings' && m[3] && post) { a.status = 'cancelled'; return { ok: true }; }
  if (m[1] === 'bookings') return detail(a);
  if (post) return book({ ...body, service_ids: a.ids }, a.customer);
  const days = Math.round((new Date(`${today()}T12:00:00`).getTime() - new Date(`${a.start.slice(0, 10)}T12:00:00`).getTime()) / 86400000);
  return { ...detail(a), days_ago: days };
}
