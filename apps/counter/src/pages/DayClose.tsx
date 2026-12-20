import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { rupees, niceDate, niceDateTime, todayIst } from '../api';
import { ErrorText, Flag, Page, useLoad } from '../ui';

type ModeTotal = { mode: string; bills: number; total: number };
type DayClose = {
  date: string; total: number; bills: number; modes: Record<'cash' | 'upi' | 'card', ModeTotal>;
  discounts: { bills: number; total: number }; voids: { bills: number; total: number };
  marked: { id: number; bill_no: string; created_at: string; total: number; customer: string; flags: string[] }[];
};

// What was typed is kept on this PC per day, so a reload or a walk-away does not lose the count.
function useKept(key: string) {
  const [v, setV] = useState(() => localStorage.getItem(key) ?? '');
  useEffect(() => setV(localStorage.getItem(key) ?? ''), [key]);
  return [v, (next: string) => { setV(next); localStorage.setItem(key, next); }] as const;
}

export function DayClose() {
  const [date, setDate] = useState(todayIst());
  const { data, error } = useLoad<DayClose>(`/day-close?date=${date}`);
  const [opening, setOpening] = useKept(`day-close:${date}:opening`);
  const [counted, setCounted] = useKept(`day-close:${date}:counted`);

  const [lastBackup, setLastBackup] = useState<string | null | undefined>(undefined);
  useEffect(() => { fetch('/local/status').then(r => r.json()).then(s => setLastBackup(s.last_backup ?? null)).catch(() => {}); }, []);

  const expected = (Number(opening) || 0) + (data?.modes.cash.total ?? 0);
  const diff = counted === '' ? null : Number(counted) - expected;

  return (
    <Page title="Day close">
      <div className="filters">
        <label className="inline">Day<input type="date" value={date} max={todayIst()} onChange={e => setDate(e.target.value || todayIst())} /></label>
        {date !== todayIst() && <span className="muted">{niceDate(date)}</span>}
      </div>
      <ErrorText>{error}</ErrorText>
      {data && (
        <>
          <div className="stats">
            <div><span>Cash</span><strong>{rupees(data.modes.cash.total)}</strong><span>{data.modes.cash.bills} bills</span></div>
            <div><span>UPI</span><strong>{rupees(data.modes.upi.total)}</strong><span>{data.modes.upi.bills} bills</span></div>
            <div><span>Card</span><strong>{rupees(data.modes.card.total)}</strong><span>{data.modes.card.bills} bills</span></div>
            <div><span>Total</span><strong>{rupees(data.total)}</strong><span>{data.bills} bills</span></div>
          </div>

          <div className="bill-grid">
            <section className="card">
              <h2>Count the cash drawer</h2>
              <div className="form-grid">
                <label>Cash in the drawer this morning<input type="number" min={0} inputMode="numeric" value={opening} onChange={e => setOpening(e.target.value)} placeholder="0" /></label>
                <label>Cash counted now<input type="number" min={0} inputMode="numeric" value={counted} onChange={e => setCounted(e.target.value)} placeholder="Count and type the total" /></label>
              </div>
              <dl className="totals">
                <dt>Should be in the drawer</dt><dd>{rupees(expected)}</dd>
                {diff !== null && (
                  <>
                    <dt className="grand">{diff === 0 ? 'Matches' : diff > 0 ? 'Extra' : 'Short'}</dt>
                    <dd className={`grand ${diff < 0 ? 'warn' : ''}`}>{diff === 0 ? 'Yes' : rupees(Math.abs(diff))}</dd>
                  </>
                )}
              </dl>
              <p className="muted small">Check UPI and card against the payment app and card machine totals above.</p>
              {lastBackup !== undefined && (
                <p className={lastBackup === todayIst() ? 'muted small' : 'warn small'}>
                  {lastBackup ? `Copy of all data on this PC: ${lastBackup === todayIst() ? 'today' : niceDate(lastBackup)}.` : 'No copy of the data on this PC yet. It is made once a day while the counter is open and online.'}
                </p>
              )}
            </section>

            <section className="card">
              <h2>Worth a look</h2>
              <p>{data.discounts.bills ? `${data.discounts.bills} bills with discounts, ${rupees(data.discounts.total)} in all.` : 'No discounts.'}</p>
              <p>{data.voids.bills ? `${data.voids.bills} bills voided, ${rupees(data.voids.total)}.` : 'No voided bills.'}</p>
              {data.marked.length > 0 && (
                <table className="table">
                  <thead><tr><th>Bill</th><th>When</th><th>Customer</th><th className="r">Total</th><th>Marked</th></tr></thead>
                  <tbody>
                    {data.marked.map(b => (
                      <tr key={b.id}>
                        <td><Link to={`/bills/${b.id}`}>{b.bill_no}</Link></td>
                        <td>{niceDateTime(b.created_at)}</td>
                        <td>{b.customer}</td>
                        <td className="r">{rupees(b.total)}</td>
                        <td>{b.flags.map(f => <Flag key={f} kind={f} />)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        </>
      )}
    </Page>
  );
}
