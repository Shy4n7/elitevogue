import { Link, useLocation } from 'react-router-dom';
import { rupees, logoUrl } from './api';
import { useSelection } from './selection';

// Preview only: switch between the five booking styles being compared.
const CONCEPTS = [
  { to: '/', label: 'Price list' },
  { to: '/chat', label: 'Book on chat' },
  { to: '/occasion', label: 'Occasion first' },
  { to: '/stylists', label: 'Stylist first' },
  { to: '/again/demo-last-visit', label: 'One-tap re-book' },
];

export function ConceptBar() {
  const { pathname } = useLocation();
  const on = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to.split('/').slice(0, 2).join('/')));
  return (
    <nav className="concepts" aria-label="Booking styles to compare">
      <span>Preview:</span>
      {CONCEPTS.map(c => <Link key={c.to} to={c.to} className={on(c.to) ? 'on' : ''}>{c.label}</Link>)}
    </nav>
  );
}

export function Header() {
  const { info, chosen } = useSelection();
  return (
    <>
    <ConceptBar />
    <header className="site-header">
      <Link to="/" className="brand" aria-label="Elite Vogue home">
        <img src={logoUrl} alt="" width={44} height={44} />
        <span>Elite Vogue</span>
      </Link>
      <nav>
        <a href="/#menu">Prices</a>
        {info && <a href={`tel:+91${info.phone.replace(/\s/g, '')}`} className="hide-small">Call</a>}
        {chosen.length ? <Link to="/book" className="btn btn-gold btn-small">Book</Link> : <a href="/#menu" className="btn btn-gold btn-small">Book</a>}
      </nav>
    </header>
    </>
  );
}

export function Footer() {
  const { info } = useSelection();
  return (
    <footer className="site-footer">
      <p>{info?.shop_name ?? 'Elite Vogue Unisex Salon'}</p>
      <p className="muted">{info?.address}</p>
    </footer>
  );
}

// Shows what is picked and leads to the booking page.
export function BasketBar() {
  const { chosen, total, hasFrom } = useSelection();
  const { pathname } = useLocation();
  if (!chosen.length || pathname.startsWith('/book')) return null;
  return (
    <div className="basket" role="region" aria-label="Your services">
      <div>
        <strong>{chosen.length} {chosen.length === 1 ? 'service' : 'services'}</strong>
        <span>{hasFrom ? 'from ' : ''}{rupees(total)}, pay at the salon</span>
      </div>
      <Link to="/book" className="btn btn-gold">Choose a time</Link>
    </div>
  );
}
