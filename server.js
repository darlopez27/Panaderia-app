// Panadería Artesanal — micro app multi-negocio
// Un solo servicio: API + frontend. Base de datos: Postgres si existe
// DATABASE_URL (Render), SQLite local si no (pruebas).
const express = require('express');
const crypto = require('crypto');
const path = require('path');

const app = express();
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const SECRET = process.env.SESSION_SECRET || 'cambia-este-secreto-en-render';

// ---------- Base de datos ----------
let db;
if (process.env.DATABASE_URL) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
  });
  db = {
    async run(sql, params = []) {
      let i = 0;
      const text = sql.replace(/\?/g, () => '$' + (++i));
      const r = await pool.query(text, params);
      return r.rows;
    },
    serial: 'SERIAL PRIMARY KEY',
  };
} else {
  const { DatabaseSync } = require('node:sqlite');
  const sqlite = new DatabaseSync(process.env.SQLITE_PATH || path.join(__dirname, 'panaderia.db'));
  db = {
    async run(sql, params = []) {
      const stmt = sqlite.prepare(sql);
      if (/^\s*(select|pragma)/i.test(sql) || /returning/i.test(sql)) return stmt.all(...params);
      stmt.run(...params);
      return [];
    },
    serial: 'INTEGER PRIMARY KEY AUTOINCREMENT',
  };
}

async function initDb() {
  const S = db.serial;
  const tables = [
    `CREATE TABLE IF NOT EXISTS bakeries (
      id ${S}, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL, pass_hash TEXT NOT NULL,
      whatsapp TEXT DEFAULT '', created TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS products (
      id ${S}, bakery_id INTEGER NOT NULL, name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'producto', unit TEXT DEFAULT 'unidad',
      cost REAL DEFAULT 0, price REAL DEFAULT 0,
      stock REAL DEFAULT 0, min_stock REAL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS customers (
      id ${S}, bakery_id INTEGER NOT NULL, name TEXT NOT NULL,
      phone TEXT DEFAULT '', address TEXT DEFAULT '', created TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS orders (
      id ${S}, bakery_id INTEGER NOT NULL, customer_name TEXT NOT NULL,
      phone TEXT DEFAULT '', fulfillment TEXT DEFAULT 'retiro',
      address TEXT DEFAULT '', date TEXT DEFAULT '', time TEXT DEFAULT '',
      notes TEXT DEFAULT '', total REAL DEFAULT 0,
      status TEXT DEFAULT 'pendiente', payment TEXT DEFAULT 'pendiente',
      source TEXT DEFAULT 'manual', created TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS order_items (
      id ${S}, order_id INTEGER NOT NULL, product_name TEXT NOT NULL,
      qty REAL NOT NULL, price REAL NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS conversations (
      id ${S}, bakery_id INTEGER NOT NULL, order_id INTEGER,
      customer_name TEXT NOT NULL, created TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS messages (
      id ${S}, conversation_id INTEGER NOT NULL, sender TEXT NOT NULL,
      text TEXT NOT NULL, created TEXT NOT NULL)`,
  ];
  for (const t of tables) await db.run(t);
}

// ---------- Utilidades ----------
const now = () => new Date().toISOString();
const slugify = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'panaderia';

function hashPass(pass) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pass, salt, 64).toString('hex');
  return salt + ':' + hash;
}
function checkPass(pass, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(pass, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(test));
}
function sessionCookie(bakeryId) {
  const sig = crypto.createHmac('sha256', SECRET).update(String(bakeryId)).digest('hex');
  return bakeryId + '.' + sig;
}
function auth(req, res, next) {
  const raw = (req.headers.cookie || '').split(';').map(s => s.trim())
    .find(s => s.startsWith('session='));
  if (!raw) return res.status(401).json({ error: 'Inicia sesión' });
  const [id, sig] = decodeURIComponent(raw.slice(8)).split('.');
  const expected = crypto.createHmac('sha256', SECRET).update(String(id)).digest('hex');
  if (!id || sig !== expected) return res.status(401).json({ error: 'Sesión inválida' });
  req.bakeryId = Number(id);
  next();
}
const wrap = (fn) => (req, res) => fn(req, res).catch(e => {
  console.error(e);
  res.status(500).json({ error: 'Error del servidor' });
});
async function getBakery(id) {
  const rows = await db.run('SELECT id,name,slug,email,whatsapp FROM bakeries WHERE id=?', [id]);
  return rows[0] || null;
}

// ---------- Cuenta de la panadería ----------
app.post('/api/register', wrap(async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password || password.length < 6)
    return res.status(400).json({ error: 'Nombre, correo y clave de 6+ caracteres' });
  const exists = await db.run('SELECT id FROM bakeries WHERE email=?', [email.toLowerCase()]);
  if (exists.length) return res.status(400).json({ error: 'Ese correo ya está registrado' });
  let slug = slugify(name), n = 1;
  while ((await db.run('SELECT id FROM bakeries WHERE slug=?', [slug])).length)
    slug = slugify(name) + '-' + (++n);
  const rows = await db.run(
    'INSERT INTO bakeries (name,slug,email,pass_hash,created) VALUES (?,?,?,?,?) RETURNING id',
    [name, slug, email.toLowerCase(), hashPass(password), now()]);
  const id = rows[0].id;
  res.setHeader('Set-Cookie', `session=${sessionCookie(id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
  res.json({ bakery: await getBakery(id) });
}));

app.post('/api/login', wrap(async (req, res) => {
  const { email, password } = req.body || {};
  const rows = await db.run('SELECT * FROM bakeries WHERE email=?', [(email || '').toLowerCase()]);
  if (!rows.length || !checkPass(password || '', rows[0].pass_hash))
    return res.status(401).json({ error: 'Correo o clave incorrectos' });
  res.setHeader('Set-Cookie', `session=${sessionCookie(rows[0].id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
  res.json({ bakery: await getBakery(rows[0].id) });
}));

app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'session=; Path=/; HttpOnly; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/me', auth, wrap(async (req, res) => {
  const bakery = await getBakery(req.bakeryId);
  if (!bakery) return res.status(401).json({ error: 'Sesión inválida' });
  res.json({ bakery });
}));

app.put('/api/settings', auth, wrap(async (req, res) => {
  const { name, whatsapp } = req.body || {};
  await db.run('UPDATE bakeries SET name=?, whatsapp=? WHERE id=?',
    [name || '', (whatsapp || '').replace(/[^0-9+]/g, ''), req.bakeryId]);
  res.json({ bakery: await getBakery(req.bakeryId) });
}));

// ---------- Productos / inventario / costos ----------
app.get('/api/products', auth, wrap(async (req, res) => {
  res.json({ products: await db.run(
    'SELECT * FROM products WHERE bakery_id=? ORDER BY kind, name', [req.bakeryId]) });
}));

app.post('/api/products', auth, wrap(async (req, res) => {
  const p = req.body || {};
  if (!p.name) return res.status(400).json({ error: 'Falta el nombre' });
  const rows = await db.run(
    `INSERT INTO products (bakery_id,name,kind,unit,cost,price,stock,min_stock)
     VALUES (?,?,?,?,?,?,?,?) RETURNING id`,
    [req.bakeryId, p.name, p.kind === 'ingrediente' ? 'ingrediente' : 'producto',
     p.unit || 'unidad', +p.cost || 0, +p.price || 0, +p.stock || 0, +p.min_stock || 0]);
  res.json({ id: rows[0].id });
}));

app.put('/api/products/:id', auth, wrap(async (req, res) => {
  const p = req.body || {};
  await db.run(
    `UPDATE products SET name=?,kind=?,unit=?,cost=?,price=?,stock=?,min_stock=?
     WHERE id=? AND bakery_id=?`,
    [p.name, p.kind === 'ingrediente' ? 'ingrediente' : 'producto', p.unit || 'unidad',
     +p.cost || 0, +p.price || 0, +p.stock || 0, +p.min_stock || 0,
     Number(req.params.id), req.bakeryId]);
  res.json({ ok: true });
}));

app.post('/api/products/:id/adjust', auth, wrap(async (req, res) => {
  await db.run('UPDATE products SET stock = stock + ? WHERE id=? AND bakery_id=?',
    [+req.body.delta || 0, Number(req.params.id), req.bakeryId]);
  res.json({ ok: true });
}));

app.delete('/api/products/:id', auth, wrap(async (req, res) => {
  await db.run('DELETE FROM products WHERE id=? AND bakery_id=?',
    [Number(req.params.id), req.bakeryId]);
  res.json({ ok: true });
}));

// ---------- Pedidos ----------
async function ordersWithItems(bakeryId) {
  const orders = await db.run(
    'SELECT * FROM orders WHERE bakery_id=? ORDER BY created DESC', [bakeryId]);
  for (const o of orders)
    o.items = await db.run('SELECT * FROM order_items WHERE order_id=?', [o.id]);
  return orders;
}
app.get('/api/orders', auth, wrap(async (req, res) => {
  res.json({ orders: await ordersWithItems(req.bakeryId) });
}));

app.post('/api/orders', auth, wrap(async (req, res) => {
  const o = req.body || {};
  if (!o.customer_name || !Array.isArray(o.items) || !o.items.length)
    return res.status(400).json({ error: 'Falta cliente o productos' });
  const total = o.items.reduce((s, i) => s + i.qty * i.price, 0);
  const rows = await db.run(
    `INSERT INTO orders (bakery_id,customer_name,phone,fulfillment,address,date,time,notes,total,source,created)
     VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [req.bakeryId, o.customer_name, o.phone || '', o.fulfillment || 'retiro',
     o.address || '', o.date || '', o.time || '', o.notes || '', total, 'manual', now()]);
  for (const i of o.items)
    await db.run('INSERT INTO order_items (order_id,product_name,qty,price) VALUES (?,?,?,?)',
      [rows[0].id, i.name, i.qty, i.price]);
  res.json({ id: rows[0].id });
}));

app.patch('/api/orders/:id', auth, wrap(async (req, res) => {
  const { status, payment } = req.body || {};
  if (status) await db.run('UPDATE orders SET status=? WHERE id=? AND bakery_id=?',
    [status, Number(req.params.id), req.bakeryId]);
  if (payment) await db.run('UPDATE orders SET payment=? WHERE id=? AND bakery_id=?',
    [payment, Number(req.params.id), req.bakeryId]);
  res.json({ ok: true });
}));

// ---------- Clientes ----------
app.get('/api/customers', auth, wrap(async (req, res) => {
  const customers = await db.run(
    'SELECT * FROM customers WHERE bakery_id=? ORDER BY name', [req.bakeryId]);
  const orders = await db.run('SELECT * FROM orders WHERE bakery_id=?', [req.bakeryId]);
  for (const c of customers) {
    const mine = orders.filter(o => o.customer_name.toLowerCase() === c.name.toLowerCase());
    c.orders_count = mine.length;
    c.total_bought = mine.reduce((s, o) => s + o.total, 0);
    c.debt = mine.filter(o => o.payment !== 'pagado').reduce((s, o) => s + o.total, 0);
  }
  res.json({ customers });
}));

app.post('/api/customers', auth, wrap(async (req, res) => {
  const c = req.body || {};
  if (!c.name) return res.status(400).json({ error: 'Falta el nombre' });
  const rows = await db.run(
    'INSERT INTO customers (bakery_id,name,phone,address,created) VALUES (?,?,?,?,?) RETURNING id',
    [req.bakeryId, c.name, c.phone || '', c.address || '', now()]);
  res.json({ id: rows[0].id });
}));

// ---------- Conversaciones ----------
app.get('/api/conversations', auth, wrap(async (req, res) => {
  const convs = await db.run(
    'SELECT * FROM conversations WHERE bakery_id=? ORDER BY created DESC', [req.bakeryId]);
  for (const c of convs)
    c.messages = await db.run(
      'SELECT * FROM messages WHERE conversation_id=? ORDER BY id', [c.id]);
  res.json({ conversations: convs });
}));

app.post('/api/conversations/:id/reply', auth, wrap(async (req, res) => {
  const conv = await db.run('SELECT id FROM conversations WHERE id=? AND bakery_id=?',
    [Number(req.params.id), req.bakeryId]);
  if (!conv.length) return res.status(404).json({ error: 'Conversación no encontrada' });
  await db.run('INSERT INTO messages (conversation_id,sender,text,created) VALUES (?,?,?,?)',
    [Number(req.params.id), 'panaderia', String(req.body.text || ''), now()]);
  res.json({ ok: true });
}));

// ---------- Resumen Hoy ----------
app.get('/api/summary', auth, wrap(async (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const orders = await ordersWithItems(req.bakeryId);
  const products = await db.run('SELECT * FROM products WHERE bakery_id=?', [req.bakeryId]);
  const weekAgo = Date.now() - 7 * 864e5;
  res.json({
    today_orders: orders.filter(o => o.date === today && o.status !== 'entregado'),
    upcoming: orders.filter(o => o.status !== 'entregado').slice(0, 5),
    production: orders.filter(o => ['pendiente', 'horneando'].includes(o.status))
      .flatMap(o => o.items)
      .reduce((acc, i) => { acc[i.product_name] = (acc[i.product_name] || 0) + i.qty; return acc; }, {}),
    low_stock: products.filter(p => p.stock <= p.min_stock),
    week_sales: orders.filter(o => new Date(o.created).getTime() > weekAgo)
      .reduce((s, o) => s + o.total, 0),
    pending_count: orders.filter(o => o.status === 'pendiente').length,
  });
}));

// ---------- Público: cliente ----------
app.get('/api/public/:slug', wrap(async (req, res) => {
  const rows = await db.run('SELECT id,name,slug FROM bakeries WHERE slug=?', [req.params.slug]);
  if (!rows.length) return res.status(404).json({ error: 'Panadería no encontrada' });
  const products = await db.run(
    `SELECT id,name,price,unit FROM products
     WHERE bakery_id=? AND kind='producto' AND price>0 ORDER BY name`, [rows[0].id]);
  res.json({ bakery: rows[0], products });
}));

app.post('/api/public/:slug/order', wrap(async (req, res) => {
  const rows = await db.run('SELECT id FROM bakeries WHERE slug=?', [req.params.slug]);
  if (!rows.length) return res.status(404).json({ error: 'Panadería no encontrada' });
  const bakeryId = rows[0].id;
  const o = req.body || {};
  if (!o.customer_name || !Array.isArray(o.items) || !o.items.length)
    return res.status(400).json({ error: 'Falta cliente o productos' });
  // Precios siempre desde la base de datos, nunca desde el cliente
  const items = [];
  for (const i of o.items) {
    const p = await db.run(
      'SELECT name,price FROM products WHERE id=? AND bakery_id=?', [Number(i.product_id), bakeryId]);
    if (!p.length) return res.status(400).json({ error: 'Producto no válido' });
    items.push({ name: p[0].name, qty: Math.max(1, +i.qty || 1), price: p[0].price });
  }
  const total = items.reduce((s, i) => s + i.qty * i.price, 0);
  const orderRows = await db.run(
    `INSERT INTO orders (bakery_id,customer_name,phone,fulfillment,address,date,time,notes,total,source,created)
     VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [bakeryId, o.customer_name, o.phone || '', o.fulfillment || 'retiro',
     o.address || '', o.date || '', o.time || '', o.notes || '', total, 'chat', now()]);
  const orderId = orderRows[0].id;
  for (const i of items)
    await db.run('INSERT INTO order_items (order_id,product_name,qty,price) VALUES (?,?,?,?)',
      [orderId, i.name, i.qty, i.price]);
  // Cliente
  const existing = await db.run(
    'SELECT id FROM customers WHERE bakery_id=? AND lower(name)=lower(?)',
    [bakeryId, o.customer_name]);
  if (!existing.length)
    await db.run('INSERT INTO customers (bakery_id,name,phone,address,created) VALUES (?,?,?,?,?)',
      [bakeryId, o.customer_name, o.phone || '', o.address || '', now()]);
  // Conversación del chat
  const convRows = await db.run(
    'INSERT INTO conversations (bakery_id,order_id,customer_name,created) VALUES (?,?,?,?) RETURNING id',
    [bakeryId, orderId, o.customer_name, now()]);
  const msgs = Array.isArray(o.messages) ? o.messages.slice(-60) : [];
  for (const m of msgs)
    await db.run('INSERT INTO messages (conversation_id,sender,text,created) VALUES (?,?,?,?)',
      [convRows[0].id, m.sender === 'bot' ? 'bot' : 'cliente', String(m.text).slice(0, 500), now()]);
  res.json({ ok: true, order_id: orderId, total });
}));

// Manifiesto por panadería: el icono instalado abre directo el chat
// de esa panadería (/p/<slug>), no el panel del administrador.
app.get('/p/:slug/manifest.webmanifest', wrap(async (req, res) => {
  const rows = await db.run('SELECT name FROM bakeries WHERE slug=?', [req.params.slug]);
  const name = rows.length ? rows[0].name : 'Panadería';
  res.type('application/manifest+json').json({
    name: name + ' — Tu agente personal',
    short_name: name.slice(0, 24),
    start_url: '/p/' + req.params.slug,
    scope: '/p/' + req.params.slug,
    display: 'standalone',
    background_color: '#fff8f0',
    theme_color: '#b3541e',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  });
}));

// Rutas del frontend
const indexHtml = require('fs').readFileSync(
  path.join(__dirname, 'public', 'index.html'), 'utf8');
app.get('/p/:slug', (req, res) => {
  const slug = /^[a-z0-9-]+$/.test(req.params.slug) ? req.params.slug : '';
  res.type('html').send(slug ? indexHtml.replace(
    'href="/manifest.webmanifest"',
    `href="/p/${slug}/manifest.webmanifest"`) : indexHtml);
});
app.get('/*splat', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'No encontrado' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

initDb().then(() => app.listen(PORT, () =>
  console.log('Panadería app escuchando en puerto ' + PORT)));
