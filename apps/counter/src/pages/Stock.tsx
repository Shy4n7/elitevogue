import { useState } from 'react';
import { api, rupees, type Product } from '../api';
import { ErrorText, Page, toast, useLoad } from '../ui';

// Retail stock. Selling on a bill reduces it; deliveries are added here.
export function Stock() {
  const { data, error, reload } = useLoad<Product[]>('/products');
  const [adding, setAdding] = useState(false);
  return (
    <Page title="Stock" actions={<button className="btn btn-primary" onClick={() => setAdding(true)}>Add product</button>}>
      <p className="banner">Demo products. Replace them with the salon's real list and opening stock.</p>
      {adding && <AddProduct onDone={() => { setAdding(false); reload(); }} />}
      <ErrorText>{error}</ErrorText>
      <table className="table">
        <thead><tr><th>Product</th><th className="r">Price</th><th className="r">In stock</th><th className="r">Alert at</th><th>Add delivery or correct count</th></tr></thead>
        <tbody>{(data ?? []).map(p => <ProductRow key={p.id} p={p} onChange={reload} />)}</tbody>
      </table>
    </Page>
  );
}

function ProductRow({ p, onChange }: { p: Product; onChange: () => void }) {
  const [qty, setQty] = useState('');
  async function move(reason: 'stock-in' | 'correction') {
    const n = Number(qty);
    if (!n) return;
    try {
      await api(`/products/${p.id}/stock`, { method: 'POST', body: { qty: n, reason } });
      toast(reason === 'stock-in' ? `Added ${n} to ${p.name}.` : `Corrected ${p.name} by ${n}.`);
      setQty('');
      onChange();
    } catch (e) {
      toast((e as Error).message);
    }
  }
  const low = p.stock_qty <= p.low_stock_at;
  return (
    <tr className={low ? 'flagged' : ''}>
      <td>{p.name}<div className="muted small">{p.brand}</div></td>
      <td className="r">{rupees(p.price)}</td>
      <td className={`r${low ? ' warn' : ''}`}><strong>{p.stock_qty}</strong></td>
      <td className="r">{p.low_stock_at}</td>
      <td>
        <div className="row">
          <input className="num" type="number" value={qty} onChange={e => setQty(e.target.value)} placeholder="Qty" aria-label={`Quantity for ${p.name}`} />
          <button className="btn btn-small" onClick={() => move('stock-in')} disabled={!Number(qty)}>Add delivery</button>
          <button className="btn btn-small btn-quiet" onClick={() => move('correction')} disabled={!Number(qty)}>Correct count</button>
        </div>
      </td>
    </tr>
  );
}

function AddProduct({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: '', brand: '', price: '', stock_qty: '', low_stock_at: '3' });
  const [error, setError] = useState('');
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/products', { method: 'POST', body: { ...f, price: Number(f.price), stock_qty: Number(f.stock_qty || 0), low_stock_at: Number(f.low_stock_at) } });
      toast(`${f.name} added.`);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <form className="card form-row" onSubmit={save}>
      <label>Name<input required value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
      <label>Brand<input value={f.brand} onChange={e => setF({ ...f, brand: e.target.value })} /></label>
      <label>Price<input required type="number" min={0} value={f.price} onChange={e => setF({ ...f, price: e.target.value })} /></label>
      <label>Opening stock<input type="number" min={0} value={f.stock_qty} onChange={e => setF({ ...f, stock_qty: e.target.value })} /></label>
      <label>Alert at<input type="number" min={0} value={f.low_stock_at} onChange={e => setF({ ...f, low_stock_at: e.target.value })} /></label>
      <button className="btn btn-primary">Add product</button>
      <button type="button" className="btn btn-quiet" onClick={onDone}>Cancel</button>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}
