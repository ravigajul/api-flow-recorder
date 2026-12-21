// A small fake shop with sign-in, cookies + forgery check, ids, an embedded page, a popup and tracking noise.
import http from 'node:http';
export function startSite(port) {
  let token = '', orders = new Map(), next = 90210, sid = '';
  const reset = () => { token = ''; orders = new Map(); next += 1000; sid = ''; };
  const page = (b) => `<!doctype html><title>Shop</title>${b}`;
  const server = http.createServer(async (q, s) => {
    let body = ''; for await (const c of q) body += c;
    const u = new URL(q.url, 'http://x'); const p = u.pathname;
    const send = (code, v, h = {}) => { s.writeHead(code, { 'content-type': typeof v === 'string' ? 'text/html' : 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', ...h }); s.end(typeof v === 'string' ? v : JSON.stringify(v)); };
    if (q.method === 'OPTIONS') return send(200, {});
    if (p === '/') { sid = 'sess-' + Math.random().toString(36).slice(2); return send(200, page(`<style>body{font:16px/1.5 system-ui;max-width:640px;margin:40px auto;padding:0 16px}button{font:inherit;padding:8px 14px;margin:4px 0}iframe{display:none}</style>
<h1>Demo shop</h1><p>A fake site for trying API Flow Recorder. Status: <b id=status>not signed in</b></p>
<h2>Login</h2><button id=login>Sign in</button>
<h2>Orders</h2><button id=order>Place an order, pay, then cancel it</button><br><button id=bad>Place an order that fails</button>
<h2>Help</h2><button id=pop>Open help in a new tab</button>
<form method=post action=/contact><input name=message value=hello aria-label=Message> <button id=contact>Send message</button></form>
<script>new MutationObserver(()=>{document.getElementById('status').textContent=document.title}).observe(document.querySelector('title'),{childList:true})</script><iframe src="http://localhost:${port}/frame"></iframe><script src=/app.js></script>`), { 'set-cookie': `sid=${sid}; HttpOnly; Path=/` }); }
    if (p === '/frame') return send(200, page(`<script>fetch('/api/v1/recommendations?limit=3')</script>`));
    if (p === '/popup') return send(200, page(`<script>setTimeout(()=>fetch('/api/v1/help-topics'),800)</script>`));
    if (p === '/app.js') { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end(`
      let t; const j=(m,u,b,h={})=>fetch(u,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{}),...h},body:b&&JSON.stringify(b)}).then(r=>r.json());
      const unused=(id)=>j('POST',\`/api/v1/orders/\${id}/refund\`);
      const go=(id,f)=>document.getElementById(id).onclick=f;
      go('login',async()=>{t=(await j('POST','/api/v1/login',{email:'pat@example.com',password:'hunter2-secret'})).data.access_token; await j('GET','/api/v1/me'); document.title='signed in'});
      go('order',async()=>{const o=await j('POST','/api/v1/orders',{sku:'A1',qty:2},{'x-request-id':crypto.randomUUID()}); await j('GET','/api/v1/orders/'+o.id); await j('POST','/api/v1/payments',{orderId:o.id,amount:5}); await j('POST','/api/v1/orders/'+o.id+'/cancel',{reason:'test'}); await j('PUT','/api/v1/prefs',{theme:'dark'},{'x-csrf-token':'csrf-abcdef-123'}); await fetch('/g/collect?x=1'); for(const i of ['sh','sho','shoe']) await j('GET','/api/v1/search?q='+i+'%20a'); document.title='ordered'});
      go('bad',async()=>{await j('POST','/api/v1/orders',{sku:'',qty:2}); document.title='bad'});
      go('pop',()=>window.open('/popup'));`); }
    if (p === '/g/collect') return send(200, {});
    if (p === '/contact') { s.writeHead(302, { location: '/thanks' }); return s.end(); }
    if (p === '/thanks') return send(200, page('<p>Thanks, message sent.</p><a href=/>Back to the shop</a>'));
    if (p === '/api/v1/recommendations') return send(200, { items: [1] });
    if (p === '/api/v1/help-topics') return send(200, { topics: ['a'] });
    if (p === '/api/v1/login') { const b = JSON.parse(body); if (b.password !== 'hunter2-secret') return send(401, { error: 'no' }); token = 'tok_' + Math.random().toString(36).slice(2) + 'abcdef'; return send(200, { data: { access_token: token } }); }
    if (!token || q.headers.authorization !== 'Bearer ' + token) return send(401, { error: 'sign in' });
    if (p === '/api/v1/me') return send(200, { fullName: 'Pat Private', email: 'pat@example.com' });
    if (p === '/api/v1/search') return send(u.searchParams.get('q').endsWith(' a') ? 200 : 400, { hits: [] });
    if (p === '/api/v1/prefs') return send(q.headers.cookie?.includes('sid=' + sid) && q.headers['x-csrf-token'] ? 200 : 403, { ok: 1 });
    if (p === '/api/v1/orders') { const b = JSON.parse(body); if (!b.sku) return send(422, { error: 'sku' }); const id = next++; orders.set(id, 1); return send(201, { id, total: 5 }); }
    if (p === '/api/v1/payments') { const id = JSON.parse(body).orderId; return send(typeof id === 'number' && orders.has(id) ? 200 : 404, { paid: true }); }
    const m = /^\/api\/v1\/orders\/(\d+)(\/cancel)?$/.exec(p);
    if (m) return send(orders.has(+m[1]) ? 200 : 404, { id: +m[1] });
    send(404, { error: 'nope' });
  });
  return new Promise((r) => server.listen(port, () => r({ reset, close: () => server.close() })));
}
