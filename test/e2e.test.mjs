// Records the fake shop with the real extension in Chromium, then runs the saved files with Newman.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import newman from 'newman';
import { isApiCall, maybeTracking } from '../extension/lib/rules.js';
import { startSite } from '../sample-site/site.mjs';

const PORT = 4571, SITE = `http://127.0.0.1:${PORT}/`;
const ext = path.resolve(import.meta.dirname, '../extension');
const shots = process.env.SHOTS;
const run = (collection, envVar = []) => new Promise((res, rej) => newman.run({ collection, envVar, reporters: [] }, (e, s) => (e ? rej(e) : res(s))));
const fails = (s) => s.run.failures.map((f) => `${f.source?.name}: ${f.error.message}`);

test('record, export, run in Postman runner', { timeout: 120_000 }, async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'afr-')), {
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }), headless: true, acceptDownloads: true, viewport: { width: 380, height: 900 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const site = await startSite(PORT); // after the browser: a failed launch must not leave this running
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const panel = await ctx.newPage();
    const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
    await panel.goto(`chrome-extension://${new URL(sw.url()).host}/panel.html`);
    const shop = await ctx.newPage(); await shop.goto(SITE); await shop.bringToFront();
    await panel.waitForTimeout(400);
    const click = (sel) => panel.evaluate((s) => document.querySelector(s).click(), sel); // keeps the shop tab in front
    const begin = async (name) => { await panel.evaluate((n) => { document.querySelector('#flowName').value = n; }, name); await click('#startForm button'); await panel.waitForSelector('#live:not([hidden])', { state: 'attached' }); };
    const end = async () => { await click('#stop'); await panel.waitForSelector('#ready:not([hidden])', { state: 'attached' }); await panel.waitForTimeout(300); };
    const title = (t) => shop.waitForFunction((x) => document.title === x, t);
    if (shots) await panel.screenshot({ path: `${shots}/1-ready.png` });

    // Nothing is recorded until the person has agreed to what is saved.
    await panel.evaluate(() => { document.querySelector('#flowName').value = 'Sign in'; });
    await click('#startForm button'); await panel.waitForSelector('#consent[open]', { state: 'attached' });
    if (shots) await panel.screenshot({ path: `${shots}/0-consent.png` });
    await click('#consentNo'); await panel.waitForTimeout(300);
    assert.ok(await panel.isHidden('#live'));
    const refused = await panel.evaluate(async () => chrome.runtime.sendMessage({ type: 'start', tabId: (await chrome.tabs.query({ active: true }))[0].id, name: 'Sneaky' }));
    assert.equal(refused.ok, false); assert.match(refused.error, /Agree/);
    assert.equal(await panel.evaluate(async () => (await chrome.storage.local.get('flows')).flows), undefined);
    await click('#startForm button'); await panel.waitForSelector('#consent[open]', { state: 'attached' }); await click('#consentYes');
    await panel.waitForSelector('#live:not([hidden])', { state: 'attached' });
    await shop.bringToFront(); await panel.waitForTimeout(300);
    await click('#reload'); await shop.waitForTimeout(1200);
    await shop.click('#login'); await title('signed in');
    await end();
    await begin('Place an order');
    await shop.click('#order'); await title('ordered');
    await shop.click('#bad'); await title('bad');
    if (shots) { await panel.waitForTimeout(400); await panel.screenshot({ path: `${shots}/2-live.png` }); }
    const pop = ctx.waitForEvent('page'); await shop.click('#pop'); await pop; await shop.waitForTimeout(1500);
    await shop.bringToFront();
    await shop.click('#contact'); await shop.waitForURL('**/thanks');
    await end();

    const grab = async (sel) => { const d = panel.waitForEvent('download'); await click(sel); const f = await d; return { name: f.suggestedFilename(), json: JSON.parse(fs.readFileSync(await f.path(), 'utf8')) }; };
    const mine = await grab('#saveMine'), share = await grab('#saveShare');
    if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(mine.json, null, 2));
    assert.equal(await panel.textContent('#dockCount'), '12 API calls from 2 websites');
    if (shots) { await click('#missed summary'); await panel.waitForTimeout(300); await panel.screenshot({ path: `${shots}/3-done.png`, fullPage: true }); await panel.emulateMedia({ colorScheme: 'dark' }); await panel.screenshot({ path: `${shots}/4-dark.png`, fullPage: true }); await panel.emulateMedia({ colorScheme: 'light' }); }
    await panel.click('#openSave'); assert.ok(await panel.isVisible('#saveMine')); assert.ok(await panel.isVisible('#next'));
    if (shots) await panel.screenshot({ path: `${shots}/7-save.png`, fullPage: true });
    await panel.locator('#siteList input').last().uncheck(); await panel.waitForTimeout(400);
    assert.equal(await panel.textContent('#siteTitle'), '1 of 2 websites');
    await panel.locator('#siteList input').last().check(); await panel.waitForTimeout(400);
    await panel.click('#back');

    const list = mine.json.item.map((f) => [f.name, f.item.map((i) => `${i.request.method} ${i.request.url.raw}`)]);
    console.log(JSON.stringify(list, null, 1));
    const all = list.flatMap((l) => l[1]).join('\n');
    assert.equal(mine.json.item.length, 2);
    for (const want of ['recommendations', 'help-topics', '/contact', '/cancel', '/login', '/me']) assert.match(all, new RegExp(want), 'captured ' + want);
    assert.match(all, /collect/, 'tracking-style calls are kept');
    assert.ok(isApiCall({ type: 'Ping', method: 'POST', url: 'https://www.google-analytics.com/g/collect' }));
    assert.ok(maybeTracking('metrics.example.com') && maybeTracking('collect.tealiumiq.com') && !maybeTracking('api.example.com'));
    assert.doesNotMatch(all, /baseUrl/);
    assert.match(mine.json.info.description, /Websites used: 2/);
    assert.match(mine.json.info.description, /\| 127\.0\.0\.1:4571 \| 11 \| Sign in, Place an order \|/);
    assert.ok(mine.json.item.flatMap((f) => f.item).every((i) => /^(127\.0\.0\.1|localhost):4571 · /.test(i.name)));
    for (const l of all.split('\n')) assert.match(l, /^\w+ http:\/\/(127\.0\.0\.1|localhost):4571\//, 'real address is visible');
    assert.equal(all.match(/search/g).length, 1, 'type-ahead merged');
    const create = mine.json.item[1].item.find((i) => /\/orders$/.test(i.request.url.raw));
    assert.deepEqual(create.response.map((r) => r.code).sort(), [201, 422]);
    assert.deepEqual(await panel.$$eval('#missedList li', (n) => n.map((x) => x.textContent)), ['/api/v1/orders/…/refund']);

    const stored = await sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
    assert.doesNotMatch(stored + JSON.stringify(mine.json), /hunter2/, 'password never kept');
    assert.doesNotMatch(JSON.stringify(share.json), /tok_|sess-|csrf-abcdef|Pat Private/, 'share file is clean');
    assert.match(mine.name, /PRIVATE/); assert.doesNotMatch(share.name, /PRIVATE/);

    // a) Private file, straight after recording. Sign-in request is skipped: its password is blank by design.
    const noLogin = structuredClone(mine.json);
    noLogin.item[0].item = noLogin.item[0].item.filter((i) => !/login/.test(i.request.url.raw));
    let s = await run(noLogin);
    assert.deepEqual(fails(s), []); assert.ok(s.run.stats.requests.total >= 10);
    // b) Old sign-in and old orders are gone: only works if values are passed between requests.
    site.reset();
    s = await run(noLogin); assert.ok(fails(s).length > 0, 'expired sign-in must fail (proves the check can fail)');
    const cookiePage = await (await fetch(SITE)).headers.get('set-cookie');
    const filled = structuredClone(share.json);
    const set = (k, v) => { filled.variable.find((x) => x.key === k).value = v; };
    set('password', 'hunter2-secret'); set('cookie', cookiePage.split(';')[0]); set('csrfToken', 'anything-1');
    s = await run(filled);
    assert.deepEqual(fails(s), []);
    assert.deepEqual(errors, []);

    // Chrome may shut the background process down mid-recording: calls made afterwards must still be saved.
    await begin('After restart');
    const cdp = await ctx.newCDPSession(panel);
    const { targetInfos } = await cdp.send('Target.getTargets');
    const worker = targetInfos.find((t) => t.type === 'service_worker' && t.url.includes('background.js'));
    assert.ok(worker);
    await cdp.send('Target.closeTarget', { targetId: worker.targetId });
    await shop.goto(SITE); await shop.click('#login'); await title('signed in'); await panel.waitForTimeout(800);
    const readAll = () => panel.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
    const after = JSON.parse(await readAll());
    const flow = after.flows.find((f) => f.name === 'After restart');
    console.log('after restart:', after.session, Object.keys(after).filter((k) => k.startsWith('call:' + flow.id)).length);
    assert.ok(Object.keys(after).filter((k) => k.startsWith('call:' + flow.id)).length >= 3 || (!after.session.recording && after.session.notice), 'keeps recording, or says it stopped');
    assert.ok(after.session.recording);

    // Next task: later calls land in the new folder, with no stop in between.
    const next = async (n) => { await panel.evaluate((x) => { document.querySelector('#nextName').value = x; }, n); await click('#nextForm button'); await panel.waitForTimeout(300); };
    const tally = async () => { const a = JSON.parse(await readAll()); return Object.fromEntries(a.flows.map((f) => [f.name, Object.keys(a).filter((k) => k.startsWith(`call:${f.id}:`)).length])); };
    const loginCalls = (await tally())['After restart'];
    await next('Wallet');
    if (shots) await panel.screenshot({ path: `${shots}/5-next.png` });
    await shop.click('#order'); await title('ordered'); await panel.waitForTimeout(500);
    let t = await tally();
    assert.equal(t['After restart'], loginCalls); assert.equal(t.Wallet, 9);
    await next('after RESTART');
    assert.deepEqual(Object.keys(await tally()), Object.keys(t), 'same name reuses the folder');
    await end();

    // Move: every repeat of a ticked call goes along; new and existing folders both work.
    const li = (name) => panel.locator('#flows > li').filter({ has: panel.locator('strong', { hasText: new RegExp(`^${name}$`) }) });
    await li('Wallet').locator('summary').click();
    await li('Wallet').getByLabel('Get search').check(); await li('Wallet').getByLabel('Submit payments').check();
    await li('Wallet').locator('select').selectOption('');
    assert.ok(await li('Wallet').locator('.move button').isDisabled(), 'needs a name');
    await li('Wallet').getByLabel('New task name').fill('Paying');
    if (shots) await panel.screenshot({ path: `${shots}/6-move.png`, fullPage: true });
    await li('Wallet').locator('.move button').click(); await panel.waitForTimeout(400);
    t = await tally(); assert.equal(t.Paying, 4); assert.equal(t.Wallet, 5);
    await li('Paying').locator('summary').click(); await li('Paying').getByLabel('Get search').check();
    await li('Paying').locator('select').selectOption({ label: 'Move to: Sign in' });
    const signIn = t['Sign in'];
    await li('Paying').locator('.move button').click(); await panel.waitForTimeout(400);
    t = await tally(); assert.equal(t.Paying, 1); assert.equal(t['Sign in'], signIn + 3);
    // Rename: a name already in use is refused with a reason, a free one sticks.
    const rename = async (to) => { await li('Paying').getByRole('button', { name: 'Rename' }).first().click(); await panel.fill('.rename input', to); await panel.press('.rename input', 'Enter'); await panel.waitForTimeout(300); };
    await rename('wallet'); assert.match(await panel.textContent('#notice'), /already exists/);
    await panel.press('.rename input', 'Escape');
    await rename('Payments'); assert.ok((await tally()).Payments);
    const movedFile = await grab('#saveMine');
    assert.deepEqual(movedFile.json.item.find((f) => f.name === 'Payments').item.map((i) => i.name), ['127.0.0.1:4571 · Submit payments']);
    await shop.bringToFront(); await panel.waitForTimeout(300);

    // c) Closing the recorded tab ends the recording with a message; delete-all empties storage.
    await begin('Third'); await shop.close(); await panel.waitForSelector('#ready:not([hidden])', { state: 'attached' });
    assert.match(await panel.textContent('#notice'), /tab was closed/);
    await click('#clear'); await click('#confirmYes'); await panel.waitForTimeout(500);
    assert.doesNotMatch(await readAll(), /tok_|call:/);
    assert.equal(JSON.parse(await readAll()).agreed, true, 'asked once only');
  } finally { await ctx.close(); site.close(); }
});
