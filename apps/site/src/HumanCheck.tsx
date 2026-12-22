import { useEffect, useRef } from 'react';

// Cloudflare Turnstile: usually passes by itself, sometimes asks for one tap. The server checks the token (api/src/turnstile.ts).
type Turnstile = {
  render(el: HTMLElement, o: { sitekey: string; action: string; theme: 'dark'; callback(token: string): void; 'expired-callback'(): void; 'error-callback'(): void }): string;
  remove(id: string): void;
};
declare global { interface Window { turnstile?: Turnstile } }

let loading: Promise<Turnstile> | undefined;
function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile did not start')));
    s.onerror = () => { loading = undefined; reject(new Error('Turnstile did not load')); };
    document.head.append(s);
  });
  return loading;
}

export function HumanCheck({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    let id: string | undefined;
    const none = () => onToken('');
    none();
    loadTurnstile().then(t => {
      if (live && box.current) id = t.render(box.current, { sitekey: siteKey, action: 'booking', theme: 'dark', callback: onToken, 'expired-callback': none, 'error-callback': none });
    }).catch(none);
    return () => { live = false; if (id) window.turnstile?.remove(id); };
  }, [siteKey, onToken]);
  return <div ref={box} className="human-check" />;
}
