import { loadConfig } from './config.js';
import { createApp } from './app.js';

const cfg = loadConfig();
const app = await createApp(cfg);
await app.listen(cfg.port);
console.log(`Krikbuzz Live on :${cfg.port}`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => app.close().finally(() => process.exit(0)));
}
