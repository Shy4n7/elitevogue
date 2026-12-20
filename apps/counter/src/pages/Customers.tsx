import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, rupees, niceDate, niceDateTime, todayIst, type Customer } from '../api';
import { ErrorText, Flag, Page, matchCustomers, toast, useListKeys, useLoad } from '../ui';

export function Customers() {
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const { data, error } = useLoad<Customer[]>('/customers?all=1');
  const shown = matchCustomers(data ?? [], q);
  const keys = useListKeys(shown, c => navigate(`/customers/${c.id}`));

  return (
    <Page title="Customers">
      <input className="search" autoFocus value={q} onChange={e => setQ(e.target.value)} onKeyDown={keys.onKeyDown} placeholder="Type a name or phone digits. Up and down arrows move, Enter opens." aria-label="Search customers" />
      {data && <p className="muted small">{q.trim() ? `${shown.length} of ${data.length} customers` : `${data.length} customers, most recent visit first`}</p>}
      <ErrorText>{error}</ErrorText>
      <table className="table">
        <thead><tr><th>Name</th><th>Phone</th><th className="r">Visits</th><th>Last visit</th><th>WhatsApp</th></tr></thead>
        <tbody>
          {shown.map((c, i) => (
            <tr key={c.id} className={i === keys.active ? 'on' : ''} onMouseEnter={() => keys.setActive(i)} onClick={() => navigate(`/customers/${c.id}`)}>
              <td><Link to={`/customers/${c.id}`}>{c.name}</Link></td>
              <td>{c.phone}</td>
              <td className="r">{c.visits}</td>
              <td>{c.last_visit ? niceDate(c.last_visit) : <span className="muted">No bills yet</span>}</td>
              <td>{c.whatsapp_opt_in ? (c.reminders_paused ? 'Reminders paused' : 'Yes') : <span className="warn">No consent</span>}</td>
            </tr>
          ))}
          {data && !shown.length && <tr><td colSpan={5} className="muted">{q.trim() ? `No customer matches "${q.trim()}".` : 'No customers yet.'} New customers are added from New bill.</td></tr>}
        </tbody>
      </table>
    </Page>
  );
}

type Reminder = { service_id: number; name: string; last_at: string; default_days: number; custom_days: number | null; days: number; next_due: string; paused: number };

export function CustomerDetail() {
  const { id } = useParams();
  const { data, error, reload } = useLoad<any>(`/customers/${id}`);
  const [form, setForm] = useState<any>(null);
  const [touched, setTouched] = useState(false);
  useEffect(() => { setTouched(false); setForm(null); }, [id]);
  // Live data can arrive just after the saved copy; it must not wipe what is being typed.
  useEffect(() => { if (data && data.customer.id === Number(id) && !touched) setForm({ ...data.customer }); }, [data]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api(`/customers/${id}`, { method: 'PUT', body: form });
      toast('Customer saved.');
      reload();
    } catch (err) {
      toast((err as Error).message);
    }
  }

  async function saveReminder(r: Reminder, days: string, paused: boolean) {
    try {
      await api(`/customers/${id}/reminders/${r.service_id}`, { method: 'PUT', body: { remind_after_days: days === '' ? null : Number(days), paused } });
      toast(paused ? `Reminders for ${r.name} paused.` : `Next ${r.name} reminder re-planned.`);
      reload();
    } catch (err) {
      toast((err as Error).message);
    }
  }

  if (!data || !form) return <Page title="Customer"><ErrorText>{error}</ErrorText></Page>;
  const c = data.customer;
  return (
    <Page title={c.name} actions={<Link className="btn btn-primary" to="/bill/new">New bill</Link>}>
      <div className="bill-grid">
        <div className="stack">
          <section className="card">
            <h2>Reminders</h2>
            <p className="muted small">After each visit, a WhatsApp reminder goes out when the service is due again. Change the days for this customer only, or pause one service.</p>
            {data.reminders.length === 0 ? <p className="muted">Reminders start after the first bill.</p> : (
              <table className="table">
                <thead><tr><th>Service</th><th>Last done</th><th>Remind after</th><th>Next reminder</th><th>Pause</th></tr></thead>
                <tbody>
                  {data.reminders.map((r: Reminder) => <ReminderRow key={r.service_id} r={r} onSave={saveReminder} paused={!!c.reminders_paused} />)}
                </tbody>
              </table>
            )}
          </section>

          <section className="card">
            <h2>Visits</h2>
            {data.bills.length === 0 && <p className="muted">No bills yet.</p>}
            <ul className="visits">
              {data.bills.map((b: any) => (
                <li key={b.id}>
                  <Link to={`/bills/${b.id}`}>{niceDate(b.created_at)}</Link>
                  <span>{b.items.map((i: any) => i.name).join(', ')}</span>
                  <strong className={b.status === 'void' ? 'struck' : ''}>{rupees(b.total)}</strong>
                </li>
              ))}
            </ul>
          </section>

          <section className="card">
            <h2>WhatsApp messages</h2>
            <ul className="msgs">
              {data.messages.map((m: any) => (
                <li key={m.id}>
                  <div className="row spread"><span className="small muted">{niceDateTime(m.scheduled_for)}</span><Flag kind={m.status} /></div>
                  <div className="wa-bubble small">{m.body}</div>
                </li>
              ))}
              {!data.messages.length && <li className="muted">No messages yet.</li>}
            </ul>
          </section>

          <MergeCustomer keep={c} onDone={reload} />
        </div>

        <form className="card form-grid" onSubmit={saveProfile} onChange={() => setTouched(true)}>
          <h2>Details</h2>
          <label>Name<input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
          <label>Mobile number<input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} inputMode="numeric" /></label>
          <label>Gender
            <select value={form.gender ?? ''} onChange={e => setForm({ ...form, gender: e.target.value || null })}>
              <option value="">Not said</option><option value="M">Man</option><option value="F">Woman</option>
            </select>
          </label>
          <label>Birthday<input type="date" value={form.birthday ?? ''} onChange={e => setForm({ ...form, birthday: e.target.value || null })} /></label>
          <label>Notes<textarea rows={3} value={form.notes ?? ''} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Allergies, preferred style, anything to remember" /></label>
          <label className="check"><input type="checkbox" checked={!!form.whatsapp_opt_in} onChange={e => setForm({ ...form, whatsapp_opt_in: e.target.checked })} />Agrees to bills and reminders on WhatsApp</label>
          <label className="check"><input type="checkbox" checked={!!form.reminders_paused} onChange={e => setForm({ ...form, reminders_paused: e.target.checked })} />Pause all service reminders</label>
          <button className="btn btn-primary">Save details</button>
          <p className="muted small">Added {niceDate(c.created_at)}, from {c.source}.</p>
        </form>
      </div>
    </Page>
  );
}

function ReminderRow({ r, onSave, paused }: { r: Reminder; onSave: (r: Reminder, days: string, paused: boolean) => void; paused: boolean }) {
  const [days, setDays] = useState(r.custom_days === null ? '' : String(r.custom_days));
  const dirty = days !== (r.custom_days === null ? '' : String(r.custom_days));
  return (
    <tr>
      <td>{r.name}</td>
      <td>{niceDate(r.last_at)}</td>
      <td>
        <input className="num" type="number" min={1} max={365} value={days} placeholder={String(r.default_days)} onChange={e => setDays(e.target.value)} aria-label={`Days for ${r.name}`} /> days
        {dirty && <button className="btn btn-small" onClick={() => onSave(r, days, !!r.paused)}>Save</button>}
      </td>
      <td>{paused || r.paused ? <span className="muted">Paused</span> : r.next_due < todayIst() ? <span className="muted">Was due {niceDate(r.next_due)}</span> : niceDate(r.next_due)}</td>
      <td><input type="checkbox" checked={!!r.paused} onChange={e => onSave(r, days, e.target.checked)} aria-label={`Pause ${r.name} reminders`} /></td>
    </tr>
  );
}

// The same person added twice (a typo, a second number). Their bills and bookings move here and the other record goes.
function MergeCustomer({ keep, onDone }: { keep: Customer; onDone: () => void }) {
  const [q, setQ] = useState('');
  const [other, setOther] = useState<Customer | null>(null);
  const [error, setError] = useState('');
  const everyone = useLoad<Customer[]>(q.trim() ? '/customers?all=1' : null).data ?? [];
  const matches = matchCustomers(everyone.filter(x => x.id !== keep.id), q).slice(0, 6);
  const keys = useListKeys(matches, setOther);

  async function merge() {
    if (!other) return;
    setError('');
    try {
      await api(`/customers/${keep.id}/merge`, { method: 'POST', body: { from_id: other.id } });
      toast(`${other.name} (${other.phone}) is now part of ${keep.name}.`);
      setOther(null);
      setQ('');
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section className="card">
      <h2>Same person added twice?</h2>
      {other ? (
        <div className="confirm">
          <p>
            Move every bill, booking and message of <strong>{other.name}</strong> ({other.phone}{other.visits ? `, ${other.visits} bills` : ''}) into <strong>{keep.name}</strong> ({keep.phone}), then remove {other.name}?
            {' '}{keep.name} keeps the number {keep.phone}. This cannot be undone from the counter.
          </p>
          <ErrorText>{error}</ErrorText>
          <div className="row"><button className="btn btn-danger" onClick={merge}>Merge into {keep.name}</button><button className="btn btn-quiet" onClick={() => setOther(null)}>Cancel</button></div>
        </div>
      ) : (
        <>
          <input className="search" value={q} onChange={e => setQ(e.target.value)} onKeyDown={keys.onKeyDown} placeholder="Find the other record by name or phone" aria-label="Find the duplicate customer" />
          {q.trim() && (
            <ul className="results">
              {matches.map((x, i) => (
                <li key={x.id}>
                  <button className={i === keys.active ? 'on' : ''} onMouseEnter={() => keys.setActive(i)} onClick={() => setOther(x)}>
                    <strong>{x.name}</strong><span>{x.phone}</span><span className="muted">{x.visits ? `${x.visits} visit${x.visits === 1 ? '' : 's'}` : 'New'}</span>
                  </button>
                </li>
              ))}
              {!matches.length && <li className="muted small">No other customer matches.</li>}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
