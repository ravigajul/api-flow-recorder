// Takes screenshots of the panel with made-up data: node test/preview.mjs <folder>
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { chromium } from 'playwright';
const out = process.argv[2]; const ext = path.resolve(import.meta.dirname, '../extension');
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'afr-')), {
  ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }), headless: true, viewport: { width: 360, height: 800 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
const p = await ctx.newPage(); p.setDefaultTimeout(4000); p.on('pageerror', (e) => console.log('ERROR', e.message));
await p.goto(`chrome-extension://${new URL(sw.url()).host}/panel.html`);
await p.waitForTimeout(300); await p.screenshot({ path: `${out}/a-empty.png` });
await p.evaluate(async () => {
  const flows = ['Login', 'Wallet', 'Update delivery details with a fairly long task name'].map((name, i) => ({ id: 'f' + i, name }));
  const sites = { 'api.example.com': 13, 'www.google.com': 4, 'collect.tealiumiq.com': 3, 'www.example.com': 4, 'metrics.example.com': 3, 'chat.example.com': 2, 'accounts.example.com': 1, 'widgets.example.com': 1, 'insight.adsrvr.org': 1 };
  const words = ['profile', 'payment-methods', 'shipments', 'addresses', 'preferences', 'alerts', 'locations', 'rates', 'history', 'documents', 'claims', 'pickups', 'notices'];
  const all = { flows, session: { recording: false, tabs: [], notice: '' }, codePaths: ['/api/v1/refunds/{}', '/api/v1/claims/new'] }; let t = 1;
  for (const f of flows) for (const [h, n] of Object.entries(sites)) for (let i = 0; i < n - (f.id === 'f0' ? 1 : 0); i++) { const id = String(t++); all[`call:${f.id}:${id}`] = { id, flowId: f.id, t: (t * 7) % 101, method: i % 3 ? 'GET' : 'POST', url: `https://${h}/api/v1/${words[i]}`, headers: {}, body: null, status: i === 2 ? 500 : 200, response: '{}' }; }
  await chrome.storage.local.set(all);
});
await p.waitForTimeout(500); await p.screenshot({ path: `${out}/readme-tasks.png` });
await p.locator('#flows summary').nth(1).click();
await p.locator('#flows > li').nth(1).locator('input[type=checkbox]').first().check(); await p.screenshot({ path: `${out}/c-task.png` });
if (await p.isVisible('#dock')) console.log('ERROR dock should hide while calls are ticked');
await p.locator('#flows summary').nth(1).click(); // closing the task must bring the save button back
await p.click('#openSave'); await p.waitForTimeout(200); await p.screenshot({ path: `${out}/readme-save.png` }); await p.click('#saveMine'); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/d-save.png`, fullPage: true });
await p.evaluate(() => chrome.storage.local.set({ session: { recording: true, flowId: 'f1', tabs: [], notice: '' } }));
await p.waitForTimeout(700); await p.screenshot({ path: `${out}/readme-recording.png` });
await p.evaluate(() => scrollTo(0, 400)); await p.waitForTimeout(700); await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: `${out}/e-live.png` });
for (const w of [280]) { await p.setViewportSize({ width: w, height: 800 }); console.log('overflow at', w, await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)); }
await ctx.close();
