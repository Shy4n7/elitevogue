import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, rupees, todayIst, addDays, isQueued, customerRef, type Queued, type Bill, type BillItem, type Customer, type Product, type Service, type Staff } from '../api';
import { CustomerPicker, ErrorText, Page, toast, useLoad, useSubmitOnce } from '../ui';

// price is '' while the price box is empty, so a cleared box is not saved as a free service.
type Line = Omit<BillItem, 'price'> & { price: number | ''; key: number; list_price: number; price_type?: string };
let nextKey = 1;

// New bill, or editing a saved one (/bills/:id/edit). Bills go to the customer on WhatsApp; nothing is printed.
export function NewBill() {
  const { id: editId } = useParams();
  const [params] = useSearchParams();
  const appointmentId = params.get('appointment');
  const navigate = useNavigate();
  const services = useLoad<Service[]>('/services').data ?? [];
  const products = useLoad<Product[]>('/products').data ?? [];
  const staff = (useLoad<Staff[]>('/staff').data ?? []).filter(s => s.active);

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [defaultStaff, setDefaultStaff] = useState<number | ''>('');
  const [discount, setDiscount] = useState('');
  const [mode, setMode] = useState<'cash' | 'upi' | 'card' | ''>('');
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'services' | 'products'>('services');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [billNo, setBillNo] = useState('');
  const [forWhom, setForWhom] = useState<'Men' | 'Women' | 'All'>('All');
  // Next session: suggested from the shortest reminder interval on the bill until the biller changes it.
  const [nextVisit, setNextVisit] = useState('');
  const [nextTouched, setNextTouched] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const linesRef = useRef<HTMLUListElement>(null);
  const lineCount = useRef(0);
  useEffect(() => {
    if (customer?.gender) setForWhom(customer.gender === 'F' ? 'Women' : 'Men');
    if (customer && !editId) searchRef.current?.focus();
  }, [customer?.id]);

  // Fill from a booking or from the bill being edited.
  useEffect(() => {
    if (!services.length) return;
    if (appointmentId) {
      api<any>(`/appointments/${appointmentId}`).then(a => {
        setCustomer(a.customer);
        setDefaultStaff(a.staff_id);
        setLines(a.services.map((s: any) => {
          const sv = services.find(x => x.id === s.service_id);
          return { key: nextKey++, kind: 'service', service_id: s.service_id, name: s.name, staff_id: a.staff_id, qty: 1, price: s.price, list_price: sv?.price ?? s.price, price_type: sv?.price_type };
        }));
      }).catch(e => setError(e.message));
    }
    if (editId) {
      api<Bill>(`/bills/${editId}`).then(b => {
        setBillNo(b.bill_no);
        setCustomer({ id: b.customer_id, name: b.customer, phone: b.phone } as Customer);
        setDiscount(b.discount ? String(b.discount) : '');
        setMode(b.payment_mode as 'cash');
        setNextVisit(b.next_visit ?? '');
        setNextTouched(true);
        setLines((b.items ?? []).map(it => ({ ...it, key: nextKey++, list_price: it.price })));
      }).catch(e => setError(e.message));
    }
  }, [appointmentId, editId, services.length]);

  useEffect(() => {
    if (lines.length > lineCount.current) linesRef.current?.scrollTo({ top: linesRef.current.scrollHeight });
    lineCount.current = lines.length;
  }, [lines.length]);

  const subtotal = lines.reduce((n, l) => n + l.qty * (Number(l.price) || 0), 0);
  const disc = Number(discount) || 0;
  const discError = disc < 0 ? 'The discount cannot be below zero.' : disc > subtotal ? `The discount is more than the bill (${rupees(subtotal)}).` : '';
  const total = Math.max(0, subtotal - disc);
  const submit = useSubmitOnce();
  // A save error is about the bill as it was; once the biller changes it, the message goes.
  useEffect(() => setError(''), [lines, discount, mode, customer]);

  const suggestedNext = useMemo(() => {
    const days = lines.filter(l => l.kind === 'service').map(l => services.find(s => s.id === l.service_id)?.remind_after_days).filter((d): d is number => !!d);
    return days.length ? addDays(todayIst(), Math.min(...days)) : '';
  }, [lines, services]);
  const next = nextTouched ? nextVisit : suggestedNext;

  const matches = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (tab === 'services') {
      const list = services.filter(s => s.active && (forWhom === 'All' || s.for_whom === forWhom || s.for_whom === 'All') && (!term || `${s.name} ${s.category}`.toLowerCase().includes(term)));
      return list.slice(0, term ? 40 : 18);
    }
    return products.filter(p => p.active && (!term || `${p.name} ${p.brand ?? ''}`.toLowerCase().includes(term)));
  }, [q, tab, services, products, forWhom]);

  function addService(s: Service) {
    setLines(ls => [...ls, { key: nextKey++, kind: 'service', service_id: s.id, name: s.name, staff_id: defaultStaff || null, qty: 1, price: s.price, list_price: s.price, price_type: s.price_type }]);
    setQ('');
  }
  function addProduct(p: Product) {
    setLines(ls => {
      const existing = ls.find(l => l.kind === 'product' && l.product_id === p.id);
      if (existing) return ls.map(l => (l === existing ? { ...l, qty: l.qty + 1 } : l));
      return [...ls, { key: nextKey++, kind: 'product', product_id: p.id, name: p.name, qty: 1, price: p.price, list_price: p.price }];
    });
    setQ('');
  }
  const update = (key: number, patch: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)));
  function remove(key: number) {
    const at = lines.findIndex(l => l.key === key);
    const line = lines[at];
    if (!line) return;
    setLines(ls => ls.filter(l => l.key !== key));
    toast(`Removed ${line.name}.`, { undo: () => setLines(ls => (ls.some(l => l.key === key) ? ls : [...ls.slice(0, at), line, ...ls.slice(at)])) });
  }

  async function save() {
    setError('');
    if (!customer) return setError('Pick the customer first.');
    if (!lines.length) return setError('Add at least one service or product.');
    if (!mode) return setError('Pick how the customer paid: cash, UPI or card.');
    const unpriced = lines.find(l => l.price === '');
    if (unpriced) return setError(`Enter the price for ${unpriced.name}.`);
    if (discError) return setError(discError);
    setSaving(true);
    const items = lines.map(l => ({ kind: l.kind, service_id: l.service_id, product_id: l.product_id, staff_id: l.staff_id || undefined, qty: l.qty, price: Number(l.price) }));
    try {
      const offlineLabel = `${editId ? `Edit to bill ${billNo}` : 'Bill'} for ${customer.name}, ${rupees(total)}`;
      const bill = await submit(once => (editId
        ? api<Bill | Queued>(`/bills/${editId}`, { method: 'PUT', body: { items, discount: disc, payment_mode: mode, next_visit: next || null }, offlineLabel, once })
        : api<Bill | Queued>('/bills', { method: 'POST', body: { ...customerRef(customer), appointment_id: appointmentId ? Number(appointmentId) : undefined, items, discount: disc, payment_mode: mode, next_visit: next || null }, offlineLabel, once })));
      if (!bill) return;
      if (isQueued(bill)) {
        toast('No internet. The bill is saved on this PC and goes out on WhatsApp when the internet is back.');
        return navigate('/bills');
      }
      toast(editId ? `Bill ${bill.bill_no} updated. The change is marked in bill history.` : `Bill ${bill.bill_no} saved and sent on WhatsApp.`);
      navigate(`/bills/${bill.id}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Page title={editId ? `Edit bill ${billNo}` : 'New bill'}>
      {editId && <p className="banner">Edits are saved with the time and the old values, and the bill is highlighted in bill history.</p>}
      <div className="bill-grid">
        <div className="stack">
          <section className="card">
            <h2>Customer</h2>
            {editId ? <p><strong>{customer?.name}</strong> <span className="muted">{customer?.phone}</span></p> : <CustomerPicker value={customer} onChange={setCustomer} />}
          </section>

          <section className="card">
            <div className="row spread">
              <div className="tabs" role="tablist">
                <button role="tab" aria-selected={tab === 'services'} className={tab === 'services' ? 'on' : ''} onClick={() => setTab('services')}>Services</button>
                <button role="tab" aria-selected={tab === 'products'} className={tab === 'products' ? 'on' : ''} onClick={() => setTab('products')}>Products</button>
              </div>
              {tab === 'services' && (
                <label className="inline">Stylist for new lines
                  <select value={defaultStaff} onChange={e => setDefaultStaff(e.target.value ? Number(e.target.value) : '')}>
                    <option value="">Choose</option>
                    {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              )}
            </div>
            {tab === 'services' && (
              <div className="tabs for-whom" role="radiogroup" aria-label="Services for">
                {(['Men', 'Women', 'All'] as const).map(w => (
                  <button key={w} role="radio" aria-checked={forWhom === w} className={forWhom === w ? 'on' : ''} onClick={() => setForWhom(w)}>{w}</button>
                ))}
              </div>
            )}
            <input
              ref={searchRef} className="search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search" aria-describedby="search-hint"
              placeholder={tab === 'services' ? 'Search services, for example "facial" or "cut"' : 'Search products'}
              onKeyDown={e => {
                if (e.key === 'Escape') return setQ('');
                if (e.key !== 'Enter' || !q.trim() || !matches.length) return;
                e.preventDefault();
                if (tab === 'services') addService(matches[0] as Service);
                else if ((matches[0] as Product).stock_qty > 0) addProduct(matches[0] as Product);
              }}
            />
            <p id="search-hint" className="search-hint">{q.trim() && matches.length ? <>Press Enter to add <strong>{matches[0].name}</strong></> : 'Type to search, then press Enter to add the first match.'}</p>
            <div className="pick-grid">
              {tab === 'services'
                ? (matches as Service[]).map(s => (
                    <button key={s.id} className="pick" onClick={() => addService(s)}>
                      <span>{s.name}</span>
                      <span className="muted small">{s.category}</span>
                      <strong>{s.price_type === 'From' ? 'from ' : ''}{rupees(s.price)}</strong>
                    </button>
                  ))
                : (matches as Product[]).map(p => (
                    <button key={p.id} className="pick" onClick={() => addProduct(p)} disabled={p.stock_qty <= 0}>
                      <span>{p.name}</span>
                      <span className={`small ${p.stock_qty <= p.low_stock_at ? 'warn' : 'muted'}`}>{p.stock_qty} in stock</span>
                      <strong>{rupees(p.price)}</strong>
                    </button>
                  ))}
            </div>
          </section>
        </div>

        <section className="card bill-summary">
          <h2>Bill{lines.length > 0 && <span className="muted bill-count"> {lines.length} {lines.length === 1 ? 'item' : 'items'}</span>}</h2>
          {lines.length === 0 && <p className="muted">Tap services or products to add them.</p>}
          <ul className="lines" ref={linesRef}>
            {lines.map(l => (
              <li key={l.key}>
                <div className="line-top">
                  <strong>{l.name}</strong>
                  <button className="link line-remove" onClick={() => remove(l.key)} aria-label={`Remove ${l.name}`}>Remove</button>
                </div>
                <div className="line-fields">
                  {l.kind === 'service' ? (
                    <select value={l.staff_id ?? ''} onChange={e => update(l.key, { staff_id: e.target.value ? Number(e.target.value) : null })} aria-label="Stylist">
                      <option value="">Stylist</option>
                      {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  ) : (
                    <label className="inline">Qty<input type="number" min={1} value={l.qty} onChange={e => update(l.key, { qty: Math.max(1, Number(e.target.value)) })} className="num" /></label>
                  )}
                  <label className="inline">₹<input type="number" min={0} value={l.price} onChange={e => update(l.key, { price: e.target.value === '' ? '' : Number(e.target.value) })} className={`num${Number(l.price) !== l.list_price ? ' changed' : ''}`} aria-label="Price" /></label>
                </div>
                {l.price_type === 'From' && <p className="hint">Starting price. Enter the final price.</p>}
                {Number(l.price) !== l.list_price && <p className="hint">Menu price {rupees(l.list_price)}. This change is recorded.</p>}
              </li>
            ))}
          </ul>

          <dl className="totals">
            <dt>Subtotal</dt><dd>{rupees(subtotal)}</dd>
            <dt><label htmlFor="disc">Discount</label></dt>
            <dd><input id="disc" type="number" min={0} className={`num${discError ? ' bad' : ''}`} value={discount} onChange={e => setDiscount(e.target.value)} placeholder="0" aria-invalid={!!discError} aria-describedby="disc-error" /></dd>
            {discError && <dd id="disc-error" className="field-error">{discError}</dd>}
            <dt><label htmlFor="next-visit">Next session</label></dt>
            <dd><input id="next-visit" type="date" min={addDays(todayIst(), 1)} value={next} onChange={e => { setNextTouched(true); setNextVisit(e.target.value); }} /></dd>
            <dd className="field-hint">{next ? 'On the WhatsApp bill. A reminder goes out that day.' : 'No next session on this bill.'}</dd>
            <dt className="grand">Total</dt><dd className="grand">{rupees(total)}</dd>
          </dl>

          <div className="modes" role="radiogroup" aria-label="Paid by">
            {(['cash', 'upi', 'card'] as const).map(m => (
              <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m === 'upi' ? 'UPI' : m[0].toUpperCase() + m.slice(1)}</button>
            ))}
          </div>
          <ErrorText>{error}</ErrorText>
          <button className="btn btn-primary btn-wide" onClick={save} disabled={saving || !!discError}>
            {saving ? 'Saving...' : editId ? 'Save changes' : `Save and send on WhatsApp, ${rupees(total)}`}
          </button>
          {customer && !customer.whatsapp_opt_in && !editId && <p className="hint">This customer has not agreed to WhatsApp messages, so the bill will be saved but not sent.</p>}
        </section>
      </div>
    </Page>
  );
}
