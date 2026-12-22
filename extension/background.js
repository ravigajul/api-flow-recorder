// Watches network traffic of the tabs being recorded and saves API calls locally.
import { isApiCall, isWanted, readBody, cleanUrl, cleanHeaders, cleanResponse, findCodePaths } from './lib/rules.js';

const MAX_RESPONSE = 500_000;
const MAX_SCRIPT = 8_000_000;
const inflight = new Map(); // request key -> partial call
const extras = new Map();   // request key -> [headers actually sent, one per redirect hop]
let session = { recording: false, flowId: null, tabs: [], notice: '' };
let codePaths = new Set();
let onlySites = []; // empty = record every website
let seq = 0;

const ready = (async () => {
  const s = await chrome.storage.local.get(['session', 'codePaths', 'onlySites']);
  onlySites = s.onlySites || [];
  if (s.session) session = s.session;
  codePaths = new Set(s.codePaths || []);
  if (session.recording) {
    const live = new Set((await chrome.debugger.getTargets()).filter((t) => t.attached).map((t) => t.tabId));
    session.tabs = session.tabs.filter((t) => live.has(t));
    if (!session.tabs.length) await endSession('Recording stopped because Chrome restarted. Your saved steps are safe.');
  }
})();

const saveSession = () => chrome.storage.local.set({ session });
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

async function badge() {
  await chrome.action.setBadgeBackgroundColor({ color: '#c62828' });
  await chrome.action.setBadgeText({ text: session.recording ? 'REC' : '' });
}

async function endSession(notice = '') {
  session = { recording: false, flowId: null, tabs: [], notice };
  inflight.clear(); extras.clear();
  await saveSession();
  await badge();
}

// ---- Attaching -------------------------------------------------------------

async function prepare(target) {
  await chrome.debugger.sendCommand(target, 'Network.enable', { maxPostDataSize: 1_000_000, maxTotalBufferSize: 100_000_000, maxResourceBufferSize: 20_000_000 });
  await chrome.debugger.sendCommand(target, 'Network.setCacheDisabled', { cacheDisabled: true });
  // Embedded pages and workers make calls of their own. Hold them until we are listening.
  await chrome.debugger.sendCommand(target, 'Target.setAutoAttach', {
    autoAttach: true, waitForDebuggerOnStart: true, flatten: true,
    filter: [{ type: 'iframe', exclude: false }, { type: 'worker', exclude: false }],
  });
}

async function attach(tabId) {
  if (session.tabs.includes(tabId)) return;
  await chrome.debugger.attach({ tabId }, '1.3');
  session.tabs.push(tabId);
  try { await prepare({ tabId }); } catch (e) {
    session.tabs = session.tabs.filter((t) => t !== tabId);
    await chrome.debugger.detach({ tabId }).catch(() => {});
    throw e;
  }
}

function friendly(e) {
  if (e?.plain) return e.plain;
  const m = String(e?.message || e);
  if (/another debugger/i.test(m)) return 'Something else is already inspecting this tab. Close it and try again.';
  if (/cannot (access|attach)|chrome:|chrome-extension:|policy/i.test(m)) return 'This page can’t be recorded. Open your website in this tab, then try again. If it still fails, your company may block this feature.';
  if (/no tab/i.test(m)) return 'That tab is closed. Open your website and try again.';
  return 'Recording could not start: ' + m;
}

// ---- Commands from the panel -------------------------------------------------

// Typing a name that already exists carries on with that task instead of making a twin.
async function findOrMakeFlow({ flowId, name }) {
  const { flows = [] } = await chrome.storage.local.get('flows');
  const wanted = String(name || '').trim().slice(0, 100);
  const have = flows.find((f) => (flowId ? f.id === flowId : f.name.toLowerCase() === wanted.toLowerCase()));
  if (have) return { flow: have, keep: async () => {} };
  const flow = { id: crypto.randomUUID(), name: wanted || `Task ${flows.length + 1}` };
  return { flow, keep: () => chrome.storage.local.set({ flows: [...flows, flow] }) };
}

const commands = {
  async start({ tabId, name, flowId }) {
    if (session.recording) return;
    if (!(await chrome.storage.local.get('agreed')).agreed) throw Object.assign(new Error(), { plain: 'Agree to what will be saved before you record.' });
    const { flow, keep } = await findOrMakeFlow({ flowId, name });
    onlySites = (await chrome.storage.local.get('onlySites')).onlySites || [];
    session = { recording: true, flowId: flow.id, tabs: [], notice: '', ignored: [] };
    try { await attach(tabId); } catch (e) { await endSession(); throw e; }
    await keep();
    await saveSession();
    await badge();
  },
  // Switch folders without a gap. Calls already under way stay with the task that started them.
  async next({ name }) {
    if (!session.recording) return;
    const { flow, keep } = await findOrMakeFlow({ name });
    await keep();
    session = { ...session, flowId: flow.id, continued: true };
    await saveSession();
  },
  async moveCalls({ keys, flowId, name }) {
    if (session.recording) return;
    const found = await chrome.storage.local.get(keys.filter((k) => k.startsWith('call:')));
    if (!Object.keys(found).length) return;
    const { flow, keep } = await findOrMakeFlow({ flowId, name });
    await keep();
    const moved = Object.entries(found).filter(([, c]) => c.flowId !== flow.id);
    await chrome.storage.local.set(Object.fromEntries(moved.map(([, c]) => [`call:${flow.id}:${c.id}`, { ...c, flowId: flow.id }])));
    await chrome.storage.local.remove(moved.map(([k]) => k));
  },
  async stop() {
    // Give calls still in progress a moment to finish.
    for (let i = 0; i < 15 && inflight.size; i++) await new Promise((r) => setTimeout(r, 100));
    const tabs = session.tabs;
    await endSession();
    await Promise.all(tabs.map((tabId) => chrome.debugger.detach({ tabId }).catch(() => {})));
  },
  async addTab({ tabId }) {
    if (!session.recording) return;
    await attach(tabId);
    await saveSession();
  },
  async reload({ tabId }) { await chrome.tabs.reload(tabId); },
  async rename({ flowId, name }) {
    const { flows = [] } = await chrome.storage.local.get('flows');
    const wanted = String(name || '').trim().slice(0, 100);
    if (!wanted) return;
    if (flows.some((f) => f.id !== flowId && f.name.toLowerCase() === wanted.toLowerCase())) {
      throw Object.assign(new Error(), { plain: `“${wanted}” already exists. Choose another name, or move the calls into that task.` });
    }
    await chrome.storage.local.set({ flows: flows.map((f) => (f.id === flowId ? { ...f, name: wanted } : f)) });
  },
  async deleteFlow({ flowId }) {
    if (session.flowId === flowId) return;
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.set({ flows: (all.flows || []).filter((f) => f.id !== flowId) });
    await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith(`call:${flowId}:`)));
  },
  async clearAll() {
    if (session.recording) await commands.stop();
    codePaths.clear();
    const { agreed } = await chrome.storage.local.get('agreed');
    await chrome.storage.local.clear();
    if (agreed) await chrome.storage.local.set({ agreed });
    if (onlySites.length) await chrome.storage.local.set({ onlySites }); // a setting, not a recording
    await saveSession();
  },
};

let queue = ready;
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !Object.hasOwn(commands, msg?.type)) return;
  queue = queue.catch(() => {}).then(() => commands[msg.type](msg));
  queue.then(() => reply({ ok: true }), (e) => reply({ ok: false, error: friendly(e) }));
  return true;
});

// ---- Network events ----------------------------------------------------------

const keyOf = (src, id) => `${src.tabId}:${src.sessionId || ''}:${id}`;

async function save(r, response, bodyText) {
  if (!r.flowId) return;
  const headers = extras.get(r.key)?.[r.hop] || r.headers;
  const type = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] || '';
  const call = {
    id: `${Date.now()}-${++seq}`, flowId: r.flowId, t: r.t, method: r.method, url: cleanUrl(r.url),
    headers: cleanHeaders(headers), body: readBody(r.postData, type), status: response.status, statusText: response.statusText || '',
    mime: response.mimeType || '', response: cleanResponse(bodyText ?? ''),
  };
  await chrome.storage.local.set({ [`call:${r.flowId}:${call.id}`]: call });
}

async function bodyOf(src, requestId) {
  try {
    const { body, base64Encoded } = await chrome.debugger.sendCommand(src, 'Network.getResponseBody', { requestId });
    return base64Encoded ? null : body;
  } catch { return null; } // the page moved on before we could read it
}

const on = {
  async 'Target.attachedToTarget'(src, p) {
    const child = { tabId: src.tabId, sessionId: p.sessionId };
    try { await prepare(child); } catch { /* some workers support less; still let them run */ }
    await chrome.debugger.sendCommand(child, 'Runtime.runIfWaitingForDebugger').catch(() => {});
  },
  async 'Network.requestWillBeSent'(src, p) {
    const key = keyOf(src, p.requestId);
    const prev = inflight.get(key);
    if (p.redirectResponse && prev?.api) save(prev, p.redirectResponse);
    const { method, url, headers, postData, hasPostData } = p.request;
    let api = isApiCall({ type: p.type, method, url });
    if (api && !isWanted(url, onlySites)) {
      api = false;
      const { host } = new URL(url);
      if (!session.ignored?.includes(host)) { session.ignored = [...(session.ignored || []), host]; saveSession(); }
    }
    const script = p.type === 'Script' && /^https?:/.test(url);
    if (!api && !script) { inflight.delete(key); return; }
    const r = { key, api, script, flowId: session.flowId, t: Date.now() + (++seq % 1000) / 1000, method, url, headers, postData, hop: prev ? prev.hop + 1 : 0 };
    inflight.set(key, r);
    if (api && hasPostData && !postData) {
      r.postWait = chrome.debugger.sendCommand(src, 'Network.getRequestPostData', { requestId: p.requestId })
        .then((x) => { r.postData = x.postData; }, () => {});
    }
  },
  async 'Network.requestWillBeSentExtraInfo'(src, p) {
    const key = keyOf(src, p.requestId);
    extras.set(key, [...(extras.get(key) || []), p.headers]);
  },
  async 'Network.responseReceived'(src, p) {
    const r = inflight.get(keyOf(src, p.requestId));
    if (r) r.response = p.response;
  },
  async 'Network.loadingFinished'(src, p) {
    const key = keyOf(src, p.requestId);
    const r = inflight.get(key);
    try {
      if (!r?.response) return;
      if (r.script) {
        if (p.encodedDataLength > MAX_SCRIPT) return;
        const found = findCodePaths((await bodyOf(src, p.requestId)) || '').filter((x) => !codePaths.has(x));
        if (found.length && codePaths.size < 3000) {
          found.forEach((x) => codePaths.add(x));
          await chrome.storage.local.set({ codePaths: [...codePaths] });
        }
        return;
      }
      const text = await bodyOf(src, p.requestId);
      await r.postWait;
      await save(r, r.response, text && text.length <= MAX_RESPONSE ? text : '');
    } finally { inflight.delete(key); extras.delete(key); }
  },
  async 'Network.loadingFailed'(src, p) {
    const key = keyOf(src, p.requestId);
    const r = inflight.get(key);
    inflight.delete(key);
    if (r?.api && r.response) await save(r, r.response); // answered, but the page left early
    extras.delete(key);
  },
};

chrome.debugger.onEvent.addListener(async (src, method, params) => {
  const fn = on[method];
  if (!fn) return;
  if (!session.recording) await ready;
  if (session.recording && session.tabs.includes(src.tabId)) fn(src, params).catch((e) => console.warn(method, e));
});

chrome.debugger.onDetach.addListener(async (src, reason) => {
  await ready;
  if (!session.recording || !session.tabs.includes(src.tabId)) return;
  session.tabs = session.tabs.filter((t) => t !== src.tabId);
  if (reason === 'canceled_by_user') {
    const rest = session.tabs;
    await endSession('Recording stopped because “Cancel” was pressed on Chrome’s bar. Your saved steps are safe.');
    rest.forEach((tabId) => chrome.debugger.detach({ tabId }).catch(() => {}));
  } else if (!session.tabs.length) {
    await endSession('Recording stopped because the tab was closed. Your saved steps are safe.');
  } else await saveSession();
});

// Follow links and sign-in windows that open from a recorded tab.
chrome.tabs.onCreated.addListener(async (tab) => {
  await ready;
  if (!session.recording || !session.tabs.includes(tab.openerTabId)) return;
  await attach(tab.id).then(saveSession, () => {});
});
