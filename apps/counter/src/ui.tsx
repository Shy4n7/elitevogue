import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type Customer } from './api';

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

// A toast that says what just happened.
let pushToast: (t: string) => void = () => {};
export function toast(t: string) { pushToast(t); }
export function Toaster() {
  const [msg, setMsg] = useState('');
  const timer = useRef<number>();
  pushToast = t => {
    setMsg(t);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(''), 3200);
  };
  return <div className={`toast${msg ? ' show' : ''}`} role="status" aria-live="polite">{msg}</div>;
}

// Find a customer by the last digits of their phone or by name, or add a new one.
export function CustomerPicker({ value, onChange }: { value: Customer | null; onChange: (c: Customer | null) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', gender: '', whatsapp_opt_in: true });
  const [error, setError] = useState('');

  useEffect(() => {
    if (q.trim().length < 2) return setResults([]);
    const t = window.setTimeout(() => api<Customer[]>(`/customers?q=${encodeURIComponent(q.trim())}`).then(setResults).catch(() => setResults([])), 200);
    return () => window.clearTimeout(t);
  }, [q]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const c = await api<Customer>('/customers', { method: 'POST', body: { ...form, gender: form.gender || null } });
      onChange(c);
      setAdding(false);
      toast(form.whatsapp_opt_in ? `Added ${c.name}. Welcome message sent on WhatsApp.` : `Added ${c.name}.`);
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
