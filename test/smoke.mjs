// Pruebas de punta a punta: servidor con SQLite temporal.
// App simple y elegante: Hoy, Pedidos, Chat, Productos,
// Inventario de Insumos. Sin cálculos de elaboración.
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const port = 3457;
const dbFile = path.join(os.tmpdir(), 'panaderia-test-' + Date.now() + '.db');
const server = spawn('node', ['server.js'], {
  cwd: path.join(import.meta.dirname, '..'),
  env: { ...process.env, PORT: String(port), SQLITE_PATH: dbFile,
    DATABASE_URL: '', RATE_FETCH: 'off',
    SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', d => { serverLog += d; });
server.stderr.on('data', d => { serverLog += d; });
let passed = 0;
const check = (name, cond) => {
  console.log((cond ? '✅ ' : '❌ ') + name);
  if (!cond) process.exitCode = 1; else passed++;
};
const base = `http://localhost:${port}`;
async function req(p, { method = 'GET', body, cookie } = {}) {
  const r = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json().catch(() => ({})),
    cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
try {
  for (let i = 0; i < 50; i++) {
    try { await fetch(base + '/'); break; }
    catch { await new Promise(r => setTimeout(r, 200)); }
  }

  // Registro y producto simple (nombre, categoría, precio, stock)
  const regA = await req('/api/register', { method: 'POST',
    body: { name: 'Panadería La Espiga', email: 'a@test.com', password: 'clave123' } });
  check('registro panadería A',
    regA.status === 200 && regA.data.bakery.slug === 'panaderia-la-espiga');
  const cookieA = regA.cookie;
  const prod = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Pan francés', kind: 'producto', category: 'Panadería',
      price: 0.5, stock: 100, unit: 'unidad' } });
  check('crear producto simple', prod.status === 200 && prod.data.id > 0);
  const bebida = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Refresco 1 litro', kind: 'vivere', category: 'Bebidas',
      price: 1.2, stock: 24, unit: 'unidad' } });
  check('crear bebida vendible', bebida.status === 200);

  // Insumos: catálogo, existencias con mínimo y compras
  const harina = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Harina de trigo panadera', kind: 'ingrediente',
      unit: 'kg', stock: 25, min_stock: 5, price: 99,
      supplier: 'Distribuidora Central' } });
  check('crear insumo (precio ignorado)', harina.status === 200);
  const levadura = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Levadura', kind: 'ingrediente', unit: 'kg',
      stock: 1, min_stock: 2 } });
  const insumos = await req('/api/insumos', { cookie: cookieA });
  check('inventario de insumos con catálogo',
    insumos.data.insumos.length === 2 &&
    insumos.data.insumos.every(p => p.price === 0));
  check('insumo bajo el mínimo sale por agotarse / falta comprar',
    insumos.data.low_stock.length === 1 &&
    insumos.data.low_stock[0].name === 'Levadura');
  const entrada = await req(`/api/insumos/${harina.data.id}/entrada`,
    { method: 'POST', cookie: cookieA,
      body: { qty: 25, supplier: 'Distribuidora Central', cost: 30,
        date: '2026-12-19' } });
  check('entrada de compra suma stock (25 + 25 = 50)',
    entrada.status === 200 && entrada.data.insumo.stock === 50);
  const insumos2 = await req('/api/insumos', { cookie: cookieA });
  check('historial de compras registrado',
    insumos2.data.purchases.length === 1 &&
    insumos2.data.purchases[0].insumo_name === 'Harina de trigo panadera');
  const compraId = insumos2.data.purchases[0].id;
  await req('/api/insumos/compras/' + compraId,
    { method: 'DELETE', cookie: cookieA });
  const insumos3 = await req('/api/insumos', { cookie: cookieA });
  check('eliminar entrada resta el stock',
    insumos3.data.insumos.find(p => p.id === harina.data.id).stock === 25 &&
    insumos3.data.purchases.length === 0);

  // Productos vendibles separados de insumos
  const products = await req('/api/products', { cookie: cookieA });
  check('Productos solo trae lo vendible',
    products.data.products.length === 2 &&
    products.data.products.every(p => p.kind !== 'ingrediente'));
  check('categorías del menú en orden',
    JSON.stringify(products.data.menu_categories) ===
    JSON.stringify(['Panadería', 'Pastelería', 'Charcutería', 'Bebidas', 'Víveres']));

  // Cliente: menú sin insumos, pedido por chat
  const pub = await req('/api/public/panaderia-la-espiga');
  check('menú del cliente sin insumos',
    pub.status === 200 && pub.data.products.length === 2 &&
    !pub.data.products.some(p => /harina|levadura/i.test(p.name)));
  check('API pública no expone WhatsApp', !('whatsapp' in pub.data.bakery));
  const order = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: {
      customer_name: 'María Pérez', phone: '04141234567',
      fulfillment: 'retiro', date: '2026-12-20', time: '10:00',
      items: [{ product_id: prod.data.id, qty: 10 }],
      messages: [{ sender: 'cliente', text: '10 panes franceses' }],
    } });
  check('pedido del cliente guardado (10 × $0.50 = $5)',
    order.status === 200 && order.data.total === 5);
  const badOrder = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: { customer_name: 'X',
      items: [{ product_id: harina.data.id, qty: 1 }], messages: [] } });
  check('el cliente no puede pedir un insumo', badOrder.status === 400);
  const orders = await req('/api/orders', { cookie: cookieA });
  check('pedido visible en Pedidos',
    orders.data.orders.length === 1 &&
    orders.data.orders[0].customer_name === 'María Pérez');
  const convs = await req('/api/conversations', { cookie: cookieA });
  check('conversación visible en Chat', convs.data.conversations.length === 1);
  const customers = await req('/api/customers', { cookie: cookieA });
  check('cliente guardado desde el pedido', customers.data.customers.length === 1);

  // Estado interno sin mensajes de estado al cliente
  await req('/api/orders/' + order.data.order_id,
    { method: 'PATCH', cookie: cookieA, body: { status: 'horneando' } });
  await req('/api/orders/' + order.data.order_id,
    { method: 'PATCH', cookie: cookieA,
      body: { status: 'entregado', payment: 'pagado' } });
  const status = await req('/api/order-status?token=' + order.data.token);
  check('cliente no recibe mensajes de estado',
    status.status === 200 && status.data.messages.length === 0);
  const productsAfter = await req('/api/products', { cookie: cookieA });
  check('al entregar se descuenta el stock del producto (100 − 10 = 90)',
    productsAfter.data.products.find(p => p.id === prod.data.id).stock === 90);
  // Respuesta manual sí llega
  await req('/api/conversations/' + convs.data.conversations[0].id + '/reply',
    { method: 'POST', cookie: cookieA, body: { text: 'Ya puedes pasar.' } });
  const status2 = await req('/api/order-status?token=' + order.data.token);
  check('respuesta manual llega al cliente',
    status2.data.messages.length === 1 &&
    status2.data.messages[0].text === 'Ya puedes pasar.');

  // Resumen Hoy
  const summary = await req('/api/summary', { cookie: cookieA });
  check('Hoy: pedidos, ventas y por agotarse',
    summary.data.today_orders_count === 1 && summary.data.today_sales === 5 &&
    summary.data.low_stock_count === 1);

  // Interfaz: pestañas exactas y sin pantallas de cálculo
  const appJs = await (await fetch(base + '/app.js')).text();
  const tabsBlock = appJs.slice(appJs.indexOf('const TABS'),
    appJs.indexOf('const STATUS_LABEL'));
  check('pestañas exactas: Hoy, Pedidos, Chat, Productos, Inventario de Insumos',
    ['Hoy', 'Pedidos', 'Chat', 'Productos', 'Inventario de']
      .every(t => tabsBlock.includes(t)) &&
    !/Clientes|Costos|Fichas|Ingredientes|Ajustes/.test(tabsBlock));
  check('sin textos de cálculo de elaboración en la interfaz',
    !/ficha|receta|cmv|costos fijos|semáforo|pre-elaborado/i.test(appJs));
  check('sub-opciones de insumos en la interfaz',
    appJs.includes('Insumos /') && appJs.includes('Existencias /') &&
    appJs.includes('Compras /') && appJs.includes('por agotarse'));
  check('título centrado y formato elegante',
    appJs.includes('headerHtml') &&
    (await (await fetch(base + '/styles.css')).text()).includes('#faf7f2'));
  const customerCode = appJs.slice(appJs.indexOf('CLIENTE:'),
    appJs.indexOf('ADMINISTRADOR'));
  check('cliente sin WhatsApp ni estados en su código',
    !/whatsapp|wa\.me|horneando|en espera|saliendo/i.test(customerCode));
  check('instalación: desaparece tras instalar',
    appJs.includes('beforeinstallprompt') && appJs.includes('appinstalled') &&
    appJs.includes('getInstalledRelatedApps') &&
    appJs.includes("localStorage.setItem(installKey, '1')") &&
    appJs.includes('b.remove()'));
  const css = await (await fetch(base + '/styles.css')).text();
  check('CSS: [hidden] manda sobre .btn (causa del botón que no desaparecía)',
    css.includes('[hidden]{display:none!important}'));
  const manifest = await (await fetch(
    base + '/p/panaderia-la-espiga/manifest.webmanifest')).json();
  check('manifiesto del cliente abre su chat y detecta instalación',
    manifest.start_url === '/p/panaderia-la-espiga' &&
    manifest.related_applications?.[0]?.platform === 'webapp');

  // Recuperación de cuenta
  await req('/api/settings', { method: 'PUT', cookie: cookieA,
    body: { whatsapp: '+58 414 1234567' } });
  const forgotEmail = await req('/api/forgot-email', { method: 'POST',
    body: { name: 'Panadería La Espiga', whatsapp: '04141234567' } });
  check('recuperar correo muestra pista enmascarada',
    forgotEmail.data.hint === 'a***@test.com');
  const forgotPass = await req('/api/forgot-password', { method: 'POST',
    body: { email: 'a@test.com' } });
  const forgotUnknown = await req('/api/forgot-password', { method: 'POST',
    body: { email: 'nadie@test.com' } });
  check('recuperar clave: respuesta genérica igual exista o no',
    forgotPass.status === 200 && forgotUnknown.status === 200 &&
    forgotPass.data.message === forgotUnknown.data.message);
  await new Promise(r => setTimeout(r, 300));
  const tokenMatch = serverLog.match(/restablecer\?token=([a-f0-9]+)/);
  check('enlace de recuperación generado', Boolean(tokenMatch));
  if (tokenMatch) {
    const reset = await req('/api/reset-password', { method: 'POST',
      body: { token: tokenMatch[1], password: 'nueva123' } });
    check('restablecer contraseña con el enlace', reset.status === 200);
    const reuse = await req('/api/reset-password', { method: 'POST',
      body: { token: tokenMatch[1], password: 'otra1234' } });
    check('el enlace sirve una sola vez', reuse.status === 400);
    const login = await req('/api/login', { method: 'POST',
      body: { email: 'a@test.com', password: 'nueva123' } });
    check('entrar con la contraseña nueva', login.status === 200);
  }

  // Aislamiento entre negocios
  const regB = await req('/api/register', { method: 'POST',
    body: { name: 'Panadería El Trigo', email: 'b@test.com', password: 'clave456' } });
  const cookieB = regB.cookie;
  const [ordersB, productsB, insumosB, convsB] = await Promise.all([
    req('/api/orders', { cookie: cookieB }),
    req('/api/products', { cookie: cookieB }),
    req('/api/insumos', { cookie: cookieB }),
    req('/api/conversations', { cookie: cookieB }),
  ]);
  check('aislamiento: B no ve datos de A',
    ordersB.data.orders.length === 0 && productsB.data.products.length === 0 &&
    insumosB.data.insumos.length === 0 && convsB.data.conversations.length === 0);
  const entradaB = await req(`/api/insumos/${harina.data.id}/entrada`,
    { method: 'POST', cookie: cookieB, body: { qty: 10 } });
  check('aislamiento: B no puede meter entrada en insumo de A',
    entradaB.status === 404);
  const editB = await req('/api/products/' + prod.data.id,
    { method: 'PUT', cookie: cookieB, body: { name: 'Robado', price: 1 } });
  check('aislamiento: B no puede editar producto de A', editB.status === 404);
  const noAuth = await req('/api/orders');
  check('sin sesión no se puede entrar', noAuth.status === 401);

  console.log(`\n${passed} pruebas pasaron` +
    (process.exitCode ? ' (con fallos)' : ''));
} finally {
  server.kill();
  try { fs.unlinkSync(dbFile); } catch {}
}
