import { buildCollection, humanName, signature } from './lib/postman.js';
import { maybeTracking, notCovered, parseSites } from './lib/rules.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
let state = { session: {}, flows: [], calls: [], codePaths: [], skipSites: [], onlySites: [], name: '' };
let tabId = null;
let error = '';

async function load() {
  const all = await chrome.storage.local.get(null);
  state = {
    session: all.session || {}, flows: all.flows || [], codePaths: all.codePaths || [], skipSites: all.skipSites || [], onlySites: all.onlySites || [], name: all.name || '', agreed: !!all.agreed,
    calls: Object.keys(all).filter((k) => k.startsWith('call:')).map((k) => all[k]).sort((a, b) => a.t - b.t),
  };
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  tabId = tab?.id ?? null;
  render();
}
let timer;
const refresh = () => { clearTimeout(timer); timer = setTimeout(load, 120); };
chrome.storage.onChanged.addListener(refresh);
chrome.tabs.onActivated.addListener(refresh);

async function send(type, data = {}) {
  const r = await chrome.runtime.sendMessage({ type, ...data });
  error = r?.ok ? '' : r?.error || 'Something went wrong. Please try again.';
  await load();
  return !!r?.ok;
}

// One entry per distinct request. A later failure doesn't hide an earlier success.
const distinct = (calls) => [...calls.reduce((m, c) => {
  const s = signature(c), have = m.get(s);
  return have && have.status < 400 && c.status >= 400 ? m : m.set(s, c);
}, new Map()).values()];
const count = (n) => (n === 1 ? '1 API call' : `${n} API calls`);

const hostOf = (c) => new URL(c.url).host;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
let view = 'home';
let drawn = { flow: null, n: 0 }; // so only newly recorded marks animate

// A website keeps one colour everywhere. Likely tracking, and anything past seven, is grey.
let colours = new Map();
function pickColours(calls) {
  colours = new Map();
  let n = 0;
  for (const c of calls) {
    const h = hostOf(c);
    if (!colours.has(h)) colours.set(h, maybeTracking(h) || n > 6 ? 7 : n++);
  }
}
const paint = (node, host) => { node.style.setProperty('--c', `var(--s${colours.get(host) ?? 7})`); return node; };
const key = (host) => paint(el('span', { className: 'key' }), host);

function bySite(calls) {
  const m = new Map();
  for (const c of calls) m.set(hostOf(c), [...(m.get(hostOf(c)) || []), c]);
  return [...m].sort((a, b) => b[1].length - a[1].length);
}

function strip(calls, { off = [], from = Infinity } = {}) {
  const box = el('div', { className: 'strip', role: 'img', ariaLabel: bySite(calls).map(([h, c]) => `${h}: ${c.length}`).join(', ') });
  box.append(...calls.map((c, i) => {
    const h = hostOf(c);
    return paint(el('i', { title: h, className: off.includes(h) ? 'off' : i >= from ? 'new' : '' }), h);
  }));
  return box;
}

// Remembers what is open and ticked in each task while the list is redrawn.
const views = new Map();
const viewOf = (id) => views.get(id) || views.set(id, { open: false, picked: new Set(), to: '', name: '', rename: null }).get(id);

function moveBox(flow, mine, v) {
  const others = state.flows.filter((f) => f.id !== flow.id);
  if (!others.some((f) => f.id === v.to)) v.to = others[0]?.id || '';
  const name = el('input', { value: v.name, maxLength: 100, placeholder: 'New task name', ariaLabel: 'New task name', oninput: (e) => { v.name = e.target.value; update(); } });
  const to = el('select', { ariaLabel: 'Move ticked calls to', onchange: (e) => { v.to = e.target.value; update(); if (!v.to) name.focus(); } },
    ...others.map((f) => el('option', { value: f.id, textContent: `Move to: ${f.name}` })), el('option', { value: '', textContent: 'Move to a new task…' }));
  to.value = v.to;
  const go = el('button', { className: 'solid', onclick: async () => {
    const keys = state.calls.filter((c) => c.flowId === flow.id && v.picked.has(signature(c))).map((c) => `call:${flow.id}:${c.id}`);
    if (await send('moveCalls', { keys, ...(v.to ? { flowId: v.to } : { name: v.name }) })) { v.picked.clear(); v.name = ''; $('next').hidden = true; render(); }
  } });
  const box = el('div', { className: 'move' }, to, name, go);
  const update = () => {
    const n = mine.filter((c) => v.picked.has(signature(c))).length;
    box.hidden = !n;
    name.hidden = !!v.to;
    go.textContent = `Move ${count(n)}`;
    go.disabled = !v.to && !v.name.trim();
  };
  update();
  return { box, update };
}

function flowItem(flow) {
  const v = viewOf(flow.id);
  const mine = distinct(state.calls.filter((c) => c.flowId === flow.id));
  const sites = bySite(mine);
  const { box, update } = moveBox(flow, mine, v);

  const groups = sites.map(([host, calls]) => el('div', {},
    el('p', { className: 'site' }, key(host), `${host} (${calls.length})`),
    el('ul', { className: 'pick' }, ...calls.map((c) => {
      const s = signature(c);
      return el('li', {}, el('label', {},
        el('input', { type: 'checkbox', checked: v.picked.has(s), onchange: (e) => { e.target.checked ? v.picked.add(s) : v.picked.delete(s); update(); } }),
        el('span', {}, humanName(c), ...failed(c), el('small', { textContent: `${c.method} ${new URL(c.url).pathname}` }))));
    }))));

  const act = (text, onclick, className = '') => el('button', { textContent: text, ariaLabel: `${text}: ${flow.name}`, onclick, className });
  const actions = v.rename === null
    ? el('div', { className: 'row' },
      act('Record more', () => start({ flowId: flow.id })),
      act('Rename', () => { v.rename = flow.name; render(); document.querySelector('#flows .rename input')?.select(); }),
      act('Delete', async () => { if (await ask(`Delete “${flow.name}” and its ${count(mine.length)}?`)) send('deleteFlow', { flowId: flow.id }); }, 'danger'))
    : el('form', { className: 'inline rename', onsubmit: async (e) => {
      e.preventDefault();
      if (v.rename.trim() && await send('rename', { flowId: flow.id, name: v.rename })) { v.rename = null; render(); }
    } }, el('input', { value: v.rename, maxLength: 100, ariaLabel: `New name for ${flow.name}`, oninput: (e) => { v.rename = e.target.value; }, onkeydown: (e) => { if (e.key === 'Escape') { v.rename = null; render(); } } }), el('button', { type: 'submit', textContent: 'Rename' }));

  return el('li', {}, el('details', { className: 'flow', open: v.open, ontoggle: (e) => { v.open = e.target.open; } },
    el('summary', {}, el('strong', { textContent: flow.name }),
      el('span', { textContent: `${plural(mine.length, 'call')}, ${plural(sites.length, 'website')}` }), strip(sites.flatMap(([, c]) => c))),
    el('div', { className: 'flowbody' }, actions, ...groups, box)));
}

const failed = (c) => (c.status >= 400 ? [el('span', { className: 'bad', textContent: ` (failed, ${c.status})` })] : []);

function renderLive({ session, flows, calls }) {
  const mine = distinct(calls.filter((c) => c.flowId === session.flowId));
  const before = new Set(calls.filter((c) => c.flowId !== session.flowId).map(signature));
  const fresh = mine.filter((c) => !before.has(signature(c))).length;
  $('liveName').textContent = flows.find((f) => f.id === session.flowId)?.name || '';
  $('otherTab').hidden = tabId === null || session.tabs.includes(tabId);
  $('emptyLive').hidden = mine.length > 0 || !!session.continued || !$('otherTab').hidden;
  $('liveCount').textContent = mine.length
    ? `${count(mine.length)} from ${plural(bySite(mine).length, 'website')}${before.size ? `, ${fresh} not seen in earlier tasks` : ''}`
    : $('emptyLive').hidden ? 'Waiting for the website to make a call.' : '';
  const ignored = session.ignored || [];
  $('ignored').hidden = !ignored.length;
  $('ignored').textContent = `Not recording, because of your list: ${ignored.join(', ')}`;
  $('liveStrip').replaceChildren(strip(mine, { from: drawn.flow === session.flowId ? drawn.n : 0 }));
  drawn = { flow: session.flowId, n: mine.length };
  $('liveCalls').replaceChildren(...mine.reverse().map((c) =>
    el('li', { title: `${c.method} ${c.url.split('?')[0]}` }, humanName(c), ...failed(c), el('small', {}, key(hostOf(c)), hostOf(c)))));
}

function renderSave({ calls, skipSites, name }) {
  if (name && document.activeElement !== $('collectionName')) $('collectionName').value = name;
  const sites = bySite(distinct(calls));
  const on = sites.filter(([h]) => !skipSites.includes(h)).length;
  $('siteTitle').textContent = on === sites.length ? plural(sites.length, 'website') : `${on} of ${plural(sites.length, 'website')}`;
  $('siteStrip').replaceChildren(strip(sites.flatMap(([, c]) => c), { off: skipSites }));
  const focused = document.activeElement?.dataset?.host;
  $('siteList').replaceChildren(...sites.map(([h, c]) => {
    const box = el('input', { type: 'checkbox', checked: !skipSites.includes(h), onchange: (e) => {
      const skip = new Set(state.skipSites); e.target.checked ? skip.delete(h) : skip.add(h);
      chrome.storage.local.set({ skipSites: [...skip] });
    } });
    box.dataset.host = h;
    return el('li', {}, el('label', {}, box, key(h), el('span', { className: 'name' }, h, ...(maybeTracking(h) ? [el('small', { textContent: 'May be tracking' })] : [])), el('span', { textContent: c.length })));
  }));
  if (focused) [...document.querySelectorAll('#siteList input')].find((b) => b.dataset.host === focused)?.focus();
  $('saveMine').disabled = $('saveShare').disabled = !on;
}

function render() {
  const { session, flows, calls } = state;
  const rec = !!session.recording;
  if (rec || !calls.length) view = 'home';
  const saving = view === 'save';
  const note = error || session.notice || '';
  $('notice').textContent = note;
  $('notice').hidden = !note;
  $('ready').hidden = rec || saving;
  $('live').hidden = $('liveBody').hidden = !rec;
  $('home').hidden = rec || saving;
  $('save').hidden = !saving;
  $('dock').hidden = rec || saving || !calls.length;
  pickColours(calls);
  if (rec) { renderLive(state); return; }

  const only = state.onlySites;
  $('onlyNow').textContent = only.length ? `Only ${only.join(', ')}` : 'All websites';
  if (document.activeElement !== $('onlySites') && !parseSites($('onlySites').value).bad.length) $('onlySites').value = only.join(', ');
  $('intro').hidden = flows.length > 0;
  $('done').hidden = !flows.length;
  $('flows').replaceChildren(...flows.map(flowItem));
  const missed = calls.length ? notCovered(state.codePaths, calls.map((c) => c.url)) : [];
  $('missed').hidden = !missed.length;
  $('missed').querySelector('summary').textContent = `You may have missed ${plural(missed.length, 'thing')}`;
  $('missedList').replaceChildren(...missed.slice(0, 200).map((p) => el('li', { textContent: p.replace(/\{\}/g, '…') })));
  $('clear').hidden = !flows.length;
  const all = distinct(calls);
  $('dockCount').textContent = `${count(all.length)} from ${plural(bySite(all).length, 'website')}`;
  renderSave(state);
}

function show(next) {
  view = next;
  render();
  scrollTo(0, 0);
  $(next === 'save' ? 'back' : 'openSave').focus({ preventScroll: true });
}

function ask(text) {
  $('confirmText').textContent = text;
  $('confirm').showModal();
  return new Promise((done) => {
    $('confirmYes').onclick = () => { done(true); $('confirm').close(); };
    $('confirmNo').onclick = () => $('confirm').close();
    $('confirm').onclose = () => done(false);
  });
}

// Asked once, before anything is recorded.
function agree() {
  $('consent').showModal();
  return new Promise((done) => {
    $('consentYes').onclick = () => { done(true); $('consent').close(); };
    $('consentNo').onclick = () => $('consent').close();
    $('consent').onclose = () => done(false);
  });
}

// Saves the list. A typo stops the recording from starting rather than quietly missing calls.
async function saveOnly() {
  const { sites, bad } = parseSites($('onlySites').value);
  if (bad.length) {
    error = `“${bad.join('”, “')}” isn’t a website address. Use something like example.com.`;
    $('only').open = true;
    render();
    return false;
  }
  error = '';
  state.onlySites = sites;
  await chrome.storage.local.set({ onlySites: sites });
  return true;
}

async function start(extra) {
  if (!await saveOnly()) { $('onlySites').focus(); return; }
  if (!state.agreed) {
    if (!await agree()) return;
    state.agreed = true;
    await chrome.storage.local.set({ agreed: true });
  }
  $('next').hidden = true;
  if (await send('start', { tabId, ...extra })) { scrollTo(0, 0); $('flowName').value = ''; $('stop').focus(); }
}

function download(share) {
  const name = $('collectionName').value.trim() || 'My website APIs';
  const calls = state.calls.filter((c) => !state.skipSites.includes(new URL(c.url).host));
  const collection = buildCollection({ name, flows: state.flows, calls, share });
  const safe = name.replace(/[^\w -]+/g, '').trim() || 'APIs';
  const file = `${safe}${share ? '' : ' PRIVATE'}.postman_collection.json`;
  const href = URL.createObjectURL(new Blob([JSON.stringify(collection, null, 2)], { type: 'application/json' }));
  el('a', { href, download: file }).click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
  const blank = collection.variable.filter((v) => !v.value).map((v) => v.key);
  $('fill').hidden = !blank.length;
  $('fill').replaceChildren(share ? 'In the collection’s Variables, fill in ' : 'To sign in again later, fill in ',
    ...blank.flatMap((b, i) => [i ? ', ' : '', el('code', { textContent: b })]), share ? '.' : ' in the collection’s Variables.');
  $('vault').hidden = share;
  $('nextFile').textContent = file;
  $('next').hidden = false;
  $('next').scrollIntoView({ block: 'nearest' });
}

$('startForm').onsubmit = (e) => {
  e.preventDefault();
  if (!$('flowName').value.trim()) { error = 'Give the task a short name first.'; render(); $('flowName').focus(); return; }
  start({ name: $('flowName').value });
};
$('stop').onclick = async () => { $('stop').disabled = true; await send('stop'); $('stop').disabled = false; $('flowName').focus(); };
$('nextForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('nextName').value.trim();
  if (!name) { error = 'Type the next task’s name first.'; render(); $('nextName').focus(); return; }
  if (await send('next', { name })) $('nextName').value = '';
};
$('addTab').onclick = () => send('addTab', { tabId });
$('reload').onclick = () => send('reload', { tabId });
$('collectionName').onchange = (e) => chrome.storage.local.set({ name: e.target.value.trim() });
$('onlySites').onchange = async () => { if (await saveOnly()) render(); };
$('openSave').onclick = () => show('save');
$('back').onclick = () => show('home');
$('version').textContent = `Version ${chrome.runtime.getManifest().version}`;
$('saveMine').onclick = () => download(false);
$('saveShare').onclick = () => download(true);
$('clear').onclick = async () => { if (await ask('Delete every recorded task from this computer? Files you already saved are kept.')) { $('next').hidden = true; send('clearAll'); } };
load();
