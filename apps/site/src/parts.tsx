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

// Stays on screen while scrolling, above the services bar when that shows.
export function WhatsAppButton() {
  const { info, chosen } = useSelection();
  const { pathname } = useLocation();
  // Hidden on the chat page, where the chat itself is the way to book.
  if (!info?.whatsapp || pathname === '/chat') return null;
  const raised = chosen.length > 0 && !pathname.startsWith('/book');
  const text = encodeURIComponent('Hi Elite Vogue, I would like to book a visit.');
  return (
    <a className={`wa-float${raised ? ' raised' : ''}`} href={`https://wa.me/91${info.whatsapp.replace(/\s/g, '')}?text=${text}`} target="_blank" rel="noreferrer" aria-label={`Chat with Elite Vogue on WhatsApp, ${info.whatsapp}`}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z" />
        <path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.4-1.8-1-.9.8c-1-.4-1.9-1.3-2.3-2.3l.8-.9-1-1.8z" />
      </svg>
      <span>WhatsApp</span>
    </a>
  );
}

export function Footer() {
  const { info } = useSelection();
  return (
    <>
    <WhatsAppButton />
    <footer className="site-footer">
      <p>{info?.shop_name ?? 'Elite Vogue Unisex Salon'}</p>
      <p className="muted">{info?.address}</p>
    </footer>
    </>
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
