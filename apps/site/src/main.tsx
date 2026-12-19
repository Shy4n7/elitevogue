import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { SelectionProvider } from './selection';
import { Home } from './pages/Home';
import { Book } from './pages/Book';
import { Booking } from './pages/Booking';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <SelectionProvider>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/book" element={<Book />} />
          <Route path="/booking/:token" element={<Booking />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </SelectionProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
