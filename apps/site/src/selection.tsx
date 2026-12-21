import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type Service, type Info } from './api';

// The services a visitor has picked, shared between the menu and the booking page.
type Ctx = {
  services: Service[];
  info: Info | null;
  picked: number[];
  toggle: (id: number) => void;
  clear: () => void;
  replace: (ids: number[]) => void;
};

const SelectionContext = createContext<Ctx | null>(null);
const KEY = 'ev-picked';

function load(): number[] {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function SelectionProvider({ children }: { children: ReactNode }) {
  const [services, setServices] = useState<Service[]>([]);
  const [info, setInfo] = useState<Info | null>(null);
  const [picked, setPicked] = useState<number[]>(load);

  useEffect(() => {
    api<Service[]>('/services').then(setServices).catch(() => setServices([]));
    api<Info>('/info').then(setInfo).catch(() => setInfo(null));
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(picked));
    } catch {
      /* private mode: keep it in memory */
    }
  }, [picked]);

  const toggle = (id: number) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  const clear = () => setPicked([]);
  const replace = (ids: number[]) => setPicked(ids);

  return <SelectionContext.Provider value={{ services, info, picked, toggle, clear, replace }}>{children}</SelectionContext.Provider>;
}

export function useSelection() {
  const ctx = useContext(SelectionContext);
  if (!ctx) throw new Error('SelectionProvider missing');
  const chosen = ctx.services.filter(s => ctx.picked.includes(s.id));
  const total = chosen.reduce((n, s) => n + s.price, 0);
  const minutes = chosen.reduce((n, s) => n + s.duration_min, 0);
  const hasFrom = chosen.some(s => s.price_type === 'From');
  return { ...ctx, chosen, total, minutes, hasFrom };
}
