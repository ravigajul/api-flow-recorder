import { startSite } from './site.mjs';
const port = 4580;
await startSite(port);
console.log(`Demo shop: http://127.0.0.1:${port}/  (press Ctrl+C to stop)`);
