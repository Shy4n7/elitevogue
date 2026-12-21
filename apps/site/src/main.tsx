import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, MemoryRouter, Routes, Route } from 'react-router-dom';
import { DEMO } from './api';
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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <SelectionProvider>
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
      </SelectionProvider>
    </Router>
  </React.StrictMode>,
);
