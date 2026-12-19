import { useState } from 'react';
import { api, mediaUrl, niceDate, WEEKDAYS, type Service, type Staff } from '../api';
import { ErrorText, Page, toast, useLoad } from '../ui';

// The owner adds stylists with a name and photo; they show on the booking website.
export function StaffPage() {
  const { data, error, reload } = useLoad<Staff[]>('/staff');
  const services = useLoad<Service[]>('/services').data ?? [];
  const [editing, setEditing] = useState<number | null>(null);

  async function add() {
    const r = await api<{ id: number }>('/staff', { method: 'POST', body: { name: 'New stylist' } });
    toast('Stylist added. Set the name, photo and hours.');
    await reload();
    setEditing(r.id);
  }

  return (
    <Page title="Staff" actions={<button className="btn btn-primary" onClick={add}>Add stylist</button>}>
      <ErrorText>{error}</ErrorText>
      <div className="staff-grid">
        {(data ?? []).map(s =>
          editing === s.id ? (
            <StaffEditor key={s.id} s={s} services={services} onDone={() => { setEditing(null); reload(); }} />
          ) : (
            <section key={s.id} className={`card staff-card${s.active ? '' : ' inactive'}`}>
              <img src={mediaUrl(s.photo_key)} alt={`Photo of ${s.name}`} width={96} height={96} />
              <div>
                <h2>{s.name}</h2>
                <p className="muted">{s.role ?? 'No title'}{s.active ? '' : ', not shown on the website'}</p>
                <p className="small">Works {s.hours.map(h => WEEKDAYS[h.weekday]).join(', ') || 'no days set'}</p>
                <p className="small muted">{s.service_ids.length} of {services.length} services{s.leaves.length ? `, leave on ${s.leaves.map(d => niceDate(d, false)).join(', ')}` : ''}</p>
                <button className="btn btn-small" onClick={() => setEditing(s.id)}>Edit</button>
              </div>
            </section>
          ),
        )}
      </div>
    </Page>
  );
}

function StaffEditor({ s, services, onDone }: { s: Staff; services: Service[]; onDone: () => void }) {
  const [f, setF] = useState({ name: s.name, role: s.role ?? '', phone: s.phone ?? '', color: s.color, active: !!s.active });
  const [hours, setHours] = useState(() => WEEKDAYS.map((_, wd) => {
    const h = s.hours.find(x => x.weekday === wd);
    return { on: !!h, start: h?.start ?? '09:00', end: h?.end ?? '21:00' };
  }));
  const [svc, setSvc] = useState<number[]>(s.service_ids);
  const [leaves, setLeaves] = useState<string[]>(s.leaves);
  const [leaveDate, setLeaveDate] = useState('');
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState(s.photo_key);

  const categories = [...new Set(services.map(x => x.category))];

  async function uploadPhoto(file: File) {
    try {
      const r = await api<{ photo_key: string }>(`/staff/${s.id}/photo`, { method: 'POST', raw: await shrink(file) });
      setPhoto(r.photo_key);
      toast('Photo updated.');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function save() {
    setError('');
    try {
      await api(`/staff/${s.id}`, {
        method: 'PUT',
        body: { ...f, hours: hours.map((h, wd) => ({ ...h, weekday: wd })).filter(h => h.on), service_ids: svc, leaves },
      });
      toast(`${f.name} saved.`);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="card staff-editor">
      <div className="form-cols">
        <div className="form-grid">
          <div className="photo-row">
            <img src={mediaUrl(photo)} alt="" width={96} height={96} />
            <label className="btn btn-small">Change photo<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => e.target.files?.[0] && uploadPhoto(e.target.files[0])} /></label>
          </div>
          <label>Name<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
          <label>Title on the website<input value={f.role} onChange={e => setF({ ...f, role: e.target.value })} placeholder="For example: Senior stylist" /></label>
          <label>Phone<input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} inputMode="numeric" /></label>
          <label>Colour in the calendar<input type="color" value={f.color} onChange={e => setF({ ...f, color: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} />Working here (shown on the website)</label>
        </div>
        <div>
          <h3>Working hours</h3>
          <table className="table compact">
            <tbody>
              {hours.map((h, wd) => (
                <tr key={wd}>
                  <td><label className="check"><input type="checkbox" checked={h.on} onChange={e => setHours(hs => hs.map((x, i) => (i === wd ? { ...x, on: e.target.checked } : x)))} />{WEEKDAYS[wd]}</label></td>
                  <td>{h.on ? <><input type="time" value={h.start} onChange={e => setHours(hs => hs.map((x, i) => (i === wd ? { ...x, start: e.target.value } : x)))} /> to <input type="time" value={h.end} onChange={e => setHours(hs => hs.map((x, i) => (i === wd ? { ...x, end: e.target.value } : x)))} /></> : <span className="muted">Weekly off</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Leave days</h3>
          <div className="row">
            <input type="date" value={leaveDate} onChange={e => setLeaveDate(e.target.value)} />
            <button className="btn btn-small" onClick={() => { if (leaveDate && !leaves.includes(leaveDate)) setLeaves([...leaves, leaveDate].sort()); setLeaveDate(''); }}>Add leave</button>
          </div>
          <ul className="chips">{leaves.map(d => <li key={d}>{niceDate(d)}<button className="link" onClick={() => { setLeaves(ls => ls.filter(x => x !== d)); toast(`Removed leave on ${niceDate(d)}. Save to keep it.`, { undo: () => setLeaves(ls => (ls.includes(d) ? ls : [...ls, d].sort())) }); }}>Remove</button></li>)}</ul>
        </div>
      </div>
      <h3>Services {f.name} does</h3>
      <div className="svc-cats">
        {categories.map(cat => {
          const ids = services.filter(x => x.category === cat).map(x => x.id);
          const all = ids.every(id => svc.includes(id));
          return (
            <label key={cat} className="check">
              <input type="checkbox" checked={all} onChange={e => setSvc(cur => (e.target.checked ? [...new Set([...cur, ...ids])] : cur.filter(id => !ids.includes(id))))} />
              {cat} <span className="muted small">({ids.filter(id => svc.includes(id)).length}/{ids.length})</span>
            </label>
          );
        })}
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="row"><button className="btn btn-primary" onClick={save}>Save stylist</button><button className="btn btn-quiet" onClick={onDone}>Cancel</button></div>
    </section>
  );
}

// Phone photos are large; resize to a 600 px square-ish JPEG before upload.
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 600 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not read the photo'))), 'image/jpeg', 0.85));
}
