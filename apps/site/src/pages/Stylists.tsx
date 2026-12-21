import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, mediaUrl, priceLabel, time12, type Stylist } from '../api';
import { useSelection } from '../selection';
import { Header, Footer } from '../parts';

// Stylist first: regulars pick their person, see when they are next free, then the services.
type Day = { date: string; open: boolean };
const POPULAR = ["Men's hair cut", 'Beard trim', 'Basic cut (U/V/straight)', 'Hair wash & blow styling', 'Cleanup', 'Eyebrows', 'Basic pedicure', 'Moisturizing spa'];

export function Stylists() {
  const { services, picked, toggle } = useSelection();
  const navigate = useNavigate();
  const [stylists, setStylists] = useState<Stylist[]>([]);
  const [next, setNext] = useState<Record<number, string>>({});
  const [chosen, setChosen] = useState<number | null>(null);

  useEffect(() => { api<Stylist[]>('/staff').then(setStylists).catch(() => setStylists([])); }, []);

  // Next free time today (or the next open day) for a 30 minute visit, per stylist.
  useEffect(() => {
    const probe = services[0]?.id;
    if (!probe || !stylists.length) return;
    api<Day[]>('/days').then(async days => {
      const open = days.filter(d => d.open).slice(0, 3);
      const found: Record<number, string> = {};
      for (const st of stylists) {
        for (const [i, d] of open.entries()) {
          const r = await api<{ slots: { time: string }[] }>(`/slots?date=${d.date}&services=${probe}&staff=${st.id}`).catch(() => ({ slots: [] }));
          if (r.slots.length) { found[st.id] = `${i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : 'Next'} ${time12(r.slots[0].time)}`; break; }
        }
        if (!found[st.id]) found[st.id] = 'Fully booked for now';
      }
      setNext(found);
    }).catch(() => setNext({}));
  }, [services, stylists]);

  const popular = useMemo(() => POPULAR.map(n => services.find(s => s.name === n)).filter((s): s is NonNullable<typeof s> => !!s), [services]);
  const person = stylists.find(s => s.id === chosen);

  return (
    <>
      <Header />
      <main className="page">
        <h1>Book your stylist</h1>
        <p className="lede">Pick the person you like, then what you'd like done.</p>
        <div className="people" role="radiogroup" aria-label="Stylist">
          {stylists.map(s => (
            <button key={s.id} role="radio" aria-checked={chosen === s.id} className={`person${chosen === s.id ? ' on' : ''}`} onClick={() => setChosen(s.id)}>
              {mediaUrl(s.photo_key) ? <img src={mediaUrl(s.photo_key)} alt="" width={84} height={84} /> : <span className="initials" aria-hidden="true">{s.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()}</span>}
              <strong>{s.name}</strong>
              {s.role && <small>{s.role}</small>}
              <span className="free">{next[s.id] ?? 'Checking...'}</span>
            </button>
          ))}
        </div>
        {person && (
          <section className="card accent">
            <h2>What should {person.name} do?</h2>
            <div className="chips">
              {popular.map(s => (
                <button key={s.id} className={`chip${picked.includes(s.id) ? ' on' : ''}`} aria-pressed={picked.includes(s.id)} onClick={() => toggle(s.id)}>
                  {s.name} · {priceLabel(s)}
                </button>
              ))}
            </div>
            <p className="muted small" style={{ marginTop: 12 }}>Something else? <a href="/#menu" onClick={e => { e.preventDefault(); navigate('/'); }}>See the full price list</a></p>
            <button className="btn btn-gold btn-wide" disabled={!picked.length} onClick={() => navigate('/book', { state: { staff: person.id } })}>
              {picked.length ? `Choose a time with ${person.name}` : 'Pick at least one service'}
            </button>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
