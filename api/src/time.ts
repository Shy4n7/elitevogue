// The salon runs on India time. Times are kept as local strings 'YYYY-MM-DDTHH:MM'
// so the database never has to think about time zones.

const IST_OFFSET_MIN = 330;
const pad = (n: number) => String(n).padStart(2, '0');

export function nowIst(): string {
  return toLocal(new Date(Date.now() + IST_OFFSET_MIN * 60000));
}

export function todayIst(): string {
  return nowIst().slice(0, 10);
}

function toLocal(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

// Parse a local string as if it were UTC, so arithmetic stays in one frame.
function parse(local: string): Date {
  const [date, time = '00:00'] = local.split('T');
  return new Date(`${date}T${time}:00Z`);
}

export function addMinutes(local: string, minutes: number): string {
  return toLocal(new Date(parse(local).getTime() + minutes * 60000));
}

export function addDays(date: string, days: number): string {
  return toLocal(new Date(parse(date).getTime() + days * 86400000)).slice(0, 10);
}

export function minutesBetween(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 60000);
}

export function weekday(date: string): number {
  return parse(date).getUTCDay();
}

export function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function fromMin(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

export function isDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function isTime(s: unknown): s is string {
  return typeof s === 'string' && /^\d{2}:\d{2}$/.test(s);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// '2026-12-21T10:30' -> '21 Dec, 10:30 AM'
export function pretty(local: string): string {
  const d = parse(local);
  const h = d.getUTCHours();
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const date = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return local.includes('T') ? `${date}, ${h12}:${pad(d.getUTCMinutes())} ${ampm}` : date;
}
