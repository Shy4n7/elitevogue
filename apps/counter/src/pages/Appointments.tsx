import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, isQueued, customerRef, time12, todayIst, addDays, niceDate, type Customer, type Service, type Staff } from '../api';
import { CustomerPicker, ErrorText, Page, toast, useLoad, useSubmitOnce } from '../ui';

export function Appointments() {
  const [params, setParams] = useSearchParams();
  const [date, setDate] = useState(params.get('date') ?? todayIst());
  const creating = params.get('new') === '1';
  const { data, error, reload } = useLoad<any[]>(`/appointments?date=${date}`);
  const staff = (useLoad<Staff[]>('/staff').data ?? []).filter(s => s.active);
  const navigate = useNavigate();

  async function setStatus(id: number, status: string) {
    try {
      await api(`/appointments/${id}`, { method: 'PUT', body: { status } });
    } catch (e) {
      return toast((e as Error).message);
    }
    const undo = async () => {
      await api(`/appointments/${id}`, { method: 'PUT', body: { status: 'booked' } });
      toast('Booking is back on.');
      reload();
    };
    toast(status === 'cancelled' ? 'Booking cancelled. Its reminder will not go out.' : `Marked ${status}.`, status === 'done' ? undefined : { undo });
    reload();
  }

  return (
    <Page title="Appointments" actions={<button className="btn btn-primary" onClick={() => setParams({ new: '1' })}>New booking</button>}>
      {creating && <NewBooking defaultDate={date} onDone={d => { setParams({}); setDate(d); reload(); }} onCancel={() => setParams({})} />}
      <div className="filters">
        <button className="btn btn-small" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">Previous</button>
        <input type="date" value={date} onChange={e => setDate(e.target.value)} />
        <button className="btn btn-small" onClick={() => setDate(addDays(date, 1))} aria-label="Next day">Next</button>
        <strong>{niceDate(date)}</strong>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="columns">
        {staff.map(s => {
          const list = (data ?? []).filter(a => a.staff_id === s.id);
          return (
            <section key={s.id} className="column card">
              <h2 style={{ borderBottomColor: s.color }}>{s.name}</h2>
              {list.length === 0 && <p className="muted small">Free all day</p>}
              {list.map(a => (
                <div key={a.id} className={`slot status-${a.status}`}>
                  <strong>{time12(a.start_at.slice(11, 16))} to {time12(a.end_at.slice(11, 16))}</strong>
                  <div>{a.customer}</div>
                  <div className="muted small">{a.services.map((x: any) => x.name).join(', ')}</div>
                  <div className="muted small">{a.channel === 'website' ? 'Booked online' : 'Booked at counter'}{a.status !== 'booked' ? `, ${a.status}` : ''}</div>
                  {a.status === 'booked' && (
                    <div className="row">
                      <button className="btn btn-small btn-primary" onClick={() => navigate(`/bill/new?appointment=${a.id}`)}>Make bill</button>
                      <button className="btn btn-small btn-quiet" onClick={() => setStatus(a.id, 'no-show')}>No-show</button>
                      <button className="btn btn-small btn-quiet" onClick={() => setStatus(a.id, 'cancelled')}>Cancel</button>
                    </div>
                  )}
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </Page>
  );
}

function NewBooking({ defaultDate, onDone, onCancel }: { defaultDate: string; onDone: (date: string) => void; onCancel: () => void }) {
  const services = useLoad<Service[]>('/services').data ?? [];
  const staff = (useLoad<Staff[]>('/staff').data ?? []).filter(s => s.active);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [q, setQ] = useState('');
  const [staffId, setStaffId] = useState<string>('any');
  const [date, setDate] = useState(defaultDate);
  const [slots, setSlots] = useState<{ time: string }[] | null>(null);
  const [closed, setClosed] = useState('');
  const [time, setTime] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setTime('');
    if (!picked.length) return setSlots(null);
    api<any>(`/slots?date=${date}&services=${picked.join(',')}&staff=${staffId}`)
      .then(r => { setSlots(r.slots); setClosed(r.closed ?? ''); })
      .catch(e => setError(e.message));
  }, [date, staffId, picked.join(',')]);

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? services.filter(s => s.active && s.name.toLowerCase().includes(t) && !picked.includes(s.id)).slice(0, 8) : [];
  }, [q, services, picked]);

  const submit = useSubmitOnce();
  async function save() {
    setError('');
    if (!customer) return setError('Pick the customer.');
    if (!time) return setError('Pick a time.');
    try {
      const r = await submit(once => api('/appointments', { method: 'POST', body: { ...customerRef(customer), service_ids: picked, staff_id: staffId, date, time }, offlineLabel: `Booking for ${customer.name}, ${niceDate(date)} ${time12(time)}`, once }));
      if (r === undefined) return;
      toast(isQueued(r) ? 'No internet. The booking is saved on this PC and is made when the internet is back.' : 'Booked. Confirmation sent on WhatsApp.');
      onDone(date);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="card new-booking">
      <h2>New booking</h2>
      <div className="form-cols">
        <div>
          <h3>Customer</h3>
          <CustomerPicker value={customer} onChange={setCustomer} />
          <h3>Services</h3>
          <ul className="chips">
            {picked.map(id => {
              const s = services.find(x => x.id === id);
              const removeService = () => {
                const at = picked.indexOf(id);
                setPicked(p => p.filter(x => x !== id));
                toast(`Removed ${s?.name}.`, { undo: () => setPicked(p => (p.includes(id) ? p : [...p.slice(0, at), id, ...p.slice(at)])) });
              };
              return <li key={id}>{s?.name}<button className="link" onClick={removeService} aria-label={`Remove ${s?.name}`}>Remove</button></li>;
            })}
          </ul>
          <input className="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search and add a service" />
          {matches.length > 0 && <ul className="results">{matches.map(s => <li key={s.id}><button onClick={() => { setPicked(p => [...p, s.id]); setQ(''); }}>{s.name}<span className="muted">{s.category}</span></button></li>)}</ul>}
        </div>
        <div>
          <h3>When</h3>
          <div className="row">
            <label className="inline">Stylist
              <select value={staffId} onChange={e => setStaffId(e.target.value)}>
                <option value="any">Any stylist</option>
                {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="inline">Date<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
          </div>
          {!picked.length && <p className="muted">Add a service to see free times.</p>}
          {closed && <p className="banner">{closed}</p>}
          {slots && !closed && (
            <div className="time-grid">
              {slots.length === 0 && <p className="muted">No free time on this day.</p>}
              {slots.map(s => <button key={s.time} className={time === s.time ? 'on' : ''} onClick={() => setTime(s.time)}>{time12(s.time)}</button>)}
            </div>
          )}
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="row"><button className="btn btn-primary" onClick={save}>Book{time ? ` ${time12(time)}` : ''}</button><button className="btn btn-quiet" onClick={onCancel}>Close</button></div>
    </section>
  );
}
