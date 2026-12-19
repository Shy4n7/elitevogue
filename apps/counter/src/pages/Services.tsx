import { useMemo, useState } from 'react';
import { api, rupees, type Service } from '../api';
import { ErrorText, Page, toast, useLoad } from '../ui';

// Prices, durations and reminder days. Price changes are logged.
export function Services() {
  const { data, error, reload, setData } = useLoad<Service[]>('/services');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [bulk, setBulk] = useState({ duration_min: '', remind_after_days: '' });
  const [adding, setAdding] = useState(false);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data ?? []).filter(s => !t || `${s.name} ${s.category}`.toLowerCase().includes(t));
  }, [data, q]);

  async function saveRow(s: Service, patch: Partial<Service>) {
    try {
      const updated = await api<Service>(`/services/${s.id}`, { method: 'PUT', body: patch });
      setData(d => d!.map(x => (x.id === s.id ? updated : x)));
      toast(`${s.name} saved.`);
    } catch (e) {
      toast((e as Error).message);
    }
  }

  async function applyBulk() {
    const body: any = { ids: selected };
    if (bulk.duration_min) body.duration_min = Number(bulk.duration_min);
    if (bulk.remind_after_days) body.remind_after_days = Number(bulk.remind_after_days);
    await api('/services', { method: 'PUT', body });
    toast(`Updated ${selected.length} services.`);
    setSelected([]);
    setBulk({ duration_min: '', remind_after_days: '' });
    reload();
  }

  const allShown = list.length > 0 && list.every(s => selected.includes(s.id));

  return (
    <Page title="Services" actions={<button className="btn btn-primary" onClick={() => setAdding(true)}>Add service</button>}>
      {adding && <AddService onDone={() => { setAdding(false); reload(); }} />}
      <div className="filters">
        <input className="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search services" aria-label="Search services" />
      </div>
      {selected.length > 0 && (
        <div className="bulk card">
          <strong>{selected.length} selected</strong>
          <label className="inline">Duration<input className="num" type="number" min={5} step={5} value={bulk.duration_min} onChange={e => setBulk({ ...bulk, duration_min: e.target.value })} /> min</label>
          <label className="inline">Remind after<input className="num" type="number" min={1} value={bulk.remind_after_days} onChange={e => setBulk({ ...bulk, remind_after_days: e.target.value })} /> days</label>
          <button className="btn btn-primary" onClick={applyBulk} disabled={!bulk.duration_min && !bulk.remind_after_days}>Apply to selected</button>
          <button className="btn btn-quiet" onClick={() => setSelected([])}>Clear</button>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      <table className="table services-table">
        <thead>
          <tr>
            <th><input type="checkbox" checked={allShown} onChange={e => setSelected(e.target.checked ? list.map(s => s.id) : [])} aria-label="Select all shown" /></th>
            <th>Service</th><th>Category</th><th>For</th><th className="r">Price</th><th>Type</th><th className="r">Minutes</th><th className="r">Remind (days)</th><th>On</th>
          </tr>
        </thead>
        <tbody>
          {list.map(s => <ServiceRow key={s.id} s={s} checked={selected.includes(s.id)} onCheck={v => setSelected(sel => (v ? [...sel, s.id] : sel.filter(x => x !== s.id)))} onSave={saveRow} />)}
        </tbody>
      </table>
    </Page>
  );
}

function ServiceRow({ s, checked, onCheck, onSave }: { s: Service; checked: boolean; onCheck: (v: boolean) => void; onSave: (s: Service, p: Partial<Service>) => void }) {
  const [price, setPrice] = useState(String(s.price));
  const [dur, setDur] = useState(String(s.duration_min));
  const [rem, setRem] = useState(String(s.remind_after_days));
  const dirty = price !== String(s.price) || dur !== String(s.duration_min) || rem !== String(s.remind_after_days);
  return (
    <tr className={s.active ? '' : 'inactive'}>
      <td><input type="checkbox" checked={checked} onChange={e => onCheck(e.target.checked)} aria-label={`Select ${s.name}`} /></td>
      <td>{s.name}</td>
      <td className="muted">{s.category}</td>
      <td>{s.for_whom}</td>
      <td className="r"><input className="num" type="number" value={price} onChange={e => setPrice(e.target.value)} aria-label="Price" /></td>
      <td>
        <select value={s.price_type} onChange={e => onSave(s, { price_type: e.target.value as 'Fixed' })} aria-label="Price type">
          <option>Fixed</option><option>From</option>
        </select>
      </td>
      <td className="r"><input className="num" type="number" value={dur} onChange={e => setDur(e.target.value)} aria-label="Minutes" /></td>
      <td className="r"><input className="num" type="number" value={rem} onChange={e => setRem(e.target.value)} aria-label="Reminder days" /></td>
      <td>
        <input type="checkbox" checked={!!s.active} onChange={e => onSave(s, { active: e.target.checked ? 1 : 0 })} aria-label="Offered" />
        {dirty && <button className="btn btn-small btn-primary" onClick={() => onSave(s, { price: Number(price), duration_min: Number(dur), remind_after_days: Number(rem) })}>Save {rupees(Number(price))}</button>}
      </td>
    </tr>
  );
}

function AddService({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: '', category: '', for_whom: 'All', price: '', price_type: 'Fixed' });
  const [error, setError] = useState('');
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/services', { method: 'POST', body: { ...f, price: Number(f.price) } });
      toast(`${f.name} added. Every stylist can do it until you change that in Staff.`);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <form className="card form-row" onSubmit={save}>
      <label>Name<input required value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
      <label>Category<input required value={f.category} onChange={e => setF({ ...f, category: e.target.value })} placeholder="For example: Face care" /></label>
      <label>For<select value={f.for_whom} onChange={e => setF({ ...f, for_whom: e.target.value })}><option>All</option><option>Men</option><option>Women</option></select></label>
      <label>Price<input required type="number" min={0} value={f.price} onChange={e => setF({ ...f, price: e.target.value })} /></label>
      <label>Type<select value={f.price_type} onChange={e => setF({ ...f, price_type: e.target.value })}><option>Fixed</option><option>From</option></select></label>
      <button className="btn btn-primary">Add service</button>
      <button type="button" className="btn btn-quiet" onClick={onDone}>Cancel</button>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}
