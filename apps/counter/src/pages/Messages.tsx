import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, niceDateTime } from '../api';
import { ErrorText, Flag, Page, toast, useLoad } from '../ui';

const LABELS: Record<string, string> = {
  bill: 'Bill', booking_confirmed: 'Booking confirmed', appointment_reminder: 'Appointment reminder', service_due: 'Service due', opt_in: 'Welcome',
};

// Every WhatsApp message. In demo mode they are kept here instead of being sent.
export function Messages() {
  const [status, setStatus] = useState('');
  const { data, error, reload } = useLoad<any[]>(`/messages${status ? `?status=${status}` : ''}`);

  async function runDue() {
    const r = await api<{ due: number; sent: number }>('/messages/run-due', { method: 'POST' });
    toast(r.due ? `${r.sent} due messages processed.` : 'Nothing is due right now. Reminders go out on their date.');
    reload();
  }

  return (
    <Page title="WhatsApp messages" actions={<button className="btn" onClick={runDue}>Send due messages now</button>}>
      <p className="banner">Demo mode: messages are shown here, not sent. After Meta approves the templates, the same messages go to customers' WhatsApp.</p>
      <div className="filters">
        {[['', 'All'], ['scheduled', 'Waiting'], ['mocked', 'Shown in demo'], ['sent', 'Sent'], ['skipped', 'No consent'], ['cancelled', 'Cancelled']].map(([v, l]) => (
          <button key={v} className={`btn btn-small${status === v ? ' btn-primary' : ''}`} onClick={() => setStatus(v)}>{l}</button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
      <ul className="msg-list">
        {(data ?? []).map(m => (
          <li key={m.id} className="card">
            <div className="row spread">
              <span><strong>{LABELS[m.template] ?? m.template}</strong> to {m.customer_id ? <Link to={`/customers/${m.customer_id}`}>{m.customer}</Link> : m.phone}</span>
              <span className="row"><span className="muted small">{m.status === 'scheduled' ? 'Goes out' : 'Time'} {niceDateTime(m.scheduled_for)}</span><Flag kind={m.status} /></span>
            </div>
            <div className="wa-bubble">{m.body}</div>
          </li>
        ))}
        {data && !data.length && <li className="muted">No messages here.</li>}
      </ul>
    </Page>
  );
}
