export const fmt = (n: number) => Math.round(n).toLocaleString('de-CH');
export function countdown(ms: number) {
  if (ms <= 0) return 'gleich';
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m}:${String(sec).padStart(2, '0')}`;
}
export function clock(ms: number) { return new Date(ms).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Zurich' }); }
