import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, isQueued, type Customer, type Queued } from './api';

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
  useEffect(load, [load, ...deps]);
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
export function CustomerPicker({ value, onChange }: { value: Customer | null; onChange: (c: Customer | null) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', gender: '', whatsapp_opt_in: true });
  const [error, setError] = useState('');
  const submit = useSubmitOnce();

  useEffect(() => {
    if (q.trim().length < 2) return setResults([]);
    const t = window.setTimeout(() => api<Customer[]>(`/customers?q=${encodeURIComponent(q.trim())}`).then(setResults).catch(() => setResults([])), 200);
    return () => window.clearTimeout(t);
  }, [q]);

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
      <input className="search" autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Type the last 4 digits of the phone, or the name" aria-label="Find customer" />
      {results.length > 0 && (
        <ul className="results">
          {results.slice(0, 8).map(c => (
            <li key={c.id}>
              <button onClick={() => onChange(c)}>
                <strong>{c.name}</strong>
                <span>{c.phone}</span>
                <span className="muted">{c.visits ? `${c.visits} visits` : 'New'}</span>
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
