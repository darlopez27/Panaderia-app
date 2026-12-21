// Panadería Artesanal — micro app multi-negocio
// Un solo servicio: API + frontend. Base de datos: Postgres si existe
// DATABASE_URL (Render), SQLite local si no (pruebas).
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const net = require('net');
const tls = require('tls');

const app = express();
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const SECRET = process.env.SESSION_SECRET || 'cambia-este-secreto-en-render';

// ---------- Base de datos ----------
let db;
if (process.env.DATABASE_URL) {
  const { Pool } = require('pg');
  const dbUrl = process.env.DATABASE_URL;
  // SSL: Render/Railway público lo usan; la red interna de Railway
  // (postgres.railway.internal) y localhost no. PGSSL=off lo apaga y
  // PGSSL=on lo fuerza, por si el proveedor pago lo pide distinto.
  const sslOff = process.env.PGSSL === 'off' ||
    /localhost|127\.0\.0\.1|\.railway\.internal/.test(dbUrl);
  const pool = new Pool({
    connectionString: dbUrl,
    ssl: process.env.PGSSL === 'on' || !sslOff
      ? { rejectUnauthorized: false } : false,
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
    // Recuperación de cuenta: solo se guarda el hash del token, nunca
    // el token en claro. Vence en 1 hora y sirve una sola vez.
    // Compras / reabastecimiento de insumos: cada entrada suma stock.
    `CREATE TABLE IF NOT EXISTS insumo_purchases (
      id ${S}, bakery_id INTEGER NOT NULL, product_id INTEGER NOT NULL,
      qty REAL NOT NULL, supplier TEXT DEFAULT '', cost REAL DEFAULT 0,
      date TEXT DEFAULT '', created TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS fichas (
      id ${S}, bakery_id INTEGER NOT NULL, kind TEXT NOT NULL,
      name TEXT NOT NULL, category TEXT DEFAULT '',
      description TEXT DEFAULT '', perdida_pct REAL DEFAULT 0,
      cantidad_producida REAL DEFAULT 1, unidad_producida TEXT DEFAULT 'unidad',
      meta_cmv_pct REAL DEFAULT 0, precio_menu REAL DEFAULT 0,
      created TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS ficha_items (
      id ${S}, ficha_id INTEGER NOT NULL, source_type TEXT NOT NULL,
      source_id INTEGER NOT NULL, qty REAL NOT NULL, unit TEXT DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS opex (
      id ${S}, bakery_id INTEGER NOT NULL, grupo TEXT NOT NULL,
      concepto TEXT NOT NULL, monto REAL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS password_resets (
      id ${S}, bakery_id INTEGER NOT NULL, token_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL, used INTEGER DEFAULT 0,
      created TEXT NOT NULL)`,
    // Cálculo de costo: costo + % de ganancia que el dueño quiere
    // obtener = precio de venta. Lo carga él, producto por producto.
    // Avisos push (Web Push) del administrador de cada panadería:
    // una fila por teléfono/navegador suscrito. Tabla nueva, no toca
    // ningún dato existente.
    `CREATE TABLE IF NOT EXISTS push_subscriptions (
      id ${S}, bakery_id INTEGER NOT NULL, endpoint TEXT UNIQUE NOT NULL,
      p256dh TEXT NOT NULL, auth TEXT NOT NULL,
      user_agent TEXT DEFAULT '', created TEXT NOT NULL,
      last_seen TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS cost_calcs (
      id ${S}, bakery_id INTEGER NOT NULL, name TEXT NOT NULL,
      category TEXT DEFAULT '', cost REAL DEFAULT 0,
      gain_pct REAL DEFAULT 0, created TEXT NOT NULL)`,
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
    "ALTER TABLE products ADD COLUMN presentation TEXT DEFAULT ''",
    'ALTER TABLE products ADD COLUMN uso_qty REAL DEFAULT 0',
    'ALTER TABLE products ADD COLUMN perdida_qty REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN opex_venta_neta REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN opex_promedio_semanal REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN opex_promedio_diario REAL DEFAULT 0',
    'ALTER TABLE bakeries ADD COLUMN opex_venta_corregida INTEGER DEFAULT 0',
    "ALTER TABLE fichas ADD COLUMN terminado TEXT DEFAULT 'NO'",
    // Chat del cliente en página aparte: token propio de la
    // conversación, separado del pedido.
    "ALTER TABLE conversations ADD COLUMN token TEXT DEFAULT ''",
    // Medio de pago elegido al confirmar el pedido.
    "ALTER TABLE orders ADD COLUMN payment_method TEXT DEFAULT ''",
    // Pedido leído por la panadería: fecha/hora en que se marcó.
    // Al marcarlo se avisa al comprador (chat interno y push si lo
    // activó); antes de marcarlo no sale ningún aviso.
    "ALTER TABLE orders ADD COLUMN read_at TEXT DEFAULT ''",
    'ALTER TABLE orders ADD COLUMN conversation_id INTEGER',
    // Avisos push también para el cliente comprador, separados de
    // los del administrador (owner_type 'admin' | 'cliente').
    "ALTER TABLE push_subscriptions ADD COLUMN owner_type TEXT DEFAULT 'admin'",
    'ALTER TABLE push_subscriptions ADD COLUMN conversation_id INTEGER',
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
// ---------- Avisos push (Web Push con VAPID, sin dependencias) ----------
// Cuando llega un pedido nuevo o un mensaje de chat del cliente, se
// envía una notificación push a los teléfonos suscritos del
// administrador de ESA panadería, aunque la app esté cerrada.
// Claves VAPID: si están en el entorno (VAPID_PUBLIC_KEY /
// VAPID_PRIVATE_KEY) se usan esas; si no, se generan una sola vez y
// quedan guardadas en la base de datos (app_settings), así sobreviven
// reinicios y la migración a hosting pago. La clave privada nunca se
// envía al navegador: al cliente solo va la pública.
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const fromB64url = (str) => Buffer.from(String(str || ''), 'base64url');
let vapid = null; // { publicKey, privateKey, subject }
function vapidFromJwk(x, y, d) {
  const pub = Buffer.concat([Buffer.from([4]), fromB64url(x), fromB64url(y)]);
  return {
    publicKey: b64url(pub),
    privateJwk: { kty: 'EC', crv: 'P-256', x, y, d },
  };
}
async function initVapid() {
  const subject = process.env.VAPID_SUBJECT ||
    (process.env.APP_URL && process.env.APP_URL.startsWith('https://')
      ? process.env.APP_URL.replace(/\/+$/, '')
      : 'mailto:administrador@panaderia-app.local');
  try {
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      const pub = fromB64url(process.env.VAPID_PUBLIC_KEY);
      const d = fromB64url(process.env.VAPID_PRIVATE_KEY);
      if (pub.length !== 65 || pub[0] !== 4 || d.length !== 32)
        throw new Error('formato de claves VAPID no válido');
      vapid = { publicKey: process.env.VAPID_PUBLIC_KEY, subject,
        privateJwk: { kty: 'EC', crv: 'P-256',
          x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33, 65)),
          d: process.env.VAPID_PRIVATE_KEY } };
    } else {
      const rows = await db.run(
        "SELECT v FROM app_settings WHERE k='vapid_keys'");
      if (rows.length && rows[0].v) {
        const saved = JSON.parse(rows[0].v);
        vapid = { ...vapidFromJwk(saved.x, saved.y, saved.d), subject };
      } else {
        const { privateKey } = crypto.generateKeyPairSync('ec',
          { namedCurve: 'P-256' });
        const jwk = privateKey.export({ format: 'jwk' });
        await db.run(
          "INSERT INTO app_settings (k,v) VALUES ('vapid_keys',?) " +
          'ON CONFLICT(k) DO NOTHING',
          [JSON.stringify({ x: jwk.x, y: jwk.y, d: jwk.d })]);
        // Releer: si otra instancia ganó la carrera, se usa la guardada.
        const again = await db.run(
          "SELECT v FROM app_settings WHERE k='vapid_keys'");
        const saved = JSON.parse(again[0].v);
        vapid = { ...vapidFromJwk(saved.x, saved.y, saved.d), subject };
      }
    }
    // Comprobar que la privada firma (si no, push queda apagado y se
    // avisa en el registro; la app sigue funcionando igual).
    crypto.sign('sha256', Buffer.from('prueba'),
      { key: crypto.createPrivateKey({ key: vapid.privateJwk, format: 'jwk' }),
        dsaEncoding: 'ieee-p1363' });
  } catch (e) {
    console.error('Avisos push apagados: claves VAPID no válidas (' +
      e.message + '). Revisa VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY.');
    vapid = null;
  }
}
function vapidJwt(endpoint) {
  const aud = new URL(endpoint).origin;
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64url(JSON.stringify({
    aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: vapid.subject }));
  const data = header + '.' + claims;
  const sig = crypto.sign('sha256', Buffer.from(data),
    { key: crypto.createPrivateKey({ key: vapid.privateJwk, format: 'jwk' }),
      dsaEncoding: 'ieee-p1363' });
  return data + '.' + b64url(sig);
}
// HKDF (RFC 5869) con SHA-256, como pide Web Push (RFC 8291/8188).
function hkdf(salt, ikm, info, length) {
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  let out = Buffer.alloc(0), t = Buffer.alloc(0);
  for (let i = 1; out.length < length; i++) {
    t = crypto.createHmac('sha256', prk)
      .update(Buffer.concat([t, info, Buffer.from([i])])).digest();
    out = Buffer.concat([out, t]);
  }
  return out.subarray(0, length);
}
// Cifra el aviso para un teléfono (content-encoding aes128gcm).
function encryptPushPayload(sub, payloadText) {
  const uaPublic = fromB64url(sub.p256dh);
  const authSecret = fromB64url(sub.auth);
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(null, 'uncompressed');
  const shared = ecdh.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, shared, keyInfo, 32);
  const salt = crypto.randomBytes(16);
  const cek = hkdf(salt, ikm,
    Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16);
  const nonce = hkdf(salt, ikm,
    Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const plain = Buffer.concat(
    [Buffer.from(payloadText, 'utf8'), Buffer.from([2])]);
  const ciphertext = Buffer.concat(
    [cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat(
    [salt, rs, Buffer.from([asPublic.length]), asPublic, ciphertext]);
}
async function sendOnePush(sub, payloadText) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(sub.endpoint, {
      method: 'POST', signal: ctrl.signal,
      headers: {
        Authorization: 'vapid t=' + vapidJwt(sub.endpoint) +
          ', k=' + vapid.publicKey,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400', Urgency: 'high',
      },
      body: encryptPushPayload(sub, payloadText),
    });
    return r.status;
  } finally { clearTimeout(timer); }
}
// Envía a todos los teléfonos de una panadería. No bloquea la
// respuesta al cliente; las suscripciones vencidas (404/410) se
// borran solas. Nunca lanza: un fallo de push no tumba un pedido.
function sendPushTo(subs, payload, label) {
  if (!vapid) return Promise.resolve(0);
  const text = JSON.stringify(payload);
  return (async () => {
    let sent = 0;
    await Promise.all(subs.map(async (sub) => {
      try {
        const status = await sendOnePush(sub, text);
        if (status === 404 || status === 410) {
          await db.run('DELETE FROM push_subscriptions WHERE id=?', [sub.id]);
        } else if (status >= 200 && status < 300) sent++;
        else console.error('Push rechazado (' + status + ') para ' + label);
      } catch (e) {
        console.error('No se pudo enviar el aviso push:', e.message);
      }
    }));
    return sent;
  })().catch(e => {
    console.error('Error enviando avisos push:', e.message);
    return 0;
  });
}
// Solo teléfonos del administrador de esa panadería (nunca los del
// cliente comprador, que van aparte por conversación).
async function notifyBakeryPush(bakeryId, payload) {
  if (!vapid) return 0;
  const subs = await db.run(
    "SELECT * FROM push_subscriptions WHERE bakery_id=? AND " +
    "(owner_type='admin' OR owner_type IS NULL OR owner_type='')",
    [bakeryId]);
  return sendPushTo(subs, payload, 'la panadería ' + bakeryId);
}
// Teléfonos del cliente comprador de una conversación.
async function notifyCustomerPush(conversationId, payload) {
  if (!vapid || !conversationId) return 0;
  const subs = await db.run(
    "SELECT * FROM push_subscriptions WHERE conversation_id=? AND owner_type='cliente'",
    [conversationId]);
  return sendPushTo(subs, payload, 'el cliente');
}
function validPushEndpoint(endpoint) {
  let u;
  try { u = new URL(String(endpoint || '')); } catch { return false; }
  if (u.protocol === 'https:') {
    // Nada de direcciones internas: el servidor solo habla con los
    // servicios push públicos (Google, Apple, Mozilla…).
    return !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/
      .test(u.hostname);
  }
  // http solo para las pruebas locales (PUSH_ALLOW_HTTP=1, nunca en
  // el servidor real).
  return u.protocol === 'http:' && process.env.PUSH_ALLOW_HTTP === '1';
}
app.get('/api/push/public-key', (req, res) => {
  if (!vapid)
    return res.status(503).json({ error: 'Los avisos push no están configurados en el servidor' });
  res.json({ public_key: vapid.publicKey });
});
app.get('/api/push/status', auth, wrap(async (req, res) => {
  const rows = await db.run(
    "SELECT COUNT(*) AS n FROM push_subscriptions WHERE bakery_id=? AND " +
    "(owner_type='admin' OR owner_type IS NULL OR owner_type='')",
    [req.bakeryId]);
  let mine = false;
  if (req.query.endpoint) {
    const r = await db.run(
      "SELECT id FROM push_subscriptions WHERE bakery_id=? AND endpoint=? AND " +
      "(owner_type='admin' OR owner_type IS NULL OR owner_type='')",
      [req.bakeryId, String(req.query.endpoint)]);
    mine = r.length > 0;
  }
  res.json({ configured: Boolean(vapid),
    devices: Number(rows[0].n), this_device: mine });
}));
app.post('/api/push/subscribe', auth, wrap(async (req, res) => {
  const sub = (req.body || {}).subscription || req.body || {};
  const keys = sub.keys || {};
  const p256dh = fromB64url(keys.p256dh);
  const authSecret = fromB64url(keys.auth);
  if (!validPushEndpoint(sub.endpoint) || p256dh.length !== 65 ||
      p256dh[0] !== 4 || authSecret.length < 16)
    return res.status(400).json({ error: 'Suscripción de avisos no válida' });
  // Un mismo teléfono que cambia de cuenta pasa a la panadería nueva.
  await db.run(
    `INSERT INTO push_subscriptions
       (bakery_id,endpoint,p256dh,auth,user_agent,created,last_seen,owner_type,conversation_id)
     VALUES (?,?,?,?,?,?,?,'admin',NULL)
     ON CONFLICT(endpoint) DO UPDATE SET bakery_id=excluded.bakery_id,
       p256dh=excluded.p256dh, auth=excluded.auth,
       user_agent=excluded.user_agent, last_seen=excluded.last_seen,
       owner_type='admin', conversation_id=NULL`,
    [req.bakeryId, String(sub.endpoint), String(keys.p256dh),
     String(keys.auth),
     String(req.headers['user-agent'] || '').slice(0, 200), now(), now()]);
  res.json({ ok: true });
}));
app.post('/api/push/unsubscribe', auth, wrap(async (req, res) => {
  const endpoint = String((req.body || {}).endpoint || '');
  if (endpoint)
    await db.run(
      "DELETE FROM push_subscriptions WHERE bakery_id=? AND endpoint=? AND " +
      "(owner_type='admin' OR owner_type IS NULL OR owner_type='')",
      [req.bakeryId, endpoint]);
  res.json({ ok: true });
}));
app.post('/api/push/test', auth, wrap(async (req, res) => {
  const bakery = await getBakery(req.bakeryId);
  const sent = await notifyBakeryPush(req.bakeryId, {
    title: bakery ? bakery.name : 'Panadería',
    body: 'Aviso de prueba: así te llegarán los pedidos y mensajes nuevos.',
    url: '/', tag: 'prueba',
  });
  if (!sent)
    return res.status(400).json({
      error: 'No hay ningún teléfono con avisos activados todavía' });
  res.json({ ok: true, sent });
}));
// Avisos push del cliente comprador: se suscribe desde el chat de la
// panadería con su token de conversación. Si todavía no tiene
// conversación, se crea y se le devuelve el token para guardarlo.
app.post('/api/public/:slug/push/subscribe', wrap(async (req, res) => {
  const rows = await db.run('SELECT id FROM bakeries WHERE slug=?',
    [req.params.slug]);
  if (!rows.length)
    return res.status(404).json({ error: 'Panadería no encontrada' });
  const bakeryId = rows[0].id;
  const sub = (req.body || {}).subscription || {};
  const keys = sub.keys || {};
  const p256dh = fromB64url(keys.p256dh);
  const authSecret = fromB64url(keys.auth);
  if (!validPushEndpoint(sub.endpoint) || p256dh.length !== 65 ||
      p256dh[0] !== 4 || authSecret.length < 16)
    return res.status(400).json({ error: 'Suscripción de avisos no válida' });
  let conv = await chatConversation(bakeryId, (req.body || {}).token);
  if (!conv) {
    const token = crypto.randomBytes(18).toString('hex');
    const name = String((req.body || {}).customer_name || 'Cliente').slice(0, 80);
    const ins = await db.run(
      'INSERT INTO conversations (bakery_id,order_id,customer_name,created,token) VALUES (?,?,?,?,?) RETURNING id',
      [bakeryId, null, name, now(), token]);
    conv = { id: ins[0].id, token, customer_name: name };
  }
  await db.run(
    `INSERT INTO push_subscriptions
       (bakery_id,endpoint,p256dh,auth,user_agent,created,last_seen,owner_type,conversation_id)
     VALUES (?,?,?,?,?,?,?,'cliente',?)
     ON CONFLICT(endpoint) DO UPDATE SET bakery_id=excluded.bakery_id,
       p256dh=excluded.p256dh, auth=excluded.auth,
       user_agent=excluded.user_agent, last_seen=excluded.last_seen,
       owner_type='cliente', conversation_id=excluded.conversation_id`,
    [bakeryId, String(sub.endpoint), String(keys.p256dh),
     String(keys.auth),
     String(req.headers['user-agent'] || '').slice(0, 200), now(), now(),
     conv.id]);
  res.json({ ok: true, token: conv.token });
}));
app.post('/api/public/:slug/push/unsubscribe', wrap(async (req, res) => {
  const endpoint = String((req.body || {}).endpoint || '');
  if (endpoint)
    await db.run(
      "DELETE FROM push_subscriptions WHERE endpoint=? AND owner_type='cliente'",
      [endpoint]);
  res.json({ ok: true });
}));
app.get('/health', wrap(async (req, res) => {
  await db.run('SELECT 1');
  res.json({ ok: true });
}));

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
const caracasToday = () => new Intl.DateTimeFormat('en-CA',
  { timeZone: 'America/Caracas' }).format(new Date());
async function refreshRateIfStale() {
  // La tasa se busca de nuevo cada hora y siempre al cambiar el día en
  // Caracas: en fin de semana la tasa sigue siendo la vigente del
  // viernes, pero la fecha mostrada avanza cada día.
  const rateDay = autoRate.fecha
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' })
        .format(new Date(autoRate.fecha)) : '';
  if (Date.now() - autoRate.updated_at > 3600e3 || rateDay !== caracasToday())
    await fetchRate();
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
    hoy: caracasToday(),
    fecha_tasa: autoRate.fecha
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' })
          .format(new Date(autoRate.fecha)) : '',
  };
}
app.get('/api/rate', wrap(async (req, res) => {
  await refreshRateIfStale();
  res.json({ rate: effectiveRates(null) });
}));

async function getBakery(id) {
  const rows = await db.run(
    `SELECT id,name,slug,email,whatsapp,tasa_bcv,tasa_variante
     FROM bakeries WHERE id=?`, [id]);
  if (!rows[0]) return null;
  const rates = effectiveRates(rows[0]);
  rows[0].tasa_bcv_efectiva = rates.tasa_bcv;
  rows[0].tasa_variante_efectiva = rates.tasa_variante;
  rows[0].rate = rates;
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

// ---------- Recuperación de cuenta (correo y clave olvidados) ----------
// Seguridad: la respuesta es siempre la misma exista o no la cuenta
// (nadie puede averiguar qué correos están registrados), el enlace
// nunca se muestra en pantalla y el token vence en 1 hora y sirve
// una sola vez. El enlace llega por correo solo si el servidor tiene
// correo configurado. Vía principal: API HTTPS de Brevo
// (BREVO_API_KEY + BREVO_FROM o SMTP_FROM), porque el plan gratuito
// de Render bloquea los puertos SMTP salientes (25/465/587) y el
// correo por SMTP nunca sale. Respaldo: SMTP clásico
// (SMTP_HOST/PORT/USER/PASS/FROM). Ver .env.example y README.
// Sin correo configurado la app lo dice en pantalla.
const recoveryAttempts = new Map(); // ip+endpoint -> [timestamps]
function recoveryRateLimited(req, endpoint) {
  const key = (req.ip || req.socket.remoteAddress || '?') + '|' + endpoint;
  const cutoff = Date.now() - 15 * 60e3;
  const list = (recoveryAttempts.get(key) || []).filter(t => t > cutoff);
  list.push(Date.now());
  recoveryAttempts.set(key, list);
  return list.length > 10; // máximo 10 intentos cada 15 minutos
}
const smtpConfigured = () => Boolean(process.env.SMTP_HOST &&
  process.env.SMTP_USER && process.env.SMTP_PASS);
// Remitente para Brevo: BREVO_FROM o el SMTP_FROM ya puesto en Render
// (debe ser el correo verificado como remitente en Brevo).
const mailFrom = () => (process.env.BREVO_FROM || process.env.SMTP_FROM ||
  process.env.SMTP_USER || '').trim();
const brevoConfigured = () => Boolean(process.env.BREVO_API_KEY && mailFrom());
const emailConfigured = () => brevoConfigured() || smtpConfigured();
function parseFrom(from) {
  const m = String(from).match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].replace(/^"|"$/g, '') || 'Panadería',
    email: m[2].trim() };
  return { name: 'Panadería', email: String(from).trim() };
}
// Envío por la API HTTPS de Brevo (fetch nativo, sin dependencias).
// Sale por el puerto 443, que Render gratuito no bloquea. La clave
// va solo en el encabezado y nunca se escribe en el registro.
async function sendBrevoMail(to, subject, text) {
  try {
    const r = await fetch(
      process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'accept': 'application/json',
          'api-key': process.env.BREVO_API_KEY,
          'content-type': 'application/json' },
        body: JSON.stringify({ sender: parseFrom(mailFrom()),
          to: [{ email: to }], subject, textContent: text }),
        signal: AbortSignal.timeout(15000),
      });
    if (!r.ok) {
      const detail = (await r.text().catch(() => '')).slice(0, 300);
      console.error('Brevo respondió ' + r.status + ' al enviar el ' +
        'correo de recuperación: ' + detail);
    }
    return r.ok;
  } catch (e) {
    console.error('No se pudo contactar la API de Brevo: ' +
      (e && e.message ? e.message : e));
    return false;
  }
}
function appBaseUrl(req) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  return proto + '://' + host;
}
// Cliente SMTP mínimo (sin dependencias): EHLO, STARTTLS si el puerto
// es 587, AUTH LOGIN y envío del mensaje.
function sendSmtpMail(to, subject, text) {
  return new Promise((resolve) => {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT) || 587;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    const from = process.env.SMTP_FROM || user;
    const fromAddr = (from.match(/<([^>]+)>/) || [null, from])[1].trim();
    const subjectEnc = /^[ -~]*$/.test(subject) ? subject
      : '=?UTF-8?B?' + Buffer.from(subject, 'utf8').toString('base64') + '?=';
    let sock = port === 465
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });
    let buf = '', step = 0, done = false;
    const finish = (ok) => {
      if (done) return; done = true;
      try { sock.end(); } catch {}
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 15000);
    const send = (line) => sock.write(line + '\r\n');
    const steps = [
      () => send('EHLO panaderia-app'),
      () => { // tras EHLO: STARTTLS si aplica
        if (port !== 465 && process.env.SMTP_TLS !== 'off') send('STARTTLS');
        else { step++; steps[step](); }
      },
      () => { // tras STARTTLS: envolver en TLS y EHLO otra vez
        if (port !== 465 && process.env.SMTP_TLS !== 'off') {
          sock.removeAllListeners('data');
          sock = tls.connect({ socket: sock, servername: host });
          sock.on('data', onData);
          sock.on('error', () => finish(false));
          sock.once('secureConnect', () => send('EHLO panaderia-app'));
        } else { step++; steps[step](); }
      },
      () => send('AUTH LOGIN'),
      () => send(Buffer.from(user).toString('base64')),
      () => send(Buffer.from(pass).toString('base64')),
      () => send('MAIL FROM:<' + fromAddr + '>'),
      () => send('RCPT TO:<' + to + '>'),
      () => send('DATA'),
      () => {
        send('From: ' + from);
        send('To: ' + to);
        send('Subject: ' + subjectEnc);
        send('Date: ' + new Date().toUTCString());
        send('Message-ID: <' + crypto.randomBytes(12).toString('hex') +
          '@panaderia-app>');
        send('MIME-Version: 1.0');
        send('Content-Type: text/plain; charset=utf-8');
        send('Content-Transfer-Encoding: 8bit');
        send('');
        for (const line of text.split('\n'))
          send(line.startsWith('.') ? '.' + line : line);
        send('.');
      },
      () => { clearTimeout(timer); send('QUIT'); finish(true); },
    ];
    function onData(chunk) {
      buf += chunk.toString('utf8');
      let idx;
      while ((idx = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, idx); buf = buf.slice(idx + 2);
        if (/^\d{3}-/.test(line)) continue; // respuesta multilínea
        const code = Number(line.slice(0, 3));
        if (code >= 400) { clearTimeout(timer); return finish(false); }
        if (step < steps.length) steps[step++]();
      }
    }
    sock.on('data', onData);
    sock.on('error', () => { clearTimeout(timer); finish(false); });
  });
}
// Brevo API primero; si no está o falla, SMTP como respaldo.
async function sendRecoveryMail(to, subject, text) {
  if (brevoConfigured() && await sendBrevoMail(to, subject, text))
    return true;
  if (smtpConfigured()) return sendSmtpMail(to, subject, text);
  return false;
}
const GENERIC_RESET_MSG =
  'Si ese correo existe, te enviamos el enlace para crear una clave nueva. Revisa tu bandeja de entrada y el correo no deseado.';
app.post('/api/forgot-password', wrap(async (req, res) => {
  if (recoveryRateLimited(req, 'forgot-password'))
    return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos y vuelve a intentar.' });
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  const rows = email
    ? await db.run('SELECT id,name,email FROM bakeries WHERE email=?', [email])
    : [];
  if (rows.length) {
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await db.run('UPDATE password_resets SET used=1 WHERE bakery_id=? AND used=0',
      [rows[0].id]);
    await db.run(
      'INSERT INTO password_resets (bakery_id,token_hash,expires_at,used,created) VALUES (?,?,?,0,?)',
      [rows[0].id, tokenHash, new Date(Date.now() + 3600e3).toISOString(), now()]);
    const link = appBaseUrl(req) + '/restablecer?token=' + token;
    if (emailConfigured()) {
      const sent = await sendRecoveryMail(rows[0].email,
        'Recupera tu clave — ' + rows[0].name,
        'Hola. Pediste recuperar la clave de ' + rows[0].name + '.\n\n' +
        'Abre este enlace para crear una clave nueva (vence en 1 hora):\n' +
        link + '\n\nSi no fuiste tú, ignora este correo.');
      if (!sent) console.error('No se pudo enviar el correo de recuperación a ' + rows[0].email);
    } else {
      // Sin correo configurado el enlace no puede llegar al correo.
      // Queda solo en el registro del servidor (Render → Logs) para
      // el administrador; nunca se muestra en la pantalla.
      console.log('RECUPERACION SIN CORREO: enlace para ' + rows[0].email + ' -> ' + link);
    }
  }
  res.json({ ok: true, message: GENERIC_RESET_MSG,
    email_configured: emailConfigured() });
}));
app.post('/api/reset-password', wrap(async (req, res) => {
  if (recoveryRateLimited(req, 'reset-password'))
    return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos y vuelve a intentar.' });
  const { token, password } = req.body || {};
  if (!password || password.length < 6)
    return res.status(400).json({ error: 'La clave nueva debe tener 6+ caracteres' });
  const tokenHash = crypto.createHash('sha256')
    .update(String(token || '')).digest('hex');
  const rows = await db.run(
    'SELECT * FROM password_resets WHERE token_hash=?', [tokenHash]);
  const row = rows[0];
  if (!row || row.used || new Date(row.expires_at).getTime() < Date.now())
    return res.status(400).json({
      error: 'Ese enlace ya no sirve: venció o ya se usó. Pide uno nuevo en «¿Olvidaste tu contraseña?»' });
  await db.run('UPDATE bakeries SET pass_hash=? WHERE id=?',
    [hashPass(password), row.bakery_id]);
  await db.run('UPDATE password_resets SET used=1 WHERE bakery_id=?',
    [row.bakery_id]);
  res.json({ ok: true, message: 'Clave cambiada. Ya puedes entrar con tu clave nueva.' });
}));
const normName = (s) => String(s || '').toLowerCase().normalize('NFD')
  .replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const onlyDigits = (s) => String(s || '').replace(/\D/g, '');
function maskEmail(email) {
  const [user, domain] = String(email).split('@');
  if (!domain) return '***';
  return (user[0] || '') + '***@' + domain;
}
app.post('/api/forgot-email', wrap(async (req, res) => {
  if (recoveryRateLimited(req, 'forgot-email'))
    return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos y vuelve a intentar.' });
  const name = normName((req.body || {}).name);
  const phone = onlyDigits((req.body || {}).phone || (req.body || {}).whatsapp);
  let hint = null;
  if (name && phone.length >= 7) {
    const rows = await db.run('SELECT name,email,whatsapp FROM bakeries');
    const match = rows.find(r => {
      const wa = onlyDigits(r.whatsapp);
      // 04141234567 y 584141234567 son el mismo número: se comparan
      // los últimos 10 dígitos.
      return normName(r.name) === name && wa.length >= 7 &&
        wa.slice(-10) === phone.slice(-10);
    });
    if (match) hint = maskEmail(match.email);
  }
  res.json({ ok: true, hint,
    message: hint
      ? 'Tu correo registrado es parecido a este: ' + hint
      : 'No encontramos una panadería con ese nombre y ese número. Revisa que sean los mismos que registraste; si no pusiste WhatsApp en Ajustes, esta opción no puede ayudarte.' });
}));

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
    `UPDATE bakeries SET name=?, whatsapp=?, tasa_bcv=?, tasa_variante=?
     WHERE id=?`,
    [String(b.name ?? cur.name).trim() || cur.name,
     String(b.whatsapp ?? cur.whatsapp).replace(/[^0-9+]/g, ''),
     num('tasa_bcv'), num('tasa_variante'), req.bakeryId]);
  res.json({ bakery: await getBakery(req.bakeryId) });
}));

// ---------- Productos e Inventario de Insumos ----------
// App simple: el producto se carga con nombre, categoría, precio de
// venta y stock. Los insumos (materia prima y empaques) no se venden:
// viven en su inventario con existencias y compras.
const MENU_CATEGORIES = ['Panadería', 'Pastelería', 'Charcutería',
  'Bebidas', 'Víveres'];
function menuCategory(p) {
  const c = (p.category || '').trim();
  if (MENU_CATEGORIES.includes(c)) return c;
  if (/bebida|refresco|malta|gaseosa|leche|jugo/i.test(c)) return 'Bebidas';
  if (/charcuter|queso|jam[oó]n|embutid/i.test(c)) return 'Charcutería';
  if (/dulce|pastel|torta|galleta|reposter/i.test(c)) return 'Pastelería';
  if (/v[ií]vere/i.test(c)) return 'Víveres';
  if (c && p.kind !== 'ingrediente' && p.kind !== 'preelaborado') return c;
  return p.kind === 'vivere' ? 'Víveres' : 'Panadería';
}
const isSellable = p => p.kind === 'producto' || p.kind === 'vivere';
const isInsumo = p => p.kind === 'ingrediente' || p.kind === 'preelaborado';
// Inventario simple, dos secciones: Materia prima (no se vende) y
// Productos de venta (víveres, charcutería, bebidas). Los elaborados
// del día (panadería/pastelería) viven en Productos, nunca aquí.
const isMateriaPrima = p => isInsumo(p);
const isProductoVenta = p => isSellable(p) &&
  !['Panadería', 'Pastelería'].includes(menuCategory(p));
const isInventario = p => isMateriaPrima(p) || isProductoVenta(p);
const lowStockItems = products => products.filter(p =>
  isInventario(p) && (+p.min_stock || 0) > 0 &&
  (+p.stock || 0) <= +p.min_stock);
async function enrichedProducts(bakeryId) {
  const bakery = await getBakery(bakeryId);
  const rates = effectiveRates(bakery);
  const products = await db.run(
    'SELECT * FROM products WHERE bakery_id=? ORDER BY category, name', [bakeryId]);
  for (const p of products) {
    p.category = p.category || '';
    p.supplier = p.supplier || '';
    p.menu_category = menuCategory(p);
    p.price = +p.price || 0;
    // Datos viejos: vívere con % de ganancia y sin precio guardado
    // conserva su precio calculado para no desaparecer del menú.
    if (isSellable(p) && !(p.price > 0) && +p.gain_pct > 0) {
      const base = (+p.pack_qty > 0 && +p.pack_price > 0)
        ? p.pack_price / p.pack_qty : (+p.cost || 0);
      if (base > 0) p.price = Math.round(base * (1 + p.gain_pct / 100) * 100) / 100;
    }
    if (isInsumo(p)) p.price = 0;
    p.presentation = p.presentation || '';
    p.price_bs = p.price * rates.tasa_bcv;
    p.low_stock = (+p.min_stock || 0) > 0 && (+p.stock || 0) <= +p.min_stock;
  }
  return products;
}
app.get('/api/products', auth, wrap(async (req, res) => {
  const products = await enrichedProducts(req.bakeryId);
  const sellable = products.filter(isSellable);
  const present = [...new Set(sellable.map(p => p.menu_category))];
  res.json({
    products: sellable,
    menu_categories: MENU_CATEGORIES,
    categories: MENU_CATEGORIES.filter(c => present.includes(c))
      .concat(present.filter(c => !MENU_CATEGORIES.includes(c))),
  });
}));

const validKind = k => ['producto', 'vivere', 'ingrediente'].includes(k) ? k : 'producto';
function productFields(p, cur = {}) {
  const pick = (k, dflt) => p[k] === undefined ? (cur[k] ?? dflt) : p[k];
  const kind = validKind(pick('kind', 'producto'));
  let category = String(pick('category', '') || '').trim();
  if (kind !== 'ingrediente' && !category)
    category = kind === 'vivere' ? 'Víveres' : 'Panadería';
  return {
    name: String(pick('name', '') || '').trim(), kind,
    unit: String(pick('unit', 'unidad') || 'unidad').trim(),
    price: kind === 'ingrediente' ? 0 : Math.max(0, +pick('price', 0) || 0),
    stock: +pick('stock', 0) || 0,
    min_stock: Math.max(0, +pick('min_stock', 0) || 0),
    category,
    supplier: String(pick('supplier', '') || '').trim(),
    presentation: kind === 'ingrediente' ? ''
      : String(pick('presentation', '') || '').trim(),
    pack_qty: Math.max(0, +pick('pack_qty', 0) || 0),
    pack_unit: String(pick('pack_unit', '') || '').trim(),
    pack_price: Math.max(0, +pick('pack_price', 0) || 0),
    cost: Math.max(0, +pick('cost', 0) || 0),
    uso_qty: Math.max(0, +pick('uso_qty', 0) || 0),
    perdida_qty: Math.max(0, +pick('perdida_qty', 0) || 0),
  };
}
app.post('/api/products', auth, wrap(async (req, res) => {
  const p = productFields(req.body || {});
  if (!p.name) return res.status(400).json({ error: 'Falta el nombre' });
  const rows = await db.run(
    `INSERT INTO products (bakery_id,name,kind,unit,price,stock,min_stock,category,supplier,presentation,pack_qty,pack_unit,pack_price,cost,uso_qty,perdida_qty)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [req.bakeryId, p.name, p.kind, p.unit, p.price, p.stock, p.min_stock,
     p.category, p.supplier, p.presentation, p.pack_qty, p.pack_unit,
     p.pack_price, p.cost, p.uso_qty, p.perdida_qty]);
  res.json({ id: rows[0].id });
}));
app.put('/api/products/:id', auth, wrap(async (req, res) => {
  const cur = (await db.run('SELECT * FROM products WHERE id=? AND bakery_id=?',
    [Number(req.params.id), req.bakeryId]))[0];
  if (!cur) return res.status(404).json({ error: 'No encontrado' });
  const p = productFields(req.body || {}, cur);
  if (!p.name) return res.status(400).json({ error: 'Falta el nombre' });
  await db.run(
    `UPDATE products SET name=?,kind=?,unit=?,price=?,stock=?,min_stock=?,
       category=?,supplier=?,presentation=?,pack_qty=?,pack_unit=?,
       pack_price=?,cost=?,uso_qty=?,perdida_qty=? WHERE id=? AND bakery_id=?`,
    [p.name, p.kind, p.unit, p.price, p.stock, p.min_stock, p.category,
     p.supplier, p.presentation, p.pack_qty, p.pack_unit, p.pack_price,
     p.cost, p.uso_qty, p.perdida_qty, Number(req.params.id), req.bakeryId]);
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
  await db.run('DELETE FROM insumo_purchases WHERE product_id=? AND bakery_id=?',
    [id, req.bakeryId]);
  await db.run('DELETE FROM products WHERE id=? AND bakery_id=?', [id, req.bakeryId]);
  res.json({ ok: true });
}));

// Inventario simple: Materia prima y Productos de venta, cada uno
// agregado a mano con cantidad, unidad libre y mínimo. La alerta
// «Por agotarse» solo existe cuando algo llega a su mínimo.
async function inventarioData(bakeryId) {
  const products = await enrichedProducts(bakeryId);
  const purchases = await db.run(
    `SELECT ip.*, p.name AS insumo_name, p.unit AS insumo_unit
     FROM insumo_purchases ip JOIN products p ON p.id = ip.product_id
     WHERE ip.bakery_id=? ORDER BY ip.created DESC, ip.id DESC LIMIT 100`,
    [bakeryId]);
  const materia = products.filter(isMateriaPrima);
  return {
    materia_prima: materia,
    productos_venta: products.filter(isProductoVenta),
    insumos: materia,
    low_stock: lowStockItems(products),
    purchases,
  };
}
app.get('/api/inventario', auth, wrap(async (req, res) => {
  res.json(await inventarioData(req.bakeryId));
}));
app.get('/api/insumos', auth, wrap(async (req, res) => {
  res.json(await inventarioData(req.bakeryId));
}));
app.post('/api/insumos/:id/entrada', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const insumo = (await db.run(
    'SELECT * FROM products WHERE id=? AND bakery_id=?', 
    [id, req.bakeryId]))[0];
  if (!insumo || !isInventario(insumo))
    return res.status(404).json({ error: 'Insumo no encontrado' });
  const qty = +req.body.qty || 0;
  if (!(qty > 0)) return res.status(400).json({ error: 'Escribe la cantidad que entró' });
  const supplier = String(req.body.supplier || '').trim();
  await db.run(
    `INSERT INTO insumo_purchases (bakery_id,product_id,qty,supplier,cost,date,created)
     VALUES (?,?,?,?,?,?,?)`,
    [req.bakeryId, id, qty, supplier, Math.max(0, +req.body.cost || 0),
     String(req.body.date || now().slice(0, 10)), now()]);
  await db.run('UPDATE products SET stock = stock + ? WHERE id=? AND bakery_id=?',
    [qty, id, req.bakeryId]);
  if (supplier)
    await db.run('UPDATE products SET supplier=? WHERE id=? AND bakery_id=?',
      [supplier, id, req.bakeryId]);
  const updated = (await enrichedProducts(req.bakeryId)).find(p => p.id === id);
  res.json({ ok: true, insumo: updated });
}));
app.delete('/api/insumos/compras/:id', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const compra = (await db.run(
    'SELECT * FROM insumo_purchases WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]))[0];
  if (!compra) return res.status(404).json({ error: 'Compra no encontrada' });
  await db.run('UPDATE products SET stock = stock - ? WHERE id=? AND bakery_id=?',
    [compra.qty, compra.product_id, req.bakeryId]);
  await db.run('DELETE FROM insumo_purchases WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]);
  res.json({ ok: true });
}));

// ---------- Cálculo de costo ----------
// El dueño pone el producto, cuánto le cuesta y el porcentaje de
// ganancia que quiere obtener; el precio de venta sale solo:
// costo × (1 + %/100). Sin cifras precargadas.
const round2 = n => Math.round(n * 100) / 100;
function calcFields(b, cur = {}) {
  const pick = (k, dflt) => b[k] === undefined ? (cur[k] ?? dflt) : b[k];
  const category = String(pick('category', '') || '').trim();
  return {
    name: String(pick('name', '') || '').trim(),
    category: MENU_CATEGORIES.includes(category) ? category : 'Panadería',
    cost: Math.max(0, +pick('cost', 0) || 0),
    gain_pct: Math.max(0, +pick('gain_pct', 0) || 0),
  };
}
async function enrichedCalcs(bakeryId) {
  const bakery = await getBakery(bakeryId);
  const rates = effectiveRates(bakery);
  const rows = await db.run(
    'SELECT * FROM cost_calcs WHERE bakery_id=? ORDER BY category, name',
    [bakeryId]);
  return rows.map(c => {
    const cost = +c.cost || 0, gainPct = +c.gain_pct || 0;
    const price = round2(cost * (1 + gainPct / 100));
    const gain = round2(price - cost);
    return { ...c, cost, gain_pct: gainPct, price, gain,
      price_bs: price * rates.tasa_bcv, gain_bs: gain * rates.tasa_bcv,
      cost_bs: cost * rates.tasa_bcv };
  });
}
app.get('/api/calculos', auth, wrap(async (req, res) => {
  res.json({ calculos: await enrichedCalcs(req.bakeryId) });
}));
app.post('/api/calculos', auth, wrap(async (req, res) => {
  const c = calcFields(req.body || {});
  if (!c.name) return res.status(400).json({ error: 'Falta el nombre del producto' });
  const rows = await db.run(
    `INSERT INTO cost_calcs (bakery_id,name,category,cost,gain_pct,created)
     VALUES (?,?,?,?,?,?) RETURNING id`,
    [req.bakeryId, c.name, c.category, c.cost, c.gain_pct, now()]);
  const created = (await enrichedCalcs(req.bakeryId))
    .find(x => x.id === rows[0].id);
  res.json({ id: rows[0].id, calculo: created });
}));
app.put('/api/calculos/:id', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const cur = (await db.run(
    'SELECT * FROM cost_calcs WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]))[0];
  if (!cur) return res.status(404).json({ error: 'No encontrado' });
  const c = calcFields(req.body || {}, cur);
  if (!c.name) return res.status(400).json({ error: 'Falta el nombre del producto' });
  await db.run(
    `UPDATE cost_calcs SET name=?,category=?,cost=?,gain_pct=?
     WHERE id=? AND bakery_id=?`,
    [c.name, c.category, c.cost, c.gain_pct, id, req.bakeryId]);
  const updated = (await enrichedCalcs(req.bakeryId)).find(x => x.id === id);
  res.json({ ok: true, calculo: updated });
}));
app.delete('/api/calculos/:id', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const owned = await db.run(
    'SELECT id FROM cost_calcs WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]);
  if (!owned.length) return res.status(404).json({ error: 'No encontrado' });
  await db.run('DELETE FROM cost_calcs WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]);
  res.json({ ok: true });
}));
// Usar como precio: pone el precio calculado en el producto de
// Productos con el mismo nombre; si no existe, lo crea ahí.
app.post('/api/calculos/:id/usar-precio', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const calc = (await enrichedCalcs(req.bakeryId)).find(x => x.id === id);
  if (!calc) return res.status(404).json({ error: 'No encontrado' });
  const products = await db.run(
    'SELECT * FROM products WHERE bakery_id=?', [req.bakeryId]);
  const match = products.find(p => isSellable(p) &&
    p.name.trim().toLowerCase() === calc.name.trim().toLowerCase());
  if (match) {
    await db.run('UPDATE products SET price=? WHERE id=? AND bakery_id=?',
      [calc.price, match.id, req.bakeryId]);
    return res.json({ ok: true, product_id: match.id, created: false,
      price: calc.price });
  }
  const kind = calc.category === 'Víveres' ? 'vivere' : 'producto';
  const rows = await db.run(
    `INSERT INTO products (bakery_id,name,kind,unit,price,stock,min_stock,category)
     VALUES (?,?,?,?,?,?,?,?) RETURNING id`,
    [req.bakeryId, calc.name, kind, 'unidad', calc.price, 0, 0, calc.category]);
  res.json({ ok: true, product_id: rows[0].id, created: true,
    price: calc.price });
}));

// ---------- Inventario de Insumos: ficha técnica de costeo ----------
// Misma estructura y fórmulas del archivo de fichas técnicas:
// Mapa de compra · Preelaborado · Producto final · Índice de
// productos · Gastos operativos.
const MAPA_CATEGORIAS = ['LÁCTEOS Y HUEVOS', 'CARNES ROJAS Y BLANCAS',
  'PESCADOS Y MARISCOS', 'FRUTAS Y VEGETALES', 'GRANOS Y CEREALES',
  'ACEITES, GRASAS Y VINAGRES', 'ESPECIAS Y CONDIMENTOS',
  'SALSAS Y ADEREZOS ENVASADOS', 'AZÚCARES Y EDULCORANTES',
  'PROCESADOS', 'PRE-ELABORADO', 'BEBIDAS (NO ALCOHÓLICAS)',
  'BEBIDAS ALCOHÓLICAS', 'ENVASES Y DESECHABLES', 'LIMPIEZA Y SANITIZACIÓN'];
const OPEX_GRUPOS = [
  ['NOMINA/SALARIOS', ['DUEÑOS', 'COLABORADORES', 'BONOS', 'ALIMENTACION']],
  ['ARRENDAMIENTO', ['RENTA', 'REPARACIONES', 'CONDOMINIO', 'SEGURIDAD']],
  ['SERVICIOS', ['GAS', 'AGUA', 'ELECTRICIDAD', 'INTERNET', 'TRANSPORTE',
    'SISTEMA POS', 'PUNTO DE VENTA']],
  ['PRESTADORES DE SERVICIO', ['GUANTES', 'PAÑOS', 'LIMPIEZA']],
  ['IMPUESTOS / CARGOS', ['PERMISOS Y SOLVENCIAS', '', '']],
  ['FINANCIEROS', ['PRESTAMO', 'TARJETA DE CREDITO', 'CREDITO BANCARIO']],
  ['UTENSILIOS/ DESECHABLES', ['BANDEJAS', 'SERVILLETAS', 'BOLSA EMPAQUE',
    'ACEITE FREIR']],
];
// Mapa de compra: precio unitario = precio de compra / cantidad;
// limpio = unidad de uso − pérdida; % pérdida = pérdida / unidad de
// uso; precio final = precio unitario × (1 + % pérdida);
// factor de rendimiento = 1 − % pérdida.
function mapaCalc(p) {
  const precioUnitario = +p.pack_qty > 0 ? p.pack_price / p.pack_qty : 0;
  const uso = +p.uso_qty || 0, perdida = +p.perdida_qty || 0;
  const pctPerdida = uso > 0 ? perdida / uso : 0;
  return { ...p, precio_unitario: precioUnitario, limpio: uso - perdida,
    pct_perdida: pctPerdida,
    precio_final: precioUnitario * (1 + pctPerdida),
    factor: 1 - pctPerdida };
}
async function fichaData(bakeryId) {
  const all = await enrichedProducts(bakeryId);
  const mapa = all.filter(isInsumo).map(mapaCalc);
  const fichas = await db.run(
    'SELECT * FROM fichas WHERE bakery_id=? ORDER BY kind, name', [bakeryId]);
  const items = fichas.length ? await db.run(
    `SELECT fi.* FROM ficha_items fi JOIN fichas f ON f.id=fi.ficha_id
     WHERE f.bakery_id=?`, [bakeryId]) : [];
  const calc = {};
  // Preelaborado: costo de producción = precio final × cantidad;
  // subtotal, pérdida %, total, costo por unidad = total / producida.
  for (const f of fichas.filter(x => x.kind === 'preelaborado')) {
    const its = items.filter(i => i.ficha_id === f.id).map(i => {
      const src = mapa.find(m => m.id === i.source_id);
      const precio = src ? src.precio_final : 0;
      return { ...i, nombre: src ? src.name : '(eliminado)',
        precio_unitario: precio, costo: precio * (+i.qty || 0) };
    });
    const subtotal = its.reduce((s, i) => s + i.costo, 0);
    const perdida = subtotal * ((+f.perdida_pct || 0) / 100);
    const total = subtotal + perdida;
    const cant = +f.cantidad_producida || 0;
    calc[f.id] = { ...f, items: its, subtotal, perdida_monto: perdida,
      total, costo_unidad: cant > 0 ? total / cant : 0 };
  }
  const opex = await opexData(bakeryId);
  // Producto final: igual + meta CMV, precio sugerido = costo por
  // unidad / meta, CMV actual, utilidad bruta, margen de
  // contribución y semáforo (verde ≤35%, amarillo 36–39%, rojo ≥40%).
  for (const f of fichas.filter(x => x.kind === 'final')) {
    const its = items.filter(i => i.ficha_id === f.id).map(i => {
      let nombre = '(eliminado)', precio = 0;
      if (i.source_type === 'preelaborado' && calc[i.source_id]) {
        nombre = calc[i.source_id].name;
        precio = calc[i.source_id].costo_unidad;
      } else {
        const src = mapa.find(m => m.id === i.source_id);
        if (src) { nombre = src.name; precio = src.precio_final; }
      }
      return { ...i, nombre, precio_unitario: precio,
        costo: precio * (+i.qty || 0) };
    });
    const subtotal = its.reduce((s, i) => s + i.costo, 0);
    const perdida = subtotal * ((+f.perdida_pct || 0) / 100);
    const total = subtotal + perdida;
    const cant = +f.cantidad_producida > 0 ? +f.cantidad_producida : 1;
    const costoUnidad = total / cant;
    const meta = (+f.meta_cmv_pct || 0) / 100;
    const precio = +f.precio_menu || 0;
    const cmv = precio > 0 ? costoUnidad / precio : 0;
    for (const i of its) i.cmv = precio > 0 ? (i.costo / cant) / precio : 0;
    const utilidad = precio - costoUnidad;
    const margen = precio > 0 ? utilidad / precio : 0;
    calc[f.id] = { ...f, items: its, subtotal, perdida_monto: perdida,
      total, costo_unidad: costoUnidad,
      precio_sugerido: meta > 0 ? costoUnidad / meta : 0,
      cmv_actual: cmv, utilidad_bruta: utilidad, margen_contribucion: margen,
      semaforo: !precio ? '' : cmv <= 0.35 ? 'verde'
        : cmv < 0.40 ? 'amarillo' : 'rojo',
      gastos_operativos_pct: opex.pct_total,
      ganancia_neta_pct: margen - opex.pct_total };
  }
  const preelaborados = fichas.filter(f => f.kind === 'preelaborado')
    .map(f => calc[f.id]);
  const finales = fichas.filter(f => f.kind === 'final').map(f => calc[f.id]);
  const avg = a => { const v = a.filter(x => x !== 0);
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0; };
  return { mapa, mapa_categorias: MAPA_CATEGORIAS, preelaborados, finales,
    indice: { productos: finales, preelaborados,
      mc_promedio: avg(finales.map(f => f.margen_contribucion)),
      overall_cmv: avg(finales.map(f => f.cmv_actual)) },
    opex };
}
async function opexData(bakeryId) {
  let rows = await db.run('SELECT * FROM opex WHERE bakery_id=? ORDER BY id',
    [bakeryId]);
  if (!rows.length) {
    for (const [grupo, conceptos] of OPEX_GRUPOS)
      for (const concepto of conceptos)
        await db.run('INSERT INTO opex (bakery_id,grupo,concepto,monto) VALUES (?,?,?,0)',
          [bakeryId, grupo, concepto]);
    rows = await db.run('SELECT * FROM opex WHERE bakery_id=? ORDER BY id',
      [bakeryId]);
  }
  let bk = (await db.run(
    'SELECT opex_venta_neta, opex_promedio_semanal, opex_promedio_diario, opex_venta_corregida FROM bakeries WHERE id=?',
    [bakeryId]))[0] || {};
  // La venta neta arrancaba con un valor de plantilla; una sola vez
  // se deja vacía para que la escriba el dueño.
  if (!bk.opex_venta_corregida) {
    if (+bk.opex_venta_neta === 1000) {
      await db.run('UPDATE bakeries SET opex_venta_neta=0 WHERE id=?', [bakeryId]);
      bk = { ...bk, opex_venta_neta: 0 };
    }
    await db.run('UPDATE bakeries SET opex_venta_corregida=1 WHERE id=?',
      [bakeryId]);
  }
  const ventaNeta = +bk.opex_venta_neta || 0;
  const norm = t => String(t || '').toUpperCase().replace('Ó', 'O')
    .replace('Á', 'A').replace('É', 'E').replace('Í', 'I').replace('Ú', 'U');
  const grupos = OPEX_GRUPOS.map(([grupo, conceptos]) => {
    const delGrupo = rows.filter(r => norm(r.grupo) === norm(grupo));
    const items = conceptos.map((concepto, idx) => {
      const row = delGrupo.find(r => norm(r.concepto) === norm(concepto)) ||
        delGrupo[idx] || { id: 0, monto: 0 };
      return { id: row.id, grupo, concepto, monto: +row.monto || 0,
        pct: ventaNeta > 0 ? (+row.monto || 0) / ventaNeta : 0 };
    });
    const total = items.reduce((sum, i) => sum + i.monto, 0);
    return { grupo, items, total, pct: ventaNeta > 0 ? total / ventaNeta : 0 };
  });
  const total = grupos.reduce((sum, g) => sum + g.total, 0);
  return { grupos, total, venta_neta: ventaNeta,
    promedio_semanal: +bk.opex_promedio_semanal || 0,
    promedio_diario: +bk.opex_promedio_diario || 0,
    pct_total: ventaNeta > 0 ? total / ventaNeta : 0 };
}
app.get('/api/ficha', auth, wrap(async (req, res) => {
  res.json(await fichaData(req.bakeryId));
}));
async function saveFicha(req, res, id) {
  const b = req.body || {};
  const kind = b.kind === 'preelaborado' ? 'preelaborado' : 'final';
  const name = String(b.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Falta el nombre' });
  const fields = [kind, name, String(b.category || '').trim(),
    String(b.description || ''),
    b.perdida_pct === undefined ? (kind === 'preelaborado' ? 3 : 5)
      : Math.max(0, +b.perdida_pct || 0),
    Math.max(0, +b.cantidad_producida || 0),
    String(b.unidad_producida || 'unidad').trim() || 'unidad',
    Math.max(0, +b.meta_cmv_pct || 0), Math.max(0, +b.precio_menu || 0),
    b.terminado === 'SI' ? 'SI' : 'NO'];
  let fichaId = id;
  if (id) {
    const owned = await db.run('SELECT id FROM fichas WHERE id=? AND bakery_id=?',
      [id, req.bakeryId]);
    if (!owned.length) return res.status(404).json({ error: 'No encontrada' });
    await db.run(`UPDATE fichas SET kind=?,name=?,category=?,description=?,
      perdida_pct=?,cantidad_producida=?,unidad_producida=?,meta_cmv_pct=?,
      precio_menu=?,terminado=? WHERE id=? AND bakery_id=?`,
      [...fields, id, req.bakeryId]);
    await db.run('DELETE FROM ficha_items WHERE ficha_id=?', [id]);
  } else {
    const rows = await db.run(`INSERT INTO fichas (bakery_id,kind,name,category,
      description,perdida_pct,cantidad_producida,unidad_producida,meta_cmv_pct,
      precio_menu,terminado,created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
      [req.bakeryId, ...fields, now()]);
    fichaId = rows[0].id;
  }
  for (const i of (Array.isArray(b.items) ? b.items : [])) {
    if (!(+i.qty > 0) || !Number(i.source_id)) continue;
    // La materia prima tiene que ser de este negocio.
    if (i.source_type === 'preelaborado') {
      const ok = await db.run(
        "SELECT id FROM fichas WHERE id=? AND bakery_id=? AND kind='preelaborado'",
        [Number(i.source_id), req.bakeryId]);
      if (!ok.length) continue;
    } else {
      const ok = await db.run(
        "SELECT id FROM products WHERE id=? AND bakery_id=? AND kind IN ('ingrediente','preelaborado')",
        [Number(i.source_id), req.bakeryId]);
      if (!ok.length) continue;
    }
    await db.run(`INSERT INTO ficha_items (ficha_id,source_type,source_id,qty,unit)
      VALUES (?,?,?,?,?)`, [fichaId,
      i.source_type === 'preelaborado' ? 'preelaborado' : 'mapa',
      Number(i.source_id), +i.qty, String(i.unit || '')]);
  }
  const data = await fichaData(req.bakeryId);
  const ficha = [...data.preelaborados, ...data.finales]
    .find(f => f.id === fichaId);
  res.json({ id: fichaId, ficha });
}
app.post('/api/ficha', auth, wrap((req, res) => saveFicha(req, res, null)));
app.put('/api/ficha/:id', auth, wrap((req, res) =>
  saveFicha(req, res, Number(req.params.id))));
app.delete('/api/ficha/:id', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const owned = await db.run('SELECT id FROM fichas WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]);
  if (!owned.length) return res.status(404).json({ error: 'No encontrada' });
  await db.run('DELETE FROM ficha_items WHERE ficha_id=?', [id]);
  await db.run('DELETE FROM fichas WHERE id=? AND bakery_id=?', [id, req.bakeryId]);
  res.json({ ok: true });
}));
app.put('/api/opex', auth, wrap(async (req, res) => {
  const b = req.body || {};
  await opexData(req.bakeryId); // crea las filas si faltan
  for (const i of (Array.isArray(b.items) ? b.items : []))
    await db.run('UPDATE opex SET monto=? WHERE id=? AND bakery_id=?',
      [Math.max(0, +i.monto || 0), Number(i.id), req.bakeryId]);
  if (b.venta_neta !== undefined)
    await db.run('UPDATE bakeries SET opex_venta_neta=? WHERE id=?',
      [Math.max(0, +b.venta_neta || 0), req.bakeryId]);
  if (b.promedio_semanal !== undefined)
    await db.run('UPDATE bakeries SET opex_promedio_semanal=? WHERE id=?',
      [Math.max(0, +b.promedio_semanal || 0), req.bakeryId]);
  if (b.promedio_diario !== undefined)
    await db.run('UPDATE bakeries SET opex_promedio_diario=? WHERE id=?',
      [Math.max(0, +b.promedio_diario || 0), req.bakeryId]);
  res.json({ opex: await opexData(req.bakeryId) });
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

const TURNOS = ['mañana', 'tarde', 'noche'];
const PAYMENT_METHODS = ['Pago móvil', 'Transferencia',
  'Pago directo en la panadería'];
function orderError(o) {
  if (!PAYMENT_METHODS.includes(String(o.payment_method || '')))
    return 'Elige cómo vas a pagar: Pago móvil, Transferencia o Pago directo en la panadería';
  if (!TURNOS.includes(String(o.date || o.turno || '').toLowerCase()))
    return 'Elige mañana, tarde o noche';
  if (o.fulfillment === 'delivery' && !String(o.address || '').trim())
    return 'Falta la dirección de entrega';
  if (o.fulfillment === 'delivery' && !String(o.phone || '').trim())
    return 'Falta el número celular';
  return null;
}
app.post('/api/orders', auth, wrap(async (req, res) => {
  const o = req.body || {};
  if (!o.customer_name || !Array.isArray(o.items) || !o.items.length)
    return res.status(400).json({ error: 'Falta cliente o productos' });
  const err = orderError(o);
  if (err) return res.status(400).json({ error: err });
  o.date = String(o.date || o.turno).toLowerCase();
  const total = o.items.reduce((s, i) => s + i.qty * i.price, 0);
  const rows = await db.run(
    `INSERT INTO orders (bakery_id,customer_name,phone,fulfillment,address,date,time,notes,total,source,created,payment_method)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [req.bakeryId, o.customer_name, o.phone || '', o.fulfillment || 'retiro',
     o.address || '', o.date || '', o.time || '', o.notes || '', total, 'manual', now(),
     o.payment_method]);
  for (const i of o.items)
    await db.run('INSERT INTO order_items (order_id,product_id,product_name,qty,price) VALUES (?,?,?,?,?)',
      [rows[0].id, i.product_id ? Number(i.product_id) : null, i.name, i.qty, i.price]);
  const warnings = await deductStock(
    { id: rows[0].id, bakery_id: req.bakeryId });
  res.json({ id: rows[0].id, warnings });
}));

// Al confirmar el pedido (una sola vez) se descuenta el stock de
// cada producto de venta, para que la alerta de mínimo se sincronice
// sola. Si no alcanza, avisa y queda el faltante a la vista.
async function deductStock(order) {
  const warnings = [];
  const items = await db.run('SELECT * FROM order_items WHERE order_id=?', [order.id]);
  for (const item of items) {
    let prod = null;
    if (item.product_id)
      prod = (await db.run('SELECT * FROM products WHERE id=? AND bakery_id=?',
        [item.product_id, order.bakery_id]))[0];
    if (!prod)
      prod = (await db.run(
        'SELECT * FROM products WHERE bakery_id=? AND lower(name)=lower(?)',
        [order.bakery_id, item.product_name]))[0];
    if (!prod || !isSellable(prod)) continue;
    if (prod.stock < item.qty)
      warnings.push(`Falta ${prod.name}: hay ${prod.stock}, se necesitan ${item.qty}`);
    await db.run('UPDATE products SET stock = stock - ? WHERE id=?',
      [item.qty, prod.id]);
    prod.stock -= item.qty;
  }
  await db.run('UPDATE orders SET stock_deducted=1 WHERE id=?', [order.id]);
  return warnings;
}
async function restoreStock(order) {
  if (!order.stock_deducted) return;
  const items = await db.run('SELECT * FROM order_items WHERE order_id=?', [order.id]);
  for (const item of items) {
    let prod = null;
    if (item.product_id)
      prod = (await db.run('SELECT * FROM products WHERE id=? AND bakery_id=?',
        [item.product_id, order.bakery_id]))[0];
    if (!prod)
      prod = (await db.run(
        'SELECT * FROM products WHERE bakery_id=? AND lower(name)=lower(?)',
        [order.bakery_id, item.product_name]))[0];
    if (!prod || !isSellable(prod)) continue;
    await db.run('UPDATE products SET stock = stock + ? WHERE id=?',
      [item.qty, prod.id]);
  }
  await db.run('UPDATE orders SET stock_deducted=0 WHERE id=?', [order.id]);
}

// El cliente NO recibe mensajes de estado del pedido (en espera,
// horneando, listo, saliendo/entregado). Única excepción pedida por
// DARWIN: cuando la panadería marca la orden como leída, ahí sí se
// le avisa al comprador. Antes de marcarla no sale ningún aviso.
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
      warnings = await deductStock(order);
  }
  if (payment) await db.run('UPDATE orders SET payment=? WHERE id=?', [payment, id]);
  res.json({ ok: true, warnings });
}));

// Marcar pedido como RECIBIDO: SOLO al marcarlo se le avisa al
// comprador (mensaje automático en su chat interno y push si activó
// avisos en su teléfono). Si ya estaba leído, no se duplica el aviso.
app.post('/api/orders/:id/read', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const order = (await db.run('SELECT * FROM orders WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]))[0];
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  if (order.read_at)
    return res.json({ ok: true, read_at: order.read_at, already: true });
  const readAt = now();
  // Actualización condicionada: si otra marca ganó la carrera, no
  // se vuelve a notificar.
  const upd = await db.run(
    "UPDATE orders SET read_at=? WHERE id=? AND bakery_id=? AND " +
    "(read_at='' OR read_at IS NULL) RETURNING id",
    [readAt, id, req.bakeryId]);
  if (!upd.length) {
    const again = (await db.run('SELECT read_at FROM orders WHERE id=?',
      [id]))[0];
    return res.json({ ok: true, read_at: again ? again.read_at : readAt,
      already: true });
  }
  const items = await db.run(
    'SELECT * FROM order_items WHERE order_id=?', [id]);
  const resumen = items.map(i => i.qty + ' × ' + i.product_name).join(', ');
  const bk = await getBakery(req.bakeryId);
  const bakeryName = bk ? bk.name : 'La panadería';
  const text = 'Tu pedido fue recibido por ' + bakeryName + '.' +
    (resumen ? ' (' + resumen + ' · $' + Number(order.total).toFixed(2) + ')' : '');
  // Conversación del comprador: la enlazada al pedido; si es un
  // pedido viejo sin enlace, la conversación con su mismo nombre.
  let conv = null;
  if (order.conversation_id)
    conv = (await db.run(
      'SELECT * FROM conversations WHERE id=? AND bakery_id=?',
      [order.conversation_id, req.bakeryId]))[0] || null;
  if (!conv)
    conv = (await db.run(
      'SELECT * FROM conversations WHERE bakery_id=? AND lower(customer_name)=lower(?) ORDER BY id DESC',
      [req.bakeryId, order.customer_name]))[0] || null;
  if (!conv) {
    const token = crypto.randomBytes(18).toString('hex');
    const ins = await db.run(
      'INSERT INTO conversations (bakery_id,order_id,customer_name,created,token) VALUES (?,?,?,?,?) RETURNING id',
      [req.bakeryId, id, order.customer_name, now(), token]);
    conv = { id: ins[0].id, token };
  }
  await db.run(
    'UPDATE orders SET conversation_id=? WHERE id=?', [conv.id, id]);
  await db.run(
    'INSERT INTO messages (conversation_id,sender,text,created) VALUES (?,?,?,?)',
    [conv.id, 'panaderia', text, now()]);
  notifyCustomerPush(conv.id, {
    title: bakeryName,
    body: text.slice(0, 180),
    url: bk && bk.slug ? '/p/' + bk.slug : '/',
    tag: 'pedido-recibido-' + id,
  });
  res.json({ ok: true, read_at: readAt, notified: true });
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
  if (o.payment_method !== undefined &&
      !PAYMENT_METHODS.includes(String(o.payment_method)))
    return res.status(400).json({ error: 'Medio de pago no válido' });
  await db.run(
    `UPDATE orders SET customer_name=?,phone=?,fulfillment=?,address=?,date=?,time=?,
       notes=?,total=?,payment_method=? WHERE id=?`,
    [o.customer_name ?? order.customer_name, o.phone ?? order.phone,
     o.fulfillment ?? order.fulfillment, o.address ?? order.address,
     o.date ?? order.date, o.time ?? order.time, o.notes ?? order.notes, total,
     o.payment_method ?? order.payment_method ?? '', id]);
  if (items) {
    await restoreStock(order);
    await db.run('DELETE FROM order_items WHERE order_id=?', [id]);
    for (const i of items)
      await db.run('INSERT INTO order_items (order_id,product_id,product_name,qty,price) VALUES (?,?,?,?,?)',
        [id, i.product_id ? Number(i.product_id) : null, i.name, +i.qty || 0, +i.price || 0]);
    await deductStock({ id, bakery_id: req.bakeryId });
  }
  res.json({ ok: true, total });
}));

app.delete('/api/orders/:id', auth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const order = (await db.run('SELECT * FROM orders WHERE id=? AND bakery_id=?',
    [id, req.bakeryId]))[0];
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  await restoreStock(order);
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
  const products = await enrichedProducts(req.bakeryId);
  const low = lowStockItems(products);
  res.json({
    low_stock_ids: low.map(p => p.id),
    low_stock: low.map(p => ({ id: p.id, name: p.name,
      stock: p.stock, unit: p.unit, min_stock: p.min_stock })),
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
  const text = String(req.body.text || '').trim().slice(0, 500);
  if (!text) return res.status(400).json({ error: 'Escribe un mensaje' });
  await db.run('INSERT INTO messages (conversation_id,sender,text,created) VALUES (?,?,?,?)',
    [Number(req.params.id), 'panaderia', text, now()]);
  const bk = await getBakery(req.bakeryId);
  notifyCustomerPush(Number(req.params.id), {
    title: bk ? bk.name : 'Panadería',
    body: text.slice(0, 180),
    url: bk && bk.slug ? '/p/' + bk.slug : '/',
    tag: 'chat-' + req.params.id,
  });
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
  const products = await enrichedProducts(req.bakeryId);
  const weekAgo = Date.now() - 7 * 864e5;
  res.json({
    today_orders: orders.filter(o => String(o.created).slice(0, 10) === today && o.status !== 'entregado'),
    upcoming: orders.filter(o => o.status !== 'entregado').slice(0, 5),
    production: orders.filter(o => ['pendiente', 'horneando'].includes(o.status))
      .flatMap(o => o.items)
      .reduce((acc, i) => { acc[i.product_name] = (acc[i.product_name] || 0) + i.qty; return acc; }, {}),
    low_stock: lowStockItems(products),
    low_stock_count: lowStockItems(products).length,
    today_sales: orders.filter(o => String(o.created).slice(0, 10) === today)
      .reduce((s2, o) => s2 + o.total, 0),
    today_orders_count: orders.filter(o => String(o.created).slice(0, 10) === today).length,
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
    .map(p => ({ id: p.id, name: p.name, presentation: p.presentation,
                 price: p.price, unit: p.unit,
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
  const err = orderError(o);
  if (err) return res.status(400).json({ error: err });
  o.date = String(o.date || o.turno).toLowerCase();
  // Precios siempre desde la base de datos, nunca desde el cliente
  const catalog = await enrichedProducts(bakeryId);
  const items = [];
  for (const i of o.items) {
    const p = catalog.find(x => x.id === Number(i.product_id) &&
      (x.kind === 'producto' || x.kind === 'vivere') && x.price > 0);
    if (!p) return res.status(400).json({ error: 'Producto no válido' });
    items.push({ name: p.presentation ? p.name + ' (' + p.presentation + ')' : p.name, qty: Math.max(1, +i.qty || 1), price: p.price });
  }
  const total = items.reduce((s, i) => s + i.qty * i.price, 0);
  const token = crypto.randomBytes(18).toString('hex');
  const orderRows = await db.run(
    `INSERT INTO orders (bakery_id,customer_name,phone,fulfillment,address,date,time,notes,total,source,created,token,payment_method)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [bakeryId, o.customer_name, o.phone || '', o.fulfillment || 'retiro',
     o.address || '', o.date || '', o.time || '', o.notes || '', total, 'chat', now(), token,
     o.payment_method]);
  const orderId = orderRows[0].id;
  const itemIds = o.items.map(i => Number(i.product_id));
  for (let k = 0; k < items.length; k++)
    await db.run('INSERT INTO order_items (order_id,product_id,product_name,qty,price) VALUES (?,?,?,?,?)',
      [orderId, itemIds[k], items[k].name, items[k].qty, items[k].price]);
  const warnings = await deductStock({ id: orderId, bakery_id: bakeryId });
  // Cliente
  const existing = await db.run(
    'SELECT id FROM customers WHERE bakery_id=? AND lower(name)=lower(?)',
    [bakeryId, o.customer_name]);
  if (!existing.length)
    await db.run('INSERT INTO customers (bakery_id,name,phone,address,created) VALUES (?,?,?,?,?)',
      [bakeryId, o.customer_name, o.phone || '', o.address || '', now()]);
  // Conversación del comprador enlazada al pedido (sin mensajes
  // todavía): sirve para avisarle SOLO cuando la panadería marque
  // la orden como recibida. Al llegar el pedido no se le avisa nada.
  let conv = await chatConversation(bakeryId, o.chat_token);
  if (!conv) {
    const chatToken = crypto.randomBytes(18).toString('hex');
    const ins = await db.run(
      'INSERT INTO conversations (bakery_id,order_id,customer_name,created,token) VALUES (?,?,?,?,?) RETURNING id',
      [bakeryId, orderId, o.customer_name, now(), chatToken]);
    conv = { id: ins[0].id, token: chatToken };
  } else {
    await db.run('UPDATE conversations SET order_id=? WHERE id=?',
      [orderId, conv.id]);
  }
  await db.run('UPDATE orders SET conversation_id=? WHERE id=?',
    [conv.id, orderId]);
  const bk = await getBakery(bakeryId);
  const rate = effectiveRates(bk).tasa_bcv;
  notifyBakeryPush(bakeryId, {
    title: 'Pedido nuevo — ' + (bk ? bk.name : 'Panadería'),
    body: (o.customer_name + ' · ' +
      items.map(i => i.qty + ' × ' + i.name).join(', ') +
      ' · $' + total.toFixed(2)).slice(0, 180),
    url: '/', tag: 'pedido-' + orderId,
  });
  res.json({ ok: true, order_id: orderId, total, total_bs: total * rate, rate, token,
    chat_token: conv.token,
    payment_method: o.payment_method, warnings });
}));

// ---------- Público: chat del cliente (página aparte) ----------
// Conversación separada del pedido: el cliente la abre en su propia
// pantalla, regresa al menú y la conversación queda guardada con un
// token en su teléfono. La panadería responde desde la pestaña Chat.
async function chatBakery(slug) {
  const rows = await db.run('SELECT id FROM bakeries WHERE slug=?', [slug]);
  return rows.length ? rows[0].id : null;
}
async function chatConversation(bakeryId, token) {
  if (!token) return null;
  const rows = await db.run(
    'SELECT * FROM conversations WHERE bakery_id=? AND token=?',
    [bakeryId, String(token)]);
  return rows.length ? rows[0] : null;
}
async function chatMessages(convId) {
  return (await db.run(
    'SELECT id,sender,text,created FROM messages WHERE conversation_id=? ORDER BY id',
    [convId])).filter(m => !(m.sender === 'panaderia' && isStatusText(m.text)));
}
// Abrir/recuperar la conversación (sin crearla hasta el primer mensaje
// si solo se consulta con token válido ya existente).
app.get('/api/public/:slug/chat', wrap(async (req, res) => {
  const bakeryId = await chatBakery(req.params.slug);
  if (!bakeryId) return res.status(404).json({ error: 'Panadería no encontrada' });
  const conv = await chatConversation(bakeryId, req.query.token);
  if (!conv) return res.json({ token: '', messages: [] });
  res.json({ token: conv.token, customer_name: conv.customer_name,
    messages: await chatMessages(conv.id) });
}));
app.post('/api/public/:slug/chat', wrap(async (req, res) => {
  const bakeryId = await chatBakery(req.params.slug);
  if (!bakeryId) return res.status(404).json({ error: 'Panadería no encontrada' });
  const text = String((req.body || {}).text || '').trim().slice(0, 500);
  if (!text) return res.status(400).json({ error: 'Escribe un mensaje' });
  let conv = await chatConversation(bakeryId, (req.body || {}).token);
  if (!conv) {
    const token = crypto.randomBytes(18).toString('hex');
    const name = String((req.body || {}).customer_name || 'Cliente').slice(0, 80);
    const rows = await db.run(
      'INSERT INTO conversations (bakery_id,order_id,customer_name,created,token) VALUES (?,?,?,?,?) RETURNING id',
      [bakeryId, null, name, now(), token]);
    conv = { id: rows[0].id, token, customer_name: name };
  }
  await db.run('INSERT INTO messages (conversation_id,sender,text,created) VALUES (?,?,?,?)',
    [conv.id, 'cliente', text, now()]);
  const bkChat = await getBakery(bakeryId);
  notifyBakeryPush(bakeryId, {
    title: 'Mensaje nuevo — ' + (bkChat ? bkChat.name : 'Panadería'),
    body: (conv.customer_name + ': ' + text).slice(0, 180),
    url: '/', tag: 'chat-' + conv.id,
  });
  res.json({ ok: true, token: conv.token,
    messages: await chatMessages(conv.id) });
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
    id: '/p/' + req.params.slug,
    start_url: '/p/' + req.params.slug,
    scope: '/p/' + req.params.slug,
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    lang: 'es',
    dir: 'ltr',
    prefer_related_applications: false,
    description: 'Pide en ' + name + ' desde tu teléfono: menú, chat e icono en tu pantalla.',
    categories: ['food', 'shopping'],
    background_color: '#1c1917',
    theme_color: '#1c1917',
    related_applications: [{ platform: 'webapp',
      url: '/p/' + req.params.slug + '/manifest.webmanifest' }],
    screenshots: [
      { src: '/screenshot-narrow.png', sizes: '1080x1920', type: 'image/png',
        form_factor: 'narrow', label: 'Menú de la panadería en el teléfono' },
      { src: '/screenshot-wide.png', sizes: '1920x1080', type: 'image/png',
        form_factor: 'wide', label: 'Panel de la panadería' },
    ],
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
app.get('/p/:slug', wrap(async (req, res) => {
  const slug = /^[a-z0-9-]+$/.test(req.params.slug) ? req.params.slug : '';
  if (!slug) return res.type('html').send(indexHtml);
  const rows = await db.run('SELECT name FROM bakeries WHERE slug=?', [slug]);
  const name = rows.length ? rows[0].name : 'Panadería';
  const safe = name.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  res.type('html').send(indexHtml
    .replace('href="/manifest.webmanifest"',
      `href="/p/${slug}/manifest.webmanifest"`)
    .replace('<title>Panadería</title>', `<title>${safe}</title>`)
    .replace('name="apple-mobile-web-app-title" content="Panadería"',
      `name="apple-mobile-web-app-title" content="${safe}"`));
}));
app.get('/*splat', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'No encontrado' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

initDb().then(async () => {
  await initVapid();
  await loadSavedRate();
  fetchRate();
  setInterval(fetchRate, 3600e3); // tasa BCV del día, revisa cada hora
  app.listen(PORT, () =>
    console.log('Panadería app escuchando en puerto ' + PORT));
});
