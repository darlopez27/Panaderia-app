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
    // Receta por producto: ingredientes por tanda, rendimiento, merma
    // y costos extra (gas/luz, empaque, mano de obra, otros).
    `CREATE TABLE IF NOT EXISTS recipes (
      id ${S}, bakery_id INTEGER NOT NULL, product_id INTEGER NOT NULL,
      yield_units REAL DEFAULT 1, waste_pct REAL DEFAULT 0,
      extra_gas REAL DEFAULT 0, extra_packaging REAL DEFAULT 0,
      extra_labor REAL DEFAULT 0, extra_other REAL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS app_settings (
      k TEXT PRIMARY KEY, v TEXT DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS recipe_items (
      id ${S}, recipe_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL,
      qty REAL NOT NULL)`,
  ];
  for (const t of tables) await db.run(t);
  // Migraciones para bases ya creadas (Render): columnas nuevas.
  for (const alter of [
    'ALTER TABLE order_items ADD COLUMN product_id INTEGER',
    'ALTER TABLE orders ADD COLUMN stock_deducted INTEGER DEFAULT 0',
    "ALTER TABLE orders ADD COLUMN token TEXT DEFAULT ''",
    // Plantillas de costeo: mapa de compras, rendimiento, categorías, tasas
    'ALTER TABLE bakeries ADD COLUMN tasa_bcv REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN tasa_variante REAL DEFAULT 0',
    "ALTER TABLE products ADD COLUMN category TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN supplier TEXT DEFAULT ''",
    'ALTER TABLE products ADD COLUMN pack_qty REAL DEFAULT 0',
    "ALTER TABLE products ADD COLUMN pack_unit TEXT DEFAULT ''",
    'ALTER TABLE products ADD COLUMN pack_price REAL DEFAULT 0',
    'ALTER TABLE products ADD COLUMN loss_pct REAL DEFAULT 0',
    // Menú por categorías + finanzas: ganancia % reventa y costos fijos
    'ALTER TABLE products ADD COLUMN gain_pct REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN oh_agua REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN oh_gas REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN oh_luz REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN oh_salarios REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN oh_punto_venta REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN oh_internet REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN oh_alquiler REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN oh_otros REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN oh_unidades_mes REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN target_margin_pct REAL DEFAULT 40',
    // Ficha técnica de costeo: descripción del proceso y meta CMV
    "ALTER TABLE recipes ADD COLUMN description TEXT DEFAULT ''",
    'ALTER TABLE recipes ADD COLUMN target_cmv_pct REAL DEFAULT 0',
  ]) { try { await db.run(alter); } catch {} }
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
// ---------- Tasa del dólar: BCV oficial automática ----------
// Fuente pública: dolarapi.com Venezuela (oficial = BCV, paralelo =
// variante). Se actualiza al arrancar y cada 6 horas; la última tasa
// conocida queda guardada en la base de datos como respaldo. En
// Ajustes se puede poner una tasa manual que manda sobre la automática
// (0 = automática).
const autoRate = { bcv: 0, paralelo: 0, fecha: '', updated_at: 0, source: '' };
async function loadSavedRate() {
  try {
    const rows = await db.run("SELECT v FROM app_settings WHERE k='auto_rate'");
    if (rows.length && rows[0].v) Object.assign(autoRate, JSON.parse(rows[0].v));
  } catch {}
}
async function fetchRate() {
  if (process.env.RATE_FETCH === 'off') return autoRate;
  try {
    const url = process.env.RATE_API_URL || 'https://ve.dolarapi.com/v1/dolares';
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch(url, { signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) return autoRate;
    const data = await r.json();
    const list = Array.isArray(data) ? data : [data];
    const oficial = list.find(d => d.fuente === 'oficial') || list[0];
    const paralelo = list.find(d => d.fuente === 'paralelo');
    if (oficial && +oficial.promedio > 0) {
      autoRate.bcv = +oficial.promedio;
      autoRate.fecha = oficial.fechaActualizacion || '';
      autoRate.source = 'BCV oficial (dolarapi.com)';
    }
    if (paralelo && +paralelo.promedio > 0) autoRate.paralelo = +paralelo.promedio;
    autoRate.updated_at = Date.now();
    await db.run(
      "INSERT INTO app_settings (k,v) VALUES ('auto_rate',?) " +
      'ON CONFLICT(k) DO UPDATE SET v=excluded.v', [JSON.stringify(autoRate)])
      .catch(() => {});
  } catch (e) { console.error('No se pudo actualizar la tasa BCV:', e.message); }
  return autoRate;
}
async function refreshRateIfStale() {
  if (Date.now() - autoRate.updated_at > 6 * 3600e3) await fetchRate();
  return autoRate;
}
function effectiveRates(bakery) {
  return {
    tasa_bcv: bakery && bakery.tasa_bcv > 0 ? bakery.tasa_bcv : autoRate.bcv,
    tasa_variante: bakery && bakery.tasa_variante > 0
      ? bakery.tasa_variante : autoRate.paralelo,
    bcv_automatica: autoRate.bcv, variante_automatica: autoRate.paralelo,
    bcv_manual: bakery ? (bakery.tasa_bcv || 0) : 0,
    variante_manual: bakery ? (bakery.tasa_variante || 0) : 0,
    fecha: autoRate.fecha, source: autoRate.source,
  };
}
app.get('/api/rate', wrap(async (req, res) => {
  await refreshRateIfStale();
  res.json({ rate: effectiveRates(null) });
}));

const OVERHEAD_FIELDS = ['oh_agua','oh_gas','oh_luz','oh_salarios',
  'oh_punto_venta','oh_internet','oh_alquiler','oh_otros'];
function overheadOf(bakery) {
  const b = bakery || {};
  const monthly = OVERHEAD_FIELDS.reduce((a, f) => a + Math.max(0, +b[f] || 0), 0);
  const units = Math.max(0, +b.oh_unidades_mes || 0);
  return {
    agua: Math.max(0, +b.oh_agua || 0), gas: Math.max(0, +b.oh_gas || 0),
    luz: Math.max(0, +b.oh_luz || 0), salarios: Math.max(0, +b.oh_salarios || 0),
    punto_venta: Math.max(0, +b.oh_punto_venta || 0),
    internet: Math.max(0, +b.oh_internet || 0),
    alquiler: Math.max(0, +b.oh_alquiler || 0),
    otros: Math.max(0, +b.oh_otros || 0),
    monthly_total: monthly, unidades_mes: units,
    per_unit: units > 0 ? monthly / units : 0,
    target_margin_pct: Math.min(90, Math.max(0,
      b.target_margin_pct === undefined || b.target_margin_pct === null
        ? 40 : +b.target_margin_pct || 0)),
  };
}
async function getBakery(id) {
  const rows = await db.run(
    `SELECT id,name,slug,email,whatsapp,tasa_bcv,tasa_variante,
       oh_agua,oh_gas,oh_luz,oh_salarios,oh_punto_venta,oh_internet,
       oh_alquiler,oh_otros,oh_unidades_mes,target_margin_pct
     FROM bakeries WHERE id=?`, [id]);
  if (!rows[0]) return null;
  const rates = effectiveRates(rows[0]);
  rows[0].tasa_bcv_efectiva = rates.tasa_bcv;
  rows[0].tasa_variante_efectiva = rates.tasa_variante;
  rows[0].rate = rates;
  rows[0].overhead = overheadOf(rows[0]);
  return rows[0];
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
  const cur = await getBakery(req.bakeryId);
  const b = req.body || {};
  const num = (k) => b[k] === undefined ? (cur[k] || 0) : Math.max(0, +b[k] || 0);
  await db.run(
    `UPDATE bakeries SET name=?, whatsapp=?, tasa_bcv=?, tasa_variante=?,
       oh_agua=?, oh_gas=?, oh_luz=?, oh_salarios=?, oh_punto_venta=?,
       oh_internet=?, oh_alquiler=?, oh_otros=?, oh_unidades_mes=?,
       target_margin_pct=? WHERE id=?`,
    [b.name ?? cur.name, (b.whatsapp ?? cur.whatsapp).replace(/[^0-9+]/g, ''),
     num('tasa_bcv'), num('tasa_variante'),
     num('oh_agua'), num('oh_gas'), num('oh_luz'), num('oh_salarios'),
     num('oh_punto_venta'), num('oh_internet'), num('oh_alquiler'),
     num('oh_otros'), num('oh_unidades_mes'),
     b.target_margin_pct === undefined
       ? (cur.target_margin_pct ?? 40)
       : Math.min(90, Math.max(0, +b.target_margin_pct || 0)),
     req.bakeryId]);
  res.json({ bakery: await getBakery(req.bakeryId) });
}));

// ---------- Productos vendibles / fichas / ingredientes / costos ----------
// Diseño de costos (para que no haya pérdidas):
// costo tanda = ingredientes (cantidad × costo por unidad del ingrediente)
//             + extras (gas/luz + empaque + mano de obra + otros)
// unidades vendibles = rendimiento × (1 − merma%)
// costo por unidad = costo tanda / unidades vendibles
// Si el precio <= costo por unidad => pérdida (alerta roja).
// Sin receta se usa el costo manual del producto.
const MENU_CATEGORIES = ['Panadería', 'Pastelería', 'Charcutería',
  'Víveres', 'Bebidas no alcohólicas'];
const CATEGORIES = [...MENU_CATEGORIES, 'Lácteos y huevos', 'Carnes rojas y blancas', 'Pescados y mariscos',
  'Frutas y vegetales', 'Granos y cereales', 'Aceites, grasas y vinagres',
  'Especias y condimentos', 'Salsas y aderezos envasados', 'Azúcares y edulcorantes',
  'Procesados', 'Pre-elaborado', 'Bebidas (no alcohólicas)', 'Bebidas alcohólicas',
  'Envases y desechables', 'Limpieza y sanitización', 'Panadería', 'Dulces y galletas',
  'Víveres', 'Otros'];
// Semáforo de costos: verde margen >= 30%, amarillo 10% a <30%,
// rojo margen < 10% o pérdida.
// Categoría del menú del cliente: la que asignó el administrador si es
// del menú; si no, se deduce del tipo/categoría técnica. Categorías
// propias también aparecen como menú aparte.
function menuCategory(p) {
  const c = (p.category || '').trim();
  if (MENU_CATEGORIES.includes(c)) return c;
  if (/bebida/i.test(c)) return 'Bebidas no alcohólicas';
  if (/charcuter|queso|jam[oó]n|embutid/i.test(c)) return 'Charcutería';
  if (/dulce|pastel|torta|galleta|reposter/i.test(c)) return 'Pastelería';
  if (c && p.kind !== 'ingrediente' && p.kind !== 'preelaborado') return c;
  return p.kind === 'vivere' ? 'Víveres' : 'Panadería';
}
function semaforo(p) {
  if (p.kind !== 'producto' && p.kind !== 'vivere') return null;
  if (p.loss || !(p.price > 0) || p.margin_pct < 10) return 'rojo';
  if (p.margin_pct < 30) return 'amarillo';
  return 'verde';
}
async function enrichedProducts(bakeryId) {
  const bakery = await getBakery(bakeryId);
  const overhead = overheadOf(bakery);
  const rates = effectiveRates(bakery);
  const tasaBcv = rates.tasa_bcv, tasaVariante = rates.tasa_variante;
  const products = await db.run(
    'SELECT * FROM products WHERE bakery_id=? ORDER BY kind, category, name', [bakeryId]);
  const byId = Object.fromEntries(products.map(p => [p.id, p]));
  const recipes = await db.run('SELECT * FROM recipes WHERE bakery_id=?', [bakeryId]);
  const recipeByProduct = Object.fromEntries(recipes.map(r => [r.product_id, r]));
  const itemsByRecipe = {};
  for (const r of recipes)
    itemsByRecipe[r.id] = await db.run('SELECT * FROM recipe_items WHERE recipe_id=?', [r.id]);
  for (const p of products) {
    p.category = p.category || ''; p.supplier = p.supplier || '';
    p.pack_qty = p.pack_qty || 0; p.pack_unit = p.pack_unit || '';
    p.pack_price = p.pack_price || 0;
    p.loss_pct = Math.min(95, Math.max(0, p.loss_pct || 0));
    p.gain_pct = Math.max(0, +p.gain_pct || 0);
    p.menu_category = menuCategory(p);
    // Mapa de compras: precio unitario = precio presentación / cantidad
    p.unit_cost = (p.pack_qty > 0 && p.pack_price > 0)
      ? p.pack_price / p.pack_qty : (p.cost || 0);
    // Factor de rendimiento y precio final utilizable
    p.factor_rendimiento = 1 - p.loss_pct / 100;
    p.recipe = null; p.cost_detail = null; p.real_cost = p.unit_cost;
    p.usable_cost = p.unit_cost;
  }
  // Costo recursivo: un pre-elaborado (masa, relleno) puede ser
  // ingrediente de un producto final y su costo se suma (rollup).
  const done = new Set(), visiting = new Set();
  function compute(p) {
    if (done.has(p.id) || visiting.has(p.id)) return;
    visiting.add(p.id);
    const r = recipeByProduct[p.id];
    if (r && (p.kind === 'producto' || p.kind === 'preelaborado')) {
      const detailItems = (itemsByRecipe[r.id] || []).map(i => {
        const ing = byId[i.ingredient_id];
        if (ing) compute(ing);
        const unitCost = ing ? ing.usable_cost : 0;
        return { ingredient_id: i.ingredient_id, name: ing ? ing.name : '(eliminado)',
                 kind: ing ? ing.kind : '', unit: ing ? ing.unit : '', qty: i.qty,
                 unit_cost: unitCost, line_cost: i.qty * unitCost,
                 stock: ing ? ing.stock : 0 };
      });
      const ingredientCost = detailItems.reduce((a, i) => a + i.line_cost, 0);
      const extras = (r.extra_gas || 0) + (r.extra_packaging || 0) +
                     (r.extra_labor || 0) + (r.extra_other || 0);
      const yieldUnits = Math.max(0.0001, r.yield_units || 1);
      const waste = Math.min(95, Math.max(0, r.waste_pct || 0));
      const sellable = yieldUnits * (1 - waste / 100);
      const batchCost = ingredientCost + extras;
      p.recipe = { ...r, items: detailItems };
      const directUnit = batchCost / sellable;
      // Costos fijos del mes (agua, gas, luz, salarios, punto de
      // venta, internet, alquiler…) repartidos por unidad elaborada.
      const overheadUnit = p.kind === 'producto' ? overhead.per_unit : 0;
      p.cost_detail = {
        ingredient_cost_batch: ingredientCost, extras_batch: extras,
        batch_cost: batchCost, yield_units: yieldUnits, waste_pct: waste,
        sellable_units: sellable,
        ingredient_cost_unit: ingredientCost / sellable,
        extras_cost_unit: extras / sellable,
        direct_cost_unit: directUnit,
        overhead_cost_unit: overheadUnit,
        overhead_monthly: overhead.monthly_total,
        overhead_units_month: overhead.unidades_mes,
        cost_per_unit: directUnit + overheadUnit,
      };
      p.real_cost = directUnit + overheadUnit;
    }
    p.usable_cost = p.factor_rendimiento > 0
      ? p.real_cost / p.factor_rendimiento : p.real_cost;
    visiting.delete(p.id); done.add(p.id);
  }
  for (const p of products) compute(p);
  for (const p of products) {
    // Elaborado sin receta: costo manual + costos fijos por unidad.
    if (p.kind === 'producto' && !p.recipe && overhead.per_unit > 0) {
      p.cost_detail = { ingredient_cost_batch: 0, extras_batch: 0,
        batch_cost: p.unit_cost, yield_units: 1, waste_pct: 0,
        sellable_units: 1, ingredient_cost_unit: p.unit_cost,
        extras_cost_unit: 0, direct_cost_unit: p.unit_cost,
        overhead_cost_unit: overhead.per_unit,
        overhead_monthly: overhead.monthly_total,
        overhead_units_month: overhead.unidades_mes,
        cost_per_unit: p.unit_cost + overhead.per_unit, manual: true };
      p.real_cost = p.unit_cost + overhead.per_unit;
      p.usable_cost = p.factor_rendimiento > 0
        ? p.real_cost / p.factor_rendimiento : p.real_cost;
    }
    p.overhead_cost_unit = p.cost_detail ? p.cost_detail.overhead_cost_unit : 0;
    p.direct_cost = p.real_cost - p.overhead_cost_unit;
    // Reventa: % de ganancia sobre el costo => precio automático.
    p.price_manual = p.price || 0;
    p.price_defined = (p.price || 0) > 0 || (p.kind === 'vivere' && p.gain_pct > 0 && p.unit_cost > 0);
    if (p.kind === 'vivere' && p.gain_pct > 0 && p.unit_cost > 0)
      p.price = p.unit_cost * (1 + p.gain_pct / 100);
    p.profit = (p.price || 0) - p.real_cost;
    p.margin_pct = p.price > 0 ? (p.profit / p.price) * 100 : 0;
    p.loss = (p.kind === 'producto' || p.kind === 'vivere') &&
             p.price > 0 && p.price <= p.real_cost;
    p.semaforo = semaforo(p);
    p.stock_profit = p.profit * Math.max(0, p.stock || 0);
    p.suggested = {
      30: p.real_cost > 0 ? p.real_cost / 0.7 : 0,
      40: p.real_cost > 0 ? p.real_cost / 0.6 : 0,
      50: p.real_cost > 0 ? p.real_cost / 0.5 : 0,
    };
    // Precio de venta al público según margen meta (CMV meta inversa)
    p.target_margin_pct = overhead.target_margin_pct;
    p.suggested_meta = p.real_cost > 0 && overhead.target_margin_pct < 100
      ? p.real_cost / (1 - overhead.target_margin_pct / 100) : 0;
    p.cmv_pct = p.price > 0 ? (p.real_cost / p.price) * 100 : 0;
    // Ficha técnica (FT Producto Final): meta CMV, precio sugerido,
    // utilidad bruta, margen de contribución y semáforo por CMV.
    p.description = p.recipe ? (p.recipe.description || '') : '';
    p.target_cmv_pct = p.recipe && p.recipe.target_cmv_pct > 0
      ? p.recipe.target_cmv_pct : Math.max(0, 100 - overhead.target_margin_pct);
    p.suggested_meta_cmv = p.real_cost > 0 && p.target_cmv_pct > 0
      ? p.real_cost / (p.target_cmv_pct / 100) : 0;
    p.utilidad_bruta = p.profit;
    p.margen_contribucion_pct = p.margin_pct;
    p.cmv_actual_pct = p.cmv_pct;
    p.semaforo_cmv = !(p.price > 0) ? null
      : p.cmv_pct <= 35 ? 'verde' : p.cmv_pct < 40 ? 'amarillo' : 'rojo';
    if (p.recipe && p.cost_detail)
      for (const i of p.recipe.items)
        i.cmv_pct = p.price > 0
          ? (i.line_cost / p.cost_detail.sellable_units) / p.price * 100 : 0;
    p.price_bs_bcv = (p.price || 0) * tasaBcv;
    p.price_bs_variante = (p.price || 0) * tasaVariante;
    p.profit_bs_bcv = p.profit * tasaBcv;
    p.profit_bs_variante = p.profit * tasaVariante;
    p.cost_bs_bcv = p.real_cost * tasaBcv;
    // Ganancia por bulto (presentación completa del proveedor)
    p.profit_bulto = p.pack_qty > 0 ? p.profit * p.pack_qty : 0;
    p.sale_bulto = p.pack_qty > 0 ? (p.price || 0) * p.pack_qty : 0;
  }
  return products;
}
app.get('/api/products', auth, wrap(async (req, res) => {
  let products = await enrichedProducts(req.bakeryId);
  const categories = [...new Set(products.map(p => p.category).filter(Boolean))].sort();
  if (req.query.category)
    products = products.filter(p => p.category === req.query.category);
  const menuCats = [...new Set(products
    .filter(p => p.kind === 'producto' || p.kind === 'vivere')
    .map(p => p.menu_category))];
  res.json({ products,
             sellable: products.filter(p => p.kind === 'producto' || p.kind === 'vivere'),
             fichas: products.filter(p => p.kind === 'producto' || p.kind === 'preelaborado'),
             ingredients: products.filter(p => p.kind === 'ingrediente'),
             categories, category_suggestions: CATEGORIES,
             menu_categories: MENU_CATEGORIES.filter(c => menuCats.includes(c))
               .concat(menuCats.filter(c => !MENU_CATEGORIES.includes(c))) });
}));
app.get('/api/costs', auth, wrap(async (req, res) => {
  const bakery = await getBakery(req.bakeryId);
  let products = await enrichedProducts(req.bakeryId);
  const categories = [...new Set(products.map(p => p.category).filter(Boolean))].sort();
  if (req.query.category)
    products = products.filter(p => p.category === req.query.category);
  const elaborados = products.filter(p => p.kind === 'producto');
  const viveres = products.filter(p => p.kind === 'vivere');
  const sellable = products.filter(p =>
    (p.kind === 'producto' || p.kind === 'vivere') && p.price > 0);
  res.json({ products: elaborados, elaborados, viveres,
             preelaborados: products.filter(p => p.kind === 'preelaborado'),
             ingredients: products.filter(p => p.kind === 'ingrediente'),
             categories, category_suggestions: CATEGORIES,
             menu_categories: MENU_CATEGORIES,
             overhead: overheadOf(bakery),
             rates: effectiveRates(bakery),
             summary: {
               viveres_stock_profit: viveres.reduce((a, p) => a + p.stock_profit, 0),
               elaborados_stock_profit: elaborados.reduce((a, p) => a + p.stock_profit, 0),
               loss_count: products.filter(p => p.loss).length,
               margen_promedio_final: sellable.length
                 ? sellable.reduce((a, p) => a + p.margin_pct, 0) / sellable.length : 0,
               semaforo: {
                 verde: sellable.filter(p => p.semaforo === 'verde').length,
                 amarillo: sellable.filter(p => p.semaforo === 'amarillo').length,
                 rojo: sellable.filter(p => p.semaforo === 'rojo').length,
               },
             } });
}));

// Guardar / borrar la receta de un producto
app.put('/api/products/:id/recipe', auth, wrap(async (req, res) => {
  const productId = Number(req.params.id);
  const prod = await db.run(
    "SELECT id FROM products WHERE id=? AND bakery_id=? AND kind IN ('producto','preelaborado')",
    [productId, req.bakeryId]);
  if (!prod.length) return res.status(404).json({ error: 'Producto no encontrado' });
  const r = req.body || {};
  const items = Array.isArray(r.items) ? r.items : [];
  for (const i of items) {
    if (Number(i.ingredient_id) === productId)
      return res.status(400).json({ error: 'Un producto no puede ser su propio ingrediente' });
    const ing = await db.run(
      "SELECT id FROM products WHERE id=? AND bakery_id=? AND kind IN ('ingrediente','preelaborado')",
      [Number(i.ingredient_id), req.bakeryId]);
    if (!ing.length) return res.status(400).json({ error: 'Ingrediente no válido' });
  }
  const old = await db.run('SELECT id FROM recipes WHERE product_id=? AND bakery_id=?',
    [productId, req.bakeryId]);
  for (const o of old) {
    await db.run('DELETE FROM recipe_items WHERE recipe_id=?', [o.id]);
    await db.run('DELETE FROM recipes WHERE id=?', [o.id]);
  }
  const rows = await db.run(
    `INSERT INTO recipes (bakery_id,product_id,yield_units,waste_pct,
       extra_gas,extra_packaging,extra_labor,extra_other,description,target_cmv_pct)
     VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [req.bakeryId, productId, Math.max(0.0001, +r.yield_units || 1),
     Math.min(95, Math.max(0, +r.waste_pct || 0)),
     +r.extra_gas || 0, +r.extra_packaging || 0,
     +r.extra_labor || 0, +r.extra_other || 0,
     String(r.description || '').slice(0, 4000),
     Math.min(95, Math.max(0, +r.target_cmv_pct || 0))]);
  for (const i of items)
    await db.run('INSERT INTO recipe_items (recipe_id,ingredient_id,qty) VALUES (?,?,?)',
      [rows[0].id, Number(i.ingredient_id), +i.qty || 0]);
  const products = await enrichedProducts(req.bakeryId);
  res.json({ ok: true, product: products.find(p => p.id === productId) });
}));
app.delete('/api/products/:id/recipe', auth, wrap(async (req, res) => {
  const old = await db.run('SELECT id FROM recipes WHERE product_id=? AND bakery_id=?',
    [Number(req.params.id), req.bakeryId]);
  for (const o of old) {
    await db.run('DELETE FROM recipe_items WHERE recipe_id=?', [o.id]);
    await db.run('DELETE FROM recipes WHERE id=?', [o.id]);
  }
  res.json({ ok: true });
}));

// Usar el precio sugerido (margen meta) como precio de venta del elaborado
app.post('/api/products/:id/use-suggested-price', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const products = await enrichedProducts(req.bakeryId);
  const prod = products.find(x => x.id === id && x.kind === 'producto');
  if (!prod) return res.status(404).json({ error: 'Producto no encontrado' });
  if (!prod.recipe || !(prod.suggested_meta > 0))
    return res.status(400).json({ error: 'Primero agrega la receta para calcular el costo y el precio sugerido' });
  const price = Math.round((prod.suggested_meta_cmv || prod.suggested_meta) * 100) / 100;
  await db.run('UPDATE products SET price=? WHERE id=? AND bakery_id=?',
    [price, id, req.bakeryId]);
  const updated = (await enrichedProducts(req.bakeryId)).find(x => x.id === id);
  res.json({ ok: true, price, product: updated });
}));

const validKind = k => ['producto', 'vivere', 'ingrediente', 'preelaborado'].includes(k) ? k : 'producto';
function productFields(p, cur = {}) {
  const pick = (k, dflt) => p[k] === undefined ? (cur[k] ?? dflt) : p[k];
  const kind = validKind(pick('kind', 'producto'));
  const category = String(pick('category', '') || '').trim() ||
    (kind === 'vivere' ? 'Víveres' : kind === 'producto' ? 'Panadería' : '');
  return {
    name: pick('name', ''), kind,
    unit: pick('unit', 'unidad') || 'unidad',
    cost: +pick('cost', 0) || 0,
    // Ingredientes y pre-elaborados NO se venden: sin precio de venta.
    price: (kind === 'ingrediente' || kind === 'preelaborado') ? 0 : (+pick('price', 0) || 0),
    stock: +pick('stock', 0) || 0, min_stock: +pick('min_stock', 0) || 0,
    category,
    supplier: String(pick('supplier', '') || '').trim(),
    pack_qty: Math.max(0, +pick('pack_qty', 0) || 0),
    pack_unit: String(pick('pack_unit', '') || '').trim(),
    pack_price: Math.max(0, +pick('pack_price', 0) || 0),
    loss_pct: Math.min(95, Math.max(0, +pick('loss_pct', 0) || 0)),
    gain_pct: kind === 'vivere' ? Math.max(0, +pick('gain_pct', 0) || 0) : 0,
  };
}
app.post('/api/products', auth, wrap(async (req, res) => {
  const p = productFields(req.body || {});
  if (!p.name) return res.status(400).json({ error: 'Falta el nombre' });
  const rows = await db.run(
    `INSERT INTO products (bakery_id,name,kind,unit,cost,price,stock,min_stock,
       category,supplier,pack_qty,pack_unit,pack_price,loss_pct,gain_pct)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [req.bakeryId, p.name, p.kind, p.unit, p.cost, p.price, p.stock, p.min_stock,
     p.category, p.supplier, p.pack_qty, p.pack_unit, p.pack_price, p.loss_pct,
     p.gain_pct]);
  res.json({ id: rows[0].id });
}));
app.put('/api/products/:id', auth, wrap(async (req, res) => {
  const cur = (await db.run('SELECT * FROM products WHERE id=? AND bakery_id=?',
    [Number(req.params.id), req.bakeryId]))[0];
  if (!cur) return res.status(404).json({ error: 'No encontrado' });
  const p = productFields(req.body || {}, cur);
  await db.run(
    `UPDATE products SET name=?,kind=?,unit=?,cost=?,price=?,stock=?,min_stock=?,
       category=?,supplier=?,pack_qty=?,pack_unit=?,pack_price=?,loss_pct=?,gain_pct=?
     WHERE id=? AND bakery_id=?`,
    [p.name, p.kind, p.unit, p.cost, p.price, p.stock, p.min_stock,
     p.category, p.supplier, p.pack_qty, p.pack_unit, p.pack_price, p.loss_pct,
     p.gain_pct,
     Number(req.params.id), req.bakeryId]);
  if (p.kind !== 'producto' && p.kind !== 'preelaborado') {
    const recs = await db.run('SELECT id FROM recipes WHERE product_id=? AND bakery_id=?',
      [Number(req.params.id), req.bakeryId]);
    for (const r of recs) {
      await db.run('DELETE FROM recipe_items WHERE recipe_id=?', [r.id]);
      await db.run('DELETE FROM recipes WHERE id=?', [r.id]);
    }
  }
  res.json({ ok: true });
}));

app.post('/api/products/:id/adjust', auth, wrap(async (req, res) => {
  await db.run('UPDATE products SET stock = stock + ? WHERE id=? AND bakery_id=?',
    [+req.body.delta || 0, Number(req.params.id), req.bakeryId]);
  res.json({ ok: true });
}));

app.delete('/api/products/:id', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const owned = await db.run('SELECT id FROM products WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]);
  if (!owned.length) return res.status(404).json({ error: 'No encontrado' });
  const recs = await db.run('SELECT id FROM recipes WHERE product_id=?', [id]);
  for (const r of recs) {
    await db.run('DELETE FROM recipe_items WHERE recipe_id=?', [r.id]);
    await db.run('DELETE FROM recipes WHERE id=?', [r.id]);
  }
  await db.run('DELETE FROM recipe_items WHERE ingredient_id=?', [id]);
  await db.run('DELETE FROM products WHERE id=? AND bakery_id=?', [id, req.bakeryId]);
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
    await db.run('INSERT INTO order_items (order_id,product_id,product_name,qty,price) VALUES (?,?,?,?,?)',
      [rows[0].id, i.product_id ? Number(i.product_id) : null, i.name, i.qty, i.price]);
  res.json({ id: rows[0].id });
}));

// Al entregar (una sola vez): vívere descuenta su stock por unidad;
// elaborado descuenta los ingredientes de su receta.
// Devuelve avisos si el stock no alcanza (igual descuenta: queda
// negativo y se ve el faltante en Ingredientes).
async function deductIngredients(order) {
  const warnings = [];
  const items = await db.run('SELECT * FROM order_items WHERE order_id=?', [order.id]);
  async function deductProduct(prod, qty, depth = 0) {
    if (!prod || depth > 5) return;
    if (prod.kind === 'vivere' || prod.kind === 'ingrediente') {
      const gross = prod.kind === 'ingrediente' && prod.loss_pct > 0
        ? qty / (1 - Math.min(95, prod.loss_pct) / 100) : qty;
      if (prod.stock < gross)
        warnings.push(`Falta ${prod.name}: hay ${prod.stock} ${prod.unit}, se necesitan ${gross.toFixed(3)}`);
      await db.run('UPDATE products SET stock = stock - ? WHERE id=?', [gross, prod.id]);
      prod.stock -= gross;
      return;
    }
    const recipe = (await db.run('SELECT * FROM recipes WHERE product_id=?', [prod.id]))[0];
    if (!recipe) return;
    const rItems = await db.run('SELECT * FROM recipe_items WHERE recipe_id=?', [recipe.id]);
    for (const ri of rItems) {
      const need = ri.qty / Math.max(0.0001, recipe.yield_units || 1) * qty;
      const ing = (await db.run('SELECT * FROM products WHERE id=?', [ri.ingredient_id]))[0];
      if (ing) await deductProduct(ing, need, depth + 1);
    }
  }
  for (const item of items) {
    let prod = null;
    if (item.product_id)
      prod = (await db.run('SELECT * FROM products WHERE id=? AND bakery_id=?',
        [item.product_id, order.bakery_id]))[0];
    if (!prod)
      prod = (await db.run(
        'SELECT * FROM products WHERE bakery_id=? AND lower(name)=lower(?)',
        [order.bakery_id, item.product_name]))[0];
    await deductProduct(prod, item.qty);
  }
  await db.run('UPDATE orders SET stock_deducted=1 WHERE id=?', [order.id]);
  return warnings;
}

// El cliente NO recibe mensajes de estado del pedido (en espera,
 // horneando, listo, saliendo/entregado). Solo respuestas manuales.
const STATUS_TEXT_RE = /tu pedido (ya se está horneando|está listo|fue entregado|volvió a pendiente)|en espera|está horneando|saliendo/i;
const isStatusText = t => STATUS_TEXT_RE.test(String(t || ''));

app.patch('/api/orders/:id', auth, wrap(async (req, res) => {
  const { status, payment } = req.body || {};
  const id = Number(req.params.id);
  const order = (await db.run('SELECT * FROM orders WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]))[0];
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  let warnings = [];
  if (status && status !== order.status) {
    await db.run('UPDATE orders SET status=? WHERE id=?', [status, id]);
    if (status === 'entregado' && !order.stock_deducted)
      warnings = await deductIngredients(order);
  }
  if (payment) await db.run('UPDATE orders SET payment=? WHERE id=?', [payment, id]);
  res.json({ ok: true, warnings });
}));

// Editar pedido completo (cliente, fecha, productos, cantidades…)
app.put('/api/orders/:id', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const order = (await db.run('SELECT * FROM orders WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]))[0];
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  const o = req.body || {};
  const items = Array.isArray(o.items) && o.items.length ? o.items : null;
  const total = items ? items.reduce((s, i) => s + (+i.qty || 0) * (+i.price || 0), 0)
                      : order.total;
  await db.run(
    `UPDATE orders SET customer_name=?,phone=?,fulfillment=?,address=?,date=?,time=?,
       notes=?,total=? WHERE id=?`,
    [o.customer_name ?? order.customer_name, o.phone ?? order.phone,
     o.fulfillment ?? order.fulfillment, o.address ?? order.address,
     o.date ?? order.date, o.time ?? order.time, o.notes ?? order.notes, total, id]);
  if (items) {
    await db.run('DELETE FROM order_items WHERE order_id=?', [id]);
    for (const i of items)
      await db.run('INSERT INTO order_items (order_id,product_id,product_name,qty,price) VALUES (?,?,?,?,?)',
        [id, i.product_id ? Number(i.product_id) : null, i.name, +i.qty || 0, +i.price || 0]);
  }
  res.json({ ok: true, total });
}));

app.delete('/api/orders/:id', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const order = (await db.run('SELECT id FROM orders WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]))[0];
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  await db.run('DELETE FROM order_items WHERE order_id=?', [id]);
  await db.run('UPDATE conversations SET order_id=NULL WHERE order_id=?', [id]);
  await db.run('DELETE FROM orders WHERE id=?', [id]);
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

app.put('/api/customers/:id', auth, wrap(async (req, res) => {
  const c = req.body || {};
  const owned = await db.run('SELECT id FROM customers WHERE id=? AND bakery_id=?',
    [Number(req.params.id), req.bakeryId]);
  if (!owned.length) return res.status(404).json({ error: 'Cliente no encontrado' });
  await db.run('UPDATE customers SET name=?,phone=?,address=? WHERE id=?',
    [c.name || '', c.phone || '', c.address || '', Number(req.params.id)]);
  res.json({ ok: true });
}));
app.delete('/api/customers/:id', auth, wrap(async (req, res) => {
  await db.run('DELETE FROM customers WHERE id=? AND bakery_id=?',
    [Number(req.params.id), req.bakeryId]);
  res.json({ ok: true });
}));

// ---------- Alertas (sonido + aviso en el panel) ----------
// El panel pregunta cada pocos segundos; si latest_order_id o
// latest_customer_msg_id suben, suena la alerta y sale el aviso.
app.get('/api/alerts', auth, wrap(async (req, res) => {
  const lastOrder = await db.run(
    'SELECT id,customer_name,total,source FROM orders WHERE bakery_id=? ORDER BY id DESC LIMIT 1',
    [req.bakeryId]);
  const pending = await db.run(
    "SELECT COUNT(*) AS n FROM orders WHERE bakery_id=? AND status='pendiente'",
    [req.bakeryId]);
  const lastMsg = await db.run(
    `SELECT m.id, c.customer_name FROM messages m
     JOIN conversations c ON c.id=m.conversation_id
     WHERE c.bakery_id=? AND m.sender='cliente' ORDER BY m.id DESC LIMIT 1`,
    [req.bakeryId]);
  res.json({
    latest_order_id: lastOrder.length ? lastOrder[0].id : 0,
    latest_order: lastOrder[0] || null,
    pending_count: Number(pending[0].n),
    latest_customer_msg_id: lastMsg.length ? lastMsg[0].id : 0,
  });
}));

// ---------- Conversaciones ----------
app.get('/api/conversations', auth, wrap(async (req, res) => {
  const convs = await db.run(
    'SELECT * FROM conversations WHERE bakery_id=? ORDER BY created DESC', [req.bakeryId]);
  for (const c of convs)
    c.messages = (await db.run(
      'SELECT * FROM messages WHERE conversation_id=? ORDER BY id', [c.id]))
      .filter(m => !(m.sender === 'panaderia' && isStatusText(m.text)));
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

app.delete('/api/conversations/:id', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const conv = await db.run('SELECT id FROM conversations WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]);
  if (!conv.length) return res.status(404).json({ error: 'Conversación no encontrada' });
  await db.run('DELETE FROM messages WHERE conversation_id=?', [id]);
  await db.run('DELETE FROM conversations WHERE id=?', [id]);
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
  const rows = await db.run(
    'SELECT id,name,slug,tasa_bcv,tasa_variante FROM bakeries WHERE slug=?', [req.params.slug]);
  if (!rows.length) return res.status(404).json({ error: 'Panadería no encontrada' });
  await refreshRateIfStale();
  const rates = effectiveRates(rows[0]);
  const all = await enrichedProducts(rows[0].id);
  const products = all
    .filter(p => (p.kind === 'producto' || p.kind === 'vivere') && p.price > 0)
    .map(p => ({ id: p.id, name: p.name, price: p.price, unit: p.unit,
                 kind: p.kind, category: p.category,
                 menu_category: p.menu_category,
                 price_bs: p.price * rates.tasa_bcv }));
  const present = [...new Set(products.map(p => p.menu_category))];
  const categories = MENU_CATEGORIES.filter(c => present.includes(c))
    .concat(present.filter(c => !MENU_CATEGORIES.includes(c)))
    .map(name => ({ name, count: products.filter(p => p.menu_category === name).length }));
  const { tasa_bcv, tasa_variante, ...bakery } = rows[0];
  res.json({ bakery, products, categories, rates });
}));

app.post('/api/public/:slug/order', wrap(async (req, res) => {
  const rows = await db.run('SELECT id FROM bakeries WHERE slug=?', [req.params.slug]);
  if (!rows.length) return res.status(404).json({ error: 'Panadería no encontrada' });
  const bakeryId = rows[0].id;
  const o = req.body || {};
  if (!o.customer_name || !Array.isArray(o.items) || !o.items.length)
    return res.status(400).json({ error: 'Falta cliente o productos' });
  // Precios siempre desde la base de datos, nunca desde el cliente
  const catalog = await enrichedProducts(bakeryId);
  const items = [];
  for (const i of o.items) {
    const p = catalog.find(x => x.id === Number(i.product_id) &&
      (x.kind === 'producto' || x.kind === 'vivere') && x.price > 0);
    if (!p) return res.status(400).json({ error: 'Producto no válido' });
    items.push({ name: p.name, qty: Math.max(1, +i.qty || 1), price: p.price });
  }
  const total = items.reduce((s, i) => s + i.qty * i.price, 0);
  const token = crypto.randomBytes(18).toString('hex');
  const orderRows = await db.run(
    `INSERT INTO orders (bakery_id,customer_name,phone,fulfillment,address,date,time,notes,total,source,created,token)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [bakeryId, o.customer_name, o.phone || '', o.fulfillment || 'retiro',
     o.address || '', o.date || '', o.time || '', o.notes || '', total, 'chat', now(), token]);
  const orderId = orderRows[0].id;
  const itemIds = o.items.map(i => Number(i.product_id));
  for (let k = 0; k < items.length; k++)
    await db.run('INSERT INTO order_items (order_id,product_id,product_name,qty,price) VALUES (?,?,?,?,?)',
      [orderId, itemIds[k], items[k].name, items[k].qty, items[k].price]);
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
  const bk = await getBakery(bakeryId);
  const rate = effectiveRates(bk).tasa_bcv;
  res.json({ ok: true, order_id: orderId, total, total_bs: total * rate, rate, token });
}));

// El cliente solo consulta respuestas manuales de la panadería con su
// token. No se expone ni se muestra ningún estado del pedido.
app.get('/api/order-status', wrap(async (req, res) => {
  const token = String(req.query.token || '');
  if (!token) return res.status(400).json({ error: 'Falta token' });
  const order = (await db.run(
    'SELECT id,payment,total,customer_name FROM orders WHERE token=?', [token]))[0];
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  const conv = (await db.run('SELECT id FROM conversations WHERE order_id=?', [order.id]))[0];
  const messages = conv ? (await db.run(
    "SELECT id,sender,text,created FROM messages WHERE conversation_id=? AND sender='panaderia' ORDER BY id",
    [conv.id])).filter(m => !isStatusText(m.text)) : [];
  res.json({ order, messages });
}));

// Manifiesto por panadería: el icono instalado abre directo el chat
// de esa panadería (/p/<slug>), no el panel del administrador.
app.get('/p/:slug/manifest.webmanifest', wrap(async (req, res) => {
  const rows = await db.run('SELECT name FROM bakeries WHERE slug=?', [req.params.slug]);
  const name = rows.length ? rows[0].name : 'Panadería';
  res.type('application/manifest+json').json({
    name,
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

initDb().then(async () => {
  await loadSavedRate();
  fetchRate();
  setInterval(fetchRate, 6 * 3600e3); // tasa BCV diaria, revisa cada 6 h
  app.listen(PORT, () =>
    console.log('Panadería app escuchando en puerto ' + PORT));
});
