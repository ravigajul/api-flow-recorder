// Turns recorded calls into one Postman v2.1 collection file.
import { camel, singular, isIdSegment, isSecretKey, looksLikeJwt, maybeTracking, mapLeaves, parseJson } from './rules.js';

const DROP_HEADERS = /^(:.*|host|connection|content-length|accept-encoding|accept-language|user-agent|pragma|cache-control|priority|dnt|te|upgrade-insecure-requests|if-none-match|if-modified-since|sec-.*|traceparent|tracestate|newrelic|x-newrelic.*|x-datadog.*|sentry-trace|baggage|expect)$/i;
const REQUEST_ID = /^x-.*(request|correlation|trace|transaction)-?id$/i;
const UUID = /^[0-9a-f-]{36}$/i;
const ok = (c) => c.status >= 200 && c.status < 400;
const header = (h, name) => Object.entries(h || {}).find(([k]) => k.toLowerCase() === name)?.[1];
const splitAuth = (v) => /^(\w+)\s+(.+)$/.exec(v)?.slice(1) ?? ['', v];
const mark = (name) => `{{${name}}}`;

class Variables {
  constructor() { this.byName = new Map(); }
  // Same idea + same value = same variable. A different value gets its own name.
  add(base, value, secret = false) {
    value = String(value);
    if (secret && value) for (const [n, v] of this.byName) if (v.secret && v.value === value) return n;
    for (let i = 1; ; i++) {
      const name = i === 1 ? base : `${base}${i}`;
      const have = this.byName.get(name);
      if (!have) { this.byName.set(name, { value, secret }); return name; }
      if (have.value === value) return name;
    }
  }
}

function leaves(json) {
  const out = [];
  mapLeaves(json, (v, key, path) => { if (v !== null && v !== '' && typeof v !== 'boolean') out.push({ v: String(v), key, path }); return v; });
  return out;
}

function resourceBefore(segs, i) {
  for (let j = i - 1; j >= 0; j--) if (!isIdSegment(segs[j]) && !/^v\d+$/i.test(segs[j])) return singular(segs[j]);
  return 'item';
}

function bodyValues(body) {
  if (!body) return [];
  if (body.kind === 'json') return leaves(parseJson(body.text)).map((l) => l.v);
  return (body.fields || []).filter((f) => !f.file).map((f) => f.value);
}

const pathSegs = (url) => new URL(url).pathname.split('/').slice(1);
const rawQuery = (url) => (url.split('?')[1] || '').split('&').filter(Boolean).map((p) => {
  const i = p.indexOf('=');
  return i < 0 ? { key: p, value: null } : { key: p.slice(0, i), value: p.slice(i + 1) };
});

function humanName(c) {
  const gql = parseJson(c.body?.text);
  if (gql?.operationName) return words(gql.operationName);
  const segs = pathSegs(c.url).filter(Boolean);
  const nouns = segs.filter((s) => !isIdSegment(s) && !/^(api|apis|rest|v\d+(\.\d+)?)$/i.test(s));
  const last = nouns.at(-1) || 'home';
  const endsInId = segs.length && isIdSegment(segs.at(-1));
  const verb = { GET: 'Get', POST: 'Submit', PUT: 'Update', PATCH: 'Update', DELETE: 'Delete' }[c.method] || c.method;
  const parent = nouns.length > 1 && !endsInId ? ` (${words(nouns.at(-2)).toLowerCase()})` : '';
  return `${verb} ${words(endsInId ? singular(last) : last).toLowerCase()}${parent}`;
}
const words = (s) => {
  const t = decodeURIComponent(s.replace(/%(?![0-9a-f]{2})/gi, '%25')).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};
export { humanName };

// Calls that differ only in their values are the same request.
export function signature(c) {
  const path = pathSegs(c.url).map((s) => (isIdSegment(s) ? '{}' : s)).join('/');
  const q = rawQuery(c.url).map((p) => p.key).sort().join(',');
  let b = '';
  const json = c.body?.kind === 'json' ? parseJson(c.body.text) : null;
  if (json && !Array.isArray(json)) {
    b = Object.keys(json).sort().join(',');
    for (const k of ['operationName', 'action', 'operation', 'method', 'type']) if (typeof json[k] === 'string') b += `|${json[k]}`;
  } else if (c.body?.fields) {
    b = c.body.fields.map((f) => (/^(action|operation|method|type)$/i.test(f.key) ? `${f.key}=${f.value}` : f.key)).sort().join(',');
  }
  return [c.method, new URL(c.url).origin, path, q, b].join(' ');
}

/**
 * @param {{name:string, flows:{id:string,name:string}[], calls:object[], share:boolean}} input
 * share=true  : sign-in details blank, response examples show structure only.
 * share=false : the user's current sign-in is included so requests work straight away.
 */
export function buildCollection({ name, flows, calls, share }) {
  calls = [...calls].sort((a, b) => a.t - b.t);
  const vars = new Variables();
  const saves = new Map(); // call id -> [{name, path}] values to pick up from its response

  // 1. Sign-in headers: newest value per website wins.
  const secretHeader = (k, v) => k.toLowerCase() === 'cookie' || isSecretKey(k) || looksLikeJwt(v);
  const auth = new Map();
  for (const c of calls) for (const [k, v] of Object.entries(c.headers || {})) {
    if (DROP_HEADERS.test(k) || !secretHeader(k, v)) continue;
    const [scheme, token] = k.toLowerCase() === 'cookie' ? ['', v] : splitAuth(v);
    const key = [new URL(c.url).origin, k.toLowerCase(), scheme].join(' ');
    const a = auth.get(key) || { k, scheme, seen: new Set() };
    a.seen.add(token); a.token = token; auth.set(key, a);
  }
  for (const a of auth.values()) {
    const base = a.k.toLowerCase() === 'authorization' ? (/basic/i.test(a.scheme) ? 'basicAuth' : 'authToken') : camel(a.k.replace(/^x-/i, ''));
    a.name = vars.add(base, a.token, true);
  }

  // 2. Values handed out by one call and used by a later one (sign-in tokens, new order numbers...).
  const addSave = (c, n, path) => {
    const list = saves.get(c.id) || [];
    if (!list.some((s) => s.name === n)) saves.set(c.id, [...list, { name: n, path }]);
  };
  const linked = new Map(); // value -> variable name
  calls.forEach((c, i) => {
    if (!ok(c) || !c.response) return;
    const found = leaves(parseJson(c.response) ?? null);
    for (const a of auth.values()) {
      const hit = a.k.toLowerCase() !== 'cookie' && found.find((l) => a.seen.has(l.v));
      if (hit) addSave(c, a.name, hit.path);
    }
    if (c.method === 'GET') return;
    for (const l of found) {
      if (!/(id|number|no|key|code|ref|reference)$/i.test(l.key) || isSecretKey(l.key) || linked.has(l.v)) continue;
      const segsUsed = (d) => pathSegs(d.url).includes(l.v);
      const later = calls.slice(i + 1);
      if (!later.some((d) => segsUsed(d) || (l.v.length >= 4 && (rawQuery(d.url).some((q) => q.value === l.v) || bodyValues(d.body).includes(l.v))))) continue;
      if (calls.slice(0, i).some((d) => segsUsed(d) || bodyValues(d.body).includes(l.v))) continue; // it already existed
      const segs = pathSegs(c.url).filter(Boolean);
      const n = vars.add(/^id$/i.test(l.key) ? camel(resourceBefore(segs, segs.length)) + 'Id' : camel(l.key), l.v);
      linked.set(l.v, n);
      addSave(c, n, l.path);
    }
  });
  const link = (v, before) => {
    const n = linked.get(String(v));
    return n && (before || String(v).length >= 4) ? n : null;
  };

  // ---- one request ----
  const secretVar = (key, v) => vars.add(camel(key), v, true);
  const isSecretValue = (k, v) => typeof v === 'string' && !v.startsWith('{{') && ((isSecretKey(k) && v.length >= 8) || looksLikeJwt(v));

  function request(c) {
    const segs = pathSegs(c.url);
    const path = segs.map((s, i) => {
      const n = link(s, true);
      if (n) return mark(n);
      if (!isIdSegment(s)) return s;
      const kind = /^\d{4}-\d{2}-\d{2}/.test(s) ? 'Date' : 'Id';
      return mark(vars.add(camel(resourceBefore(segs, i)) + kind, s));
    });
    const query = rawQuery(c.url).map(({ key, value }) => {
      if (value === null) return { key, value: null };
      const n = isSecretValue(key, value) ? secretVar(key, value) : link(value);
      return { key, value: n ? mark(n) : value };
    });
    // The real address stays visible so it is clear which website each request goes to.
    const site = new URL(c.url);
    const raw = `${site.origin}/${path.join('/')}${query.length ? '?' + query.map((q) => (q.value === null ? q.key : `${q.key}=${q.value}`)).join('&') : ''}`;

    const hasCookie = !!header(c.headers, 'cookie');
    const headers = [];
    for (const [k, v] of Object.entries(c.headers || {})) {
      if (DROP_HEADERS.test(k)) continue;
      if (/^(origin|referer)$/i.test(k) && !(hasCookie && c.method !== 'GET')) continue; // only needed by forgery checks
      if (/^referer$/i.test(k)) { headers.push({ key: k, value: v.split(/[?#]/)[0] }); continue; }
      if (/^content-type$/i.test(k) && c.body?.kind === 'multipart') continue; // Postman writes its own
      const scheme = k.toLowerCase() === 'cookie' ? '' : splitAuth(v)[0];
      const a = secretHeader(k, v) && auth.get([new URL(c.url).origin, k.toLowerCase(), scheme].join(' '));
      if (a) headers.push({ key: k, value: `${a.scheme ? a.scheme + ' ' : ''}${mark(a.name)}` });
      else if (REQUEST_ID.test(k) && UUID.test(v)) headers.push({ key: k, value: '{{$guid}}' });
      else headers.push({ key: k, value: v });
    }
    const out = { method: c.method, header: headers, url: { raw, protocol: site.protocol.slice(0, -1), host: site.hostname.split('.'), ...(site.port ? { port: site.port } : {}), path, ...(query.length ? { query } : {}) } };
    const body = requestBody(c.body);
    if (body) out.body = body;
    return out;
  }

  function requestBody(b) {
    if (!b) return null;
    const field = (f) => {
      const n = isSecretValue(f.key, f.value) ? secretVar(f.key, f.value) : link(f.value);
      return { key: f.key, value: n ? mark(n) : f.value, type: 'text' };
    };
    if (b.kind === 'form') return { mode: 'urlencoded', urlencoded: b.fields.map(field) };
    if (b.kind === 'multipart') return { mode: 'formdata', formdata: b.fields.map((f) => (f.file ? { key: f.key, type: 'file', src: [] } : field(f))) };
    if (b.kind === 'text') return { mode: 'raw', raw: b.text };
    let changed = false;
    const json = mapLeaves(parseJson(b.text), (v, k) => {
      const n = isSecretValue(k, v) ? secretVar(k, v) : link(v);
      if (!n) return v;
      changed = true;
      return typeof v === 'number' ? `@@num:${n}@@` : mark(n);
    });
    let raw = b.text;
    if (changed) raw = JSON.stringify(json, null, 2).replace(/"@@num:(\w+)@@"/g, '{{$1}}');
    else if (!/\d{16,}/.test(raw)) raw = JSON.stringify(json, null, 2);
    return { mode: 'raw', raw, options: { raw: { language: 'json' } } };
  }

  function example(c) {
    const json = parseJson(c.response);
    let body = '';
    if (json !== undefined) {
      body = JSON.stringify(mapLeaves(json, (v, k) => {
        if (share) return v === null ? null : typeof v === 'number' ? 0 : typeof v === 'boolean' ? v : 'text';
        return isSecretValue(k, v) ? '(hidden)' : v;
      }), null, 2);
    } else if (!share) body = c.response || '';
    const type = c.mime || (json !== undefined ? 'application/json' : 'text/plain');
    return {
      name: `${c.status} ${ok(c) ? 'worked' : 'did not work'}`,
      originalRequest: request(c),
      status: c.statusText || '', code: c.status,
      _postman_previewlanguage: json !== undefined ? 'json' : 'text',
      header: [{ key: 'Content-Type', value: type }], cookie: [], body,
    };
  }

  // Name the website on each request, unless there is only one.
  const hostOf = (c) => new URL(c.url).host;
  const manySites = new Set(calls.map(hostOf)).size > 1;
  const sites = new Map(); // website -> {requests, flows}

  // 3. A folder per flow, one entry per distinct request.
  const item = flows.map((f) => {
    const groups = new Map();
    for (const c of calls.filter((x) => x.flowId === f.id)) {
      const s = signature(c);
      groups.set(s, [...(groups.get(s) || []), c]);
    }
    const names = new Map();
    const items = [...groups.values()].map((g) => {
      // Prefer the call whose response feeds later requests, then the newest one that worked.
      const best = g.find((c) => ok(c) && saves.has(c.id)) || g.findLast(ok) || g.at(-1);
      const host = hostOf(best);
      const site = sites.get(host) || { requests: 0, flows: new Set() };
      site.requests++; site.flows.add(f.name); sites.set(host, site);
      let n = (manySites ? `${host.replace(/^www\./, '')} · ` : '') + humanName(best);
      const used = (names.get(n) || 0) + 1;
      names.set(n, used);
      if (used > 1) n += ` (${used})`;
      const examples = [best, ...g.filter((c) => c !== best)].filter((c, i, all) => all.findIndex((d) => d.status === c.status) === i);
      const save = saves.get(best.id) || [];
      const exec = [
        `pm.test("Responds like it did when recorded (${best.status})", () => pm.response.to.have.status(${best.status}));`,
        ...(save.length ? [
          '', '// Pick up values that later requests need.',
          'if (pm.response.code < 400) {',
          '  const pick = (path) => path.reduce((v, k) => (v == null ? v : v[k]), pm.response.json());',
          ...save.map((s) => `  if (pick(${JSON.stringify(s.path)}) != null) pm.collectionVariables.set(${JSON.stringify(s.name)}, String(pick(${JSON.stringify(s.path)})));`),
          '}'] : []),
      ];
      const req = request(best);
      req.description = [
        `Website: **${new URL(best.url).host}**`,
        `Recorded while doing: **${f.name}**.`,
        `Seen ${g.length} time${g.length > 1 ? 's' : ''}. Result when recorded: ${best.status}.`,
        save.length ? `Fills in for later requests: ${save.map((s) => `\`${s.name}\``).join(', ')}.` : '',
        c4(best) ? 'Attach a file in the Body tab before sending.' : '',
        best.method !== 'GET' ? 'Sending this may change real data on the site.' : '',
      ].filter(Boolean).join('\n\n');
      return {
        name: n, request: req, response: examples.map(example),
        ...(best.status >= 300 && best.status < 400 ? { protocolProfileBehavior: { followRedirects: false } } : {}),
        event: [{ listen: 'test', script: { type: 'text/javascript', exec } }],
      };
    });
    return { name: f.name, item: items };
  }).filter((f) => f.item.length);

  // Passwords were never stored: declare them as blanks for the user to fill in.
  const blanks = new Set([...JSON.stringify(item).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).filter((n) => !vars.byName.has(n)));
  const variable = [
    ...[...vars.byName].map(([key, v]) => ({ key, value: share && v.secret ? '' : v.value, type: 'string' })),
    ...[...blanks].map((key) => ({ key, value: '', type: 'string' })),
  ];
  const secretNames = [...vars.byName].filter(([, v]) => v.secret).map(([k]) => k);
  const needs = [...blanks, ...(share ? secretNames : [])];

  return {
    info: {
      name,
      description: [
        'Recorded by clicking through the website. Each folder is one flow, in the order it happened.',
        [`## Websites used: ${sites.size}`, '', '| Website | Requests | Used in | Note |', '|---|---|---|---|',
          ...[...sites].sort((a, b) => b[1].requests - a[1].requests)
            .map(([h, s]) => `| ${h} | ${s.requests} | ${[...s.flows].map((x) => x.replace(/\|/g, '/')).join(', ')} | ${maybeTracking(h) ? 'May be tracking' : ''} |`)].join('\n'),
        '**Before you start:** requests are real. Anything that creates, changes or deletes will do so on the site.',
        needs.length ? `**Fill these in first** (click the collection name, then Variables): ${needs.map((n) => `\`${n}\``).join(', ')}.` : '',
        !share && secretNames.length ? '**Private:** this file contains your sign-in. Do not share it. When your sign-in expires, run the sign-in request again if you recorded it, or make a new recording.' : '',
        'Only calls made by the browser are here. Calls between servers are not visible to the recorder.',
      ].filter(Boolean).join('\n\n'),
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item, variable,
  };
}

const c4 = (c) => c.body?.fields?.some((f) => f.file);
