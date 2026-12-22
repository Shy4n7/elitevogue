import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, priceLabel, rupees, time12, dayParts, type Service, type Stylist } from '../api';
import { useSelection } from '../selection';
import { Header, Footer } from '../parts';
import { HumanCheck } from '../HumanCheck';

// Book on chat: the same booking as the price list, asked one question at a time like a WhatsApp chat.
type Who = 'Men' | 'Women' | 'Kids';
type Day = { date: string; open: boolean };
type Slot = { time: string; staff_ids: number[] };

export function Chat() {
  const { services, info } = useSelection();
  const siteKey = info?.turnstile_site_key;
  const navigate = useNavigate();
  const [stylists, setStylists] = useState<Stylist[]>([]);
  const [days, setDays] = useState<Day[]>([]);
  const [who, setWho] = useState<Who | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [picked, setPicked] = useState<Service[]>([]);
  const [doneServices, setDoneServices] = useState(false);
  const [staff, setStaff] = useState<number | 'any' | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [optIn, setOptIn] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [humanToken, setHumanToken] = useState('');
  const [checkRound, setCheckRound] = useState(0);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<Stylist[]>('/staff').then(setStylists).catch(() => setStylists([]));
    api<Day[]>('/days').then(setDays).catch(() => setDays([]));
  }, []);

  useEffect(() => {
    if (!date || staff === null || !picked.length) return;
    setSlots(null);
    api<{ slots: Slot[] }>(`/slots?date=${date}&services=${picked.map(s => s.id).join(',')}&staff=${staff}`)
      .then(r => setSlots(r.slots)).catch(() => setSlots([]));
  }, [date, staff, picked]);

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); });

  const forWho = useMemo(() => services.filter(s => {
    if (who === 'Kids') return /kid/i.test(s.name);
    return s.for_whom === 'All' || s.for_whom === who;
  }), [services, who]);
  const categories = useMemo(() => [...new Set(forWho.map(s => s.category))], [forWho]);
  const total = picked.reduce((n, s) => n + s.price, 0);
  const hasFrom = picked.some(s => s.price_type === 'From');
  const stylistName = staff === 'any' ? 'Any stylist' : stylists.find(s => s.id === staff)?.name;

  function restart() {
    setWho(null); setCategory(null); setPicked([]); setDoneServices(false); setStaff(null); setDate(null); setTime(null); setError('');
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (siteKey && !humanToken) return setError('Please wait for the check above to finish, then book.');
    setSaving(true);
    try {
      const r = await api<{ cancel_token: string }>('/bookings', {
        method: 'POST',
        body: { name, phone, service_ids: picked.map(s => s.id), staff_id: staff, date, time, whatsapp_opt_in: optIn, turnstile_token: humanToken },
      });
      navigate(`/booking/${r.cancel_token}`, { state: { justBooked: true } });
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
      setCheckRound(n => n + 1); // a token works once, so another try needs a new one
    }
  }

  const bot = (t: string) => <p className="bubble bot">{t}</p>;
  const me = (t: string) => <p className="bubble me">{t}</p>;
  const nextDays = days.filter(d => d.open).slice(0, 5);

  let chips: { label: string; on?: boolean; act: () => void }[] = [];
  if (!who) chips = (['Men', 'Women', 'Kids'] as Who[]).map(w => ({ label: w === 'Kids' ? 'Kid, below 8' : w, act: () => setWho(w) }));
  else if (!doneServices && !category) chips = categories.map(c => ({ label: c, act: () => setCategory(c) }));
  else if (!doneServices && category) {
    chips = forWho.filter(s => s.category === category).map(s => ({
      label: `${s.name} · ${priceLabel(s)}`, on: picked.some(p => p.id === s.id),
      act: () => setPicked(p => (p.some(x => x.id === s.id) ? p.filter(x => x.id !== s.id) : [...p, s])),
    }));
    chips.push({ label: 'Another type', act: () => setCategory(null) });
    if (picked.length) chips.push({ label: 'That is all', act: () => setDoneServices(true) });
  } else if (staff === null) chips = [{ label: 'Any stylist', act: () => setStaff('any') }, ...stylists.map(s => ({ label: s.name, act: () => setStaff(s.id) }))];
  else if (!date) chips = nextDays.map((d, i) => { const p = dayParts(d.date); return { label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `${p.dow} ${p.day} ${p.month}`, act: () => setDate(d.date) }; });
  else if (!time) chips = [...(slots ?? []).slice(0, 8).map(s => ({ label: time12(s.time), act: () => setTime(s.time) })), { label: 'Another day', act: () => setDate(null) }];

  const dayLabel = date ? (() => { const p = dayParts(date); return `${p.dow} ${p.day} ${p.month}`; })() : '';

  return (
    <>
      <Header />
      <main className="page">
        <h1>Book on chat</h1>
        <p className="lede">Answer a few quick questions. You pay at the salon.</p>
        <div className="chat" aria-live="polite">
          {bot('Vanakkam! Welcome to Elite Vogue. Who is this visit for?')}
          {who && <>{me(who === 'Kids' ? 'Kid, below 8' : who)}{bot('What would you like? Pick a type, then the services.')}</>}
          {category && !doneServices && bot(`Here is ${category.toLowerCase()}. Tap all you want.`)}
          {doneServices && <>{me(`${picked.map(s => s.name).join(', ')} · ${hasFrom ? 'from ' : ''}${rupees(total)}`)}{bot('Any stylist you would like?')}</>}
          {staff !== null && <>{me(stylistName ?? '')}{bot('Which day suits you?')}</>}
          {date && <>{me(dayLabel)}{slots === null ? bot('Checking free times...') : slots.length ? bot('These times are free.') : bot('No free times that day. Try another day.')}</>}
          {time && <>{me(time12(time))}{bot('Last step. Your name and mobile number, so we can confirm on WhatsApp.')}</>}
          <div ref={end} />
        </div>
        <div className="composer">
          {!time && (
            <div className="chips">
              {chips.map(c => <button key={c.label} className={`chip${c.on ? ' on' : ''}`} aria-pressed={c.on} onClick={c.act}>{c.label}</button>)}
            </div>
          )}
          {time && (
            <form onSubmit={confirm}>
              <input aria-label="Your name" placeholder="Your name" value={name} onChange={e => setName(e.target.value)} autoComplete="name" required minLength={2} />
              <input aria-label="Mobile number" placeholder="Mobile number, 10 digits" value={phone} onChange={e => setPhone(e.target.value)} inputMode="numeric" autoComplete="tel-national" required />
              {siteKey && <HumanCheck key={checkRound} siteKey={siteKey} onToken={setHumanToken} />}
              {error && <p className="error" role="alert">{error}</p>}
              <button className="btn btn-gold btn-wide" disabled={saving}>{saving ? 'Booking...' : `Book ${time12(time)}, ${dayLabel}`}</button>
              <label className="muted small" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={optIn} onChange={e => setOptIn(e.target.checked)} /> Send my confirmation and reminders on WhatsApp</label>
            </form>
          )}
          {who && <button className="link small" onClick={restart}>Start again</button>}
        </div>
      </main>
      <Footer />
    </>
  );
}
