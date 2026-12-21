import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { makeStore } from './store';

const here = path.dirname(fileURLToPath(import.meta.url));
// no top-level await: Hostinger's Node runner loads the entry file with require()
async function main() {
const store = makeStore();
await store.init();
const { app, tickAll } = createApp(store, {
  secureCookies: process.env.NODE_ENV === 'production',
  cronKey: process.env.CRON_KEY,
  clientDir: path.resolve(here, process.env.CLIENT_DIR || '../dist/client')
});
const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Völkersturm läuft auf Port ${port}`));
// rounds are also resolved on every request; this timer catches quiet times while the process runs
setInterval(() => { tickAll().catch(e => console.error('[tick]', e)); }, 30_000);
}

main().catch(e => { console.error('[start]', e); process.exit(1); });
