import { Link, useLocation } from 'react-router-dom';
import { rupees } from './api';
import { useSelection } from './selection';

export function Header() {
  const { info, chosen } = useSelection();
  return (
    <header className="site-header">
      <Link to="/" className="brand" aria-label="Elite Vogue home">
        <img src="/logo.webp" alt="" width={44} height={44} />
        <span>Elite Vogue</span>
      </Link>
      <nav>
        <a href="/#menu">Prices</a>
        {info && <a href={`tel:+91${info.phone.replace(/\s/g, '')}`} className="hide-small">Call</a>}
        {chosen.length ? <Link to="/book" className="btn btn-gold btn-small">Book</Link> : <a href="/#menu" className="btn btn-gold btn-small">Book</a>}
      </nav>
    </header>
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
