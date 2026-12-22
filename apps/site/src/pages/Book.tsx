import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, mediaUrl, initials, priceLabel, rupees, time12, dayParts, type Stylist } from '../api';
import { useSelection } from '../selection';
import { Header, Footer } from '../parts';
import { HumanCheck } from '../HumanCheck';

type Day = { date: string; open: boolean };
type SlotResult = { slots: { time: string; staff_ids: number[] }[]; duration: number; closed?: string };

export function Book() {
  const { chosen, picked, toggle, total, hasFrom, clear, info } = useSelection();
  const navigate = useNavigate();
  const { state } = useLocation() as { state?: { staff?: number } };
  const [stylists, setStylists] = useState<Stylist[]>([]);
  const [staff, setStaff] = useState<number | 'any'>(state?.staff ?? 'any');
  const [days, setDays] = useState<Day[]>([]);
  const [date, setDate] = useState<string>('');
  const [slots, setSlots] = useState<SlotResult | null>(null);
  const [time, setTime] = useState<string>('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [optIn, setOptIn] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const siteKey = info?.turnstile_site_key;
  const [humanToken, setHumanToken] = useState('');
  const [checkRound, setCheckRound] = useState(0);

  useEffect(() => {
    api<Stylist[]>('/staff').then(setStylists).catch(() => setStylists([]));
    api<Day[]>('/days').then(d => {
      setDays(d);
      setDate(d.find(x => x.open)?.date ?? '');
    }).catch(() => setDays([]));
  }, []);

  useEffect(() => {
    setTime('');
    if (!date || !picked.length) return setSlots(null);
    let live = true;
    api<SlotResult>(`/slots?date=${date}&services=${picked.join(',')}&staff=${staff}`)
      .then(r => live && setSlots(r))
      .catch(e => live && setSlots({ slots: [], duration: 0, closed: e.message }));
    return () => { live = false; };
  }, [date, staff, picked.join(',')]);

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!time) return setError('Pick a time first.');
    if (siteKey && !humanToken) return setError('Please wait for the check above to finish, then book.');
    setSaving(true);
    try {
      const r = await api<{ cancel_token: string }>('/bookings', {
        method: 'POST',
        body: { name, phone, service_ids: picked, staff_id: staff, date, time, whatsapp_opt_in: optIn, turnstile_token: humanToken },
      });
      clear();
      navigate(`/booking/${r.cancel_token}`, { state: { justBooked: true } });
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
      setCheckRound(n => n + 1); // a token works once, so another try needs a new one
    }
  }

  if (!chosen.length) {
    return (
      <>
        <Header />
        <main className="book narrow">
          <h1>Book a visit</h1>
          <p>Pick at least one service from the price list first.</p>
          <p><Link className="btn btn-gold" to="/#menu">Go to the price list</Link></p>
        </main>
        <Footer />
      </>
    );
  }

  const stylistName = staff === 'any' ? 'First free stylist' : stylists.find(s => s.id === staff)?.name;

  return (
    <>
      <Header />
      <main className="book">
        <h1>Book a visit</h1>

        <ol className="steps">
          <li>
            <h2>Your services</h2>
            <ul className="picked-list">
              {chosen.map(s => (
                <li key={s.id}>
                  <span>{s.name}</span>
                  <span className="menu-price">{priceLabel(s)}</span>
                  <button className="link" onClick={() => toggle(s.id)} aria-label={`Remove ${s.name}`}>Remove</button>
                </li>
              ))}
            </ul>
            <p className="muted">
              {hasFrom ? 'From ' : 'Total '}{rupees(total)}, paid at the salon. <Link to="/#menu">Add more services</Link>
            </p>
          </li>

          <li>
            <h2>Stylist</h2>
            <div className="stylists" role="radiogroup" aria-label="Stylist">
              <button role="radio" aria-checked={staff === 'any'} className={`stylist${staff === 'any' ? ' on' : ''}`} onClick={() => setStaff('any')}>
                <span className="stylist-any" aria-hidden="true">EV</span>
                <strong>Any stylist</strong>
                <span>First one free</span>
              </button>
              {stylists.map(s => (
                <button key={s.id} role="radio" aria-checked={staff === s.id} className={`stylist${staff === s.id ? ' on' : ''}`} onClick={() => setStaff(s.id)}>
                  {s.photo_key && mediaUrl(s.photo_key) ? <img src={mediaUrl(s.photo_key)} alt="" width={72} height={72} /> : <span className="stylist-any" aria-hidden="true">{initials(s.name)}</span>}
                  <strong>{s.name}</strong>
                  {s.role && <span>{s.role}</span>}
                </button>
              ))}
            </div>
          </li>

          <li>
            <h2>Day and time</h2>
            <div className="days" role="radiogroup" aria-label="Day">
              {days.map(d => {
                const p = dayParts(d.date);
                return (
                  <button key={d.date} role="radio" aria-checked={date === d.date} disabled={!d.open} className={`day${date === d.date ? ' on' : ''}`} onClick={() => setDate(d.date)} title={d.open ? undefined : 'Closed'}>
                    <span>{p.dow}</span>
                    <strong>{p.day}</strong>
                    <span>{d.open ? p.month : 'Closed'}</span>
                  </button>
                );
              })}
            </div>
            {slots?.closed && <p className="notice">{slots.closed}</p>}
            {slots && !slots.closed && slots.slots.length === 0 && <p className="notice">No free times this day for {stylistName}. Try another day or any stylist.</p>}
            {slots && slots.slots.length > 0 && (
              <div className="times" role="radiogroup" aria-label="Time">
                {slots.slots.map(s => (
                  <button key={s.time} role="radio" aria-checked={time === s.time} className={`time${time === s.time ? ' on' : ''}`} onClick={() => setTime(s.time)}>
                    {time12(s.time)}
                  </button>
                ))}
              </div>
            )}
          </li>

          <li>
            <h2>Your details</h2>
            <form className="details" onSubmit={confirm}>
              <label>
                Name
                <input value={name} onChange={e => setName(e.target.value)} autoComplete="name" required minLength={2} />
              </label>
              <label>
                Mobile number
                <input value={phone} onChange={e => setPhone(e.target.value)} inputMode="numeric" autoComplete="tel-national" placeholder="10 digits" required />
              </label>
              <label className="check">
                <input type="checkbox" checked={optIn} onChange={e => setOptIn(e.target.checked)} />
                Send my booking confirmation, reminders and bills on WhatsApp
              </label>
              {siteKey && <HumanCheck key={checkRound} siteKey={siteKey} onToken={setHumanToken} />}
              {error && <p className="error" role="alert">{error}</p>}
              <button className="btn btn-gold btn-wide" disabled={saving || !time}>
                {saving ? 'Booking...' : time ? `Book ${time12(time)}${date ? `, ${dayParts(date).dow} ${dayParts(date).day} ${dayParts(date).month}` : ''}` : 'Pick a time to book'}
              </button>
              <p className="muted small">No payment now. You pay at the salon after your service.</p>
            </form>
          </li>
        </ol>
      </main>
      <Footer />
    </>
  );
}

