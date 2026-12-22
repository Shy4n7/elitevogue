import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, rupees, time12, dayParts } from '../api';
import { useSelection } from '../selection';
import { Header, Footer } from '../parts';
import { HumanCheck } from '../HumanCheck';

// One-tap re-book: opened from the link in a WhatsApp message. Offers the same services with the same stylist.
type Visit = { stylist: string; stylist_id: number; services: { id: number; name: string; price: number }[]; days_ago: number };
type Day = { date: string; open: boolean };
type Pick = { date: string; time: string };

export function Again() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [v, setV] = useState<Visit | null>(null);
  const [error, setError] = useState('');
  const [options, setOptions] = useState<Pick[] | null>(null);
  const [pick, setPick] = useState(0);
  const [saving, setSaving] = useState(false);
  const siteKey = useSelection().info?.turnstile_site_key;
  const [humanToken, setHumanToken] = useState('');
  const [checkRound, setCheckRound] = useState(0);

  useEffect(() => { api<Visit>(`/again/${token}`).then(setV).catch(e => setError(e.message)); }, [token]);

  // First three free times with the same stylist over the next open days.
  useEffect(() => {
    if (!v) return;
    api<Day[]>('/days').then(async days => {
      const found: Pick[] = [];
      for (const d of days.filter(x => x.open).slice(0, 4)) {
        const r = await api<{ slots: { time: string }[] }>(`/slots?date=${d.date}&services=${v.services.map(s => s.id).join(',')}&staff=${v.stylist_id}`).catch(() => ({ slots: [] }));
        const take = r.slots.filter((_, i) => i % 4 === 0).slice(0, 3 - found.length);
        found.push(...take.map(s => ({ date: d.date, time: s.time })));
        if (found.length >= 3) break;
      }
      setOptions(found);
    }).catch(() => setOptions([]));
  }, [v]);

  const label = (p: Pick, i: number) => {
    const today = options?.[0]?.date;
    const dp = dayParts(p.date);
    return { day: p.date === today && i === 0 ? 'First free' : `${dp.dow} ${dp.day} ${dp.month}`, time: time12(p.time) };
  };

  async function book() {
    if (!options?.[pick]) return;
    if (siteKey && !humanToken) return setError('Please wait for the check above to finish, then book.');
    setSaving(true);
    setError('');
    try {
      const r = await api<{ cancel_token: string }>(`/again/${token}`, { method: 'POST', body: { ...options[pick], staff_id: v!.stylist_id, turnstile_token: humanToken } });
      navigate(`/booking/${r.cancel_token}`, { state: { justBooked: true } });
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
      setCheckRound(n => n + 1); // a token works once, so another try needs a new one
    }
  }

  const total = v?.services.reduce((n, s) => n + s.price, 0) ?? 0;

  return (
    <>
      <Header />
      <main className="page">
        {!v && !error && <p>Loading your last visit...</p>}
        {!v && error && <><h1>Book again</h1><p className="error">{error}</p><p><Link className="btn btn-gold" to="/">See the price list</Link></p></>}
        {v && (
          <>
            <h1>Welcome back</h1>
            <section className="card">
              <p className="muted small">Last visit, {v.days_ago} days ago</p>
              <h2>{v.services.map(s => s.name).join(' and ')}</h2>
              <p>With {v.stylist} · {rupees(total)}</p>
            </section>
            <h2 style={{ marginTop: 28 }}>Same again? {v.stylist} is free:</h2>
            {options === null && <p className="muted">Checking free times...</p>}
            {options && !options.length && <p className="notice">No free times soon with {v.stylist}. <Link to="/">Book from the price list</Link></p>}
            {options && options.length > 0 && (
              <>
                <div className="slots3" role="radiogroup" aria-label="Time">
                  {options.map((p, i) => { const l = label(p, i); return (
                    <button key={`${p.date}${p.time}`} role="radio" aria-checked={pick === i} className={pick === i ? 'on' : ''} onClick={() => setPick(i)}>{l.day}<br />{l.time}</button>
                  ); })}
                </div>
                {siteKey && <HumanCheck key={checkRound} siteKey={siteKey} onToken={setHumanToken} />}
                {error && <p className="error" role="alert">{error}</p>}
                <button className="btn btn-gold btn-wide" onClick={book} disabled={saving}>{saving ? 'Booking...' : `Book ${time12(options[pick].time)} with ${v.stylist}`}</button>
              </>
            )}
            <div className="btn-row">
              <Link className="btn btn-line" to="/">Change services</Link>
              <Link className="btn btn-line" to="/stylists">Other stylist</Link>
            </div>
            <p className="muted small" style={{ marginTop: 16 }}>No payment now. You pay at the salon.</p>
          </>
        )}
      </main>
      <Footer />
    </>
  );
}
