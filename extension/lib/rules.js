// Shared rules: what counts as an API call, what is secret, what is an ID.

// Only used to add a "may be tracking" label. Nothing is left out because of this list.
const TRACKING_HOSTS = [
  'tealiumiq.com', 'tiqcdn.com', 'adsrvr.org',
  'google-analytics.com', 'analytics.google.com', 'googletagmanager.com', 'doubleclick.net', 'googlesyndication.com',
  'googleadservices.com', 'facebook.com', 'facebook.net', 'segment.io', 'segment.com', 'mixpanel.com', 'amplitude.com',
  'hotjar.com', 'hotjar.io', 'fullstory.com', 'clarity.ms', 'sentry.io', 'nr-data.net', 'newrelic.com',
  'datadoghq.com', 'datadoghq.eu', 'browser-intake-datadoghq.com', 'dynatrace.com', 'applicationinsights.azure.com',
  'services.visualstudio.com', 'omtrdc.net', 'demdex.net', 'adobedc.net', 'quantummetric.com', 'optimizely.com',
  'launchdarkly.com', 'bugsnag.com', 'logrocket.io', 'lr-ingest.io', 'heapanalytics.com', 'pendo.io', 'cookielaw.org',
  'onetrust.com', 'go-mpulse.net', 'bing.com', 'linkedin.com', 'tiktok.com', 'criteo.com', 'intercom.io',
];
const STATIC_FILES = /\.(js|mjs|css|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|mp4|webm|mp3)$/i;

export function maybeTracking(host) {
  return /^s?metrics\./.test(host) || TRACKING_HOSTS.some((n) => host === n || host.endsWith('.' + n));
}

// "example.com, https://*.example.org/path" -> { sites: ['example.com', 'example.org'], bad: [] }
export function parseSites(text) {
  const sites = new Set(), bad = [];
  for (const raw of String(text || '').split(/[\s,;]+/).filter(Boolean)) {
    let host = '';
    try { host = new URL('http://' + raw.replace(/^[a-z]+:\/\//i, '').replace(/^\*?\./, '')).hostname; } catch { /* reported below */ }
    if (host === 'localhost' || /^[^.*]+(\.[^.*]+)+$/.test(host)) sites.add(host); else bad.push(raw);
  }
  return { sites: [...sites], bad };
}

// An empty list means every website. A listed website includes everything under it.
export function isWanted(url, sites) {
  if (!sites.length) return true;
  const host = new URL(url).hostname;
  return sites.some((s) => host === s || host.endsWith('.' + s));
}

export function isApiCall({ type, method, url }) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (!/^https?:$/.test(u.protocol) || method === 'OPTIONS') return false;
  // Older sites submit forms as page loads rather than background calls.
  if (type === 'Document') return method !== 'GET';
  if (!['XHR', 'Fetch', 'EventSource', 'Ping'].includes(type)) return false;
  return method !== 'GET' || !STATIC_FILES.test(u.pathname);
}

const norm = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');

// Long-lived or highly sensitive: never written to storage at all.
export function isNeverStore(key) {
  const k = norm(key);
  return /(password|passwd|passphrase|passcode|pwd)$/.test(k)
    || ['pass', 'pin', 'cvv', 'cvc', 'cvv2', 'securitycode', 'cardnumber', 'ccnumber', 'ssn', 'socialsecuritynumber', 'otp', 'mfacode'].includes(k);
}

export function isSecretKey(key) {
  return /token|secret|apikey|subscriptionkey|sessionid|signature|authorization|credential|assertion|codeverifier|csrf|xsrf|^sig$|^cookie$|^jwt$/.test(norm(key));
}

export const looksLikeJwt = (v) => /^(Bearer\s+)?eyJ[\w-]+\.[\w-]+\.[\w-]*$/.test(v);

export function isIdSegment(s) {
  if (/^v\d+(\.\d+)?$/i.test(s)) return false;
  if (/^\d+$/.test(s)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return true;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return true;
  if (/^[^@\s]+(@|%40)[^@\s]+\.\w+$/.test(s)) return true;
  if (/^[0-9a-f]{12,}$/i.test(s) && /\d/.test(s)) return true;
  return s.length >= 6 && /^[\w-]+$/.test(s) && (s.match(/\d/g) || []).length >= 3;
}

export function camel(s) {
  const words = String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
  return words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('') || 'value';
}

export const singular = (s) =>
  s.replace(/ies$/i, 'y').replace(/(ss|x|ch|sh)es$/i, '$1').replace(/([^s])s$/i, '$1');

// ---- Bodies ---------------------------------------------------------------

export function mapLeaves(node, fn, key = '', path = []) {
  if (Array.isArray(node)) return node.map((v, i) => mapLeaves(v, fn, key, [...path, i]));
  if (node && typeof node === 'object') {
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, mapLeaves(v, fn, k, [...path, k])]));
  }
  return fn(node, key, path);
}

export function parseJson(text) {
  if (typeof text !== 'string' || !/^\s*[[{]/.test(text)) return undefined;
  try { return JSON.parse(text); } catch { return undefined; }
}

export function parseMultipart(text, contentType) {
  const b = /boundary="?([^";]+)"?/i.exec(contentType)?.[1];
  if (!b || !text) return [];
  return text.split('--' + b).slice(1, -1).map((part) => {
    const at = part.indexOf('\r\n\r\n');
    const head = part.slice(0, at);
    const key = /name="([^"]*)"/i.exec(head)?.[1] ?? '';
    return /filename="/i.test(head) ? { key, file: true } : { key, value: part.slice(at + 4).replace(/\r\n$/, '') };
  }).filter((p) => p.key);
}

// Numbers count too: a PIN is often sent as 1234 rather than "1234". A number called
// "pass" is left alone, because it is nearly always a tally.
const mustHide = (v, k) => isNeverStore(k)
  && ((typeof v === 'string' && v !== '') || (typeof v === 'number' && norm(k) !== 'pass'));

function hideInJson(text, json, swap) {
  let hidden = false;
  const safe = mapLeaves(json, (v, k) => { if (!mustHide(v, k)) return v; hidden = true; return swap(k); });
  // Keep the original text when nothing was hidden: re-writing it would round very large numbers.
  return hidden ? JSON.stringify(safe) : text;
}

// Websites sometimes send a password or card number back.
export function cleanResponse(text) {
  const json = parseJson(text);
  return json === undefined ? text : hideInJson(text, json, () => '(hidden)');
}

export const cleanHeaders = (headers) =>
  Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k, mustHide(v, k) ? `{{${camel(k)}}}` : v]));

// Turns raw request text into {kind, ...} and swaps passwords for a blank variable
// before anything is saved.
export function readBody(text, contentType = '') {
  if (!text) return null;
  const hide = (v, k) => (mustHide(v, k) ? `{{${camel(k)}}}` : v);
  if (/multipart\/form-data/i.test(contentType)) {
    return { kind: 'multipart', fields: parseMultipart(text, contentType).map((f) => (f.file ? f : { ...f, value: hide(f.value, f.key) })) };
  }
  if (/x-www-form-urlencoded/i.test(contentType)) {
    return { kind: 'form', fields: [...new URLSearchParams(text)].map(([key, value]) => ({ key, value: hide(value, key) })) };
  }
  const json = parseJson(text);
  if (json !== undefined) return { kind: 'json', text: hideInJson(text, json, (k) => `{{${camel(k)}}}`) };
  return { kind: 'text', text };
}

export function cleanUrl(url) {
  const u = new URL(url);
  u.hash = '';
  u.username = ''; u.password = '';
  if (![...u.searchParams.keys()].some(isNeverStore)) return u.href;
  const q = u.search.slice(1).split('&').map((p) => {
    const k = p.split('=')[0];
    return isNeverStore(k) ? `${k}={{${camel(k)}}}` : p;
  });
  return u.origin + u.pathname + '?' + q.join('&');
}

// ---- API paths mentioned in the site's own code ----------------------------

const API_WORD = /^(api|apis|rest|graphql|gateway|bff|svc|services?|v\d+)$/i;

export function findCodePaths(source) {
  const out = new Set();
  const re = /(["'`])((?:https?:\/\/[\w.-]+(?::\d+)?)?\/?[\w\-.~/${}():[\]]{4,160})\1/g;
  for (const m of source.matchAll(re)) {
    let p = m[2].replace(/^https?:\/\/[^/]+/, '').replace(/\$\{[^}]*\}/g, '{}').replace(/\{[^}]+\}/g, '{}').replace(/\/:[\w]+/g, '/{}');
    if (/[$()[\]:]/.test(p) || STATIC_FILES.test(p)) continue;
    if (!p.startsWith('/')) p = '/' + p;
    const segs = p.split('/').filter(Boolean);
    if (segs.length < 2 || !segs.some((s) => API_WORD.test(s)) || API_WORD.test(segs.at(-1))) continue;
    out.add(p);
  }
  return [...out];
}

export const templatePath = (pathname) =>
  '/' + pathname.split('/').filter(Boolean).map((s) => (isIdSegment(s) ? '{}' : s)).join('/');

export function notCovered(codePaths, seenUrls) {
  const seen = [...new Set(seenUrls.map((u) => templatePath(new URL(u).pathname)))];
  return codePaths.filter((p) => {
    const open = p.endsWith('/'); // code adds something after it, e.g. "/api/orders/" + id
    const want = '/' + p.split('/').filter(Boolean).join('/');
    return !seen.some((s) => (open ? (s + '/').includes(want + '/') : s.endsWith(want)));
  }).sort();
}
