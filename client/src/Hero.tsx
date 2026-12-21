export function Hero({ small }: { small?: boolean }) {
  return (
    <header className={'hero' + (small ? ' small' : '')}>
      <svg className="hero-bg" viewBox="0 0 1200 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <rect width="1200" height="220" fill="#5c3d52" />
        <circle cx="1000" cy="150" r="48" fill="#e8a64a" />
        <path d="M0 160 L180 90 L330 150 L520 70 L700 150 L880 95 L1050 150 L1200 110 L1200 220 L0 220 Z" fill="#3d2a3a" />
        <rect y="168" width="1200" height="52" fill="#2b3a4f" />
        <g fill="#2a1b14"><rect x="90" y="110" width="60" height="58" /><path d="M80 112 L120 82 L160 112 Z" /><rect x="170" y="125" width="54" height="43" /><path d="M162 127 L197 102 L232 127 Z" /><rect x="240" y="80" width="22" height="88" /><path d="M234 82 L251 58 L268 82 Z" /></g>
        <g fill="#e8a64a"><rect x="110" y="128" width="12" height="16" /><rect x="190" y="138" width="10" height="13" /><rect x="246" y="100" width="9" height="12" /></g>
        <g><path d="M840 160 L870 120 L870 160 Z" fill="#e9dcc0" /><path d="M820 162 L890 162 L880 172 L830 172 Z" fill="#2a1b14" /></g>
      </svg>
      <div className="hero-text">
        <h1>Völkersturm</h1>
        <p className="sub">Aufstieg der Imperien I</p>
        {!small && <p className="claim">Erobere die Welt. Handle mit der Welt. Schreibe Geschichte.</p>}
      </div>
    </header>
  );
}
