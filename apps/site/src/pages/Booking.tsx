import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, rupees, longDate, time12 } from '../api';
import { Header, Footer } from '../parts';

type BookingDetail = {
  start_at: string; end_at: string; status: string; stylist: string;
  services: { name: string; price: number }[]; can_cancel: boolean; cancel_before_min: number;
};

export function Booking() {
  const { token } = useParams();
  const { state } = useLocation() as { state?: { justBooked?: boolean } };
  const [b, setB] = useState<BookingDetail | null>(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);

  const load = () => api<BookingDetail>(`/bookings/${token}`).then(setB).catch(e => setError(e.message));
  useEffect(() => { load(); }, [token]);

  async function cancel() {
    setError('');
    try {
      await api(`/bookings/${token}/cancel`, { method: 'POST' });
      setConfirming(false);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <Header />
      <main className="book narrow">
        {!b && !error && <p>Loading your booking...</p>}
        {!b && error && <p className="error">{error}</p>}
        {b && (
          <>
            <h1>{b.status === 'cancelled' ? 'Booking cancelled' : state?.justBooked ? 'You are booked' : 'Your booking'}</h1>
            {b.status === 'booked' && state?.justBooked && <p>See you soon. Keep this page's link to check or cancel your visit. If you get WhatsApp messages from us, the details are on their way there too.</p>}
            <dl className="booking-card">
              <dt>When</dt>
              <dd>{longDate(b.start_at)} to {time12(b.end_at.slice(11, 16))}</dd>
              <dt>Stylist</dt>
              <dd>{b.stylist}</dd>
              <dt>Services</dt>
              <dd>
                <ul>
                  {b.services.map(s => <li key={s.name}>{s.name} <span className="muted">{rupees(s.price)}</span></li>)}
                </ul>
              </dd>
              <dt>Payment</dt>
              <dd>At the salon, after your service</dd>
            </dl>
            {error && <p className="error" role="alert">{error}</p>}
            {b.status === 'booked' && b.can_cancel && !confirming && (
              <button className="btn btn-line" onClick={() => setConfirming(true)}>Cancel this booking</button>
            )}
            {confirming && (
              <div className="confirm-row">
                <p>Cancel your visit on {longDate(b.start_at)}?</p>
                <button className="btn btn-danger" onClick={cancel}>Yes, cancel it</button>
                <button className="btn btn-line" onClick={() => setConfirming(false)}>Keep my booking</button>
              </div>
            )}
            {b.status === 'booked' && !b.can_cancel && (
              <p className="muted">Online cancelling closes {b.cancel_before_min / 60} hours before your time. Please call the salon to change it.</p>
            )}
            <p><Link to="/">Back to Elite Vogue</Link></p>
          </>
        )}
      </main>
      <Footer />
    </>
  );
}
