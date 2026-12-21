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

  if (me === undefined) return <div className="loading">Lade …</div>;
  if (!me) return <Auth onLogin={setMe} />;
  if (world) return <Game id={world} me={me} onBack={() => open(null)} />;
  return <Lobby me={me} onOpen={open} onLogout={logout} />;
}
