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
  env: { ...process.env, PORT: String(port), SQLITE_PATH: dbFile, DATABASE_URL: '', RATE_FETCH: 'off' },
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

  // ===== Recetas y costo real (pan campesino) =====
  // Harina $1/kg, levadura $4/kg, sal $0.50/kg
  const harina = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Harina', kind: 'ingrediente', unit: 'kg', cost: 1, stock: 10, min_stock: 2 } });
  const levadura = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Levadura', kind: 'ingrediente', unit: 'kg', cost: 4, stock: 1, min_stock: 0 } });
  const sal = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Sal', kind: 'ingrediente', unit: 'kg', cost: 0.5, stock: 1, min_stock: 0 } });
  // Tanda: 5 kg harina ($5) + 0.1 kg levadura ($0.40) + 0.1 kg sal ($0.05)
  // + gas $0.55 + empaque $0.50 + mano de obra $1.50 = $8.00 la tanda
  // Salen 10 panes, merma 10% => 9 vendibles => costo/unidad $0.888...
  const recipe = await req(`/api/products/${prod.data.id}/recipe`,
    { method: 'PUT', cookie: cookieA, body: {
      yield_units: 10, waste_pct: 10, extra_gas: 0.55, extra_packaging: 0.5,
      extra_labor: 1.5, extra_other: 0,
      items: [{ ingredient_id: harina.data.id, qty: 5 },
              { ingredient_id: levadura.data.id, qty: 0.1 },
              { ingredient_id: sal.data.id, qty: 0.1 }] } });
  const rp = recipe.data.product;
  check('receta: costo de tanda $8.00 (ingredientes $5.45 + extras $2.55)',
    Math.abs(rp.cost_detail.batch_cost - 8) < 0.001 &&
    Math.abs(rp.cost_detail.ingredient_cost_batch - 5.45) < 0.001);
  check('receta: costo por unidad con merma = 8/9 ≈ $0.89',
    Math.abs(rp.real_cost - 8 / 9) < 0.001 && Math.abs(rp.cost_detail.sellable_units - 9) < 0.001);
  check('receta: ganancia y margen con precio $5',
    Math.abs(rp.profit - (5 - 8 / 9)) < 0.001 && rp.margin_pct > 82 && rp.loss === false);
  check('receta: precio sugerido margen 50% = costo × 2',
    Math.abs(rp.suggested[50] - 16 / 9) < 0.001);

  // Alerta de pérdida: bajar precio por debajo del costo
  await req('/api/products/' + prod.data.id, { method: 'PUT', cookie: cookieA,
    body: { name: 'Pan campesino', kind: 'producto', unit: 'unidad',
            cost: 2, price: 0.5, stock: 20, min_stock: 5 } });
  const costsLoss = await req('/api/costs', { cookie: cookieA });
  check('alerta de pérdida si precio <= costo real',
    costsLoss.data.products[0].loss === true && costsLoss.data.products[0].profit < 0);
  // Restaurar precio; subir costo de harina => costo se recalcula solo
  await req('/api/products/' + prod.data.id, { method: 'PUT', cookie: cookieA,
    body: { name: 'Pan campesino', kind: 'producto', unit: 'unidad',
            cost: 2, price: 5, stock: 20, min_stock: 5 } });
  await req('/api/products/' + harina.data.id, { method: 'PUT', cookie: cookieA,
    body: { name: 'Harina', kind: 'ingrediente', unit: 'kg', cost: 2, stock: 10, min_stock: 2 } });
  const costs2 = await req('/api/costs', { cookie: cookieA });
  check('si sube el ingrediente, el costo se recalcula solo (tanda $13, unidad 13/9)',
    Math.abs(costs2.data.products[0].real_cost - 13 / 9) < 0.001);
  await req('/api/products/' + harina.data.id, { method: 'PUT', cookie: cookieA,
    body: { name: 'Harina', kind: 'ingrediente', unit: 'kg', cost: 1, stock: 10, min_stock: 2 } });

  // ===== Alertas: endpoint de pedidos nuevos =====
  const alerts = await req('/api/alerts', { cookie: cookieA });
  check('alertas: último pedido y pendientes para el sonido/aviso',
    alerts.data.latest_order_id === order2.data.order_id && alerts.data.pending_count >= 1);
  const alertsB = await req('/api/alerts', { cookie: regB.cookie });
  check('alertas: B no ve pedidos de A', alertsB.data.latest_order_id === 0);

  // ===== Cliente NO ve estados; solo respuestas manuales =====
  check('pedido por chat devuelve token de seguimiento', !!order.data.token);
  await req('/api/orders/' + order.data.order_id,
    { method: 'PATCH', cookie: cookieA, body: { status: 'listo' } });
  const status = await req('/api/order-status?token=' + order.data.token);
  check('cliente no recibe estado ni mensajes automáticos de avance',
    !('status' in status.data.order) &&
    !status.data.messages.some(m => /horneando|listo|entregado|en espera|saliendo/i.test(m.text)));

  // ===== Entrega descuenta ingredientes (una sola vez) =====
  // Pedido de María: 2 panes. Harina por pan = 5/10 = 0.5 kg => descuenta 1 kg (10 -> 9)
  const deliver = await req('/api/orders/' + order.data.order_id,
    { method: 'PATCH', cookie: cookieA, body: { status: 'entregado' } });
  const prodsAfter = await req('/api/products', { cookie: cookieA });
  const harinaAfter = prodsAfter.data.products.find(p => p.name === 'Harina');
  check('al entregar se descuentan ingredientes (harina 10 -> 9 kg)',
    Math.abs(harinaAfter.stock - 9) < 0.001 && deliver.data.warnings.length === 0);
  await req('/api/orders/' + order.data.order_id,
    { method: 'PATCH', cookie: cookieA, body: { status: 'listo' } });
  await req('/api/orders/' + order.data.order_id,
    { method: 'PATCH', cookie: cookieA, body: { status: 'entregado' } });
  const prodsAfter2 = await req('/api/products', { cookie: cookieA });
  check('no descuenta dos veces el mismo pedido',
    Math.abs(prodsAfter2.data.products.find(p => p.name === 'Harina').stock - 9) < 0.001);

  // ===== Editar y eliminar: pedido, cliente, conversación =====
  const editOrder = await req('/api/orders/' + order2.data.order_id,
    { method: 'PUT', cookie: cookieA, body: {
      customer_name: 'Juan Editado', date: '2026-12-21', time: '12:00',
      items: [{ product_id: prod.data.id, name: 'Pan campesino', qty: 3, price: 5 }] } });
  const orders3 = await req('/api/orders', { cookie: cookieA });
  const edited = orders3.data.orders.find(o => o.id === order2.data.order_id);
  check('editar pedido: nombre, fecha y total recalculado (3 × $5 = $15)',
    editOrder.data.total === 15 && edited.customer_name === 'Juan Editado' &&
    edited.date === '2026-12-21');
  const custList = await req('/api/customers', { cookie: cookieA });
  const maria = custList.data.customers.find(c => c.name === 'María Pérez');
  await req('/api/customers/' + maria.id, { method: 'PUT', cookie: cookieA,
    body: { name: 'María Pérez', phone: '04149999999', address: 'Calle 1' } });
  const custList2 = await req('/api/customers', { cookie: cookieA });
  check('editar cliente: teléfono actualizado',
    custList2.data.customers.find(c => c.id === maria.id).phone === '04149999999');
  const delCustB = await req('/api/customers/' + maria.id,
    { method: 'DELETE', cookie: regB.cookie });
  const custList3 = await req('/api/customers', { cookie: cookieA });
  check('aislamiento: B no puede borrar clientes de A',
    custList3.data.customers.some(c => c.id === maria.id));
  await req('/api/customers/' + maria.id, { method: 'DELETE', cookie: cookieA });
  const custList4 = await req('/api/customers', { cookie: cookieA });
  check('eliminar cliente', !custList4.data.customers.some(c => c.id === maria.id));

  const convList = await req('/api/conversations', { cookie: cookieA });
  const convId = convList.data.conversations[0].id;
  const delConvB = await req('/api/conversations/' + convId,
    { method: 'DELETE', cookie: regB.cookie });
  check('aislamiento: B no puede borrar conversaciones de A', delConvB.status === 404);
  await req('/api/conversations/' + convId, { method: 'DELETE', cookie: cookieA });
  const convList2 = await req('/api/conversations', { cookie: cookieA });
  check('eliminar conversación',
    !convList2.data.conversations.some(c => c.id === convId) &&
    convList2.data.conversations.length === convList.data.conversations.length - 1);

  const delOrderB = await req('/api/orders/' + order2.data.order_id,
    { method: 'DELETE', cookie: regB.cookie });
  check('aislamiento: B no puede borrar pedidos de A', delOrderB.status === 404);
  await req('/api/orders/' + order2.data.order_id, { method: 'DELETE', cookie: cookieA });
  const orders4 = await req('/api/orders', { cookie: cookieA });
  check('eliminar pedido viejo',
    !orders4.data.orders.some(o => o.id === order2.data.order_id));

  // Receta de otra panadería no se puede tocar
  const recipeB = await req(`/api/products/${prod.data.id}/recipe`,
    { method: 'PUT', cookie: regB.cookie, body: { yield_units: 1, items: [] } });
  check('aislamiento: B no puede poner receta a productos de A', recipeB.status === 404);

  // Código de alertas presente en el frontend
  check('frontend: sonido de alerta y polling de pedidos nuevos',
    appJs.includes('AudioContext') && appJs.includes('/api/alerts') &&
    appJs.includes('Activar alertas'));
  check('frontend: cliente solo escucha respuestas manuales, sin estados',
    customerCode.includes('order-status') &&
    !/horneando|en espera|saliendo|tu pedido avance/i.test(customerCode));


  // ===== Víveres (reventa) y elaborados genéricos =====
  const refresco = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Refresco 2L', kind: 'vivere', unit: 'unidad',
            cost: 0.8, price: 1.2, stock: 24, min_stock: 6 } });
  check('crear vívere (reventa)', refresco.status === 200 && refresco.data.id > 0);
  const atun = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Atún en lata', kind: 'vivere', unit: 'unidad',
            cost: 1.5, price: 1.2, stock: 10, min_stock: 2 } });
  const costsV = await req('/api/costs', { cookie: cookieA });
  const rv = costsV.data.viveres.find(p => p.name === 'Refresco 2L');
  const av = costsV.data.viveres.find(p => p.name === 'Atún en lata');
  check('vívere: compra $0.80 venta $1.20 => ganancia $0.40, margen 33%',
    Math.abs(rv.profit - 0.4) < 0.001 && Math.abs(rv.margin_pct - 33.333) < 0.01 &&
    rv.loss === false);
  check('vívere: precio sugerido margen 50% = $1.60 y ganancia del stock $9.60',
    Math.abs(rv.suggested[50] - 1.6) < 0.001 && Math.abs(rv.stock_profit - 9.6) < 0.001);
  check('vívere: alerta de pérdida si venta <= compra al proveedor',
    av.loss === true && av.profit < 0 && costsV.data.summary.loss_count >= 1);
  check('costos separa elaborados, víveres e ingredientes',
    costsV.data.elaborados.every(p => p.kind === 'producto') &&
    costsV.data.viveres.every(p => p.kind === 'vivere') &&
    costsV.data.ingredients.every(p => p.kind === 'ingrediente'));

  // Receta genérica: galletas con azúcar (no solo pan)
  const azucar = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Azúcar', kind: 'ingrediente', unit: 'kg', cost: 1.2, stock: 5, min_stock: 1 } });
  const galletas = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Galletas de mantequilla', kind: 'producto', unit: 'unidad',
            cost: 0, price: 0.6, stock: 0, min_stock: 0 } });
  const recG = await req(`/api/products/${galletas.data.id}/recipe`,
    { method: 'PUT', cookie: cookieA, body: {
      yield_units: 20, waste_pct: 0, extra_gas: 0.4, extra_packaging: 0.2,
      extra_labor: 0, extra_other: 0,
      items: [{ ingredient_id: harina.data.id, qty: 1 },
              { ingredient_id: azucar.data.id, qty: 0.5 }] } });
  // Tanda: 1 kg harina $1 + 0.5 kg azúcar $0.60 + extras $0.60 = $2.20; 20 galletas => $0.11 c/u
  check('receta genérica (galletas): costo $0.11, ganancia $0.49 con precio $0.60',
    Math.abs(recG.data.product.real_cost - 0.11) < 0.001 &&
    Math.abs(recG.data.product.profit - 0.49) < 0.001);

  // El chat vende elaborados y víveres; al entregar descuenta stock del vívere
  const pubV = await req('/api/public/panaderia-la-espiga');
  check('chat público ofrece elaborados y víveres con precio',
    pubV.data.products.some(p => p.kind === 'vivere' && p.name === 'Refresco 2L') &&
    pubV.data.products.some(p => p.kind === 'producto'));
  check('chat público no ofrece ingredientes',
    pubV.data.products.every(p => p.kind !== 'ingrediente'));
  const orderV = await req('/api/public/panaderia-la-espiga/order', { method: 'POST', body: {
    customer_name: 'Luis', items: [{ product_id: refresco.data.id, qty: 3 }], messages: [] }});
  check('pedido de vívere por chat (3 × $1.20 = $3.60)',
    orderV.status === 200 && Math.abs(orderV.data.total - 3.6) < 0.001);
  await req('/api/orders/' + orderV.data.order_id,
    { method: 'PATCH', cookie: cookieA, body: { status: 'entregado' } });
  const prodsV = await req('/api/products', { cookie: cookieA });
  check('al entregar se descuenta el stock del vívere (24 -> 21)',
    prodsV.data.products.find(p => p.name === 'Refresco 2L').stock === 21);

  // Editar y eliminar vívere; aislamiento
  await req('/api/products/' + refresco.data.id, { method: 'PUT', cookie: cookieA,
    body: { name: 'Refresco 2L', kind: 'vivere', unit: 'unidad',
            cost: 0.9, price: 1.5, stock: 21, min_stock: 6 } });
  const costsV2 = await req('/api/costs', { cookie: cookieA });
  check('editar vívere: ganancia recalculada $0.60, margen 40%',
    Math.abs(costsV2.data.viveres.find(p => p.name === 'Refresco 2L').profit - 0.6) < 0.001 &&
    Math.abs(costsV2.data.viveres.find(p => p.name === 'Refresco 2L').margin_pct - 40) < 0.01);
  const delVivereB = await req('/api/products/' + refresco.data.id,
    { method: 'DELETE', cookie: regB.cookie });
  check('aislamiento: B no puede borrar víveres de A', delVivereB.status === 404);
  const costsB = await req('/api/costs', { cookie: regB.cookie });
  check('aislamiento: B no ve víveres ni elaborados de A',
    costsB.data.viveres.length === 0 && costsB.data.elaborados.length === 0);
  await req('/api/products/' + atun.data.id, { method: 'DELETE', cookie: cookieA });
  const costsV3 = await req('/api/costs', { cookie: cookieA });
  check('eliminar vívere', !costsV3.data.viveres.some(p => p.name === 'Atún en lata'));

  // Frontend: secciones y etiquetas de víveres / elaborados
  check('frontend: productos, fichas y costos con víveres y elaborados',
    appJs.includes('Vívere / reventa') && appJs.includes('precio de compra al proveedor') &&
    appJs.includes('Ficha de cada elaborado') && appJs.includes('pan de jamón'));



  // ===== Plantillas: mapa de compras, rendimiento, pre-elaborados,
  // categorías, semáforo, bolívares, bulto, margen promedio =====
  // Mantequilla: presentación 10 kg por $25 => $2.50/kg; pérdida 20%
  // => precio final utilizable 2.50/0.8 = $3.125/kg
  const mantequilla = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Mantequilla', kind: 'ingrediente', unit: 'kg', cost: 0,
            stock: 10, min_stock: 1, category: 'Lácteos y huevos',
            supplier: 'Distribuidora El Llano', pack_qty: 10, pack_unit: 'kg',
            pack_price: 25, loss_pct: 20 } });
  const prodsM = await req('/api/products', { cookie: cookieA });
  const mant = prodsM.data.products.find(p => p.name === 'Mantequilla');
  check('mapa de compras: presentación 10 kg/$25 => precio unitario $2.50',
    Math.abs(mant.unit_cost - 2.5) < 0.001 && mant.supplier === 'Distribuidora El Llano');
  check('rendimiento: pérdida 20% => factor 0.8 y precio final $3.125',
    Math.abs(mant.factor_rendimiento - 0.8) < 0.001 &&
    Math.abs(mant.usable_cost - 3.125) < 0.001);
  check('categorías: lista y filtro por categoría',
    prodsM.data.categories.includes('Lácteos y huevos'));
  const prodsCat = await req('/api/products?category=' +
    encodeURIComponent('Lácteos y huevos'), { cookie: cookieA });
  check('filtro por categoría devuelve solo esa categoría',
    prodsCat.data.products.length >= 1 &&
    prodsCat.data.products.every(p => p.category === 'Lácteos y huevos'));

  // Pre-elaborado Masa: 2 kg harina ($1) + 0.4 kg mantequilla utilizable
  // ($3.125) = $3.25 la tanda; salen 5 kg => $0.65/kg
  const masa = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Masa de cachito', kind: 'preelaborado', unit: 'kg',
            category: 'Pre-elaborado', stock: 0, min_stock: 0 } });
  const recMasa = await req(`/api/products/${masa.data.id}/recipe`,
    { method: 'PUT', cookie: cookieA, body: { yield_units: 5, waste_pct: 0,
      items: [{ ingredient_id: harina.data.id, qty: 2 },
              { ingredient_id: mantequilla.data.id, qty: 0.4 }] } });
  check('pre-elaborado: costo tanda $3.25, costo/kg $0.65',
    Math.abs(recMasa.data.product.cost_detail.batch_cost - 3.25) < 0.001 &&
    Math.abs(recMasa.data.product.real_cost - 0.65) < 0.001);
  // Producto final Cachito: 5 kg de masa ($0.65) = $3.25; salen 10
  // => costo $0.325; precio $1 => ganancia $0.675, margen 67.5% verde
  const cachito = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Cachito de jamón', kind: 'producto', unit: 'unidad',
            price: 1, category: 'Panadería', stock: 0, min_stock: 0 } });
  const recCachito = await req(`/api/products/${cachito.data.id}/recipe`,
    { method: 'PUT', cookie: cookieA, body: { yield_units: 10, waste_pct: 0,
      items: [{ ingredient_id: masa.data.id, qty: 5 }] } });
  check('pre-elaborado como ingrediente: costo final $0.325 (rollup)',
    Math.abs(recCachito.data.product.real_cost - 0.325) < 0.001 &&
    recCachito.data.product.recipe.items[0].kind === 'preelaborado');
  check('semáforo verde: margen 67.5% >= 30%',
    recCachito.data.product.semaforo === 'verde');
  const selfRecipe = await req(`/api/products/${masa.data.id}/recipe`,
    { method: 'PUT', cookie: cookieA,
      body: { yield_units: 1, items: [{ ingredient_id: masa.data.id, qty: 1 }] } });
  check('un pre-elaborado no puede ser su propio ingrediente', selfRecipe.status === 400);
  const pubPre = await req('/api/public/panaderia-la-espiga');
  check('chat público no ofrece pre-elaborados ni ingredientes',
    pubPre.data.products.every(p => p.kind === 'producto' || p.kind === 'vivere'));

  // Semáforo amarillo (margen 20%) y rojo (margen 5%)
  await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Dulce amarillo', kind: 'producto', cost: 0.8, price: 1 } });
  await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Dulce rojo', kind: 'producto', cost: 0.95, price: 1 } });
  const costsSem = await req('/api/costs', { cookie: cookieA });
  check('semáforo amarillo 10-29% y rojo <10%',
    costsSem.data.elaborados.find(p => p.name === 'Dulce amarillo').semaforo === 'amarillo' &&
    costsSem.data.elaborados.find(p => p.name === 'Dulce rojo').semaforo === 'rojo' &&
    costsSem.data.summary.semaforo.verde >= 1);

  // Vívere con bulto: refresco bulto de 12 por $9.60 => $0.80/unidad;
  // venta $1.50 => ganancia $0.70/unidad y $8.40 por bulto
  await req('/api/products/' + refresco.data.id, { method: 'PUT', cookie: cookieA,
    body: { name: 'Refresco 2L', kind: 'vivere', unit: 'unidad', price: 1.5,
            stock: 21, min_stock: 6, category: 'Bebidas (no alcohólicas)',
            supplier: 'Coca-Cola FEMSA', pack_qty: 12, pack_unit: 'unidad',
            pack_price: 9.6 } });
  const costsBulto = await req('/api/costs', { cookie: cookieA });
  const rb = costsBulto.data.viveres.find(p => p.name === 'Refresco 2L');
  check('bulto: unitario $0.80, ganancia/unidad $0.70, ganancia/bulto $8.40',
    Math.abs(rb.unit_cost - 0.8) < 0.001 && Math.abs(rb.profit - 0.7) < 0.001 &&
    Math.abs(rb.profit_bulto - 8.4) < 0.001 && Math.abs(rb.sale_bulto - 18) < 0.001);
  check('margen promedio final calculado',
    costsBulto.data.summary.margen_promedio_final > 0 &&
    costsBulto.data.summary.margen_promedio_final < 100);

  // Bolívares: tasa manual en Ajustes manda (BCV 400, variante 500)
  const settings = await req('/api/settings', { method: 'PUT', cookie: cookieA,
    body: { tasa_bcv: 400, tasa_variante: 500 } });
  check('ajustes: tasa manual guardada y efectiva',
    settings.data.bakery.tasa_bcv_efectiva === 400 &&
    settings.data.bakery.tasa_variante_efectiva === 500);
  const costsBs = await req('/api/costs', { cookie: cookieA });
  const rbs = costsBs.data.viveres.find(p => p.name === 'Refresco 2L');
  check('bolívares: precio $1.50 = Bs 600 BCV / Bs 750 variante; ganancia Bs 280',
    Math.abs(rbs.price_bs_bcv - 600) < 0.001 &&
    Math.abs(rbs.price_bs_variante - 750) < 0.001 &&
    Math.abs(rbs.profit_bs_bcv - 280) < 0.001 &&
    costsBs.data.rates.tasa_bcv === 400);
  const pubBs = await req('/api/public/panaderia-la-espiga');
  check('chat público: tasa y precio en Bs para el cliente',
    pubBs.data.rates.tasa_bcv === 400 &&
    Math.abs(pubBs.data.products.find(p => p.name === 'Refresco 2L').price_bs - 600) < 0.001);
  const orderBs = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: { customer_name: 'Ana',
      items: [{ product_id: refresco.data.id, qty: 2 }], messages: [] } });
  check('pedido $3.00 también en Bs 1.200 a la tasa vigente',
    Math.abs(orderBs.data.total - 3) < 0.001 &&
    Math.abs(orderBs.data.total_bs - 1200) < 0.001 && orderBs.data.rate === 400);
  // Quitar manual => vuelve a automática (en pruebas, sin red: 0)
  await req('/api/settings', { method: 'PUT', cookie: cookieA,
    body: { tasa_bcv: 0, tasa_variante: 0 } });
  const rateOff = await req('/api/rate');
  check('sin manual y sin red: tasa degrada a 0 sin romper', rateOff.status === 200);

  // Aislamiento de lo nuevo
  const costsNewB = await req('/api/costs', { cookie: regB.cookie });
  check('aislamiento: B sin categorías, pre-elaborados ni tasas de A',
    costsNewB.data.categories.length === 0 &&
    costsNewB.data.preelaborados.length === 0 &&
    costsNewB.data.rates.tasa_bcv === 0);
  const recipePreB = await req(`/api/products/${masa.data.id}/recipe`,
    { method: 'PUT', cookie: regB.cookie, body: { yield_units: 1, items: [] } });
  check('aislamiento: B no toca recetas de pre-elaborados de A', recipePreB.status === 404);

  // Frontend: barra de tasa, mapa de compras, semáforo, pre-elaborados
  check('frontend: barra anclada de tasa BCV y montos en $ y Bs',
    appJs.includes('rate-bar') && appJs.includes('BCV oficial') &&
    appJs.includes('bsFmt') && customerCode.includes('rateBar'));
  check('frontend: mapa de compras, rendimiento, categorías, semáforo, bulto',
    appJs.includes('Mapa de compras') && appJs.includes('rendimiento') &&
    appJs.includes('Filtrar por categoría') && appJs.includes('Semáforo de costos') &&
    appJs.includes('Ganancia por bulto') && appJs.includes('Margen promedio final') &&
    appJs.includes('Pre-elaborados (sub-recetas)'));

  // ===== Menú por categorías, sin «Tu agente personal», finanzas =====
  for (const [name, kind, category, price] of [
    ['Torta de chocolate', 'producto', 'Pastelería', 12],
    ['Queso blanco', 'vivere', 'Charcutería', 4],
    ['Malta 355ml', 'vivere', 'Bebidas no alcohólicas', 1],
    ['Arroz 1kg', 'vivere', 'Víveres', 1.5],
    ['Combo familiar', 'producto', 'Combos de la casa', 9],
  ]) await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name, kind, category, cost: 1, price, stock: 5, min_stock: 1 } });
  const pubMenu = await req('/api/public/panaderia-la-espiga');
  const menuNames = pubMenu.data.categories.map(c => c.name);
  check('menú público por categorías: Panadería, Pastelería, Charcutería, Víveres, Bebidas y propia',
    ['Panadería','Pastelería','Charcutería','Víveres','Bebidas no alcohólicas',
     'Combos de la casa'].every(c => menuNames.includes(c)) &&
    pubMenu.data.products.find(p => p.name === 'Torta de chocolate')
      .menu_category === 'Pastelería' &&
    pubMenu.data.products.every(p => p.menu_category && p.price > 0));
  check('sin «Tu agente personal»: página, código y manifiesto solo nombre de la panadería',
    !pageHtml.includes('Tu agente personal') &&
    !appJs.includes('Tu agente personal') &&
    manifest.name === 'Panadería La Espiga');
  check('botón instalar desaparece tras instalar (standalone/appinstalled/related apps)',
    customerCode.includes('appinstalled') &&
    customerCode.includes('display-mode: standalone') &&
    customerCode.includes('getInstalledRelatedApps') &&
    customerCode.includes('app-installed'));
  check('frontend: menú ilustrado por categorías, productos con precio y carrito',
    customerCode.includes('categoryArt') && customerCode.includes('menu-grid') &&
    customerCode.includes('product-grid') && customerCode.includes('price-pill') &&
    customerCode.includes('cart-confirm') && appJs.includes('Bebidas no alcohólicas'));
  check('frontend admin: productos vendibles agrupados por menú con buscador',
    appJs.includes('Buscar en productos vendibles') && appJs.includes('data-inv-cat') &&
    appJs.includes('admin-menu'));

  // Costos fijos: $600/mes entre 3000 unidades = $0.20 por unidad
  const ohSettings = await req('/api/settings', { method: 'PUT', cookie: cookieA,
    body: { oh_agua: 40, oh_gas: 60, oh_luz: 80, oh_salarios: 300,
            oh_punto_venta: 20, oh_internet: 30, oh_alquiler: 50, oh_otros: 20,
            oh_unidades_mes: 3000, target_margin_pct: 50 } });
  check('costos fijos guardados: total $600/mes, $0.20 por unidad',
    Math.abs(ohSettings.data.bakery.overhead.monthly_total - 600) < 0.001 &&
    Math.abs(ohSettings.data.bakery.overhead.per_unit - 0.2) < 0.001);
  await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Pan con gastos fijos', kind: 'producto', category: 'Panadería',
            cost: 0.8, price: 2, stock: 10, min_stock: 1 } });
  const costsOh = await req('/api/costs', { cookie: cookieA });
  const poh = costsOh.data.elaborados.find(p => p.name === 'Pan con gastos fijos');
  check('elaborado: costo directo $0.80 + fijos $0.20 = costo total $1.00, ganancia $1.00',
    Math.abs(poh.direct_cost - 0.8) < 0.001 &&
    Math.abs(poh.overhead_cost_unit - 0.2) < 0.001 &&
    Math.abs(poh.real_cost - 1) < 0.001 && Math.abs(poh.profit - 1) < 0.001 &&
    Math.abs(poh.suggested_meta - 2) < 0.001 && Math.abs(poh.cmv_pct - 50) < 0.01 &&
    costsOh.data.overhead.monthly_total === 600);
  const costsOhB = await req('/api/costs', { cookie: regB.cookie });
  check('aislamiento: B sin costos fijos ni menú de A',
    costsOhB.data.overhead.monthly_total === 0 &&
    costsOhB.data.elaborados.length === 0);

  // Reventa con % de ganancia: atún costo $0.80 + 50% => venta $1.20
  const lataGain = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Atún en lata', kind: 'vivere', category: 'Víveres',
            cost: 0.8, price: 0, gain_pct: 50, stock: 10, min_stock: 2 } });
  const costsGain = await req('/api/costs', { cookie: cookieA });
  const ratun = costsGain.data.viveres.find(p => p.name === 'Atún en lata');
  check('reventa % ganancia: costo $0.80 + 50% = precio $1.20, ganancia $0.40',
    Math.abs(ratun.price - 1.2) < 0.001 && Math.abs(ratun.profit - 0.4) < 0.001 &&
    Math.abs(ratun.margin_pct - 33.333) < 0.01 && ratun.gain_pct === 50);
  const pubGain = await req('/api/public/panaderia-la-espiga');
  check('menú público cobra el precio con % de ganancia',
    Math.abs(pubGain.data.products.find(p => p.name === 'Atún en lata').price - 1.2) < 0.001);
  const orderGain = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: { customer_name: 'Luis',
      items: [{ product_id: lataGain.data.id, qty: 2 }], messages: [] } });
  check('pedido de reventa con % ganancia: 2 × $1.20 = $2.40',
    Math.abs(orderGain.data.total - 2.4) < 0.001);
  check('frontend finanzas: costos fijos, % ganancia, precio al público y CMV',
    appJs.includes('Costos fijos del mes') && appJs.includes('Salarios de empleados') &&
    appJs.includes('Punto de venta') && appJs.includes('% de ganancia sobre el costo') &&
    appJs.includes('Precio de venta al público') && appJs.includes('CMV'));

  // Flujo elaborado (pan francés): sin costo ni precio al crear,
  // receta calcula costo, meta CMV sugiere precio, luego sale al menú.
  const pf = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Pan francés', kind: 'producto', unit: 'unidad', cost: 0, price: 0,
            category: 'Panadería', stock: 0, min_stock: 0 } });
  check('elaborado se guarda con costo 0 y precio 0 (por definir)',
    pf.status === 200 && pf.data.id > 0);
  const pubPf0 = await req('/api/public/panaderia-la-espiga');
  check('elaborado sin precio no sale en el menú del cliente',
    !pubPf0.data.products.some(p => p.name === 'Pan francés'));
  const harinaPf = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Harina pan francés', kind: 'ingrediente', unit: 'kg', cost: 1, price: 0 } });
  const recPf = await req(`/api/products/${pf.data.id}/recipe`,
    { method: 'PUT', cookie: cookieA, body: {
      yield_units: 10, waste_pct: 0, target_cmv_pct: 50,
      description: '1. Mezclar harina y agua. 2. Amasar. 3. Hornear.',
      items: [{ ingredient_id: harinaPf.data.id, qty: 5 }] } });
  // Directo: 5 kg x $1 / 10 = $0.50; fijos $0.20 => costo real $0.70
  // Meta CMV 50% => precio sugerido $1.40
  check('receta ficha técnica: costo $0.70, meta CMV 50% sugiere $1.40, descripción guardada',
    Math.abs(recPf.data.product.real_cost - 0.7) < 0.001 &&
    Math.abs(recPf.data.product.suggested_meta_cmv - 1.4) < 0.001 &&
    recPf.data.product.target_cmv_pct === 50 &&
    recPf.data.product.description.includes('Amasar') &&
    recPf.data.product.price_defined === false);
  const usePfB = await req(`/api/products/${pf.data.id}/use-suggested-price`,
    { method: 'POST', cookie: regB.cookie, body: {} });
  check('aislamiento: B no puede poner precio al elaborado de A', usePfB.status === 404);
  const usePf = await req(`/api/products/${pf.data.id}/use-suggested-price`,
    { method: 'POST', cookie: cookieA, body: {} });
  check('usar precio sugerido: precio $1.40, utilidad bruta $0.70, margen contribución 50%',
    Math.abs(usePf.data.price - 1.4) < 0.001 &&
    Math.abs(usePf.data.product.utilidad_bruta - 0.7) < 0.001 &&
    Math.abs(usePf.data.product.margen_contribucion_pct - 50) < 0.01 &&
    Math.abs(usePf.data.product.cmv_actual_pct - 50) < 0.01 &&
    usePf.data.product.semaforo_cmv === 'rojo' &&
    Math.abs(usePf.data.product.recipe.items[0].cmv_pct - 35.714) < 0.01);
  const pubPf = await req('/api/public/panaderia-la-espiga');
  check('con precio puesto, el pan francés ya sale en el menú',
    Math.abs(pubPf.data.products.find(p => p.name === 'Pan francés').price - 1.4) < 0.001);
  check('frontend flujo elaborado: sin costo manual, receta guiada, precio por definir',
    appJs.includes('El costo sale de la receta') &&
    appJs.includes('Precio de venta $ (opcional por ahora)') &&
    appJs.includes('Agregar ficha ahora') &&
    appJs.includes('Usar precio sugerido') &&
    appJs.includes('Precio por definir') &&
    appJs.includes('Agregar ingrediente que falta (va a Ingredientes, no se vende)'));
  check('frontend ficha técnica: meta CMV, descripción, utilidad bruta, margen contribución, semáforo CMV',
    appJs.includes('Meta CMV') && appJs.includes('Descripción / receta del proceso') &&
    appJs.includes('Utilidad bruta') && appJs.includes('Margen de contribución') &&
    appJs.includes('Semáforo CMV') && appJs.includes('Ficha técnica producto final') &&
    appJs.includes('Cantidad producida'));

  // ===== Reorganización: Productos / Fichas / Ingredientes / Costos =====
  check('frontend: pestañas separadas con iconos (Productos, Fichas, Ingredientes, Costos)',
    ['Productos','Fichas','Ingredientes','Costos','Clientes','Ajustes']
      .every(t => appJs.includes(`'${t}'`)) &&
    appJs.includes('viewProductos') && appJs.includes('viewFichas') &&
    appJs.includes('viewIngredientes') && appJs.includes('viewCostos') &&
    !appJs.includes('viewInventario'));
  check('frontend: ingredientes no se venden, mapa de compras aparte',
    appJs.includes('Ingredientes — mapa de compras') &&
    appJs.includes('Estos no se venden') &&
    appJs.includes('Nunca salen en el') &&
    appJs.includes('Productos vendibles'));
  // Ingrediente con precio intentado: queda sin precio y fuera de todo lo vendible
  const levadura2 = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Levadura fresca', kind: 'ingrediente', unit: 'kg',
            cost: 3, price: 99, gain_pct: 50, stock: 2, min_stock: 0 } });
  const prodsSections = await req('/api/products', { cookie: cookieA });
  const ingLev = prodsSections.data.ingredients.find(p => p.id === levadura2.data.id);
  check('ingrediente: sin precio de venta, fuera de vendibles y de fichas',
    ingLev && ingLev.price === 0 && ingLev.gain_pct === 0 &&
    !prodsSections.data.sellable.some(p => p.id === levadura2.data.id) &&
    !prodsSections.data.fichas.some(p => p.id === levadura2.data.id));
  const pubIng = await req('/api/public/panaderia-la-espiga');
  check('ingredientes nunca salen en el menú del cliente',
    !pubIng.data.products.some(p => ['Levadura fresca','Harina','Levadura','Sal'].includes(p.name)) &&
    pubIng.data.products.every(p => p.kind === 'producto' || p.kind === 'vivere'));
  // Ficha individual por pan, ingrediente compartido con variantes
  const canilla = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Pan canilla', kind: 'producto', category: 'Panadería', price: 0 } });
  const gallego = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Pan gallego', kind: 'producto', category: 'Panadería', price: 0 } });
  const harinaShared = prodsSections.data.ingredients.find(p => p.name === 'Harina');
  const fichaCanilla = await req(`/api/products/${canilla.data.id}/recipe`,
    { method: 'PUT', cookie: cookieA, body: { yield_units: 10, waste_pct: 3,
      target_cmv_pct: 35, description: 'Canilla: amasar, formar, hornear.',
      items: [{ ingredient_id: harinaShared.id, qty: 4 },
              { ingredient_id: levadura2.data.id, qty: 0.1 }] } });
  const fichaGallego = await req(`/api/products/${gallego.data.id}/recipe`,
    { method: 'PUT', cookie: cookieA, body: { yield_units: 5, waste_pct: 3,
      target_cmv_pct: 35, description: 'Gallego: fermentación larga.',
      items: [{ ingredient_id: harinaShared.id, qty: 3 }] } });
  // Canilla directo: (4x$1 + 0.1x$3)=$4.30 / (10x0.97)=$0.443; +fijos $0.20
  // Gallego directo: $3 / (5x0.97)=$0.619; +fijos $0.20. Distintos: ficha individual.
  check('ficha individual: canilla y gallego comparten harina con variantes y costos distintos',
    Math.abs(fichaCanilla.data.product.cost_detail.ingredient_cost_batch - 4.3) < 0.001 &&
    Math.abs(fichaCanilla.data.product.direct_cost - 4.3 / 9.7) < 0.001 &&
    Math.abs(fichaGallego.data.product.direct_cost - 3 / 4.85) < 0.001 &&
    fichaCanilla.data.product.description.includes('Canilla') &&
    fichaGallego.data.product.description.includes('Gallego'));
  const fichasB = await req('/api/products', { cookie: regB.cookie });
  check('aislamiento: B sin fichas ni ingredientes de A',
    fichasB.data.fichas.length === 0 && fichasB.data.ingredients.length === 0 &&
    fichasB.data.sellable.length === 0);
  // Estados internos no llegan al cliente; respuesta manual sí
  const convStatus = await req('/api/conversations', { cookie: cookieA });
  const convOrder = convStatus.data.conversations.find(c => c.order_id === order.data.order_id);
  check('conversación sin mensajes automáticos de estado',
    !convOrder || !convOrder.messages.some(m =>
      m.sender === 'panaderia' && /horneando|está listo|fue entregado|en espera|saliendo/i.test(m.text)));
  if (convOrder) {
    await req(`/api/conversations/${convOrder.id}/reply`,
      { method: 'POST', cookie: cookieA, body: { text: 'Gracias por tu pedido, te escribimos por aquí.' } });
    const statusReply = await req('/api/order-status?token=' + order.data.token);
    check('respuesta manual de la panadería sí llega al cliente, sin estado',
      statusReply.data.messages.some(m => m.text.includes('Gracias por tu pedido')) &&
      !('status' in statusReply.data.order));
  }
  check('frontend fichas: subtotal, pérdida, cantidad producida, costo total y por unidad',
    appJs.includes('Fichas técnicas') && appJs.includes('su ficha individual') &&
    appJs.includes('Sub-total') && appJs.includes('Pérdida / merma') &&
    appJs.includes('Cantidad producida') && appJs.includes('Costo total') &&
    appJs.includes('Costo por unidad') && appJs.includes('Crear y abrir su ficha'));


  // Tasa automática: servidor aparte con fuente simulada tipo dolarapi
  const http = await import('http');
  const stub = http.createServer((rq, rs) => {
    rs.setHeader('Content-Type', 'application/json');
    rs.end(JSON.stringify([
      { moneda: 'USD', fuente: 'oficial', promedio: 940.7704,
        fechaActualizacion: '2026-12-18T00:00:00-04:00' },
      { moneda: 'USD', fuente: 'paralelo', promedio: 1088.69,
        fechaActualizacion: '2026-12-18T21:53:21Z' }]));
  });
  await new Promise(r => stub.listen(0, r));
  const stubPort = stub.address().port;
  const dbFile2 = path.join(os.tmpdir(), 'panaderia-test-rate-' + Date.now() + '.db');
  const server2 = spawn('node', ['server.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, PORT: '3458', SQLITE_PATH: dbFile2, DATABASE_URL: '',
           RATE_API_URL: `http://localhost:${stubPort}/v1/dolares` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    let rateAuto = null;
    for (let i = 0; i < 50; i++) {
      try {
        const rr = await fetch('http://localhost:3458/api/rate');
        rateAuto = (await rr.json()).rate;
        if (rateAuto && rateAuto.tasa_bcv > 0) break;
      } catch {}
      await new Promise(r => setTimeout(r, 200));
    }
    check('tasa automática BCV oficial desde la fuente (940.7704) y variante',
      rateAuto && Math.abs(rateAuto.tasa_bcv - 940.7704) < 0.001 &&
      Math.abs(rateAuto.tasa_variante - 1088.69) < 0.001 &&
      rateAuto.fecha.startsWith('2026-12-18'));
  } finally {
    server2.kill(); stub.close();
    fs.rmSync(dbFile2, { force: true });
  }

  console.log(`\n${passed} pruebas pasaron`);
} finally {
  server.kill();
  fs.rmSync(dbFile, { force: true });
}
