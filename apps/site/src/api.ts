const BASE = import.meta.env.VITE_API_BASE ?? '';
// VITE_DEMO=1 builds a self-contained preview that answers from sample data instead of the API.
export const DEMO = import.meta.env.VITE_DEMO === '1';

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  if (DEMO) return (await import('./demo')).demoApi(path, init) as Promise<T>;
  const res = await fetch(`${BASE}/api/public${path}`, {
    method: init?.method ?? 'GET',
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Please try again.');
  return data as T;
}

// Stylists without a real photo (none yet, or the seeded demo pictures) show their initials instead.
export const mediaUrl = (key?: string | null) => (key && !DEMO && !key.startsWith('demo/') ? `${BASE}/media/${key}` : '');
export const initials = (name: string) => name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
export const logoUrl = `${import.meta.env.BASE_URL}logo.webp`;

export type Service = { id: number; category: string; name: string; for_whom: 'Men' | 'Women' | 'All'; price: number; price_type: 'Fixed' | 'From'; duration_min: number };
export type Stylist = { id: number; name: string; role: string | null; photo_key: string | null };
export type Info = { shop_name: string; shop_short: string; address: string; phone: string; whatsapp: string; maps_url: string; open: string; close: string; booking_window_days: number; turnstile_site_key?: string | null; special_days: { date: string; closed: number; open: string | null; close: string | null; note: string | null }[] };

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
export const priceLabel = (s: Pick<Service, 'price' | 'price_type'>) => (s.price_type === 'From' ? `from ${rupees(s.price)}` : rupees(s.price));

export function time12(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

export function minutesLabel(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} hr` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dayParts(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  return { dow: DAYS[d.getUTCDay()], day: d.getUTCDate(), month: MONTHS[d.getUTCMonth()] };
}
export function longDate(local: string) {
  const { dow, day, month } = dayParts(local.slice(0, 10));
  return `${dow}, ${day} ${month}${local.length > 10 ? `, ${time12(local.slice(11, 16))}` : ''}`;
}
