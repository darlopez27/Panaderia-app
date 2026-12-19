// Prueba automática de punta a punta: arranca el servidor con SQLite
// temporal y verifica registro, producto, pedido por chat del cliente,
// aparición en el panel y aislamiento entre panaderías.
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const port = 3457;
const dbFile = path.join(os.tmpdir(), 'panaderia-test-' + Date.now() + '.db');
const server = spawn('node', ['server.js'], {
  cwd: path.join(import.meta.dirname, '..'),
  env: { ...process.env, PORT: String(port), SQLITE_PATH: dbFile, DATABASE_URL: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let passed = 0;
const check = (name, cond) => {
  console.log((cond ? '✅ ' : '❌ ') + name);
  if (!cond) process.exitCode = 1; else passed++;
};
const base = `http://localhost:${port}`;
async function req(p, { method = 'GET', body, cookie } = {}) {
  const r = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json().catch(() => ({})),
           cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
try {
  for (let i = 0; i < 50; i++) {
    try { await fetch(base + '/'); break; }
    catch { await new Promise(r => setTimeout(r, 200)); }
  }
  // Panadería A
  const regA = await req('/api/register', { method: 'POST',
    body: { name: 'Panadería La Espiga', email: 'a@test.com', password: 'clave123' } });
  check('registro panadería A', regA.status === 200 && regA.data.bakery.slug === 'panaderia-la-espiga');
  const cookieA = regA.cookie;
  const prod = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Pan campesino', kind: 'producto', cost: 2, price: 5, stock: 20, min_stock: 5 } });
  check('crear producto', prod.status === 200 && prod.data.id > 0);

  // Cliente ve la panadería pública y pide por el chat
  const pub = await req('/api/public/panaderia-la-espiga');
  check('página pública del cliente con productos',
    pub.status === 200 && pub.data.products.length === 1 && pub.data.products[0].price === 5);
  const order = await req('/api/public/panaderia-la-espiga/order', { method: 'POST', body: {
    customer_name: 'María Pérez', phone: '04141234567', fulfillment: 'retiro',
    date: '2026-12-20', time: '10:00', notes: 'bien tostado',
    items: [{ product_id: prod.data.id, qty: 2 }],
    messages: [{ sender: 'bot', text: '¿Qué quieres pedir?' },
               { sender: 'cliente', text: '2 panes campesinos' }],
  }});
  check('pedido del cliente guardado (2 × $5 = $10)',
    order.status === 200 && order.data.total === 10);

  // El pedido aparece en el panel del administrador
  const orders = await req('/api/orders', { cookie: cookieA });
  check('pedido visible en Pedidos del administrador',
    orders.data.orders.length === 1 && orders.data.orders[0].customer_name === 'María Pérez' &&
    orders.data.orders[0].source === 'chat');
  const convs = await req('/api/conversations', { cookie: cookieA });
  check('conversación del chat visible',
    convs.data.conversations.length === 1 && convs.data.conversations[0].messages.length === 2);
  const customers = await req('/api/customers', { cookie: cookieA });
  check('cliente creado desde el pedido',
    customers.data.customers.length === 1 && customers.data.customers[0].total_bought === 10);

  // Avanzar estado y pago
  await req('/api/orders/' + order.data.order_id,
    { method: 'PATCH', cookie: cookieA, body: { status: 'horneando', payment: 'pagado' } });
  const orders2 = await req('/api/orders', { cookie: cookieA });
  check('estado horneando + pagado',
    orders2.data.orders[0].status === 'horneando' && orders2.data.orders[0].payment === 'pagado');

  // Panadería B: aislamiento total
  const regB = await req('/api/register', { method: 'POST',
    body: { name: 'Panadería El Trigo', email: 'b@test.com', password: 'clave456' } });
  const ordersB = await req('/api/orders', { cookie: regB.cookie });
  const productsB = await req('/api/products', { cookie: regB.cookie });
  check('aislamiento: B no ve pedidos ni productos de A',
    ordersB.data.orders.length === 0 && productsB.data.products.length === 0);
  const noAuth = await req('/api/orders');
  check('sin sesión no se puede entrar', noAuth.status === 401);

  // Precio manipulado por el cliente se ignora
  const order2 = await req('/api/public/panaderia-la-espiga/order', { method: 'POST', body: {
    customer_name: 'Juan', items: [{ product_id: prod.data.id, qty: 1, price: 0.01 }],
    messages: [] }});
  check('precio siempre desde la base de datos', order2.data.total === 5);

  // Vista del cliente: sin WhatsApp, sin caja de instrucciones de icono,
  // chat directo con botón discreto de instalar
  const pub2 = await req('/api/public/panaderia-la-espiga');
  check('API pública no expone WhatsApp', !('whatsapp' in pub2.data.bakery));
  const pageHtml = await (await fetch(base + '/p/panaderia-la-espiga')).text();
  check('página del cliente sin WhatsApp ni «Agregar como icono»',
    !/whatsapp/i.test(pageHtml) && !pageHtml.includes('Agregar como icono'));
  check('página del cliente usa manifiesto propio de la panadería',
    pageHtml.includes('/p/panaderia-la-espiga/manifest.webmanifest'));
  const appJs = await (await fetch(base + '/app.js')).text();
  const customerCode = appJs.slice(appJs.indexOf('CLIENTE:'), appJs.indexOf('ADMINISTRADOR'));
  check('código del chat del cliente sin WhatsApp ni wa.me',
    !/whatsapp|wa\.me/i.test(customerCode));
  check('código del cliente sin caja «Agregar como icono»',
    !customerCode.includes('Agregar como icono'));
  check('chat directo con instalación de un toque (beforeinstallprompt)',
    customerCode.includes('beforeinstallprompt') && customerCode.includes('install-btn'));
  const manifest = await (await fetch(
    base + '/p/panaderia-la-espiga/manifest.webmanifest')).json();
  check('manifiesto: el icono abre el chat de la panadería',
    manifest.start_url === '/p/panaderia-la-espiga' &&
    manifest.icons.some(i => i.sizes === '192x192' && i.type === 'image/png') &&
    manifest.icons.some(i => i.sizes === '512x512' && i.type === 'image/png'));
  const icon = await fetch(base + '/icon-192.png');
  check('icono PNG 192 servido', icon.status === 200 &&
    (icon.headers.get('content-type') || '').includes('image/png'));

  console.log(`\n${passed} pruebas pasaron`);
} finally {
  server.kill();
  fs.rmSync(dbFile, { force: true });
}
