import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { priceLabel, rupees } from '../api';
import { useSelection } from '../selection';
import { Header, Footer } from '../parts';

// Occasion first: ready-made visits built from the price list. The owner should confirm these sets before launch.
type G = 'Men' | 'Women';
const OCCASIONS: { id: string; name: string; hint: string; Men: string[]; Women: string[] }[] = [
  { id: 'wed', name: 'Wedding', hint: 'Bride, groom or guest', Men: ['Groom packages|Classic package'], Women: ['Bridal packages|Silver package'] },
  { id: 'fest', name: 'Pongal and festivals', hint: 'Look fresh for the day', Men: ["Men's hair|Men's hair cut", "Men's hair|Beard styling", 'D-tan|Face & neck'], Women: ["Women's hair|Hair wash & blow styling", 'Face care|Golden facial', 'Threading|Eyebrows'] },
  { id: 'job', name: 'Interview or function', hint: 'Neat and sharp', Men: ["Men's hair|Creative cut", "Men's hair|Beard trim", 'Face care|Cleanup'], Women: ["Women's hair|Customized cut", 'Styling & finishing|Ironing'] },
  { id: 'month', name: 'Monthly upkeep', hint: 'Your regular visit', Men: ["Men's hair|Men's hair cut", "Men's hair|Beard trim"], Women: ['Threading|Eyebrows', 'Threading|Upper lip', 'Pedicure|Basic pedicure'] },
  { id: 'relax', name: 'Relax day', hint: 'Massage and spa', Men: ['Massage & relaxation|Massage (men)', 'Hair spa|Moisturizing spa'], Women: ['Massage & relaxation|Massage (women)', 'Pedicure|Aroma spa pedicure'] },
  { id: 'kids', name: 'Kids', hint: 'Below 8 years', Men: ["Men's hair|Kid cut (below 8 years)"], Women: ["Men's hair|Kid cut (below 8 years)"] },
];

export function Occasion() {
  const { services, replace } = useSelection();
  const navigate = useNavigate();
  const [g, setG] = useState<G>('Women');
  const [occ, setOcc] = useState('fest');

  const chosen = OCCASIONS.find(o => o.id === occ)!;
  const items = useMemo(() => chosen[g]
    .map(key => { const [cat, name] = key.split('|'); return services.find(s => s.category === cat && s.name === name); })
    .filter((s): s is NonNullable<typeof s> => !!s), [chosen, g, services]);
  const total = items.reduce((n, s) => n + s.price, 0);
  const hasFrom = items.some(s => s.price_type === 'From');

  function book() {
    replace(items.map(s => s.id));
    navigate('/book');
  }

  return (
    <>
      <Header />
      <main className="page">
        <h1>What's the occasion?</h1>
        <p className="lede">Pick one and we put the visit together. You can change any service on the next screen.</p>
        <div className="chips" role="radiogroup" aria-label="Visit for">
          {(['Women', 'Men'] as G[]).map(x => <button key={x} role="radio" aria-checked={g === x} className={`chip${g === x ? ' on' : ''}`} onClick={() => setG(x)}>{x}</button>)}
        </div>
        <div className="occasions" role="radiogroup" aria-label="Occasion">
          {OCCASIONS.map(o => (
            <button key={o.id} role="radio" aria-checked={occ === o.id} className={`occasion${occ === o.id ? ' on' : ''}`} onClick={() => setOcc(o.id)}>
              <strong>{o.name}</strong>
              <span>{o.hint}</span>
            </button>
          ))}
        </div>
        <section className="card accent" aria-live="polite">
          <p className="muted small">Your ready-made visit</p>
          <h2>{chosen.name}</h2>
          {items.map(s => (
            <div key={s.id} className="row"><span>{s.name}</span><span className="leader" aria-hidden="true" /><span className="menu-price">{priceLabel(s)}</span></div>
          ))}
          <button className="btn btn-gold btn-wide" style={{ marginTop: 16 }} onClick={book} disabled={!items.length}>
            Choose a time · {hasFrom ? 'from ' : ''}{rupees(total)}
          </button>
        </section>
      </main>
      <Footer />
    </>
  );
}
