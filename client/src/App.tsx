import { useEffect, useState } from 'react';
import { api } from './api';
import type { Me } from './api';
import { Auth } from './Auth';
import { Lobby } from './Lobby';
import { Game } from './Game';

function route() { const m = location.hash.match(/^#\/welt\/(\d+)/); return m ? Number(m[1]) : null; }

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [world, setWorld] = useState<number | null>(route());
  useEffect(() => { api<Me | null>('GET', '/api/me').then(setMe).catch(() => setMe(null)); }, []);
  useEffect(() => { const f = () => setWorld(route()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const open = (id: number | null) => { location.hash = id ? `#/welt/${id}` : ''; setWorld(id); };
  const logout = async () => { await api('POST', '/api/logout'); setMe(null); open(null); };

  // a newer version is online: offer a reload (pages stay open for hours during a game)
  const [update, setUpdate] = useState(false);
  useEffect(() => {
    const mine = [...document.querySelectorAll('script[src]')].map(s => (s as HTMLScriptElement).src.match(/(index-[^/]+\.js)$/)?.[1]).find(Boolean);
    if (!mine) return;
    const check = () => fetch('/api/health', { cache: 'no-store' }).then(r => r.json()).then(h => { if (h.version && h.version !== mine) setUpdate(true); }).catch(() => {});
    const t = setInterval(check, 60_000); check();
    return () => clearInterval(t);
  }, []);
  const banner = update ? <div className="updatebar">Neue Version von Völkersturm ist da. <button className="btn-gold" onClick={() => location.reload()}>Jetzt neu laden</button></div> : null;

  if (me === undefined) return <div className="loading">Lade …</div>;
  if (!me) return <>{banner}<Auth onLogin={setMe} /></>;
  if (world) return <>{banner}<Game id={world} me={me} onBack={() => open(null)} /></>;
  return <>{banner}<Lobby me={me} onOpen={open} onLogout={logout} /></>;
}
