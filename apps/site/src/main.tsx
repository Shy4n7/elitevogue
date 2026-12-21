import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { useEffect, useState, type ReactNode } from 'react';
import { DEMO, logoUrl } from './api';
import { SelectionProvider } from './selection';
import { Home } from './pages/Home';
import { Book } from './pages/Book';
import { Booking } from './pages/Booking';
import { Chat } from './pages/Chat';
import { Occasion } from './pages/Occasion';
import { Stylists } from './pages/Stylists';
import { Again } from './pages/Again';
import './styles.css';

// The demo build runs inside a page that can't change its address, so it keeps routes in memory.
const Router = DEMO ? MemoryRouter : BrowserRouter;

// A short opening: the logo fades in and settles, then the page eases in. Once per visit.
function Intro() {
  const [show, setShow] = useState(() => {
    try { return !sessionStorage.getItem('ev-intro'); } catch { return true; }
  });
  useEffect(() => {
    if (!show) return;
    try { sessionStorage.setItem('ev-intro', '1'); } catch { /* private mode */ }
    const t = setTimeout(() => setShow(false), 1500);
    return () => clearTimeout(t);
  }, [show]);
  if (!show) return null;
  return (
    <div className="intro" aria-hidden="true">
      <img src={logoUrl} alt="" width={120} height={120} />
      <span>Elite Vogue</span>
    </div>
  );
}

// Each page eases in when you move between them.
function View({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return <div key={pathname} className="view">{children}</div>;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <SelectionProvider>
        <Intro />
        <View>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/book" element={<Book />} />
          <Route path="/booking/:token" element={<Booking />} />
          <Route path="/chat" element={<Chat />} />
          <Route path="/occasion" element={<Occasion />} />
          <Route path="/stylists" element={<Stylists />} />
          <Route path="/again/:token" element={<Again />} />
          <Route path="*" element={<Home />} />
        </Routes>
        </View>
      </SelectionProvider>
    </Router>
  </React.StrictMode>,
);
