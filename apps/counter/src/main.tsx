import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';
import { OfflineBar, Toaster } from './ui';
import { Today } from './pages/Today';
import { NewBill } from './pages/NewBill';
import { Bills, BillDetail } from './pages/Bills';
import { Customers, CustomerDetail } from './pages/Customers';
import { Appointments } from './pages/Appointments';
import { Services } from './pages/Services';
import { StaffPage } from './pages/Staff';
import { Stock } from './pages/Stock';
import { Reports } from './pages/Reports';
import { DayClose } from './pages/DayClose';
import { Messages } from './pages/Messages';
import { Settings } from './pages/Settings';
import './styles.css';

const NAV = [
  ['/', 'Today'],
  ['/bill/new', 'New bill'],
  ['/bills', 'Bills'],
  ['/appointments', 'Appointments'],
  ['/customers', 'Customers'],
  ['/services', 'Services'],
  ['/staff', 'Staff'],
  ['/stock', 'Stock'],
  ['/day-close', 'Day close'],
  ['/reports', 'Reports'],
  ['/messages', 'WhatsApp'],
  ['/settings', 'Settings'],
];

function Layout() {
  return (
    <div className="shell">
      <nav className="side" aria-label="Main">
        <div className="side-brand">
          <img src={`${import.meta.env.BASE_URL}logo.webp`} alt="" width={40} height={40} />
          <span>Elite Vogue</span>
        </div>
        {NAV.map(([to, label]) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'on' : '')}>
            {label}
          </NavLink>
        ))}
        <p className="side-note">Demo mode: WhatsApp messages are shown in the WhatsApp screen, not sent.</p>
      </nav>
      <main className="main">
        <OfflineBar />
        <Routes>
          <Route path="/" element={<Today />} />
          <Route path="/bill/new" element={<NewBill />} />
          <Route path="/bills/:id/edit" element={<NewBill />} />
          <Route path="/bills" element={<Bills />} />
          <Route path="/bills/:id" element={<BillDetail />} />
          <Route path="/appointments" element={<Appointments />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/:id" element={<CustomerDetail />} />
          <Route path="/services" element={<Services />} />
          <Route path="/staff" element={<StaffPage />} />
          <Route path="/stock" element={<Stock />} />
          <Route path="/day-close" element={<DayClose />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/messages" element={<Messages />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Today />} />
        </Routes>
      </main>
      <Toaster />
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Layout />
    </BrowserRouter>
  </React.StrictMode>,
);
