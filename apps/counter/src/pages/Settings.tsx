import { useEffect, useState } from 'react';
import { api, niceDate, niceDateTime, time12 } from '../api';
import { ErrorText, Page, toast, useLoad } from '../ui';

const GROUPS: [string, [string, string, string?][]][] = [
  ['Shop', [['shop_name', 'Full name'], ['shop_short', 'Short name in messages'], ['address', 'Address'], ['phone', 'Phone'], ['whatsapp', 'WhatsApp number'], ['maps_url', 'Google Maps link'], ['site_url', 'Website address']]],
  ['Opening hours', [['open', 'Opens', 'time'], ['close', 'Closes', 'time']]],
  ['Online booking', [['slot_step_min', 'Time slots every (minutes)', 'number'], ['gap_min', 'Gap between bookings (minutes)', 'number'], ['min_notice_min', 'Earliest booking from now (minutes)', 'number'], ['booking_window_days', 'Days ahead customers can book', 'number'], ['cancel_before_min', 'Customers can cancel up to (minutes before)', 'number']]],
  ['Reminders', [['default_remind_days', 'Default reminder after (days)', 'number'], ['service_due_time', 'Service and birthday messages go at', 'time'], ['birthday_offer', 'Offer in the birthday message (leave empty for wishes only)'], ['appointment_reminder_time', 'Appointment reminder, evening before at', 'time'], ['quiet_start', 'No messages before', 'time'], ['quiet_end', 'No messages after', 'time']]],
  ['Bill', [['bill_prefix', 'Bill number prefix'], ['bill_thanks', 'Thank-you line on the WhatsApp bill']]],
];

export function Settings() {
  const { data, error, setData } = useLoad<Record<string, string>>('/settings');
  const [f, setF] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState(false);
  // Live data can arrive just after the saved copy; it must not wipe what is being typed.
  useEffect(() => { if (data && !touched) setF(data); }, [data]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      setData(await api('/settings', { method: 'PUT', body: f }));
      toast('Settings saved.');
    } catch (err) {
      toast((err as Error).message);
    }
  }

  return (
    <Page title="Settings">
      <ErrorText>{error}</ErrorText>
      <div className="bill-grid">
        <form className="stack" onSubmit={save} onChange={() => setTouched(true)}>
          {GROUPS.map(([title, fields]) => (
            <section key={title} className="card form-grid">
              <h2>{title}</h2>
              {fields.map(([k, label, type]) => (
                <label key={k}>{label}<input type={type ?? 'text'} value={f[k] ?? ''} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>
              ))}
            </section>
          ))}
          <section className="card form-grid">
            <h2>GST</h2>
            <p className="muted small">The salon is not GST registered yet. When it is, turn this on and enter the GSTIN; bills then show tax.</p>
            <label className="check"><input type="checkbox" checked={f.gst_enabled === '1'} onChange={e => setF({ ...f, gst_enabled: e.target.checked ? '1' : '0' })} />GST registered</label>
            <label>GSTIN<input value={f.gstin ?? ''} onChange={e => setF({ ...f, gstin: e.target.value })} disabled={f.gst_enabled !== '1'} /></label>
          </section>
          <button className="btn btn-primary">Save settings</button>
        </form>
        <div className="stack">
          <SpecialDays />
          <ChangeLog />
        </div>
      </div>
    </Page>
  );
}

// Closed days and holiday hours. Online booking follows these.
function SpecialDays() {
  const { data, reload } = useLoad<any[]>('/special-days');
  const [f, setF] = useState({ date: '', closed: true, open: '10:00', close: '18:00', note: '' });
  const [error, setError] = useState('');
  const [clash, setClash] = useState<any[]>([]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const r = await api<{ bookings_that_day: any[] }>('/special-days', { method: 'POST', body: f });
      setClash(r.bookings_that_day);
      toast(f.closed ? `Closed on ${niceDate(f.date)}. Online booking is off that day.` : `Hours for ${niceDate(f.date)} saved.`);
      reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  async function remove(d: { date: string; closed: number; open: string | null; close: string | null; note: string | null }) {
    try {
      await api(`/special-days/${d.date}`, { method: 'DELETE' });
    } catch (err) {
      return toast((err as Error).message);
    }
    const undo = async () => {
      await api('/special-days', { method: 'POST', body: { date: d.date, closed: !!d.closed, open: d.open, close: d.close, note: d.note } });
      toast(`${niceDate(d.date)} is back as it was.`);
      reload();
    };
    toast(`${niceDate(d.date)} is a normal day again.`, { undo });
    reload();
  }

  return (
    <section className="card">
      <h2>Closed days and holiday hours</h2>
      <form className="form-grid" onSubmit={add}>
        <label>Date<input type="date" required value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={f.closed} onChange={e => setF({ ...f, closed: e.target.checked })} />Closed all day</label>
        {!f.closed && (
          <div className="row">
            <label className="inline">Opens<input type="time" value={f.open} onChange={e => setF({ ...f, open: e.target.value })} /></label>
            <label className="inline">Closes<input type="time" value={f.close} onChange={e => setF({ ...f, close: e.target.value })} /></label>
          </div>
        )}
        <label>Note<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="For example: Pongal" /></label>
        <ErrorText>{error}</ErrorText>
        <button className="btn btn-primary">Save day</button>
      </form>
      {clash.length > 0 && <p className="banner">There are {clash.length} bookings on that day: {clash.map(c => `${c.customer} (${c.phone})`).join(', ')}. Call them to move their booking.</p>}
      <ul className="plain">
        {(data ?? []).map(d => (
          <li key={d.date} className="row spread">
            <span><strong>{niceDate(d.date)}</strong> {d.closed ? 'closed' : `${time12(d.open)} to ${time12(d.close)}`}{d.note ? `, ${d.note}` : ''}</span>
            <button className="link" onClick={() => remove(d)}>Remove</button>
          </li>
        ))}
        {data && !data.length && <li className="muted">No closed days coming up.</li>}
      </ul>
    </section>
  );
}

function ChangeLog() {
  const { data } = useLoad<any[]>('/audit');
  const label: Record<string, string> = { 'service.update': 'Service changed', 'service.create': 'Service added', 'service.bulk_update': 'Services updated', 'bill.edit': 'Bill edited', 'bill.void': 'Bill voided', 'product.price': 'Product price changed', 'settings.update': 'Settings changed' };
  return (
    <section className="card">
      <h2>Change log</h2>
      <p className="muted small">Price changes, bill edits and voids, newest first.</p>
      <ul className="log">
        {(data ?? []).slice(0, 30).map(a => (
          <li key={a.id}><strong>{niceDateTime(a.at)}</strong> {label[a.action] ?? a.action}{a.entity_id ? ` #${a.entity_id}` : ''}</li>
        ))}
        {data && !data.length && <li className="muted">No changes yet.</li>}
      </ul>
    </section>
  );
}
