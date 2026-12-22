// The optional "only record these websites" list.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { chromium } from 'playwright';
import { parseSites, isWanted } from '../extension/lib/rules.js';
import { startSite } from '../sample-site/site.mjs';

test('reading and matching the list', () => {
  assert.deepEqual(parseSites(' https://www.EXAMPLE.com/track?x=1, *.example.org\nlocalhost:4580 example.com;example.com').sites, ['www.example.com', 'example.org', 'localhost', 'example.com']);
  assert.deepEqual(parseSites('').sites, []);
  assert.deepEqual(parseSites('shop, example.com, a*b.com').bad, ['shop', 'a*b.com']);
  const only = ['example.com'];
  for (const u of ['https://example.com/a', 'https://api.example.com/a', 'https://WWW.example.com:8443/a']) assert.ok(isWanted(u, only), u);
  for (const u of ['https://notexample.com/a', 'https://example.com.evil.net/a', 'https://www.google.com/?u=example.com']) assert.ok(!isWanted(u, only), u);
  assert.ok(isWanted('https://anything.net/', []));
});

test('recording with and without a list', { timeout: 40_000 }, async () => {
  const PORT = 4572, SITE = `http://127.0.0.1:${PORT}/`; // its embedded page calls localhost, a second website
  const ext = path.resolve(import.meta.dirname, '../extension');
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'afr-')), {
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }), headless: true, viewport: { width: 360, height: 800 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  const site = await startSite(PORT);
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const panel = await ctx.newPage(); await panel.goto(`chrome-extension://${new URL(sw.url()).host}/panel.html`);
    await panel.evaluate(() => chrome.storage.local.set({ agreed: true }));
    const shop = await ctx.newPage(); await shop.goto(SITE);
    const record = async (name, list) => {
      await shop.bringToFront(); await panel.waitForTimeout(300);
      await panel.evaluate(([n, l]) => { document.querySelector('#flowName').value = n; document.querySelector('#onlySites').value = l; document.querySelector('#startForm button').click(); }, [name, list]);
      await panel.waitForTimeout(500);
    };
    const hosts = (name) => panel.evaluate(async (n) => { const a = await chrome.storage.local.get(null); const f = a.flows?.find((x) => x.name === n); return [...new Set(Object.keys(a).filter((k) => f && k.startsWith(`call:${f.id}:`)).map((k) => new URL(a[k].url).hostname))].sort(); }, name);
    const go = async () => { await shop.goto(SITE); await shop.click('#login'); await shop.waitForFunction(() => document.title === 'signed in'); await panel.waitForTimeout(500); };
    const stop = async () => { await panel.evaluate(() => document.querySelector('#stop').click()); await panel.waitForSelector('#ready:not([hidden])', { state: 'attached' }); };

    if (process.env.SHOTS) { await panel.evaluate(() => { document.querySelector('#only').open = true; }); await panel.screenshot({ path: `${process.env.SHOTS}/10-example.png` }); }
    await record('Typo', 'shop');
    assert.match(await panel.textContent('#notice'), /“shop” isn’t a website/); assert.ok(await panel.isHidden('#live'));
    assert.equal(await panel.inputValue('#onlySites'), 'shop', 'typo stays there to be fixed');
    if (process.env.SHOTS) await panel.screenshot({ path: `${process.env.SHOTS}/8-only.png` });

    await record('Listed', '127.0.0.1, example.com'); await go();
    assert.deepEqual(await hosts('Listed'), ['127.0.0.1']);
    assert.match(await panel.textContent('#ignored'), /localhost:4572/);
    if (process.env.SHOTS) await panel.screenshot({ path: `${process.env.SHOTS}/9-ignored.png` });
    await stop(); assert.equal(await panel.textContent('#onlyNow'), 'Only 127.0.0.1, example.com');

    await record('Everything', ''); await go();
    assert.deepEqual(await hosts('Everything'), ['127.0.0.1', 'localhost']); assert.ok(await panel.isHidden('#ignored'));
    await stop();
  } finally { await ctx.close(); site.close(); }
});
