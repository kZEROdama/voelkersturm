import { useEffect, useRef, useState } from 'react';
import { MAP } from '../../shared/map';

const NAMES = Object.values(MAP).map(m => m.name);

export interface DropKing { capital: string; realm: string; color: string; me: boolean; cpu: boolean }

/**
 * The draw at the start: for every realm the country names spin like a wheel of fortune, stop on its capital,
 * the globe turns there and the king's crown drops onto the land. The other realms come first, the own one last.
 */
export function KingDrop({ kings, onFocus, onDone }: { kings: DropKing[]; onFocus: (id: string) => void; onDone: () => void }) {
  const [i, setI] = useState(0);
  const [name, setName] = useState(NAMES[0]);
  const [phase, setPhase] = useState<'spin' | 'drop' | 'done'>('spin');
  const [landed, setLanded] = useState<DropKing[]>([]);
  const timers = useRef<number[]>([]);
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  const k = kings[i];
  useEffect(() => {
    clear();
    const own = k.me;
    // others quickly, the own realm with a longer spin
    const steps = own ? 22 : 11, grow = own ? 1.09 : 1.12;
    let t = 0, step = 45;
    for (let s = 0; s < steps; s++) {
      t += step; step *= grow;
      const last = s === steps - 1;
      timers.current.push(window.setTimeout(() => setName(last ? MAP[k.capital].name : NAMES[Math.floor(Math.random() * NAMES.length)]), t));
    }
    timers.current.push(window.setTimeout(() => { onFocus(k.capital); setPhase('drop'); }, t + 350));
    timers.current.push(window.setTimeout(() => {
      setLanded(l => [...l, k]);
      if (i < kings.length - 1) { setPhase('spin'); setI(i + 1); }
      else { setPhase('done'); timers.current.push(window.setTimeout(onDone, 12000)); }
    }, t + (own ? 1900 : 1500)));
    return clear;
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  const skip = () => { clear(); const me = kings.find(x => x.me); if (me) onFocus(me.capital); onDone(); };
  return (
    <div className={'kingdrop ' + phase} role="dialog" aria-label="Auslosung der Startländer">
      {phase === 'spin' && <div className="kd-lot">
        <small>Auslosung {i + 1} von {kings.length}</small>
        <span className="kd-who" style={{ color: k.color }}>{k.me ? 'Dein Reich' : k.realm}{k.cpu ? ' 🤖' : ''}</span>
        <b>{name}</b>
      </div>}
      {phase !== 'spin' && <div key={i} className="kd-crown" style={{ ['--c' as string]: k.color }}><span className="kd-dust" /><span className="kd-king">👑</span>
        {phase === 'drop' && <span className="kd-tag" style={{ borderColor: k.color }}>{k.me ? 'Du' : k.realm}</span>}</div>}
      {landed.length > 0 && <ul className="kd-list">{landed.map(x => <li key={x.realm}><span className="dot" style={{ background: x.color }} />{x.me ? <b>{x.realm}</b> : x.realm} · {MAP[x.capital].name}</li>)}</ul>}
      {phase === 'done' && <div className="kd-text">
        <b>Das Los ist gefallen!</b>
        <span>Dein König landet in <b>{MAP[k.capital].name}</b>. Rechts oben siehst du, wo die anderen Reiche beginnen.</span>
        <button className="btn-gold" onClick={onDone}>Los geht’s</button>
      </div>}
      {phase !== 'done' && <button className="link kd-skip" onClick={skip}>Überspringen</button>}
    </div>
  );
}
