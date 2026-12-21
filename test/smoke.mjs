// Pruebas de punta a punta: servidor con SQLite temporal.
// App simple y elegante: Hoy, Pedidos, Chat, Productos, Inventario
// (Materia prima y Productos de venta, alerta solo al mínimo).
import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';

const port = 3457;
const dbFile = path.join(os.tmpdir(), 'panaderia-test-' + Date.now() + '.db');
const server = spawn('node', ['server.js'], {
  cwd: path.join(import.meta.dirname, '..'),
  env: { ...process.env, PORT: String(port), SQLITE_PATH: dbFile,
    DATABASE_URL: '', RATE_FETCH: 'off', PUSH_ALLOW_HTTP: '1',
    VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: '',
    SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', SMTP_FROM: '',
    BREVO_API_KEY: '', BREVO_FROM: '', BREVO_API_URL: '' },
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
      presentation: 'Combo 6 panes', price: 1, stock: 100, unit: 'combo' } });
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
  check('presentación libre en el menú (Combo 6 panes)',
    pub.data.products.find(p => p.name === 'Pan francés')
      .presentation === 'Combo 6 panes');
  const hoyCaracas = new Intl.DateTimeFormat('en-CA',
    { timeZone: 'America/Caracas' }).format(new Date());
  check('tasa BCV con fecha de hoy (Caracas), no pegada en ayer',
    pub.data.rates.hoy === hoyCaracas);
  check('API pública no expone WhatsApp', !('whatsapp' in pub.data.bakery));
  const order = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: {
      customer_name: 'María Pérez', phone: '04141234567',
      fulfillment: 'retiro', date: 'mañana', time: '10:00',
      payment_method: 'Pago móvil',
      items: [{ product_id: prod.data.id, qty: 5 }],
      messages: [{ sender: 'cliente', text: '10 panes franceses' }],
    } });
  check('pedido del cliente guardado (10 × $0.50 = $5)',
    order.status === 200 && order.data.total === 5);
  const deliverySinDatos = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: { customer_name: 'Ana', fulfillment: 'delivery',
      date: 'tarde', time: '16:00', payment_method: 'Transferencia',
      items: [{ product_id: prod.data.id, qty: 1 }], messages: [] } });
  check('delivery sin dirección ni celular se rechaza',
    deliverySinDatos.status === 400);
  const fechaVieja = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: { customer_name: 'Ana', fulfillment: 'retiro',
      date: '2026-12-20', time: '16:00', payment_method: 'Transferencia',
      items: [{ product_id: prod.data.id, qty: 1 }], messages: [] } });
  check('fecha día-mes-año ya no se acepta: mañana/tarde/noche',
    fechaVieja.status === 400);
  const badOrder = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: { customer_name: 'X', date: 'mañana', time: '10:00',
      payment_method: 'Pago móvil',
      items: [{ product_id: harina.data.id, qty: 1 }], messages: [] } });
  check('el cliente no puede pedir un insumo', badOrder.status === 400);
  const orders = await req('/api/orders', { cookie: cookieA });
  check('pedido visible en Pedidos con medio de pago',
    orders.data.orders.length === 1 &&
    orders.data.orders[0].customer_name === 'María Pérez' &&
    orders.data.orders[0].payment_method === 'Pago móvil');
  const sinPago = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: { customer_name: 'Ana', fulfillment: 'retiro',
      date: 'tarde', time: '16:00',
      items: [{ product_id: prod.data.id, qty: 1 }] } });
  check('pedido sin medio de pago se rechaza', sinPago.status === 400);
  const convsTrasPedido = await req('/api/conversations', { cookie: cookieA });
  check('pedido enlazado a su chat sin mensajes (sin aviso al llegar)',
    convsTrasPedido.data.conversations.length === 1 &&
    convsTrasPedido.data.conversations[0].messages.length === 0 &&
    Boolean(order.data.chat_token));
  const chatCompradora = await req(
    '/api/public/panaderia-la-espiga/chat?token=' + order.data.chat_token);
  check('al llegar el pedido NO se le avisa al comprador',
    chatCompradora.data.messages.length === 0);
  // Chat en página aparte: conversación propia, guardada con token
  const chat1 = await req('/api/public/panaderia-la-espiga/chat',
    { method: 'POST', body: { customer_name: 'María Pérez',
      text: 'Hola, ¿tienen pan de jamón?' } });
  check('chat aparte: cliente escribe y recibe token',
    chat1.status === 200 && Boolean(chat1.data.token) &&
    chat1.data.messages.length === 1);
  const chatToken = chat1.data.token;
  const chatGet = await req(
    '/api/public/panaderia-la-espiga/chat?token=' + chatToken);
  check('chat aparte: al regresar y volver, la conversación sigue',
    chatGet.data.messages.length === 1 &&
    chatGet.data.messages[0].text === 'Hola, ¿tienen pan de jamón?');
  const convs = await req('/api/conversations', { cookie: cookieA });
  check('conversación visible en Chat del administrador',
    convs.data.conversations.length === 2 &&
    convs.data.conversations[0].messages.length === 1 &&
    !convs.data.conversations[0].messages
      .some(m => /panes franceses|Total:/.test(m.text)));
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
  check('al confirmar se descuenta el stock, sin doble descuento (100 − 5 = 95)',
    productsAfter.data.products.find(p => p.id === prod.data.id).stock === 95);
  // Respuesta manual sí llega
  await req('/api/conversations/' + convs.data.conversations[0].id + '/reply',
    { method: 'POST', cookie: cookieA, body: { text: 'Ya puedes pasar.' } });
  const chat2 = await req(
    '/api/public/panaderia-la-espiga/chat?token=' + chatToken);
  check('respuesta manual llega al chat aparte del cliente',
    chat2.data.messages.length === 2 &&
    chat2.data.messages[1].text === 'Ya puedes pasar.');
  const chatAjeno = await req(
    '/api/public/panaderia-el-trigo/chat?token=' + chatToken);
  check('aislamiento: token de chat de A no abre chat en otra panadería',
    chatAjeno.status === 404 || chatAjeno.data.messages.length === 0);

  // Resumen Hoy
  const summary = await req('/api/summary', { cookie: cookieA });
  check('Hoy: pedidos, ventas y por agotarse',
    summary.data.today_orders_count === 1 && summary.data.today_sales === 5 &&
    summary.data.low_stock_count === 1);

  // Inventario simple: Materia prima y Productos de venta manuales
  const ref2 = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Refresco 2 litros', kind: 'vivere', category: 'Bebidas',
      price: 1.5, stock: 2, min_stock: 1, unit: 'cajas' } });
  const ref3 = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Refresco 3 litros', kind: 'vivere', category: 'Bebidas',
      price: 2, stock: 5, min_stock: 1, unit: 'caja' } });
  let inv = await req('/api/inventario', { cookie: cookieA });
  check('inventario: materia prima separada, sin precio de venta',
    inv.data.materia_prima.some(p => p.name === 'Harina de trigo panadera') &&
    inv.data.materia_prima.every(p => p.price === 0));
  check('inventario: refresco 1/2/3 litros cada uno en su renglón',
    ['Refresco 1 litro', 'Refresco 2 litros', 'Refresco 3 litros']
      .every(n => inv.data.productos_venta.some(p => p.name === n)));
  check('inventario: elaborados del día fuera (pan francés no va)',
    !inv.data.productos_venta.some(p => p.name === 'Pan francés') &&
    !inv.data.materia_prima.some(p => p.name === 'Pan francés'));
  check('alerta ausente sobre el mínimo (refresco 2L: 2 > 1)',
    !inv.data.low_stock.some(p => p.id === ref2.data.id));
  const orderRef = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: { customer_name: 'María Pérez',
      fulfillment: 'retiro', date: 'tarde', time: '16:00',
      payment_method: 'Transferencia',
      items: [{ product_id: ref2.data.id, qty: 1 }] } });
  inv = await req('/api/inventario', { cookie: cookieA });
  check('confirmar pedido descuenta y al llegar al mínimo salta la alerta',
    orderRef.status === 200 &&
    inv.data.productos_venta.find(p => p.id === ref2.data.id).stock === 1 &&
    inv.data.low_stock.some(p => p.id === ref2.data.id));
  const manual = await req('/api/orders', { method: 'POST', cookie: cookieA,
    body: { customer_name: 'José Pérez', date: 'noche', time: '19:00',
      fulfillment: 'retiro', payment_method: 'Pago directo en la panadería',
      items: [{ product_id: ref3.data.id, name: 'Refresco 3 litros',
        qty: 1, price: 2 }] } });
  const ordersPago = await req('/api/orders', { cookie: cookieA });
  check('pedido manual guarda Pago directo en la panadería y descuenta',
    manual.status === 200 &&
    ordersPago.data.orders.some(o =>
      o.payment_method === 'Pago directo en la panadería') &&
    (await req('/api/inventario', { cookie: cookieA }))
      .data.productos_venta.find(p => p.id === ref3.data.id).stock === 4);

  // Datos de ficha técnica guardados se conservan (sin pantalla)
  // Mapa: mantequilla 10 kg por $25, uso 1, pérdida 0.2
  // precio unitario 2.50, % pérdida 20%, precio final 3.00, factor 80%
  const mantequilla = await req('/api/products', { method: 'POST', cookie: cookieA,
    body: { name: 'Mantequilla', kind: 'ingrediente', unit: 'kg',
      category: 'LÁCTEOS Y HUEVOS', supplier: 'Proveedor X',
      pack_qty: 10, pack_unit: 'kg', pack_price: 25,
      uso_qty: 1, perdida_qty: 0.2, stock: 10 } });
  await req('/api/products/' + harina.data.id, { method: 'PUT', cookie: cookieA,
    body: { name: 'Harina de trigo panadera', kind: 'ingrediente', unit: 'kg',
      pack_qty: 25, pack_unit: 'kg', pack_price: 25, uso_qty: 1,
      perdida_qty: 0, stock: 25, min_stock: 5 } });
  let ficha = await req('/api/ficha', { cookie: cookieA });
  const mant = ficha.data.mapa.find(m => m.name === 'Mantequilla');
  check('mapa de compra: precio unitario/final y factor (Excel)',
    Math.abs(mant.precio_unitario - 2.5) < 1e-9 &&
    Math.abs(mant.pct_perdida - 0.2) < 1e-9 &&
    Math.abs(mant.precio_final - 3) < 1e-9 &&
    Math.abs(mant.factor - 0.8) < 1e-9 && Math.abs(mant.limpio - 0.8) < 1e-9);
  // Preelaborado: 2 kg harina ($1) + 0.5 kg mantequilla ($3) = 3.50
  // pérdida 3% = 3.605, salen 5 kg -> costo/unidad 0.721
  const pre = await req('/api/ficha', { method: 'POST', cookie: cookieA,
    body: { kind: 'preelaborado', name: 'Masa de cachito',
      cantidad_producida: 5, unidad_producida: 'kg',
      items: [{ source_type: 'mapa', source_id: harina.data.id, qty: 2, unit: 'kg' },
              { source_type: 'mapa', source_id: mantequilla.data.id, qty: 0.5, unit: 'kg' }] } });
  check('preelaborado: subtotal, pérdida 3% y costo por unidad',
    pre.status === 200 && Math.abs(pre.data.ficha.subtotal - 3.5) < 1e-9 &&
    Math.abs(pre.data.ficha.total - 3.605) < 1e-9 &&
    Math.abs(pre.data.ficha.costo_unidad - 0.721) < 1e-9);
  // Gastos operativos: salarios 100 + gas 50, venta neta 1000 -> 15%
  ficha = await req('/api/ficha', { cookie: cookieA });
  check('gastos operativos arrancan sin venta neta inventada',
    ficha.data.opex.venta_neta === 0 &&
    ficha.data.opex.grupos[0].grupo === 'NOMINA/SALARIOS');
  const opexItems = ficha.data.opex.grupos.flatMap(g => g.items);
  const salarios = opexItems.find(i => i.concepto === 'COLABORADORES');
  const gas = opexItems.find(i => i.concepto === 'GAS');
  await req('/api/opex', { method: 'PUT', cookie: cookieA,
    body: { venta_neta: 1000, items: [{ id: salarios.id, monto: 100 },
      { id: gas.id, monto: 50 }] } });
  // Producto final: 5 kg masa (0.721) = 3.605, margen error 5% = 3.78525
  // salen 10 -> costo/unidad 0.378525, meta 35% -> sugerido 1.0815
  // precio 1.20 -> CMV 31.5% verde, utilidad 0.821475, margen 68.5%
  const fin = await req('/api/ficha', { method: 'POST', cookie: cookieA,
    body: { kind: 'final', name: 'Cachito', category: 'Panadería',
      cantidad_producida: 10, unidad_producida: 'unidad',
      meta_cmv_pct: 35, precio_menu: 1.2,
      description: 'Hornear 20 minutos.',
      items: [{ source_type: 'preelaborado', source_id: pre.data.id, qty: 5, unit: 'kg' }] } });
  const ff = fin.data.ficha;
  check('producto final: costo, precio sugerido, CMV y semáforo',
    fin.status === 200 && Math.abs(ff.costo_unidad - 0.378525) < 1e-6 &&
    Math.abs(ff.precio_sugerido - 0.378525 / 0.35) < 1e-6 &&
    ff.semaforo === 'verde' &&
    Math.abs(ff.utilidad_bruta - (1.2 - 0.378525)) < 1e-6);
  check('gastos operativos asignados (15% de la venta neta)',
    Math.abs(ff.gastos_operativos_pct - 0.15) < 1e-9 &&
    Math.abs(ff.ganancia_neta_pct -
      (ff.margen_contribucion - 0.15)) < 1e-9);
  ficha = await req('/api/ficha', { cookie: cookieA });
  check('índice de productos con promedios',
    ficha.data.indice.productos.length === 1 &&
    ficha.data.indice.preelaborados.length === 1 &&
    Math.abs(ficha.data.indice.overall_cmv - ff.cmv_actual) < 1e-9);
  check('insumos de la ficha no salen en el menú del cliente',
    !(await req('/api/public/panaderia-la-espiga')).data.products
      .some(p => /mantequilla|masa/i.test(p.name)));

  // Cálculo de costo: costo + % de ganancia = precio de venta
  await req('/api/settings', { method: 'PUT', cookie: cookieA,
    body: { tasa_bcv: 100 } });
  const calc = await req('/api/calculos', { method: 'POST', cookie: cookieA,
    body: { name: 'Pan campesino', category: 'Panadería', cost: 1, gain_pct: 30 } });
  check('cálculo de costo: $1 + 30% = $1,30 de venta, ganancia $0,30',
    calc.status === 200 && calc.data.calculo.price === 1.3 &&
    calc.data.calculo.gain === 0.3);
  check('cálculo de costo en bolívares a la tasa BCV',
    calc.data.calculo.price_bs === 130 && calc.data.calculo.gain_bs === 30 &&
    calc.data.calculo.cost_bs === 100);
  const calcEdit = await req('/api/calculos/' + calc.data.id,
    { method: 'PUT', cookie: cookieA, body: { gain_pct: 50 } });
  check('editar cálculo recalcula el precio ($1 + 50% = $1,50)',
    calcEdit.status === 200 && calcEdit.data.calculo.price === 1.5 &&
    calcEdit.data.calculo.name === 'Pan campesino');
  const usar = await req('/api/calculos/' + calc.data.id + '/usar-precio',
    { method: 'POST', cookie: cookieA, body: {} });
  const prodsTrasUsar = await req('/api/products', { cookie: cookieA });
  check('usar como precio crea el producto en Productos a $1,50',
    usar.status === 200 && usar.data.created === true &&
    prodsTrasUsar.data.products.some(p =>
      p.name === 'Pan campesino' && p.price === 1.5));
  await req('/api/calculos/' + calc.data.id,
    { method: 'PUT', cookie: cookieA, body: { gain_pct: 100 } });
  const usar2 = await req('/api/calculos/' + calc.data.id + '/usar-precio',
    { method: 'POST', cookie: cookieA, body: {} });
  const prodsTrasUsar2 = await req('/api/products', { cookie: cookieA });
  check('usar como precio actualiza el producto que ya existe ($2,00)',
    usar2.status === 200 && usar2.data.created === false &&
    prodsTrasUsar2.data.products.filter(p => p.name === 'Pan campesino')
      .length === 1 &&
    prodsTrasUsar2.data.products.find(p => p.name === 'Pan campesino')
      .price === 2);
  const calcList = await req('/api/calculos', { cookie: cookieA });
  check('lista de cálculos del negocio',
    calcList.data.calculos.length === 1 &&
    calcList.data.calculos[0].category === 'Panadería');
  const calcDel = await req('/api/calculos/' + calc.data.id,
    { method: 'DELETE', cookie: cookieA });
  const calcList2 = await req('/api/calculos', { cookie: cookieA });
  check('eliminar cálculo',
    calcDel.status === 200 && calcList2.data.calculos.length === 0);
  const calcSinNombre = await req('/api/calculos',
    { method: 'POST', cookie: cookieA, body: { cost: 1, gain_pct: 30 } });
  check('cálculo sin nombre se rechaza', calcSinNombre.status === 400);
  await req('/api/settings', { method: 'PUT', cookie: cookieA,
    body: { tasa_bcv: 0 } });

  // Interfaz: pestañas exactas
  const appJs = await (await fetch(base + '/app.js')).text();
  const tabsBlock = appJs.slice(appJs.indexOf('const TABS'),
    appJs.indexOf('const STATUS_LABEL'));
  check('pestañas exactas: Hoy, Pedidos, Chat, Productos, Inventario, Cálculo de costo',
    ['Hoy', 'Pedidos', 'Chat', 'Productos', 'Inventario', 'Cálculo']
      .every(t => tabsBlock.includes(t)) &&
    tabsBlock.includes('de costo') &&
    !/Clientes|Fichas|Ingredientes|Ajustes|Insumos/.test(tabsBlock));
  check('cálculo de costo en pantalla: costo, % ganancia, precio y usar como precio',
    appJs.includes('Cálculo de costo') &&
    appJs.includes('% de ganancia que quieres obtener') &&
    appJs.includes('Precio de venta') &&
    appJs.includes('Usar como precio') &&
    appJs.includes('+ Agregar cálculo') &&
    appJs.includes("$('#cf-cost').oninput = live"));
  check('inventario simple: dos secciones, sin ficha técnica en pantalla',
    appJs.includes('Materia prima') && appJs.includes('Productos de venta') &&
    appJs.includes('+ Agregar producto') &&
    appJs.includes('Cantidad en stock') && appJs.includes('Mínimo') &&
    !/Mapa de|Preelaborado|Índice de|Gastos operativos|ficha/i.test(appJs));
  check('alerta Por agotarse solo cuando hay algo en el mínimo',
    appJs.includes('low.length ?') && appJs.includes('s.low_stock.length ?') &&
    appJs.includes('⚠ Por agotarse'));
  check('medios de pago exactos en cliente y administrador',
    ['Pago móvil', 'Transferencia', 'Pago directo en la panadería']
      .every(m => appJs.includes(m)) &&
    appJs.includes('¿Cómo vas a pagar?'));
  check('presentación libre y turno mañana/tarde/noche en la interfaz',
    appJs.includes('Presentación / cómo se vende') &&
    appJs.includes('Combo 6 panes') &&
    appJs.includes("['Mañana', 'Tarde', 'Noche']") &&
    !appJs.includes('type="date" value="${esc(o ? o.date'));
  const cssText = await (await fetch(base + '/styles.css')).text();
  check('fondo oscuro pizarra y título centrado',
    appJs.includes('headerHtml') && cssText.includes('#1c1917') &&
    cssText.includes('data:image/svg+xml') &&
    cssText.includes('text-align:center;color:#fff7ed'));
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
  check('CSS: nombre del producto legible y centrado en su tarjeta blanca',
    /\.product-card\{[^}]*color:var\(--ink\)/.test(css) &&
    /\.product-card h3\{[^}]*color:var\(--ink\)[^}]*text-align:center/.test(css) &&
    /\.product-card \.cat-icon\{[^}]*margin:0 auto/.test(css));
  check('cliente: tocar categoría lleva directo a sus productos disponibles',
    customerCode.includes('selectedCat = b.dataset.cat; renderMenu(true)') &&
    customerCode.includes('id="cat-products"') &&
    customerCode.includes("$('#cat-products')") &&
    customerCode.includes("scrollIntoView({ behavior: 'smooth', block: 'start' })") &&
    customerCode.includes('products.filter(p => p.menu_category === selectedCat)') &&
    customerCode.includes('No hay productos disponibles en esta categoría por ahora.'));
  const manifest = await (await fetch(
    base + '/p/panaderia-la-espiga/manifest.webmanifest')).json();
  check('manifiesto del cliente abre su menú y detecta instalación',
    manifest.start_url === '/p/panaderia-la-espiga' &&
    manifest.related_applications?.[0]?.platform === 'webapp');
  check('manifiesto sin panel marrón: fondo y tema pizarra oscura',
    manifest.background_color === '#1c1917' &&
    manifest.theme_color === '#1c1917');
  check('instalación: manifiesto completo para icono (id, standalone, iconos)',
    manifest.id === '/p/panaderia-la-espiga' &&
    manifest.scope === '/p/panaderia-la-espiga' &&
    manifest.display === 'standalone' &&
    manifest.prefer_related_applications === false &&
    manifest.icons.some(i => i.sizes === '192x192') &&
    manifest.icons.some(i => i.sizes === '512x512' && i.purpose === 'any') &&
    manifest.icons.some(i => i.sizes === '512x512' && i.purpose === 'maskable'));
  const rootManifest = await (await fetch(base + '/manifest.webmanifest')).json();
  check('instalación: manifiesto raíz del administrador completo',
    rootManifest.id === '/' && rootManifest.start_url === '/' &&
    rootManifest.display === 'standalone' &&
    rootManifest.icons.length >= 3);
  const customerHtml = await (await fetch(base + '/p/panaderia-la-espiga')).text();
  check('instalación: enlace del cliente con su manifiesto, título e icono iPhone',
    customerHtml.includes('href="/p/panaderia-la-espiga/manifest.webmanifest"') &&
    customerHtml.includes('<title>Panadería La Espiga</title>') &&
    customerHtml.includes('apple-mobile-web-app-title" content="Panadería La Espiga"') &&
    customerHtml.includes('apple-touch-icon') &&
    customerHtml.includes('window.__installPrompt') &&
    customerHtml.indexOf('window.__installPrompt') <
      customerHtml.indexOf('/app.js'));
  check('instalación: opción de icono siempre visible, no solo con aviso Chrome',
    appJs.includes('Instalar como icono en mi teléfono') &&
    appJs.includes('installInstructions') &&
    appJs.includes('Agregar a pantalla de inicio') &&
    appJs.includes('Instalar app') &&
    !appJs.includes("localStorage.getItem('app-installed')") &&
    (appJs.match(/id="install-slot"/g) || []).length >= 2);
  check('instalación: botón una sola vez, fuera tras instalar/abrir del icono',
    appJs.includes("const installKey = 'app-installed-v2:' + location.pathname") &&
    appJs.includes("localStorage.removeItem('app-installed:' + location.pathname)") &&
    appJs.includes("matchMedia('(display-mode: ' + m + ')')") &&
    appJs.includes("'standalone', 'minimal-ui'") &&
    appJs.includes('navigator.standalone === true') &&
    appJs.includes("window.addEventListener('appinstalled', markInstalled)") &&
    appJs.includes('getInstalledRelatedApps') &&
    (appJs.match(/id="install-slot"/g) || []).length >= 4 &&
    (appJs.match(/showInstallBtn\(\)/g) || []).length >= 4);
  const shotNarrow = await fetch(base + '/screenshot-narrow.png');
  const shotWide = await fetch(base + '/screenshot-wide.png');
  check('instalación: capturas del manifiesto para instalación enriquecida',
    manifest.screenshots?.some(s => s.form_factor === 'narrow' &&
      s.sizes === '1080x1920') &&
    manifest.screenshots?.some(s => s.form_factor === 'wide' &&
      s.sizes === '1920x1080') &&
    rootManifest.screenshots?.length >= 2 &&
    shotNarrow.status === 200 && shotWide.status === 200 &&
    (shotNarrow.headers.get('content-type') || '').includes('image/png'));
  // Simulación de la lógica real de instalación extraída de app.js:
  // sin instalar (navegador, marca vieja puesta) el botón aparece;
  // en standalone (abierto desde el icono) desaparece.
  {
    const vm = await import('vm');
    const seg = appJs.slice(appJs.indexOf('let deferredInstall'),
      appJs.indexOf('// ============ QR ilustrado'));
    const runInstall = (standalone, store) => {
      const slot = { innerHTML: '' };
      const btn = { onclick: null, remove() { slot.innerHTML = ''; } };
      const sandbox = {
        window: { __installPrompt: null, addEventListener() {} },
        navigator: { userAgent: 'Chrome Android', standalone: false },
        location: { pathname: '/' },
        localStorage: {
          getItem: k => store[k] ?? null,
          setItem: (k, v) => { store[k] = v; },
          removeItem: k => { delete store[k]; },
        },
        matchMedia: q => ({ matches: standalone &&
          q.includes('standalone'), addEventListener() {} }),
        document: { hidden: false, addEventListener() {} },
        $: sel => sel === '#install-slot' ? slot : btn,
        esc: s => s, isIos: () => false, console,
      };
      vm.createContext(sandbox);
      vm.runInContext(seg + '\nshowInstallBtn();', sandbox);
      return slot.innerHTML;
    };
    const viejo = { 'app-installed:/': '1' };
    check('instalación: en navegador sin instalar el botón aparece arriba',
      runInstall(false, viejo).includes('Instalar como icono en mi teléfono') &&
      !('app-installed:/' in viejo));
    check('instalación: abierto desde el icono (standalone) el botón desaparece',
      runInstall(true, {}) === '');
    const trasInstalar = { 'app-installed-v2:/': '1' };
    check('instalación: tras instalar no vuelve a salir (una sola vez)',
      runInstall(false, trasInstalar) === '');
  }
  const qrJs = await (await fetch(base + '/qrcode.js')).text();
  check('QR ilustrado en Hoy con descarga para imprimir',
    appJs.includes('qrPosterSvg') && appJs.includes('ESCANEA Y PIDE') &&
    appJs.includes('Descargar QR para imprimir') &&
    appJs.includes('downloadQrPoster') &&
    qrJs.includes('QR Code Generator') &&
    customerHtml.includes('/qrcode.js'));
  const indexHtml = await (await fetch(base + '/')).text();
  check('presentación animada pizarra con productos y nombre centrado',
    indexHtml.includes('id="splash"') &&
    indexHtml.includes('splash-float') &&
    indexHtml.includes('id="splash-name"') &&
    indexHtml.includes('background:#1c1917') &&
    (indexHtml.match(/<svg/g) || []).length >= 5 &&
    !indexHtml.includes('#b3541e'));
  const iconSvg = await (await fetch(base + '/icon.svg')).text();
  check('icono sin fondo marrón, pizarra oscura',
    iconSvg.includes('#1c1917') && !iconSvg.includes('#b3541e'));
  check('Atrás abajo al mismo nivel que Enviar (flow-actions)',
    appJs.includes('class="flow-actions"') &&
    appJs.includes('btn back') &&
    cssText.includes('.flow-actions{display:flex') &&
    cssText.includes('.flow-actions .btn{flex:1') &&
    cssText.includes('.btn.back{background:#fff'));
  check('chat del cliente en página aparte con Regresar al menú',
    appJs.includes('id="screen-chat"') && appJs.includes('id="screen-menu"') &&
    appJs.includes('Chat con la panadería') &&
    appJs.includes('id="chat-regresar"') &&
    appJs.includes('← Regresar') &&
    appJs.includes("localStorage.setItem(chatKey, chatToken)") &&
    !customerCode.includes('transcript'));

  check('pedido cliente: atrás, validación y otro pedido con mismos datos',
    appJs.includes('← Atrás') && appJs.includes('Falta llenar:') &&
    appJs.includes('field-error') &&
    appJs.includes('¿Deseas hacer otro pedido?') &&
    appJs.includes('¿Con los mismos datos?') &&
    appJs.includes('Sí, con los mismos datos') &&
    appJs.includes('Cambiar productos'));
  const adminCode = appJs.slice(appJs.indexOf('ADMINISTRADOR'));
  check('admin Pedidos: solo Pendiente, sin otros estados',
    adminCode.includes("const STATUS_LABEL = { pendiente: 'Pendiente' }") &&
    !/Horneando|data-status/.test(adminCode));
  check('chat: burbuja cliente y panadería de colores distintos',
    appJs.includes('msg-cliente') && appJs.includes('msg-panaderia') &&
    cssText.includes('.msg-cliente{background:#dcf8c6') &&
    cssText.includes('.msg-panaderia{background:#ffffff'));
  check('teclado: Enter confirma y Esc cancela en chat y formularios',
    appJs.includes('function formKeys(root, onSave, onCancel)') &&
    appJs.includes("e.key === 'Enter' && !e.shiftKey") &&
    appJs.includes("e.key === 'Escape'") &&
    appJs.includes("t.tagName === 'TEXTAREA'") &&
    appJs.includes('e.isComposing') &&
    appJs.includes('function guarded(btn, fn)') &&
    appJs.includes('if (btn.disabled) return;'));
  check('teclado: chat admin Enter envía y Esc limpia',
    adminCode.includes('[data-reply-input="${b.dataset.reply}"]') &&
    adminCode.includes('input.onkeydown') &&
    adminCode.includes("e.preventDefault(); b.click();") &&
    adminCode.includes("input.value = ''; input.blur();"));
  check('teclado: guardar/cancelar con Enter/Esc en pedidos, productos, inventario, cálculo, ajustes y entrada',
    ['formKeys(box, () => oSaveBtn.click(), render)',
     'formKeys(form, () => pfSaveBtn.click()',
     'formKeys(form, () => ivSaveBtn.click()',
     'formKeys(form, () => cfSaveBtn.click()',
     'formKeys(app, () => sSaveBtn.click()',
     'formKeys(app, () => aGoBtn.click()',
     'formKeys(app, () => rGoBtn.click(), null)',
     'guarded(oSaveBtn', 'guarded(pfSaveBtn', 'guarded(ivSaveBtn',
     'guarded(cfSaveBtn'].every(x => appJs.includes(x)));
  check('teclado: chat del cliente Enter envía y Esc regresa al menú',
    customerCode.includes("$('#chat-msg').onkeydown") &&
    customerCode.includes('chatSendBtn.click()') &&
    customerCode.includes('closeChat()'));
  check('admin Productos: tocar categoría lleva a agregar producto de esa categoría',
    adminCode.includes('if (filterCat !== \'Todo\') showForm(null, filterCat);') &&
    adminCode.includes('function showForm(p, presetCat = null)') &&
    adminCode.includes('(p ? p.menu_category : presetCat) === c') &&
    adminCode.includes("$('#pf-name').focus()"));
  check('inventario: sin valores inventados, unidad libre sacos/caja/bulto',
    !appJs.includes('placeholder="25"') && !appJs.includes('placeholder="10"') &&
    ['sacos', 'caja', 'bulto'].every(u => appJs.includes(u)) &&
    appJs.includes('Refresco 2 litros'));
  check('fondo pizarra con iconos variados',
    cssText.includes("width='380'") || cssText.includes('width%3D%27380%27'));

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
  check('sin correo (ni Brevo ni SMTP) la app lo dice honesto (email_configured=false)',
    forgotPass.data.email_configured === false &&
    appJs.includes('el correo de recuperación todavía no está'));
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
  const invB = await req('/api/inventario', { cookie: cookieB });
  check('aislamiento: B no ve el inventario de A',
    invB.data.materia_prima.length === 0 &&
    invB.data.productos_venta.length === 0 &&
    invB.data.low_stock.length === 0);
  const entradaB = await req(`/api/insumos/${harina.data.id}/entrada`,
    { method: 'POST', cookie: cookieB, body: { qty: 10 } });
  check('aislamiento: B no puede meter entrada en insumo de A',
    entradaB.status === 404);
  const editB = await req('/api/products/' + prod.data.id,
    { method: 'PUT', cookie: cookieB, body: { name: 'Robado', price: 1 } });
  check('aislamiento: B no puede editar producto de A', editB.status === 404);
  const fichaB = await req('/api/ficha', { cookie: cookieB });
  check('aislamiento: B no ve la ficha técnica de A',
    fichaB.data.mapa.length === 0 && fichaB.data.finales.length === 0 &&
    fichaB.data.preelaborados.length === 0);
  const editFichaB = await req('/api/ficha/' + fin.data.id,
    { method: 'PUT', cookie: cookieB,
      body: { kind: 'final', name: 'Robado', items: [] } });
  check('aislamiento: B no puede editar ficha de A', editFichaB.status === 404);
  const calcA = await req('/api/calculos', { method: 'POST', cookie: cookieA,
    body: { name: 'Torta de chocolate', category: 'Pastelería', cost: 8, gain_pct: 40 } });
  const calcsB = await req('/api/calculos', { cookie: cookieB });
  const editCalcB = await req('/api/calculos/' + calcA.data.id,
    { method: 'PUT', cookie: cookieB, body: { cost: 1 } });
  const usarCalcB = await req('/api/calculos/' + calcA.data.id + '/usar-precio',
    { method: 'POST', cookie: cookieB, body: {} });
  const delCalcB = await req('/api/calculos/' + calcA.data.id,
    { method: 'DELETE', cookie: cookieB });
  check('aislamiento: B no ve ni toca los cálculos de A',
    calcA.data.calculo.price === 11.2 &&
    calcsB.data.calculos.length === 0 && editCalcB.status === 404 &&
    usarCalcB.status === 404 && delCalcB.status === 404);
  const noAuth = await req('/api/orders');
  check('sin sesión no se puede entrar', noAuth.status === 401);

  // ---------- Avisos push (Web Push con VAPID) ----------
  // Servicio push falso: captura lo que el servidor envía a cada
  // teléfono. /gone responde 410 (suscripción vencida).
  const pushHits = [];
  const pushServer = http.createServer((rq, rs) => {
    const chunks = [];
    rq.on('data', c => chunks.push(c));
    rq.on('end', () => {
      pushHits.push({ path: rq.url, headers: rq.headers,
        body: Buffer.concat(chunks) });
      rs.writeHead(rq.url === '/gone' ? 410 : 201); rs.end();
    });
  });
  await new Promise(r => pushServer.listen(0, '127.0.0.1', r));
  const pushBase = 'http://127.0.0.1:' + pushServer.address().port;
  const makeSub = (path) => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec',
      { namedCurve: 'P-256' });
    const jwk = publicKey.export({ format: 'jwk' });
    const pub = Buffer.concat([Buffer.from([4]),
      Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
    const auth = crypto.randomBytes(16);
    return { privateKey, pub, auth,
      subscription: { endpoint: pushBase + path,
        keys: { p256dh: pub.toString('base64url'),
          auth: auth.toString('base64url') } } };
  };
  // Descifra el aviso como lo haría el teléfono (RFC 8291/8188).
  const hkdfTest = (salt, ikm, info, len) => {
    const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
    let out = Buffer.alloc(0), t = Buffer.alloc(0);
    for (let i = 1; out.length < len; i++) {
      t = crypto.createHmac('sha256', prk)
        .update(Buffer.concat([t, info, Buffer.from([i])])).digest();
      out = Buffer.concat([out, t]);
    }
    return out.subarray(0, len);
  };
  const decryptPush = (sub, body) => {
    const salt = body.subarray(0, 16);
    const idlen = body[20];
    const asPublic = body.subarray(21, 21 + idlen);
    const ciphertext = body.subarray(21 + idlen);
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(sub.privateKey.export({ format: 'jwk' }).d
      ? Buffer.from(sub.privateKey.export({ format: 'jwk' }).d, 'base64url')
      : null);
    const shared = ecdh.computeSecret(asPublic);
    const ikm = hkdfTest(sub.auth, shared, Buffer.concat([
      Buffer.from('WebPush: info\0'), sub.pub, asPublic]), 32);
    const cek = hkdfTest(salt, ikm,
      Buffer.from('Content-Encoding: aes128gcm\0'), 16);
    const nonce = hkdfTest(salt, ikm,
      Buffer.from('Content-Encoding: nonce\0'), 12);
    const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
    const plain = Buffer.concat([
      decipher.update(ciphertext.subarray(0, ciphertext.length - 16)),
      decipher.final()]);
    return JSON.parse(plain.subarray(0, plain.length - 1).toString('utf8'));
  };
  const waitPush = async (n) => {
    for (let i = 0; i < 50 && pushHits.length < n; i++)
      await new Promise(r => setTimeout(r, 100));
    return pushHits.length;
  };
  const pubKeyRes = await req('/api/push/public-key', { cookie: cookieA });
  check('push: clave pública VAPID autogenerada, sin exponer la privada',
    pubKeyRes.status === 200 &&
    Buffer.from(pubKeyRes.data.public_key, 'base64url').length === 65 &&
    !JSON.stringify(pubKeyRes.data).includes('private'));
  const pubKeyNoAuth = await req('/api/push/public-key');
  check('push: clave pública disponible también para el cliente',
    pubKeyNoAuth.status === 200 &&
    pubKeyNoAuth.data.public_key === pubKeyRes.data.public_key);
  const subA = makeSub('/telefono-a');
  const subGone = makeSub('/gone');
  const subB = makeSub('/telefono-b');
  const badSub = await req('/api/push/subscribe', { method: 'POST',
    cookie: cookieA, body: { subscription: { endpoint: 'https://x',
      keys: { p256dh: 'AAAA', auth: 'AAAA' } } } });
  check('push: suscripción inválida se rechaza', badSub.status === 400);
  await req('/api/push/subscribe', { method: 'POST', cookie: cookieA,
    body: { subscription: subA.subscription } });
  await req('/api/push/subscribe', { method: 'POST', cookie: cookieA,
    body: { subscription: subGone.subscription } });
  await req('/api/push/subscribe', { method: 'POST', cookie: cookieB,
    body: { subscription: subB.subscription } });
  const statusA = await req('/api/push/status?endpoint=' +
    encodeURIComponent(subA.subscription.endpoint), { cookie: cookieA });
  check('push: suscripciones guardadas por negocio (A tiene 2)',
    statusA.data.configured === true && statusA.data.devices === 2 &&
    statusA.data.this_device === true);
  // Pedido nuevo en A: aviso solo a los teléfonos de A, no al de B.
  await req('/api/public/panaderia-la-espiga/order', { method: 'POST',
    body: { customer_name: 'Luis', fulfillment: 'retiro', date: 'mañana',
      time: '09:00', payment_method: 'Pago móvil',
      items: [{ product_id: prod.data.id, qty: 1 }] } });
  await waitPush(2);
  check('push: pedido nuevo avisa a A y no a B (aislamiento)',
    pushHits.length === 2 &&
    pushHits.some(h => h.path === '/telefono-a') &&
    !pushHits.some(h => h.path === '/telefono-b'));
  const orderHit = pushHits.find(h => h.path === '/telefono-a');
  const orderPayload = decryptPush(subA, orderHit.body);
  check('push: aviso de pedido descifrable con cliente y total',
    /Pedido nuevo/.test(orderPayload.title) &&
    orderPayload.body.includes('Luis'));
  check('push: cabeceras Web Push correctas (aes128gcm, TTL, urgencia)',
    orderHit.headers['content-encoding'] === 'aes128gcm' &&
    orderHit.headers.ttl === '86400' &&
    orderHit.headers.urgency === 'high');
  // Firma VAPID válida contra la clave pública entregada.
  const authHeader = orderHit.headers.authorization || '';
  const jwt = (authHeader.match(/t=([^,]+)/) || [])[1] || '';
  const [jh, jc, js] = jwt.split('.');
  const claims = JSON.parse(Buffer.from(jc, 'base64url').toString());
  const vapidPubRaw = Buffer.from(pubKeyRes.data.public_key, 'base64url');
  const vapidPubKey = crypto.createPublicKey({ format: 'jwk', key: {
    kty: 'EC', crv: 'P-256',
    x: vapidPubRaw.subarray(1, 33).toString('base64url'),
    y: vapidPubRaw.subarray(33, 65).toString('base64url') } });
  check('push: JWT VAPID firmado y con audiencia del servicio push',
    crypto.verify('sha256', Buffer.from(jh + '.' + jc),
      { key: vapidPubKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(js, 'base64url')) &&
    claims.aud === pushBase && claims.exp > Date.now() / 1000);
  // La suscripción vencida (410) se limpió sola.
  await new Promise(r => setTimeout(r, 200));
  const statusA2 = await req('/api/push/status', { cookie: cookieA });
  check('push: suscripción vencida (410) eliminada automáticamente',
    statusA2.data.devices === 1);
  // Mensaje de chat del cliente: aviso a A.
  const beforeChat = pushHits.length;
  await req('/api/public/panaderia-la-espiga/chat', { method: 'POST',
    body: { customer_name: 'Luis', text: '¿Queda pan campesino?' } });
  await waitPush(beforeChat + 1);
  const chatHit = pushHits[pushHits.length - 1];
  const chatPayload = decryptPush(subA, chatHit.body);
  check('push: mensaje de chat avisa a la panadería correcta',
    chatHit.path === '/telefono-a' &&
    /Mensaje nuevo/.test(chatPayload.title) &&
    chatPayload.body.includes('pan campesino'));
  // ---------- Pedido leído: aviso SOLO al marcar la orden ----------
  const subCliente = makeSub('/cliente');
  const chatLuis = await req('/api/public/panaderia-la-espiga/chat',
    { method: 'POST', body: { customer_name: 'Luis',
      text: 'Hola, soy Luis' } });
  const luisToken = chatLuis.data.token;
  const subClienteRes = await req(
    '/api/public/panaderia-la-espiga/push/subscribe', { method: 'POST',
      body: { token: luisToken, customer_name: 'Luis',
        subscription: subCliente.subscription } });
  check('leído: cliente activa avisos push en su teléfono',
    subClienteRes.status === 200 && subClienteRes.data.token === luisToken);
  const antesPedidoLuis = pushHits.length;
  const pedidoLuis = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: { customer_name: 'Luis',
      fulfillment: 'retiro', date: 'tarde', time: '15:00',
      payment_method: 'Pago directo en la panadería',
      chat_token: luisToken,
      items: [{ product_id: prod.data.id, qty: 2 }] } });
  await waitPush(antesPedidoLuis + 1);
  await new Promise(r => setTimeout(r, 300));
  check('leído: al llegar el pedido no sale aviso al comprador',
    pedidoLuis.status === 200 &&
    !pushHits.slice(antesPedidoLuis).some(h => h.path === '/cliente'));
  const chatLuisAntes = await req(
    '/api/public/panaderia-la-espiga/chat?token=' + luisToken);
  check('leído: chat del comprador sin aviso antes de marcar',
    !chatLuisAntes.data.messages.some(m => /fue recibido/.test(m.text)));
  const marcarAjeno = await req(
    '/api/orders/' + pedidoLuis.data.order_id + '/read',
    { method: 'POST', cookie: cookieB, body: {} });
  check('leído: aislamiento, B no puede marcar pedido de A',
    marcarAjeno.status === 404);
  const antesMarcar = pushHits.length;
  const marcar = await req(
    '/api/orders/' + pedidoLuis.data.order_id + '/read',
    { method: 'POST', cookie: cookieA, body: {} });
  await waitPush(antesMarcar + 1);
  const hitCliente = pushHits[pushHits.length - 1];
  const payloadCliente = decryptPush(subCliente, hitCliente.body);
  check('leído: al marcar, push al comprador correcto',
    marcar.status === 200 && marcar.data.notified === true &&
    Boolean(marcar.data.read_at) && hitCliente.path === '/cliente' &&
    /fue recibido/.test(payloadCliente.body));
  const chatLuisDespues = await req(
    '/api/public/panaderia-la-espiga/chat?token=' + luisToken);
  const avisosLeido = chatLuisDespues.data.messages
    .filter(m => /Tu pedido fue recibido/.test(m.text));
  check('leído: mensaje automático en el chat del comprador',
    avisosLeido.length === 1 && avisosLeido[0].sender === 'panaderia');
  const ordersLeido = await req('/api/orders', { cookie: cookieA });
  check('leído: pedido muestra read_at en Pedidos',
    Boolean(ordersLeido.data.orders
      .find(o => o.id === pedidoLuis.data.order_id).read_at));
  const antesRemarcar = pushHits.length;
  const remarcar = await req(
    '/api/orders/' + pedidoLuis.data.order_id + '/read',
    { method: 'POST', cookie: cookieA, body: {} });
  await new Promise(r => setTimeout(r, 400));
  const chatLuisFinal = await req(
    '/api/public/panaderia-la-espiga/chat?token=' + luisToken);
  check('leído: remarcar no duplica aviso ni mensaje',
    remarcar.data.already === true &&
    pushHits.length === antesRemarcar &&
    chatLuisFinal.data.messages
      .filter(m => /Tu pedido fue recibido/.test(m.text)).length === 1);
  check('recibido: botón dice Recibido y estado Recibido con hora',
    appJs.includes('data-read') && appJs.includes('>Recibido</button>') &&
    appJs.includes('Recibido ${') && !appJs.includes('Marcar leído'));
  // ---------- Chat para ambos de inmediato al hacer el pedido ----------
  const pedidoAna = await req('/api/public/panaderia-la-espiga/order',
    { method: 'POST', body: { customer_name: 'Ana',
      fulfillment: 'retiro', date: 'mañana', time: '09:00',
      payment_method: 'Pago móvil',
      items: [{ product_id: prod.data.id, qty: 1 }] } });
  const convsAdmin = await req('/api/conversations', { cookie: cookieA });
  const convAna = convsAdmin.data.conversations
    .find(c => c.customer_name === 'Ana');
  check('chat inmediato: el pedido crea conversación visible al admin sin mensajes',
    pedidoAna.status === 200 && Boolean(convAna) &&
    convAna.messages.length === 0);
  check('chat inmediato: la interfaz no esconde conversaciones sin mensajes',
    !appJs.includes('c.messages.length)') &&
    appJs.includes('Puedes escribirle de una vez'));
  const adminPrimero = await req(
    '/api/conversations/' + convAna.id + '/reply',
    { method: 'POST', cookie: cookieA,
      body: { text: 'Hola Ana, ya estamos con tu pedido' } });
  const chatAna = await req('/api/public/panaderia-la-espiga/chat?token=' +
    pedidoAna.data.chat_token);
  check('chat inmediato: admin escribe primero y la clienta lo ve',
    adminPrimero.status === 200 &&
    chatAna.data.messages.some(m => m.sender === 'panaderia' &&
      m.text.includes('ya estamos con tu pedido')));
  const anaResponde = await req('/api/public/panaderia-la-espiga/chat',
    { method: 'POST', body: { token: pedidoAna.data.chat_token,
      customer_name: 'Ana', text: 'Gracias, paso a las 9' } });
  const convsAdmin2 = await req('/api/conversations', { cookie: cookieA });
  const convAna2 = convsAdmin2.data.conversations
    .find(c => c.id === convAna.id);
  check('chat inmediato: la clienta responde y el admin lo ve',
    anaResponde.status === 200 &&
    convAna2.messages.some(m => m.sender === 'cliente' &&
      m.text.includes('paso a las 9')));
  // Aviso de prueba y desactivar.
  const beforeTest = pushHits.length;
  const testPush = await req('/api/push/test',
    { method: 'POST', cookie: cookieA, body: {} });
  await waitPush(beforeTest + 1);
  check('push: aviso de prueba llega al teléfono de A',
    testPush.status === 200 && testPush.data.sent === 1 &&
    pushHits[pushHits.length - 1].path === '/telefono-a');
  await req('/api/push/unsubscribe', { method: 'POST', cookie: cookieB,
    body: { endpoint: subB.subscription.endpoint } });
  const statusB = await req('/api/push/status', { cookie: cookieB });
  check('push: desactivar quita la suscripción de B',
    statusB.data.devices === 0);
  const testSinTelefonos = await req('/api/push/test',
    { method: 'POST', cookie: cookieB, body: {} });
  check('push: prueba sin teléfonos avisa honesto',
    testSinTelefonos.status === 400);
  check('push: interfaz con botón claro y permiso denegado explicado',
    appJs.includes('Activar avisos en este teléfono') &&
    appJs.includes('Avisos en este teléfono') &&
    appJs.includes('permiso de notificaciones está bloqueado') &&
    appJs.includes('Agregar a pantalla de inicio'));
  const swText = await (await fetch(base + '/sw.js')).text();
  check('push: service worker muestra el aviso y abre la app al tocarlo',
    swText.includes("addEventListener('push'") &&
    swText.includes('showNotification') &&
    swText.includes('notificationclick'));
  const health = await req('/health');
  check('hosting pago: /health responde para el chequeo del proveedor',
    health.status === 200 && health.data.ok === true);
  pushServer.close();

  // ---------- Recuperación por correo con SMTP de verdad ----------
  // Servidor SMTP falso que captura el correo enviado.
  let smtpCapture = '';
  const smtpServer = net.createServer(sock => {
    let buf = '', inData = false;
    sock.write('220 falso ESMTP\r\n');
    sock.on('data', d => {
      buf += d.toString('utf8');
      if (inData) {
        if (buf.includes('\r\n.\r\n')) {
          smtpCapture += buf; inData = false; buf = '';
          sock.write('250 OK\r\n');
        }
        return;
      }
      let idx;
      while ((idx = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, idx); buf = buf.slice(idx + 2);
        smtpCapture += line + '\n';
        if (/^EHLO/.test(line)) sock.write('250 falso\r\n');
        else if (/^AUTH LOGIN/.test(line)) sock.write('334 VXNlcm5hbWU6\r\n');
        else if (/^MAIL FROM/.test(line)) sock.write('250 OK\r\n');
        else if (/^RCPT TO/.test(line)) sock.write('250 OK\r\n');
        else if (/^DATA/.test(line)) { inData = true; sock.write('354 adelante\r\n'); }
        else if (/^QUIT/.test(line)) { sock.write('221 adios\r\n'); sock.end(); }
        else sock.write('334 UGFzc3dvcmQ6\r\n'); // usuario/clave en base64
      }
    });
  });
  await new Promise(r => smtpServer.listen(0, '127.0.0.1', r));
  const smtpPort = smtpServer.address().port;
  const port2 = 3458;
  const dbFile2 = path.join(os.tmpdir(), 'panaderia-test-smtp-' + Date.now() + '.db');
  const server2 = spawn('node', ['server.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(port2), SQLITE_PATH: dbFile2,
      DATABASE_URL: '', RATE_FETCH: 'off',
      SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpPort),
      SMTP_USER: 'avisos@ejemplo.com', SMTP_PASS: 'clave-de-aplicacion',
      SMTP_FROM: 'Panadería <avisos@ejemplo.com>', SMTP_TLS: 'off',
      BREVO_API_KEY: '', BREVO_FROM: '', BREVO_API_URL: '',
      APP_URL: 'http://localhost:' + port2 },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const base2 = 'http://localhost:' + port2;
    for (let i = 0; i < 50; i++) {
      try { await fetch(base2 + '/health'); break; }
      catch { await new Promise(r => setTimeout(r, 200)); }
    }
    await fetch(base2 + '/api/register', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Panadería Correo',
        email: 'correo@test.com', password: 'clave123' }) });
    const forgot2 = await (await fetch(base2 + '/api/forgot-password', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'correo@test.com' }) })).json();
    check('SMTP: con correo configurado se confirma email_configured',
      forgot2.email_configured === true);
    for (let i = 0; i < 50 && !smtpCapture.includes('restablecer?token='); i++)
      await new Promise(r => setTimeout(r, 100));
    check('SMTP: el correo sale con enlace, remitente y asunto codificado',
      smtpCapture.includes('MAIL FROM:<avisos@ejemplo.com>') &&
      smtpCapture.includes('RCPT TO:<correo@test.com>') &&
      smtpCapture.includes('Subject: =?UTF-8?B?') &&
      smtpCapture.includes('/restablecer?token='));
    const token2 = (smtpCapture.match(/restablecer\?token=([a-f0-9]+)/) || [])[1];
    const reset2 = await fetch(base2 + '/api/reset-password', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token2, password: 'nueva456' }) });
    check('SMTP: el enlace del correo restablece la clave',
      reset2.status === 200);
  } finally {
    server2.kill();
    smtpServer.close();
    try { fs.unlinkSync(dbFile2); } catch {}
  }

  // ---------- Recuperación por API HTTPS de Brevo (vía principal) ----------
  // Render gratuito bloquea los puertos SMTP; la API sale por HTTPS.
  // Servidor falso de Brevo que captura la petición, con SMTP también
  // configurado para probar que la API se usa primero y que si la API
  // falla se cae al respaldo SMTP.
  let brevoCapture = null, brevoFail = false;
  const brevoServer = http.createServer((rq, rs) => {
    let body = '';
    rq.on('data', d => { body += d; });
    rq.on('end', () => {
      brevoCapture = { method: rq.method, url: rq.url,
        apiKey: rq.headers['api-key'],
        json: JSON.parse(body || '{}') };
      rs.writeHead(brevoFail ? 401 : 201,
        { 'Content-Type': 'application/json' });
      rs.end(JSON.stringify(brevoFail
        ? { code: 'unauthorized', message: 'Key not found' }
        : { messageId: '<falso@brevo>' }));
    });
  });
  await new Promise(r => brevoServer.listen(0, '127.0.0.1', r));
  const brevoPort = brevoServer.address().port;
  smtpCapture = '';
  const smtpServer2 = net.createServer(sock => {
    let buf = '', inData = false;
    sock.write('220 falso ESMTP\r\n');
    sock.on('data', d => {
      buf += d.toString('utf8');
      if (inData) {
        if (buf.includes('\r\n.\r\n')) {
          smtpCapture += buf; inData = false; buf = '';
          sock.write('250 OK\r\n');
        }
        return;
      }
      let idx;
      while ((idx = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, idx); buf = buf.slice(idx + 2);
        smtpCapture += line + '\n';
        if (/^EHLO/.test(line)) sock.write('250 falso\r\n');
        else if (/^AUTH LOGIN/.test(line)) sock.write('334 VXNlcm5hbWU6\r\n');
        else if (/^MAIL FROM/.test(line)) sock.write('250 OK\r\n');
        else if (/^RCPT TO/.test(line)) sock.write('250 OK\r\n');
        else if (/^DATA/.test(line)) { inData = true; sock.write('354 adelante\r\n'); }
        else if (/^QUIT/.test(line)) { sock.write('221 adios\r\n'); sock.end(); }
        else sock.write('334 UGFzc3dvcmQ6\r\n');
      }
    });
  });
  await new Promise(r => smtpServer2.listen(0, '127.0.0.1', r));
  const port3 = 3459;
  const dbFile3 = path.join(os.tmpdir(), 'panaderia-test-brevo-' + Date.now() + '.db');
  const server3 = spawn('node', ['server.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(port3), SQLITE_PATH: dbFile3,
      DATABASE_URL: '', RATE_FETCH: 'off',
      BREVO_API_KEY: 'xkeysib-clave-de-prueba',
      BREVO_API_URL: `http://127.0.0.1:${brevoPort}/v3/smtp/email`,
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtpServer2.address().port),
      SMTP_USER: 'avisos@ejemplo.com', SMTP_PASS: 'clave-de-aplicacion',
      SMTP_FROM: 'Panadería <avisos@ejemplo.com>', SMTP_TLS: 'off',
      APP_URL: 'http://localhost:' + port3 },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let server3Log = '';
  server3.stdout.on('data', d => { server3Log += d; });
  server3.stderr.on('data', d => { server3Log += d; });
  try {
    const base3 = 'http://localhost:' + port3;
    for (let i = 0; i < 50; i++) {
      try { await fetch(base3 + '/health'); break; }
      catch { await new Promise(r => setTimeout(r, 200)); }
    }
    await fetch(base3 + '/api/register', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Panadería Brevo',
        email: 'brevo@test.com', password: 'clave123' }) });
    const forgot3 = await (await fetch(base3 + '/api/forgot-password', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'brevo@test.com' }) })).json();
    check('Brevo: con API configurada se confirma email_configured',
      forgot3.email_configured === true);
    check('Brevo: POST a /v3/smtp/email con api-key y remitente de SMTP_FROM',
      brevoCapture && brevoCapture.method === 'POST' &&
      brevoCapture.url === '/v3/smtp/email' &&
      brevoCapture.apiKey === 'xkeysib-clave-de-prueba' &&
      brevoCapture.json.sender.email === 'avisos@ejemplo.com' &&
      brevoCapture.json.sender.name === 'Panadería' &&
      brevoCapture.json.to[0].email === 'brevo@test.com' &&
      /Recupera tu clave/.test(brevoCapture.json.subject) &&
      brevoCapture.json.textContent.includes('/restablecer?token='));
    check('Brevo: la API se usa primero, SMTP no se toca si la API responde',
      smtpCapture === '');
    check('Brevo: la clave API nunca sale en el registro del servidor',
      !server3Log.includes('xkeysib-clave-de-prueba'));
    const token3 = (brevoCapture.json.textContent
      .match(/restablecer\?token=([a-f0-9]+)/) || [])[1];
    const reset3 = await fetch(base3 + '/api/reset-password', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token3, password: 'nueva789' }) });
    check('Brevo: el enlace del correo restablece la clave',
      reset3.status === 200);
    // Si la API falla, respaldo SMTP
    brevoFail = true; smtpCapture = '';
    await fetch(base3 + '/api/forgot-password', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'brevo@test.com' }) });
    for (let i = 0; i < 50 && !smtpCapture.includes('restablecer?token='); i++)
      await new Promise(r => setTimeout(r, 100));
    check('Brevo: si la API falla, el correo sale por el respaldo SMTP',
      smtpCapture.includes('RCPT TO:<brevo@test.com>') &&
      smtpCapture.includes('/restablecer?token='));
    check('Brevo: el error de la API queda en el registro sin la clave',
      server3Log.includes('Brevo respondió 401') &&
      !server3Log.includes('xkeysib-clave-de-prueba'));
  } finally {
    server3.kill();
    brevoServer.close();
    smtpServer2.close();
    try { fs.unlinkSync(dbFile3); } catch {}
  }

  console.log(`\n${passed} pruebas pasaron` +
    (process.exitCode ? ' (con fallos)' : ''));
} finally {
  server.kill();
  try { fs.unlinkSync(dbFile); } catch {}
}
