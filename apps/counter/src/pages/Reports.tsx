import { useState } from 'react';
import { rupees, todayIst, addDays, niceDate } from '../api';
import { ErrorText, Page, useLoad } from '../ui';

const PRESETS: [string, () => [string, string]][] = [
  ['Today', () => [todayIst(), todayIst()]],
  ['Last 7 days', () => [addDays(todayIst(), -6), todayIst()]],
  ['Last 30 days', () => [addDays(todayIst(), -29), todayIst()]],
  ['This month', () => [todayIst().slice(0, 8) + '01', todayIst()]],
];

export function Reports() {
  const [[from, to], setRange] = useState<[string, string]>(PRESETS[2][1]());
  const { data, error } = useLoad<any>(`/reports?from=${from}&to=${to}`);

  function exportCsv() {
    if (!data) return;
    const rows = [['Service', 'Count', 'Revenue'], ...data.by_service.map((r: any) => [r.name, r.count, r.revenue])];
    const csv = rows.map(r => r.map((v: any) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `elite-vogue-services-${from}-to-${to}.csv`;
    a.click();
  }

  const maxDay = Math.max(1, ...(data?.by_day ?? []).map((d: any) => d.revenue));

  return (
    <Page title="Reports" actions={<button className="btn" onClick={exportCsv} disabled={!data}>Download services as Excel (CSV)</button>}>
      <div className="filters">
        {PRESETS.map(([label, fn]) => <button key={label} className="btn btn-small" onClick={() => setRange(fn())}>{label}</button>)}
        <label className="inline">From<input type="date" value={from} max={to} onChange={e => setRange([e.target.value, to])} /></label>
        <label className="inline">To<input type="date" value={to} min={from} onChange={e => setRange([from, e.target.value])} /></label>
      </div>
      <ErrorText>{error}</ErrorText>
      {data && (
        <>
          <div className="stats">
            <div><span>Sales</span><strong>{rupees(data.summary.revenue)}</strong></div>
            <div><span>Bills</span><strong>{data.summary.bills}</strong></div>
            <div><span>Average bill</span><strong>{rupees(data.summary.bills ? data.summary.revenue / data.summary.bills : 0)}</strong></div>
            <div><span>Discounts given</span><strong>{rupees(data.summary.discounts)}</strong></div>
          </div>

          <section className="card">
            <h2>Sales by day</h2>
            <div className="bars" role="img" aria-label="Sales by day">
              {data.by_day.map((d: any) => (
                <div key={d.day} className="bar" title={`${niceDate(d.day)}: ${rupees(d.revenue)}, ${d.bills} bills`}>
                  <span style={{ height: `${(d.revenue / maxDay) * 100}%` }} />
                  <small>{Number(d.day.slice(8))}</small>
                </div>
              ))}
            </div>
          </section>

          <div className="report-grid">
            <ReportTable title="By service" head={['Service', 'Count', 'Sales']} rows={data.by_service.map((r: any) => [r.name, r.count, rupees(r.revenue)])} />
            <ReportTable title="By stylist" head={['Stylist', 'Services', 'Sales']} rows={data.by_staff.map((r: any) => [r.stylist, r.services, rupees(r.revenue)])} />
            <ReportTable title="By payment" head={['Paid by', 'Bills', 'Sales']} rows={data.by_mode.map((r: any) => [r.mode.toUpperCase(), r.bills, rupees(r.revenue)])} />
            <ReportTable title="Products sold" head={['Product', 'Qty', 'Sales']} rows={data.products.map((r: any) => [r.name, r.qty, rupees(r.revenue)])} />
          </div>
        </>
      )}
    </Page>
  );
}

function ReportTable({ title, head, rows }: { title: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <table className="table compact">
        <thead><tr>{head.map((h, i) => <th key={h} className={i ? 'r' : ''}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={j ? 'r' : ''}>{v}</td>)}</tr>)}
          {!rows.length && <tr><td colSpan={3} className="muted">Nothing in these dates.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}
