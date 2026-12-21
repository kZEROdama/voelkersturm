import { useState } from 'react';
import type { View } from './api';
import { PC_BUY, PC_LIMIT, PC_SELL, MARKET_BAND, MARKET_DURATIONS, MARKET_SLOTS, RES, RES_ICON, RES_LABEL, dealScore } from '../../shared/rules';
import type { Res } from '../../shared/rules';
import { fmt } from './util';

const px = (n: number) => n.toFixed(2).replace('.', ',');
const scoreColor = (s: number) => s >= 8 ? '#6fcf7f' : s >= 4 ? '#e8a33d' : '#e05a4f';

function Dots({ score }: { score: number }) {
  return <span className="dots" role="img" aria-label={`Deal-Wert ${score} von 10`}>{Array.from({ length: 10 }, (_, i) => <i key={i} style={i < score ? { background: scoreColor(score) } : undefined} />)}</span>;
}

function Spark({ h }: { h: number[] }) {
  const lo = Math.min(...h), hi = Math.max(...h), span = hi - lo || 1;
  const pts = h.length < 2 ? '0,20 200,20' : h.map((v, i) => `${(i * 200 / (h.length - 1)).toFixed(1)},${(36 - (v - lo) / span * 32).toFixed(1)}`).join(' ');
  return <svg viewBox="0 0 200 40" className="spark" aria-hidden="true"><polyline points={pts} fill="none" stroke="#d4a84b" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>;
}

export function Market({ view, post }: { view: View; post: (url: string, body?: unknown) => Promise<boolean> }) {
  const me = view.me;
  const { offers, prices, trades } = view.market;
  const name = (pid: string) => view.players.find(p => p.id === pid)?.realm ?? '?';
  const running = view.world.status === 'running' && me && !me.out;
  const [give, setGive] = useState<Res>('holz');
  const [want, setWant] = useState<Res>('gold');
  const [gn, setGn] = useState(500);
  const [wn, setWn] = useState<number | null>(null);
  const [vis, setVis] = useState('all');
  const [rounds, setRounds] = useState(4);

  const fair = Math.max(1, Math.round(gn * prices[give].course / prices[want].course));
  const wantN = wn ?? fair;
  const ratio = (wantN * prices[want].course) / Math.max(1, gn * prices[give].course);
  const score = dealScore(ratio);
  const inBand = ratio >= MARKET_BAND[0] && ratio <= MARKET_BAND[1];
  const verdict = Math.abs(ratio - 1) <= 0.02 ? 'Fair zum Kurs, wird schnell angenommen.' : ratio > 1 ? `${Math.round((ratio - 1) * 100)} % über dem Kurs: gut für dich, aber wer nimmt es an?` : `${Math.round((1 - ratio) * 100)} % unter dem Kurs: ein Schnäppchen für andere.`;
  const mineCount = offers.filter(o => o.owner === me?.id).length;
  const others = view.players.filter(p => !p.out && p.id !== me?.id);
  const visLabel = (v: string) => v === 'all' ? 'Öffentlich' : v.startsWith('ally:') ? 'Allianz' : v === me?.id ? 'Nur für dich' : `Privat an ${name(v)}`;

  const publish = async () => { if (await post('market', { type: 'offer', give, gn, want, wn: wantN, vis, rounds })) setWn(null); };

  return (
    <div className="realm market">
      <section className="panel">
        <h2 className="serif">Globaler Marktplatz</h2>
        <p className="fine">Ein Marktplatz pro Welt · Spielerhandel kostenlos · die Ware liegt bis zum Abschluss in Treuhand, beide Seiten oder keine.</p>
        <div className="ticker">
          {RES.filter(r => r !== 'gold').map(r => {
            const p = prices[r];
            return <TickCard key={r} r={r} view={view} post={post} on={r === give} pick={() => { setGive(r); if (want === r) setWant('gold'); setWn(null); }} />;
          })}
        </div>
        <p className="fine">Preise in Gold pro Einheit. Der Chart zeigt die Abschlüsse zwischen Spielern; ohne Handel gilt der Grundpreis. Kaufen und Verkaufen geht sofort beim Computer, aber schlechter: Er zahlt nur {Math.round(PC_SELL * 100)} % des Kurses und verlangt {Math.round(PC_BUY * 100)} %. Waren im Wert von höchstens {fmt(PC_LIMIT)} Gold pro Runde{running ? `, noch ${fmt(Math.max(0, view.market.pcLeft))} frei` : ''}. Mit Spielern handelst du kostenlos zum Kurs.</p>
      </section>

      <section className="panel">
        <h2 className="serif">Offene Angebote</h2>
        {offers.length === 0 ? <p className="fine">Gerade gibt es keine Angebote. Mach das erste!</p> : (
          <div className="tablewrap">
            <table className="table">
              <thead><tr><th>Anbieter</th><th>Bietet</th><th>Verlangt</th><th>Kurs</th><th>Deal-Wert für dich</th><th>Läuft noch</th><th></th></tr></thead>
              <tbody>
                {offers.map(o => {
                  const own = o.owner === me?.id;
                  const r = (o.wn * prices[o.want].course) / (o.gn * prices[o.give].course), s = dealScore(r), pc = Math.round(Math.abs(r - 1) * 100);
                  const note = pc <= 2 ? 'fair zum Kurs' : r < 1 ? `${pc} % günstiger als Kurs` : `${pc} % teurer als Kurs`;
                  const enough = me ? me.stock[o.want] >= o.wn : false;
                  return (
                    <tr key={o.id} className={own ? 'mine' : ''}>
                      <td><b>{own ? 'Du' : name(o.owner)}</b><br /><span className="fine">{visLabel(o.vis)}</span></td>
                      <td>{RES_ICON[o.give]} {fmt(o.gn)} {RES_LABEL[o.give]}</td>
                      <td>{RES_ICON[o.want]} {fmt(o.wn)} {RES_LABEL[o.want]}</td>
                      <td className="fine">{px(o.wn / o.gn)} {RES_LABEL[o.want]}/{RES_LABEL[o.give]}</td>
                      <td>{own ? <span className="fine">–</span> : <><Dots score={s} /> <b>{s}</b> <span className="fine">{note}</span></>}</td>
                      <td>{o.left} {o.left === 1 ? 'Runde' : 'Runden'}</td>
                      <td>{running && (own
                        ? <button className="btn-ghost-dark" onClick={() => post('market', { type: 'cancel', id: o.id })}>Zurückziehen</button>
                        : <button className="btn-gold" disabled={!enough} title={enough ? '' : `Dir fehlen ${RES_LABEL[o.want]}`} onClick={() => post('market', { type: 'accept', id: o.id })}>Annehmen</button>)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {trades.length > 0 && <>
          <h3>Letzte Abschlüsse</h3>
          <ul className="fine">{[...trades].reverse().slice(0, 5).map((t, i) => <li key={i}>Runde {t.round}: {fmt(t.gn)} {RES_LABEL[t.give]} gegen {fmt(t.wn)} {RES_LABEL[t.want]}</li>)}</ul>
        </>}
      </section>

      {running && me && <div className="marketside">
      {running && me && (
        <section className="panel">
          <h2 className="serif">Angebot erstellen</h2>
          <p className="fine">Kostenlos · {mineCount} von {MARKET_SLOTS} Angebotsplätzen belegt</p>
          <div className="offerform">
            <label>Ich biete
              <span className="recruit"><input type="number" min={1} max={me.stock[give]} value={gn} onChange={e => { setGn(Math.max(0, Math.floor(Number(e.target.value)))); setWn(null); }} />
                <select value={give} onChange={e => { const r = e.target.value as Res; setGive(r); if (r === want) setWant(r === 'gold' ? 'holz' : 'gold'); setWn(null); }}>{RES.map(r => <option key={r} value={r}>{RES_LABEL[r]}</option>)}</select></span>
              <span className="fine">Im Lager: {fmt(me.stock[give])}</span>
            </label>
            <label>Ich verlange
              <span className="recruit"><input type="number" min={1} value={wantN} onChange={e => setWn(Math.max(0, Math.floor(Number(e.target.value))))} />
                <select value={want} onChange={e => { setWant(e.target.value as Res); setWn(null); }}>{RES.filter(r => r !== give).map(r => <option key={r} value={r}>{RES_LABEL[r]}</option>)}</select></span>
              <span className="fine">Fairer Gegenwert zum Kurs: {fmt(fair)} {RES_LABEL[want]} {wn !== null && wn !== fair && <button className="link" onClick={() => setWn(null)}>Auf Kurs setzen</button>}</span>
            </label>
          </div>
          <div className="dealbox">
            <span>Deal-Wert für Käufer <Dots score={score} /> <b style={{ color: scoreColor(score) }}>{score}/10</b></span>
            <span className="fine">{inBand ? verdict : 'Ausserhalb des Preisbands (0,25× bis 4× des Kurses), so geht es nicht.'}</span>
          </div>
          <div className="offerform">
            <label>Sichtbar für
              <select value={vis} onChange={e => setVis(e.target.value)}>
                <option value="all">Alle Spieler der Welt</option>
                {me.alliance && <option value="ally">Nur meine Allianz</option>}
                {others.map(p => <option key={p.id} value={p.id}>Nur {p.realm}{p.cpu ? ' 🤖' : ''}</option>)}
              </select>
            </label>
            <label>Laufzeit
              <select value={rounds} onChange={e => setRounds(Number(e.target.value))}>{MARKET_DURATIONS.map(d => <option key={d} value={d}>{d} {d === 1 ? 'Runde' : 'Runden'}</option>)}</select>
            </label>
          </div>
          <button className="btn-gold" disabled={!inBand || gn < 1 || gn > me.stock[give] || wantN < 1 || mineCount >= MARKET_SLOTS} onClick={publish}>Angebot veröffentlichen</button>
          <p className="fine">{fmt(gn)} {RES_LABEL[give]} gehen sofort in Treuhand. Läuft das Angebot ab oder ziehst du es zurück, bekommst du alles zurück.</p>
        </section>
      )}
      </div>}
    </div>
  );
}

/** One resource on the global market: chart, prices and instant trade with the computer (worse than with players). */
function TickCard({ r, view, post, on, pick }: { r: Res; view: View; post: (url: string, body?: unknown) => Promise<boolean>; on: boolean; pick: () => void }) {
  const p = view.market.prices[r], me = view.me, left = Math.max(0, view.market.pcLeft);
  const running = view.world.status === 'running' && me && !me.out;
  const [n, setN] = useState(100);
  const sellPx = p.course * PC_SELL, buyPx = p.course * PC_BUY;
  const byLimit = Math.floor(left / p.course);
  const maxSell = me ? Math.min(me.stock[r], byLimit) : 0;
  const maxBuy = me ? Math.min(Math.floor(me.stock.gold / buyPx), byLimit) : 0;
  const why = (max: number, dir: 'sell' | 'buy') => n < 1 ? 'Gib eine Menge an.' : n <= max ? '' : Math.round(n * p.course) > left ? `Limit: diese Runde noch Waren im Wert von ${fmt(left)} Gold.` : dir === 'sell' ? `Du hast nur ${fmt(me?.stock[r] ?? 0)} ${RES_LABEL[r]}.` : `Dafür fehlen dir ${fmt(Math.round(n * buyPx) - (me?.stock.gold ?? 0))} Gold.`;
  const trade = async (dir: 'sell' | 'buy') => { await post('market', { type: 'pc', dir, res: r, n }); };
  return (
    <div className={'tick' + (on ? ' on' : '')}>
      <button className="tickpick" onClick={pick} title="Für ein Angebot an Spieler auswählen">
        <span className="tickhead"><b>{RES_ICON[r]} {RES_LABEL[r]}</b><span className={'trend ' + p.trend}>{p.trend === 'up' ? '▲ steigt' : p.trend === 'down' ? '▼ sinkt' : '■ stabil'}</span></span>
        <Spark h={p.history} />
        <span className="tickrow"><span>Letzter Preis</span><b>{px(p.last)}</b></span>
        <span className="tickrow"><span>Ø 4 Runden</span><b>{px(p.avg)}</b></span>
        <span className="tickrow"><span>Kurs</span><b>{px(p.course)}</b></span>
      </button>
      {running && <div className="tickbuy">
        <div className="tickbtns">
          <button className="btn-teal" disabled={!!why(maxBuy, 'buy')} title={why(maxBuy, 'buy') || `${fmt(n)} ${RES_LABEL[r]} für ${fmt(Math.round(n * buyPx))} Gold kaufen`} onClick={() => trade('buy')}>Kaufen<small>{px(buyPx)}</small></button>
          <button className="btn-gold" disabled={!!why(maxSell, 'sell')} title={why(maxSell, 'sell') || `${fmt(n)} ${RES_LABEL[r]} für ${fmt(Math.round(n * sellPx))} Gold verkaufen`} onClick={() => trade('sell')}>Verkaufen<small>{px(sellPx)}</small></button>
        </div>
        <div className="tickqty">
          <input type="number" min={1} value={n} aria-label={`Menge ${RES_LABEL[r]}`} onChange={e => setN(Math.max(0, Math.floor(Number(e.target.value))))} />
          <button className="btn-ghost-dark" disabled={maxSell < 1} title={`Alles verkaufen, was das Limit erlaubt: ${fmt(maxSell)}`} onClick={() => setN(maxSell)}>Max</button>
        </div>
        <span className="fine">≈ {fmt(Math.round(n * sellPx))} / {fmt(Math.round(n * buyPx))} Gold</span>
      </div>}
    </div>
  );
}
