import { useEffect, useRef, useState } from 'react';
import { MAP } from '../../shared/map';

const NAMES = Object.values(MAP).map(m => m.name);

/**
 * The draw at the start: country names spin like a lottery, slow down and stop on the own capital,
 * the globe turns there and a king's crown drops onto the land.
 */
export function KingDrop({ capital, realm, color, onFocus, onDone }: { capital: string; realm: string; color: string; onFocus: () => void; onDone: () => void }) {
  const [name, setName] = useState(NAMES[0]);
  const [phase, setPhase] = useState<'spin' | 'drop' | 'done'>('spin');
  const timers = useRef<number[]>([]);
  useEffect(() => {
    // the names tick slower and slower, like a wheel of fortune
    let t = 0, step = 45;
    for (let i = 0; i < 22; i++) {
      t += step; step *= 1.09;
      const last = i === 21;
      timers.current.push(window.setTimeout(() => setName(last ? MAP[capital].name : NAMES[Math.floor(Math.random() * NAMES.length)]), t));
    }
    timers.current.push(window.setTimeout(() => { onFocus(); setPhase('drop'); }, t + 450));
    timers.current.push(window.setTimeout(() => setPhase('done'), t + 1900));
    timers.current.push(window.setTimeout(onDone, t + 9000));
    return () => timers.current.forEach(clearTimeout);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={'kingdrop ' + phase} role="dialog" aria-label="Auslosung deines Startlands">
      {phase === 'spin' && <div className="kd-lot"><small>Auslosung deines Startlands</small><b>{name}</b></div>}
      {phase !== 'spin' && <div className="kd-crown" style={{ ['--c' as string]: color }}><span className="kd-dust" /><span className="kd-king">👑</span></div>}
      {phase === 'done' && <div className="kd-text">
        <b>Das Los ist gefallen!</b>
        <span>Der König von <span style={{ color }}>{realm}</span> landet in <b>{MAP[capital].name}</b>.</span>
        <button className="btn-gold" onClick={onDone}>Los geht’s</button>
      </div>}
      {phase === 'spin' && <button className="link kd-skip" onClick={() => { timers.current.forEach(clearTimeout); onFocus(); onDone(); }}>Überspringen</button>}
    </div>
  );
}
