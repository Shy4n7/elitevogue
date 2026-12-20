const BASE = import.meta.env.VITE_API_BASE ?? '';

// Offline, the local counter keeps day-to-day changes and answers { queued: true }.
export type Queued = { queued: true };
export const isQueued = (r: unknown): r is Queued => !!r && (r as Queued).queued === true;

// A customer added offline has no id yet (negative here), so the API gets their name and phone.
export const customerRef = (c: Customer) =>
  c.id > 0 ? { customer_id: c.id } : { customer: { name: c.name, phone: c.phone, gender: c.gender, whatsapp_opt_in: !!c.whatsapp_opt_in } };

export async function api<T = any>(path: string, init?: { method?: string; body?: unknown; raw?: Blob; offlineLabel?: string; once?: string }): Promise<T> {
  const headers: Record<string, string> = init?.raw ? { 'Content-Type': init.raw.type } : init?.body ? { 'Content-Type': 'application/json' } : {};
  if (init?.offlineLabel) headers['X-Offline-Label'] = encodeURIComponent(init.offlineLabel);
  if (init?.once) headers['X-Idempotency-Key'] = init.once;
  const res = await fetch(`${BASE}/api${path}`, {
    method: init?.method ?? 'GET',
    headers,
    body: init?.raw ?? (init?.body ? JSON.stringify(init.body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Please try again.');
  return data as T;
}

// On the salon PC the local counter can answer at once from its saved copy; cached says it did.
export async function getFast<T>(path: string): Promise<{ data: T; cached: boolean }> {
  const res = await fetch(`${BASE}/api${path}`, { headers: { 'X-Cache-First': '1' } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Please try again.');
  return { data: data as T, cached: res.headers.has('X-Cached-At') };
}

export const mediaUrl = (key?: string | null) => (key ? `${BASE}/media/${key}` : '');
export const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const pad = (n: number) => String(n).padStart(2, '0');
export function todayIst() {
  const d = new Date(Date.now() + 330 * 60000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
export const niceDay = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function time12(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${h >= 12 ? 'PM' : 'AM'}`;
}
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function niceDate(date: string, withDay = true) {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  return `${withDay ? DAYS[d.getUTCDay()] + ', ' : ''}${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
export function niceDateTime(local: string) {
  return `${niceDate(local, false)}, ${time12(local.slice(11, 16))}`;
}
export const WEEKDAYS = DAYS;

export type Customer = { id: number; phone: string; name: string; gender: string | null; birthday: string | null; notes: string | null; whatsapp_opt_in: number; reminders_paused: number; last_visit?: string | null; visits?: number; source: string };
export type Service = { id: number; category: string; name: string; for_whom: string; price: number; price_type: 'Fixed' | 'From'; duration_min: number; remind_after_days: number; active: number };
export type Staff = { id: number; name: string; role: string | null; phone: string | null; photo_key: string | null; color: string; active: number; service_ids: number[]; hours: { weekday: number; start: string; end: string }[]; leaves: string[] };
export type Product = { id: number; name: string; brand: string | null; price: number; stock_qty: number; low_stock_at: number; active: number };
export type BillItem = { id?: number; kind: 'service' | 'product'; service_id?: number | null; product_id?: number | null; name: string; staff_id?: number | null; stylist?: string | null; qty: number; price: number };
export type Bill = { id: number; bill_no: string; customer_id: number; customer: string; phone: string; subtotal: number; discount: number; total: number; payment_mode: string; status: string; created_at: string; edited_at: string | null; next_visit?: string | null; flags: string[]; items?: BillItem[]; edit_log?: any[] };
