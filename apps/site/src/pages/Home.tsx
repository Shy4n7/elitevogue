import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, mediaUrl, initials, logoUrl, priceLabel, rupees, time12, longDate, type Stylist } from '../api';
import { useSelection } from '../selection';
import { GALLERY, REVIEWS, RATING } from '../content';
import { Header, Footer, BasketBar } from '../parts';

type Filter = 'All' | 'Men' | 'Women';

// Long reviews show their first few lines with a Read more toggle; the text itself is never cut or changed.
function Review({ name, text, stars }: { name: string; text: string; stars: number }) {
  const [more, setMore] = useState(false);
  const long = text.length > 220;
  return (
    <figure className="review">
      <p className="stars" aria-label={`${stars} out of 5 stars`}>{'★'.repeat(stars)}</p>
      <blockquote className={long && !more ? 'clamped' : undefined}>{text}</blockquote>
      {long && <button className="more" aria-expanded={more} onClick={() => setMore(m => !m)}>{more ? 'Show less' : 'Read more'}</button>}
      <figcaption>{name}, on Google</figcaption>
    </figure>
  );
}

export function Home() {
  const { services, info, picked, toggle, chosen } = useSelection();
  const [stylists, setStylists] = useState<Stylist[]>([]);
  const [filter, setFilter] = useState<Filter>('All');
  // The price list is one card per service type; tapping a card opens its services.
  const [open, setOpen] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const slide = (dir: number) => strip.current?.scrollBy({ left: dir * strip.current.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  useEffect(() => {
    api<Stylist[]>('/staff').then(setStylists).catch(() => setStylists([]));
  }, []);

  const groups = useMemo(() => {
    const visible = services.filter(s => filter === 'All' || s.for_whom === 'All' || s.for_whom === filter);
    const map = new Map<string, typeof services>();
    for (const s of visible) map.set(s.category, [...(map.get(s.category) ?? []), s]);
    return [...map.entries()];
  }, [services, filter]);

  const row = (s: (typeof services)[number]) => {
    const on = picked.includes(s.id);
    return (
      <li key={s.id}>
        <button className={`menu-row${on ? ' picked' : ''}`} role="checkbox" aria-checked={on} onClick={() => toggle(s.id)}>
          <span className="tick" aria-hidden="true" />
          <span className="menu-name">
            {s.name}
            {s.for_whom !== 'All' && !`${s.category} ${s.name}`.toLowerCase().includes(s.for_whom.toLowerCase()) && <span className="for"> ({s.for_whom.toLowerCase()})</span>}
          </span>
          <span className="leader" aria-hidden="true" />
          <span className="menu-price">{priceLabel(s)}</span>
        </button>
      </li>
    );
  };

  const closedSoon = info?.special_days.filter(d => d.closed).slice(0, 3) ?? [];

  return (
    <>
      <Header />
      <main>
        <section className="hero">
          <div className="hero-text">
            <h1>Elite Vogue</h1>
            <p className="hero-sub">Unisex salon and academy lounge in Pollachi</p>
            <p className="hero-lede">Hair, skin, nails and makeup, one floor up from Arasan Medical, opposite the fire station. Pick your services, choose your stylist and book a time. You pay at the salon.</p>
            <div className="hero-actions">
              <a className="btn btn-gold" href="#menu">See prices and book</a>
              {info && <a className="btn btn-line" href={`tel:+91${info.phone.replace(/\s/g, '')}`}>Call {info.phone}</a>}
            </div>
            {info && <p className="hero-hours">Open every day, {time12(info.open)} to {time12(info.close)}</p>}
          </div>
          <img className="hero-logo" src={logoUrl} alt="Elite Vogue Salon logo" width={420} height={420} />
        </section>


        <section className="reviews" aria-labelledby="reviews-title">
          <h2 id="reviews-title">What clients say on Google</h2>
          {REVIEWS.length > 0 && <p className="rating"><span className="stars" aria-hidden="true">★★★★★</span> {RATING.score} from {RATING.count} Google reviews</p>}
          <div className="review-strip">
            {REVIEWS.length > 0
              ? REVIEWS.map(r => <Review key={r.name} {...r} />)
              : [1, 2, 3].map(n => (
                <figure key={n} className="review placeholder">
                  <p className="stars" aria-hidden="true">★★★★★</p>
                  <blockquote>Review slot {n}: a real Google review goes here.</blockquote>
                  <figcaption>Placeholder</figcaption>
                </figure>
              ))}
          </div>
          {info && <a className="btn btn-line" href={info.maps_url} target="_blank" rel="noreferrer">Read all reviews on Google</a>}
        </section>

        <section className="menu" id="menu" aria-labelledby="menu-title">
          <div className="menu-head">
            <h2 id="menu-title">Price list</h2>
            <p>Tap the services you want, then choose a time. Prices marked "from" depend on hair length and products, and are confirmed at the salon.</p>
            <div className="segmented" role="radiogroup" aria-label="Show services for">
              {(['All', 'Men', 'Women'] as Filter[]).map(f => (
                <button key={f} role="radio" aria-checked={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                  {f === 'All' ? 'Everyone' : f}
                </button>
              ))}
            </div>
          </div>

          <div className="cat-cards">
              {groups.map(([cat, items]) => {
                const from = Math.min(...items.map(i => i.price));
                const count = items.filter(i => picked.includes(i.id)).length;
                return (
                  <section key={cat} className={`cat-card${open === cat ? ' open' : ''}`}>
                    <button className="cat-head" aria-expanded={open === cat} onClick={() => setOpen(open === cat ? null : cat)}>
                      <strong>{cat}</strong>
                      <span>{items.length} services · from {rupees(from)}{count ? ` · ${count} picked` : ''}</span>
                    </button>
                    {open === cat && <ul>{items.map(row)}</ul>}
                  </section>
                );
              })}
          </div>
        </section>


        <section className="gallery" aria-labelledby="gallery-title">
          <div className="gallery-head">
            <h2 id="gallery-title">Our work</h2>
            <div className="gallery-nav">
              <button className="chip" aria-label="Previous photo" onClick={() => slide(-1)}>‹</button>
              <button className="chip" aria-label="Next photo" onClick={() => slide(1)}>›</button>
            </div>
          </div>
          <div className="gallery-strip" ref={strip} tabIndex={0} aria-label="Photos of our work, swipe to see more"
            onKeyDown={e => { if (e.key === 'ArrowRight') slide(1); if (e.key === 'ArrowLeft') slide(-1); }}>
            {GALLERY.map(g => (
              <figure key={g.label} className={`shot${g.src ? '' : ' placeholder'}`}>
                {g.src ? <img src={`${import.meta.env.BASE_URL}${g.src}`} alt={g.label} loading="lazy" /> : <span>Photo coming soon</span>}
                <figcaption>{g.label}</figcaption>
              </figure>
            ))}
          </div>
        </section>

        {stylists.length > 0 && (
          <section className="team" aria-labelledby="team-title">
            <h2 id="team-title">Our stylists</h2>
            <p>Choose one when you book, or let us give you the first one free.</p>
            <ul className="team-grid">
              {stylists.map(s => (
                <li key={s.id}>
                  {mediaUrl(s.photo_key) ? <img src={mediaUrl(s.photo_key)} alt={`Photo of ${s.name}`} loading="lazy" width={200} height={200} /> : <span className="initials" aria-hidden="true">{initials(s.name)}</span>}
                  <strong>{s.name}</strong>
                  {s.role && <span>{s.role}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="visit" aria-labelledby="visit-title">
          <h2 id="visit-title">Visit us</h2>
          {info && (
            <div className="visit-grid">
              <div>
                <p className="visit-address">{info.address}</p>
                <a className="btn btn-line" href={info.maps_url} target="_blank" rel="noreferrer">Open in Google Maps</a>
              </div>
              <div>
                <p>Open every day, {time12(info.open)} to {time12(info.close)}</p>
                {closedSoon.length > 0 && (
                  <p className="muted">Closed on {closedSoon.map(d => longDate(d.date)).join(', ')}</p>
                )}
                <p>
                  Call <a href={`tel:+91${info.phone.replace(/\s/g, '')}`}>{info.phone}</a>
                  <br />
                  WhatsApp <a href={`https://wa.me/91${info.whatsapp.replace(/\s/g, '')}`} target="_blank" rel="noreferrer">{info.whatsapp}</a>
                </p>
              </div>
            </div>
          )}
          <p className="book-again">{chosen.length ? <Link to="/book" className="btn btn-gold">Book a visit</Link> : <a href="#menu" className="btn btn-gold">Pick services to book</a>}</p>
        </section>
      </main>
      <Footer />
      <BasketBar />
    </>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
