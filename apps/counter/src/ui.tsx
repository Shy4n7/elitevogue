import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, getFast, isQueued, type Customer, type Queued } from './api';

// Loads data and reloads on demand. Errors become a message, not a crash.
export function useLoad<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(() => {
    if (!path) return;
    setLoading(true);
    api<T>(path)
      .then(d => { setData(d); setError(''); })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [path]);
  // First open: show the saved copy straight away, then swap in live data. A reload after a save is always live.
  useEffect(() => {
    if (!path) return;
    let current = true;
    setLoading(true);
    getFast<T>(path)
      .then(r => {
        if (!current) return;
        setData(r.data);
        setError('');
        if (!r.cached) return setLoading(false);
        return api<T>(path).then(d => { if (current) setData(d); }).catch(() => {}).finally(() => current && setLoading(false));
      })
      .catch(e => { if (current) { setError(e.message); setLoading(false); } });
    return () => { current = false; };
  }, [path, ...deps]);
  return { data, error, loading, reload: load, setData };
}

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="page">
      <header className="page-head">
        <h1>{title}</h1>
        {actions && <div className="page-actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p className="error" role="alert">{children}</p> : null;
}

const FLAG_LABELS: Record<string, string> = { mocked: 'shown in demo', skipped: 'no consent', scheduled: 'waiting', merged: 'joined with another' };
export function Flag({ kind }: { kind: string }) {
  return <span className={`flag flag-${kind.replace(/\s/g, '-')}`}>{FLAG_LABELS[kind] ?? kind}</span>;
}

// One save at a time per form. Repeat clicks are ignored, and the request carries a key so the
// API applies it once even if it arrives twice. A new key is made after each finished save.
export function useSubmitOnce() {
  const busy = useRef(false);
  const key = useRef(crypto.randomUUID());
  return async function submit<T>(fn: (once: string) => Promise<T>): Promise<T | undefined> {
    if (busy.current) return undefined;
    busy.current = true;
    try {
      const r = await fn(key.current);
      key.current = crypto.randomUUID();
      return r;
    } finally {
      busy.current = false;
    }
  };
}

// A toast that says what just happened. After a remove it offers Undo for a few seconds.
type ToastMsg = { text: string; undo?: () => void | Promise<void> };
let pushToast: (t: ToastMsg) => void = () => {};
export function toast(text: string, opts?: { undo?: () => void | Promise<void> }) { pushToast({ text, undo: opts?.undo }); }
export function Toaster() {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const timer = useRef<number>();
  pushToast = t => {
    setMsg(t);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(null), t.undo ? 8000 : 3200);
  };
  async function undo() {
    const fn = msg?.undo;
    setMsg(null);
    if (!fn) return;
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message);
    }
  }
  return (
    <div className={`toast${msg ? ' show' : ''}`} role="status" aria-live="polite">
      {msg?.text}
      {msg?.undo && <button className="toast-undo" onClick={undo}>Undo</button>}
    </div>
  );
}

// Find a customer by the last digits of their phone or by name, or add a new one.
// Best match first: name starting with what was typed, then a word in the name, then anywhere, then phone digits.
// Ties keep the list's own order (most recent visit first).
export function matchCustomers(list: Customer[], q: string): Customer[] {
  const term = q.trim().toLowerCase();
  if (!term) return list;
  const digits = term.replace(/\D/g, '');
  const rank = (c: Customer) => {
    const name = c.name.toLowerCase();
    if (name.startsWith(term)) return 0;
    if (name.split(/\s+/).some(w => w.startsWith(term))) return 1;
    if (name.includes(term)) return 2;
    if (digits.length >= 2 && c.phone.endsWith(digits)) return 3;
    if (digits.length >= 2 && c.phone.includes(digits)) return 4;
    return -1;
  };
  return list.map(c => [rank(c), c] as const).filter(([r]) => r >= 0).sort((a, b) => a[0] - b[0]).map(([, c]) => c);
}

// Up and down arrows move through a list, Enter picks. The highlight goes back to the top when the list changes.
export function useListKeys<T>(items: T[], onPick: (item: T) => void) {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [items.length, items[0]]);
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(i + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && items[active]) { e.preventDefault(); onPick(items[active]); }
  }
  return { active, setActive, onKeyDown };
}

export function CustomerPicker({ value, onChange }: { value: Customer | null; onChange: (c: Customer | null) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const everyone = useLoad<Customer[]>('/customers?all=1').data ?? [];
  const results = matchCustomers(everyone, q).slice(0, 8);
  const keys = useListKeys(results, onChange);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', gender: '', whatsapp_opt_in: true });
  const [error, setError] = useState('');
  const submit = useSubmitOnce();

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const r = await submit(once => api<Customer | Queued>('/customers', { method: 'POST', body: { ...form, gender: form.gender || null }, offlineLabel: `New customer ${form.name}, ${form.phone}`, once }));
      if (!r) return;
      if (isQueued(r)) {
        onChange({ id: -Date.now(), phone: form.phone, name: form.name, gender: form.gender || null, birthday: null, notes: null, whatsapp_opt_in: form.whatsapp_opt_in ? 1 : 0, reminders_paused: 0, source: 'walk-in' });
        setAdding(false);
        return toast(`No internet. ${form.name} is saved on this PC and added when the internet is back.`);
      }
      onChange(r);
      setAdding(false);
      toast(form.whatsapp_opt_in ? `Added ${r.name}. Welcome message sent on WhatsApp.` : `Added ${r.name}.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (value) {
    return (
      <div className="picked-customer">
        <div>
          <strong>{value.name}</strong>
          <span>{value.phone}{value.whatsapp_opt_in ? '' : ', no WhatsApp consent'}</span>
        </div>
        <button className="btn btn-quiet" onClick={() => onChange(null)}>Change</button>
      </div>
    );
  }

  if (adding) {
    return (
      <form className="card form-grid" onSubmit={add}>
        <label>Mobile number<input autoFocus inputMode="numeric" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="10 digits" required /></label>
        <label>Name<input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required /></label>
        <label>Gender
          <select value={form.gender} onChange={e => setForm({ ...form, gender: e.target.value })}>
            <option value="">Not said</option><option value="M">Man</option><option value="F">Woman</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={form.whatsapp_opt_in} onChange={e => setForm({ ...form, whatsapp_opt_in: e.target.checked })} />Customer agrees to get bills and reminders on WhatsApp</label>
        <ErrorText>{error}</ErrorText>
        <div className="row"><button className="btn btn-primary">Add customer</button><button type="button" className="btn btn-quiet" onClick={() => setAdding(false)}>Cancel</button></div>
      </form>
    );
  }

  return (
    <div className="customer-search">
      <input
        className="search" autoFocus value={q} placeholder="Type the name or the last 4 digits of the phone" aria-label="Find customer"
        role="combobox" aria-expanded={open && results.length > 0} aria-controls="customer-results" aria-autocomplete="list"
        aria-activedescendant={open && results[keys.active] ? `customer-${results[keys.active].id}` : undefined}
        onChange={e => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={e => { if (e.key === 'Escape') return setOpen(false); setOpen(true); keys.onKeyDown(e); }}
      />
      {open && results.length > 0 && (
        <ul className="results" id="customer-results" role="listbox">
          {results.map((c, i) => (
            <li key={c.id} id={`customer-${c.id}`} role="option" aria-selected={i === keys.active}>
              <button tabIndex={-1} className={i === keys.active ? 'on' : ''} onMouseDown={e => e.preventDefault()} onMouseEnter={() => keys.setActive(i)} onClick={() => onChange(c)}>
                <strong>{c.name}</strong>
                <span>{c.phone}</span>
                <span className="muted">{c.visits ? `${c.visits} visit${c.visits === 1 ? '' : 's'}` : 'New'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button className="btn btn-quiet" onClick={() => { setAdding(true); setForm(f => ({ ...f, phone: /^\d{10}$/.test(q.trim()) ? q.trim() : f.phone })); }}>Add a new customer</button>
    </div>
  );
}

type LocalStatus = { online: boolean; last_online: string | null; waiting: { id: string; label: string; queued_at: string }[]; failed: { id: string; label: string; queued_at: string; error: string }[] };

// Shown when the internet is down or changes are waiting to be sent from this PC.
export function OfflineBar() {
  const [s, setS] = useState<LocalStatus | null>(null);
  const load = useCallback(() => fetch('/local/status').then(r => (r.ok ? r.json() : null)).then(setS).catch(() => setS(null)), []);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 5000);
    return () => window.clearInterval(t);
  }, [load]);
  if (!s || (s.online && !s.waiting.length && !s.failed.length)) return null;
  const dismiss = (id: string) => fetch(`/local/failed/${id}`, { method: 'DELETE' }).then(load);
  return (
    <div className={`offline-bar${s.online ? '' : ' down'}`} role="status">
      {!s.online && <strong>No internet. Screens show the last saved copy{s.last_online ? ` from ${new Date(s.last_online).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : ''}. Bills, customers and bookings are kept on this PC.</strong>}
      {s.waiting.length > 0 && (
        <details>
          <summary>{s.waiting.length} {s.waiting.length === 1 ? 'change' : 'changes'} waiting to be sent</summary>
          <ul>{s.waiting.map(w => <li key={w.id}>{w.label}</li>)}</ul>
        </details>
      )}
      {s.failed.map(f => (
        <p key={f.id} className="offline-failed">
          Could not send "{f.label}": {f.error} Please do it again.
          <button className="btn btn-quiet" onClick={() => dismiss(f.id)}>Done</button>
        </p>
      ))}
    </div>
  );
}
