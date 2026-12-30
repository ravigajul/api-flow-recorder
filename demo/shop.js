// The page is static. Its data comes from DummyJSON, a free practice API that only pretends to save changes,
// so the requests in a recording also work when they are sent from Postman.
const API = 'https://dummyjson.com';
const $ = (id) => document.getElementById(id);
let user = null;

async function call(method, path, body) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (user) headers.authorization = `Bearer ${user.accessToken}`;
  const reply = await fetch(API + path, { method, headers, body: body && JSON.stringify(body) });
  if (!reply.ok) throw new Error(`The practice API answered ${reply.status}`);
  return reply.json();
}

// Shows what went wrong in the place the person is looking at, and stops double clicks.
async function run(button, status, work) {
  button.disabled = true;
  try { await work(); } catch (e) { status.textContent = `${e.message}. Wait a minute and try again.`; button.disabled = false; }
}

$('login').onsubmit = (event) => {
  event.preventDefault();
  run($('signin'), $('who'), async () => {
    const { username, password } = Object.fromEntries(new FormData(event.target));
    user = await call('POST', '/auth/login', { username, password });
    const me = await call('GET', '/auth/me');
    $('who').textContent = `Signed in as ${me.firstName}`;
    $('cart').textContent = 'Your cart is empty.';
    document.querySelectorAll('#products button').forEach((b) => { b.disabled = false; });
  });
};

$('empty').onclick = () => run($('empty'), $('cart'), async () => {
  await call('DELETE', '/auth/carts/5');
  $('cart').textContent = 'Your cart is empty.';
});

// The pictures are this project's own drawings, named after the product's id.
function card(product) {
  const add = Object.assign(document.createElement('button'), { textContent: 'Add to cart', disabled: !user });
  add.setAttribute('aria-label', `Add ${product.title} to cart`);
  add.onclick = () => run(add, $('cart'), async () => {
    const cart = await call('POST', '/auth/carts/add', { userId: user.id, products: [{ id: product.id, quantity: 1 }] });
    $('cart').textContent = `${product.title} added. Total $${cart.total}`;
    $('empty').disabled = false; add.disabled = false;
  });
  const item = document.createElement('li');
  const text = document.createElement('p');
  text.append(product.title, document.createElement('br'), `$${product.price}`);
  item.append(Object.assign(document.createElement('img'), { src: `images/${product.id}.svg`, alt: '', onerror: (e) => { e.target.style.visibility = 'hidden'; } }), text, add);
  return item;
}

call('GET', '/products/category/kitchen-accessories?limit=4&select=title,price')
  .then(({ products }) => $('products').replaceChildren(...products.map(card)))
  .catch((e) => { $('products').textContent = `${e.message}. Wait a minute and refresh the page.`; });

// Comes from this site rather than the practice API, so a recording shows two websites.
fetch('notice.json').then((r) => r.json()).then((n) => { $('notice').textContent = n.message; }).catch(() => {});
