import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, rupees, niceDateTime, niceDay, todayIst, addDays, isQueued, type Bill } from '../api';
import { ErrorText, Flag, Page, toast, useLoad } from '../ui';

// Bill history. Bills with a discount, a changed price, a later edit or a void are highlighted.
export function Bills() {
  const [from, setFrom] = useState(addDays(todayIst(), -6));
  const [to, setTo] = useState(todayIst());
  const [flagged, setFlagged] = useState(false);
  const { data, error } = useLoad<Bill[]>(`/bills?from=${from}&to=${to}${flagged ? '&flagged=1' : ''}`);
  const bills = data ?? [];
  const active = bills.filter(b => b.status === 'active');

  return (
    <Page title="Bills" actions={<Link className="btn btn-primary" to="/bill/new">New bill</Link>}>
      <div className="filters">
        <label className="inline">From<input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
        <label className="inline">To<input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
        <label className="inline check"><input type="checkbox" checked={flagged} onChange={e => setFlagged(e.target.checked)} />Only highlighted bills</label>
        <span className="muted">{active.length} bills, {rupees(active.reduce((n, b) => n + b.total, 0))}</span>
      </div>
      <ErrorText>{error}</ErrorText>
      <table className="table">
        <thead><tr><th>Bill</th><th>When</th><th>Customer</th><th>Paid by</th><th className="r">Discount</th><th className="r">Total</th><th>Marked</th></tr></thead>
        <tbody>
          {bills.map(b => (
            <tr key={b.id} className={b.flags.length ? 'flagged' : ''}>
              <td><Link to={`/bills/${b.id}`}>{b.bill_no}</Link></td>
              <td>{niceDateTime(b.created_at)}</td>
              <td>{b.customer}<div className="muted small">{b.phone}</div></td>
              <td>{modeName(b.payment_mode)}</td>
              <td className="r">{b.discount ? rupees(b.discount) : ''}</td>
              <td className={`r${b.status === 'void' ? ' struck' : ''}`}>{rupees(b.total)}</td>
              <td>{b.flags.map(f => <Flag key={f} kind={f} />)}</td>
            </tr>
          ))}
          {!bills.length && <tr><td colSpan={7} className="muted">No bills in these dates.</td></tr>}
        </tbody>
      </table>
    </Page>
  );
}

export function BillDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: b, error, reload } = useLoad<Bill & { message: any }>(`/bills/${id}`);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');

  async function voidBill() {
    await api(`/bills/${id}/void`, { method: 'POST', body: { reason } });
    toast('Bill voided. Stock is put back.');
    setVoiding(false);
    reload();
  }
  async function moveNext(nextVisit: string) {
    const was = b?.next_visit ?? '';
    try {
      const r = await api(`/bills/${id}/next-visit`, { method: 'PUT', body: { next_visit: nextVisit || null }, offlineLabel: `Next session for bill ${b?.bill_no}` });
      if (isQueued(r)) return toast('No internet. The new date is saved on this PC and goes up when the internet is back.');
      toast(nextVisit ? `Next session moved to ${niceDay(nextVisit)}. The reminder moves with it.` : 'Next session removed.', {
        undo: async () => { await api(`/bills/${id}/next-visit`, { method: 'PUT', body: { next_visit: was || null } }); reload(); },
      });
      reload();
    } catch (err) {
      toast((err as Error).message);
    }
  }
  async function resend() {
    await api(`/bills/${id}/resend`, { method: 'POST' });
    toast('Bill sent again on WhatsApp.');
    reload();
  }

  if (!b) return <Page title="Bill"><ErrorText>{error}</ErrorText></Page>;
  return (
    <Page
      title={`Bill ${b.bill_no}`}
      actions={b.status === 'active' && (
        <>
          <button className="btn" onClick={() => navigate(`/bills/${b.id}/edit`)}>Edit bill</button>
          <button className="btn" onClick={resend}>Send again on WhatsApp</button>
          <button className="btn btn-danger-quiet" onClick={() => setVoiding(true)}>Void</button>
        </>
      )}
    >
      {voiding && (
        <div className="card confirm">
          <p>Void bill {b.bill_no} for {rupees(b.total)}? It stays in history, marked void, and products go back into stock.</p>
          <label>Reason<input value={reason} onChange={e => setReason(e.target.value)} placeholder="For example: billed twice" /></label>
          <div className="row"><button className="btn btn-danger" onClick={voidBill}>Void bill</button><button className="btn btn-quiet" onClick={() => setVoiding(false)}>Keep bill</button></div>
        </div>
      )}
      <div className="bill-grid">
        <section className="card">
          <p><Link to={`/customers/${b.customer_id}`}><strong>{b.customer}</strong></Link> <span className="muted">{b.phone}</span></p>
          <p className="muted">{niceDateTime(b.created_at)}, paid by {modeName(b.payment_mode)}</p>
          <div className="flags">{b.flags.map(f => <Flag key={f} kind={f} />)}</div>
          {b.status === 'active' && <NextVisit billDate={b.created_at.slice(0, 10)} value={b.next_visit ?? ''} onSave={moveNext} />}
          <table className="table">
            <thead><tr><th>Item</th><th>Stylist</th><th className="r">Qty</th><th className="r">Amount</th></tr></thead>
            <tbody>
              {b.items?.map(it => <tr key={it.id}><td>{it.name}</td><td>{it.stylist ?? ''}</td><td className="r">{it.qty}</td><td className="r">{rupees(it.qty * it.price)}</td></tr>)}
            </tbody>
            <tfoot>
              {b.discount > 0 && <tr><td colSpan={3}>Discount</td><td className="r">-{rupees(b.discount)}</td></tr>}
              <tr className="grand"><td colSpan={3}>Total</td><td className={`r${b.status === 'void' ? ' struck' : ''}`}>{rupees(b.total)}</td></tr>
            </tfoot>
          </table>
          {b.edit_log && b.edit_log.length > 0 && (
            <>
              <h3>Changes</h3>
              <ul className="log">
                {b.edit_log.map((l, i) => (
                  <li key={i}>
                    <strong>{niceDateTime(l.at)}</strong>: {l.what}
                    {l.changes && <div className="muted small">{l.changes.map((c: any) => `${c.item}: menu ${rupees(c.list)}, charged ${rupees(c.charged)}`).join('; ')}</div>}
                    {l.before && <div className="muted small">Before: {l.before.items.join(', ')}; total {rupees(l.before.total)}, discount {rupees(l.before.discount)}. After: total {rupees(l.after.total)}, discount {rupees(l.after.discount)}.</div>}
                    {l.reason && <div className="muted small">Reason: {l.reason}</div>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <section className="card">
          <h2>WhatsApp bill</h2>
          {b.message ? (
            <>
              <div className="wa-bubble">{b.message.body}</div>
              <p className="muted small">{b.message.status === 'mocked' ? 'Demo mode: shown here, not sent.' : b.message.status === 'skipped' ? 'Not sent: the customer has not agreed to WhatsApp messages.' : `Status: ${b.message.status}`}</p>
            </>
          ) : <p className="muted">No WhatsApp message for this bill.</p>}
        </section>
      </div>
    </Page>
  );
}

function NextVisit({ billDate, value, onSave }: { billDate: string; value: string; onSave: (v: string) => Promise<void> }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <div className="next-visit">
      <label className="inline" htmlFor="bill-next-visit">Next session</label>
      <input id="bill-next-visit" type="date" min={addDays(billDate, 1)} value={v} onChange={e => setV(e.target.value)} />
      {v !== value && <button className="btn" onClick={() => onSave(v)}>Save date</button>}
      {v === value && !value && <span className="muted small">Not set</span>}
      {v !== value && value && <span className="muted small">Was {niceDay(value)}</span>}
    </div>
  );
}

const modeName = (m: string) => (m === 'upi' ? 'UPI' : m.charAt(0).toUpperCase() + m.slice(1));
