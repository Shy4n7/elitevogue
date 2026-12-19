import { Link, useNavigate } from 'react-router-dom';
import { api, rupees, time12, niceDate, mediaUrl } from '../api';
import { Page, useLoad, ErrorText, toast } from '../ui';

type TodayData = {
  date: string;
  appointments: any[];
  sales: { bills: number; total: number };
  low_stock: { id: number; name: string; stock_qty: number }[];
  staff: { id: number; name: string; color: string; photo_key: string | null }[];
  special_day: { closed: number; note: string | null } | null;
  scheduled_messages: number;
};

export function Today() {
  const { data, error, reload } = useLoad<TodayData>('/today');
  const navigate = useNavigate();

  async function setStatus(id: number, status: string, label: string) {
    try {
      await api(`/appointments/${id}`, { method: 'PUT', body: { status } });
      toast(label);
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  }

  if (!data) return <Page title="Today"><ErrorText>{error}</ErrorText></Page>;
  const booked = data.appointments.filter(a => a.status === 'booked');

  return (
    <Page
      title={`Today, ${niceDate(data.date)}`}
      actions={<><Link className="btn btn-primary" to="/bill/new">New bill</Link><Link className="btn" to="/appointments?new=1">New booking</Link></>}
    >
      {data.special_day?.closed ? <p className="banner">The salon is marked closed today{data.special_day.note ? `: ${data.special_day.note}` : ''}.</p> : null}
      <div className="stats">
        <div><span>Sales today</span><strong>{rupees(data.sales.total)}</strong></div>
        <div><span>Bills today</span><strong>{data.sales.bills}</strong></div>
        <div><span>Bookings left today</span><strong>{booked.length}</strong></div>
        <div><span>Messages waiting to go</span><strong>{data.scheduled_messages}</strong></div>
      </div>

      <div className="today-grid">
        <section className="card">
          <h2>Appointments</h2>
          {data.appointments.length === 0 && <p className="muted">No bookings today yet. Walk-ins go straight to New bill.</p>}
          <ul className="appt-list">
            {data.appointments.map(a => (
              <li key={a.id} className={`appt status-${a.status}`} style={{ borderLeftColor: a.color }}>
                <div className="appt-time">{time12(a.start_at.slice(11, 16))}</div>
                <div className="appt-body">
                  <strong>{a.customer}</strong> <span className="muted">{a.phone}</span>
                  <div>{a.services.map((s: any) => s.name).join(', ')}</div>
                  <div className="muted small">{a.stylist}, booked {a.channel === 'website' ? 'online' : 'at the counter'}{a.status !== 'booked' ? `, ${a.status}` : ''}</div>
                </div>
                {a.status === 'booked' && (
                  <div className="appt-actions">
                    <button className="btn btn-primary btn-small" onClick={() => navigate(`/bill/new?appointment=${a.id}`)}>Make bill</button>
                    <button className="btn btn-small btn-quiet" onClick={() => setStatus(a.id, 'no-show', 'Marked as no-show')}>No-show</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        <aside className="stack">
          <section className="card">
            <h2>Stylists</h2>
            <ul className="mini-staff">
              {data.staff.map(s => (
                <li key={s.id}><img src={mediaUrl(s.photo_key)} alt="" width={32} height={32} />{s.name}<span className="muted">{data.appointments.filter(a => a.staff_id === s.id && a.status === 'booked').length} booked</span></li>
              ))}
            </ul>
          </section>
          <section className="card">
            <h2>Low stock</h2>
            {data.low_stock.length === 0 ? <p className="muted">All products are above their low-stock level.</p> : (
              <ul className="plain">
                {data.low_stock.map(p => <li key={p.id}><Link to="/stock">{p.name}</Link> <span className="warn">{p.stock_qty} left</span></li>)}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </Page>
  );
}
