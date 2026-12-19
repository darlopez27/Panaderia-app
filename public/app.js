const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let RATE_BCV = 0;
const bsFmt = n => 'Bs ' + Number(n || 0).toLocaleString('es-VE',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = n => '$' + Number(n || 0).toFixed(2) +
  (RATE_BCV > 0 ? ' · ' + bsFmt(Number(n || 0) * RATE_BCV) : '');
const qtyFmt = n => {
  const v = Number(n || 0);
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000);
};
function rateBar(rates) {
  // La fecha es siempre la de hoy en Caracas y avanza cada día; en
  // fin de semana la tasa sigue siendo la vigente del viernes.
  const hoy = new Intl.DateTimeFormat('en-CA',
    { timeZone: 'America/Caracas' }).format(new Date());
  const fmtFecha = iso => iso ? iso.split('-').reverse().join('-') : '';
  if (!rates || !(rates.tasa_bcv > 0))
    return `<div class="rate-bar">Hoy ${fmtFecha(hoy)} · Tasa BCV: actualizando…</div>`;
  const fechaTasa = rates.fecha_tasa || '';
  return `<div class="rate-bar">Hoy ${fmtFecha(hoy)} · ` +
    `<b>$1 = ${bsFmt(rates.tasa_bcv)}</b> BCV oficial` +
    (fechaTasa && fechaTasa !== hoy
      ? ` · tasa vigente del ${fmtFecha(fechaTasa)}` : '') +
    (rates.tasa_variante > 0 ? ` &nbsp;|&nbsp; Variante: ${bsFmt(rates.tasa_variante)}` : '') +
    '</div>';
}
const MENU_CATEGORIES = ['Panadería', 'Pastelería', 'Charcutería', 'Bebidas', 'Víveres'];
const CAT_HINTS = {
  'Panadería': 'Francés · Campesino · Canilla',
  'Pastelería': 'Dulces · Galletas · Tortas',
  'Charcutería': 'Jamón · Queso · Mortadela',
  'Bebidas': 'Refrescos · Maltas · Leche',
  'Víveres': 'Harina PAN · Atún · Mayonesa',
};
// Iconos de línea fina dibujados en SVG.
const line = (body, size = 24, sw = 2.4) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" ` +
  `stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" ` +
  `stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS = {
  hoy: line('<path d="M10 32L32 12l22 20"/><path d="M16 28v24h32V28"/><path d="M26 52V38h12v14"/>'),
  pedidos: line('<rect x="14" y="8" width="36" height="48" rx="4"/><path d="M22 24h20M22 34h20M22 44h12"/>'),
  chat: line('<path d="M12 14h40v30H28L14 56V44h-2z"/>'),
  productos: line('<path d="M10 40q0-16 22-16t22 16q0 8-10 8H20q-10 0-10-8z"/><path d="M22 32l5 7M32 29l5 8M42 32l5 7"/>'),
  insumos: line('<path d="M12 20l20-8 20 8v24l-20 8-20-8z"/><path d="M12 20l20 8 20-8M32 28v24"/>'),
  gear: line('<circle cx="32" cy="32" r="7"/><path d="M32 8v8M32 48v8M8 32h8M48 32h8M15 15l6 6M43 43l6 6M49 15l-6 6M21 43l-6 6"/>', 20),
};
function categoryIcon(cat, size = 46) {
  const art = {
    'Panadería': '<path d="M10 40q0-16 22-16t22 16q0 8-10 8H20q-10 0-10-8z"/><path d="M22 32l5 7M32 29l5 8M42 32l5 7"/><path d="M14 54h36"/>',
    'Pastelería': '<path d="M14 52V36q18-8 36 0v16z"/><path d="M14 36q6 6 12 0t12 0 12 0"/><path d="M32 28V18"/><circle cx="32" cy="14" r="4"/><path d="M10 56h44"/>',
    'Charcutería': '<path d="M10 46L48 20q8 12 2 24L20 54q-10-2-10-8z"/><circle cx="30" cy="38" r="5"/><circle cx="43" cy="31" r="3.5"/>',
    'Bebidas': '<path d="M27 8h10M28 8v8l-4 10v28q0 4 4 4h8q4 0 4-4V26l-4-10V8"/><path d="M24 36h16M24 46h16"/>',
    'Víveres': '<path d="M18 24h28l-3 32H21z"/><path d="M25 24q7-14 14 0"/><path d="M24 38h16M25 47h14"/>',
  };
  return `<span class="cat-icon">${line(art[cat] || art['Víveres'], size, 2)}</span>`;
}
async function api(path, opts = {}) {
  const r = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Error');
  return data;
}
function headerHtml(name, extra = '') {
  return `<header class="top"><h1>${esc(name)}</h1>
    <div class="tagline">Panadería · Pastelería</div>${extra}</header>`;
}

// ============ Alertas: sonido + aviso visual ============
let audioCtx = null;
function beep(times = 2) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    for (let i = 0; i < times; i++) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.25, audioCtx.currentTime + i * 0.35);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + i * 0.35 + 0.3);
      o.connect(g).connect(audioCtx.destination);
      o.start(audioCtx.currentTime + i * 0.35);
      o.stop(audioCtx.currentTime + i * 0.35 + 0.32);
    }
  } catch {}
}
document.addEventListener('pointerdown', () => {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch {}
}, { once: true });
function banner(text) {
  let b = $('#alert-banner');
  if (!b) {
    b = document.createElement('div');
    b.id = 'alert-banner';
    document.body.appendChild(b);
  }
  b.textContent = text;
  b.className = 'show';
  clearTimeout(b._t);
  b._t = setTimeout(() => { b.className = ''; }, 8000);
  b.onclick = () => { b.className = ''; };
}
function notify(title, body) {
  banner(title + (body ? ' — ' + body : ''));
  try {
    if ('Notification' in window && Notification.permission === 'granted')
      new Notification(title, { body, icon: '/icon-192.png' });
  } catch {}
}

// ============ Instalación como icono ============
// Una vez instalada, la opción de instalar desaparece: se detecta por
// modo standalone, el evento appinstalled, las apps relacionadas ya
// instaladas y una marca guardada en el teléfono. El botón se quita
// del documento, no solo se oculta.
let deferredInstall = null;
const installKey = 'app-installed:' + location.pathname;
const isStandalone = () =>
  ['standalone', 'minimal-ui', 'fullscreen'].some(m =>
    matchMedia('(display-mode: ' + m + ')').matches) ||
  navigator.standalone === true;
const installDone = () => {
  try {
    return isStandalone() || localStorage.getItem(installKey) === '1' ||
      localStorage.getItem('app-installed') === '1';
  } catch { return isStandalone(); }
};
function markInstalled() {
  deferredInstall = null;
  try {
    localStorage.setItem(installKey, '1');
    localStorage.setItem('app-installed', '1');
  } catch {}
  const b = $('#install-btn');
  if (b) b.remove();
  const slot = $('#install-slot');
  if (slot) slot.innerHTML = '';
}
function showInstallBtn() {
  const slot = $('#install-slot');
  if (!slot) return;
  if (installDone() || !deferredInstall) { slot.innerHTML = ''; return; }
  if ($('#install-btn')) return;
  const b = document.createElement('button');
  b.className = 'btn ghost small';
  b.id = 'install-btn';
  b.textContent = 'Instalar en mi teléfono';
  b.onclick = async () => {
    if (!deferredInstall) return;
    const promptEvent = deferredInstall;
    deferredInstall = null;
    promptEvent.prompt();
    const choice = await promptEvent.userChoice.catch(() => null);
    if (choice && choice.outcome === 'accepted') markInstalled();
    else showInstallBtn();
  };
  slot.appendChild(b);
}
function checkInstalledRelatedApps() {
  if (installDone()) { markInstalled(); return; }
  if (navigator.getInstalledRelatedApps)
    navigator.getInstalledRelatedApps().then(apps => {
      if (apps && apps.length) markInstalled();
    }).catch(() => {});
}
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  if (installDone()) return;
  deferredInstall = e;
  showInstallBtn();
});
window.addEventListener('appinstalled', markInstalled);
try {
  ['standalone', 'minimal-ui', 'fullscreen'].forEach(m =>
    matchMedia('(display-mode: ' + m + ')').addEventListener('change', e => {
      if (e.matches) markInstalled();
    }));
} catch {}
window.addEventListener('focus', checkInstalledRelatedApps);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkInstalledRelatedApps();
});
checkInstalledRelatedApps();

const slugMatch = location.pathname.match(/^\/p\/([a-z0-9-]+)/);
if (location.pathname === '/restablecer') resetScreen();
else if (slugMatch) customerChat(slugMatch[1]);
else adminApp();

// ============ CLIENTE: menú por categorías y chat de pedidos ============
async function customerChat(slug) {
  let bakery, products, categories, rates;
  try {
    ({ bakery, products, categories, rates } = await api('/api/public/' + slug));
    RATE_BCV = rates ? rates.tasa_bcv : 0;
  } catch {
    app.innerHTML = '<div class="wrap"><div class="card">Panadería no encontrada. Revisa el enlace.</div></div>';
    return;
  }
  document.title = bakery.name;
  const order = { items: [], customer_name: '', phone: '', fulfillment: 'retiro',
    address: '', date: '', time: '', notes: '' };
  const transcript = [];
  let selectedCat = null;
  app.innerHTML = `
    ${headerHtml(bakery.name, '<div class="install-slot" id="install-slot"></div>')}
    ${rateBar(rates)}
    <div class="wrap customer-wrap">
      <h2 style="text-align:center">¿Qué quieres pedir hoy?</h2>
      <div id="menu"></div>
      <div id="cart"></div>
      <div class="chat" id="chat"></div>
      <div id="controls"></div>
    </div>`;
  showInstallBtn();
  checkInstalledRelatedApps();
  const chat = $('#chat'), controls = $('#controls');
  const scroll = () => window.scrollTo(0, document.body.scrollHeight);
  function say(text, who = 'bot') {
    transcript.push({ sender: who === 'bot' ? 'bot' : 'cliente', text });
    const d = document.createElement('div');
    d.className = 'msg ' + (who === 'bot' ? 'bot' : 'me');
    d.textContent = text;
    chat.appendChild(d); scroll();
  }
  function chips(options) {
    controls.innerHTML = '<div class="chips"></div>';
    const box = controls.firstChild;
    options.forEach(([label, fn]) => {
      const b = document.createElement('button');
      b.className = 'chip'; b.textContent = label;
      b.onclick = () => { controls.innerHTML = ''; fn(); };
      box.appendChild(b);
    });
    scroll();
  }
  function askText(placeholder, fn, optional = false, type = 'text') {
    controls.innerHTML = `<div class="chatbar">
      <input id="chat-input" type="${type}" placeholder="${esc(placeholder)}">
      <button class="btn accent" id="chat-send">Enviar</button></div>`;
    const input = $('#chat-input');
    input.focus();
    const go = () => {
      const v = input.value.trim();
      if (!v && !optional) return;
      controls.innerHTML = '';
      fn(v);
    };
    $('#chat-send').onclick = go;
    input.onkeydown = e => { if (e.key === 'Enter') go(); };
    scroll();
  }
  const cartQty = id => {
    const i = order.items.find(x => x.product_id === id);
    return i ? i.qty : 0;
  };
  function renderCart() {
    const box = $('#cart');
    if (!order.items.length) { box.innerHTML = ''; return; }
    const total = order.items.reduce((s, i) => s + i.qty * i.price, 0);
    box.innerHTML = `<div class="card cart-card"><h3>Tu pedido</h3>
      ${order.items.map(i => `<div class="row"><span>${qtyFmt(i.qty)} × ${esc(i.name)}</span>
        <span>${money(i.qty * i.price)}</span></div>`).join('')}
      <div class="row total-row"><b>Total</b><b>${money(total)}</b></div>
      <button class="btn accent block" id="cart-confirm">Confirmar pedido</button></div>`;
    $('#cart-confirm').onclick = () => {
      $('#cart').innerHTML = '';
      $('#menu').innerHTML = '';
      askName();
    };
  }
  function renderMenu() {
    const menu = $('#menu');
    if (!products.length) {
      menu.innerHTML = '<div class="card" style="text-align:center">Todavía no hay productos cargados.</div>';
      return;
    }
    const cats = (categories && categories.length ? categories.map(c => c.name)
      : [...new Set(products.map(p => p.menu_category))]);
    let html = '<div class="menu-grid">' + cats.map(c =>
      `<button class="menu-card ${selectedCat === c ? 'on' : ''}" data-cat="${esc(c)}">
        ${categoryIcon(c)}<b>${esc(c)}</b><small>${esc(CAT_HINTS[c] || '')}</small>
      </button>`).join('') + '</div>';
    if (selectedCat) {
      const list = products.filter(p => p.menu_category === selectedCat);
      html += `<div class="cat-head">${categoryIcon(selectedCat, 34)}<h2>${esc(selectedCat)}</h2></div>
        <div class="grid2">` + list.map(p => `
        <div class="product-card">${categoryIcon(selectedCat, 40)}
          <h3>${esc(p.name)}</h3>
          ${p.presentation ? `<div class="presentation">${esc(p.presentation)}</div>` : ''}
          <div class="price-pill">${p.presentation ? esc(p.presentation) + ' — ' : ''}${money(p.price)}</div>
          ${cartQty(p.id) ? `<div class="in-cart">En tu pedido: ${qtyFmt(cartQty(p.id))}</div>` : ''}
          <button class="btn accent small" data-add="${p.id}">Agregar</button>
        </div>`).join('') + '</div>';
    }
    menu.innerHTML = html;
    menu.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
      selectedCat = b.dataset.cat; renderMenu();
    });
    menu.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
      const p = products.find(x => x.id === Number(b.dataset.add));
      const found = order.items.find(x => x.product_id === p.id);
      if (found) found.qty += 1;
      else order.items.push({ product_id: p.id, name: p.presentation ? p.name + ' (' + p.presentation + ')' : p.name, qty: 1, price: p.price });
      renderMenu(); renderCart();
    });
  }
  function askName() {
    say('¿A nombre de quién es el pedido?');
    askText('Tu nombre', v => { order.customer_name = v; say(v, 'me'); askFulfillment(); });
  }
  function askFulfillment() {
    say('¿Lo retiras en la panadería o te lo llevamos?');
    chips([
      ['Retiro en la panadería', () => {
        order.fulfillment = 'retiro'; say('Retiro en la panadería', 'me');
        say('¿Tu número de teléfono? Puedes dejarlo vacío.');
        askText('Teléfono (opcional)', v => {
          order.phone = v; if (v) say(v, 'me'); askTurno();
        }, true, 'tel');
      }],
      ['Delivery', () => {
        order.fulfillment = 'delivery'; say('Delivery', 'me');
        say('¿A qué dirección lo llevamos?');
        askText('Dirección', v => {
          order.address = v; say(v, 'me');
          say('¿Tu número celular?');
          askText('Número celular', v2 => {
            order.phone = v2; say(v2, 'me'); askTurno();
          }, false, 'tel');
        });
      }],
    ]);
  }
  function askTurno() {
    say('¿Para cuándo lo quieres: mañana, tarde o noche?');
    chips(['Mañana', 'Tarde', 'Noche'].map(t => [t, () => {
      order.date = t.toLowerCase(); say(t, 'me'); askTime();
    }]));
  }
  function askTime() {
    say('¿A qué hora?');
    askText('Hora', v => { order.time = v; say(v, 'me'); askNotes(); }, false, 'time');
  }
  function askNotes() {
    say('¿Alguna nota para tu pedido? Puedes dejarlo vacío.');
    askText('Nota (opcional)', v => {
      order.notes = v; if (v) say(v, 'me'); summary();
    }, true);
  }
  function summary() {
    const total = order.items.reduce((s, i) => s + i.qty * i.price, 0);
    say('Tu pedido:\n' +
      order.items.map(i => `• ${qtyFmt(i.qty)} × ${i.name} — ${money(i.qty * i.price)}`).join('\n') +
      `\nTotal: ${money(total)}\nA nombre de: ${order.customer_name}` +
      `\n${order.fulfillment === 'delivery' ? 'Delivery a: ' + order.address : 'Retiro en la panadería'}` +
      `\n${order.date} · Hora: ${order.time}` +
      (order.notes ? '\nNota: ' + order.notes : ''));
    chips([
      ['Confirmar pedido', confirm],
      ['Empezar de nuevo', () => location.reload()],
    ]);
  }
  async function confirm() {
    try {
      const r = await api('/api/public/' + slug + '/order', {
        method: 'POST',
        body: { ...order, messages: transcript },
      });
      say('Pedido recibido. ¡Gracias, ' + order.customer_name + '!\n' +
        'Total: ' + money(r.total) +
        '\nLa panadería te responde por este mismo chat.');
      beep(1);
      watchOrder(r.token);
    } catch (e) {
      say('No se pudo enviar el pedido: ' + e.message);
    }
  }
  // Solo llegan las respuestas que la panadería escribe a mano.
  function watchOrder(token) {
    if (!token) return;
    const seen = new Set();
    setInterval(async () => {
      try {
        const r = await fetch('/api/order-status?token=' + encodeURIComponent(token))
          .then(x => x.json());
        for (const m of (r.messages || [])) {
          if (seen.has(m.id)) continue;
          seen.add(m.id);
          say(m.text);
          beep(2);
          notify(bakery.name, m.text);
        }
      } catch {}
    }, 8000);
  }
  renderMenu();
}

// ============ ADMINISTRADOR ============
// Pestañas: Hoy, Pedidos, Chat, Productos, Inventario de Insumos.
const TABS = [
  ['hoy', 'Hoy', ICONS.hoy],
  ['pedidos', 'Pedidos', ICONS.pedidos],
  ['chat', 'Chat', ICONS.chat],
  ['productos', 'Productos', ICONS.productos],
  ['insumos', 'Inventario de<br>Insumos', ICONS.insumos],
];
const STATUS_LABEL = { pendiente: 'Pendiente', horneando: 'Horneando',
  listo: 'Listo', entregado: 'Entregado' };
async function adminApp() {
  let bakery;
  try {
    ({ bakery } = await api('/api/me'));
  } catch { authScreen(); return; }
  RATE_BCV = bakery.rate ? bakery.rate.tasa_bcv : 0;
  document.title = bakery.name;
  let tab = 'hoy';
  let pendingCount = 0;
  let lastOrderId = null, lastMsgId = null;

  async function pollAlerts() {
    try {
      const a = await api('/api/alerts');
      pendingCount = a.pending_count || 0;
      if (lastOrderId !== null && a.latest_order_id > lastOrderId) {
        beep(3);
        notify('Pedido nuevo', a.latest_order
          ? a.latest_order.customer_name + ' · ' + money(a.latest_order.total) : '');
        if (tab === 'pedidos' || tab === 'hoy') render();
      }
      if (lastMsgId !== null && a.latest_customer_msg_id > lastMsgId) {
        beep(2);
        notify('Mensaje nuevo en el chat', '');
        if (tab === 'chat') render();
      }
      lastOrderId = a.latest_order_id;
      lastMsgId = a.latest_customer_msg_id;
      const badge = $('#tab-badge-pedidos');
      if (badge) {
        badge.textContent = pendingCount;
        badge.hidden = !pendingCount;
      }
    } catch {}
  }
  setInterval(pollAlerts, 12000);
  pollAlerts();

  function shell(content) {
    return `
    ${headerHtml(bakery.name,
      `<button class="gear" id="gear-btn" aria-label="Ajustes">${ICONS.gear}</button>`)}
    ${rateBar(bakery.rate)}
    <div class="wrap">${content}</div>
    <nav class="tabs">${TABS.map(([k, label, icon]) =>
      `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">
        <span class="ic">${icon}</span>${label}
        ${k === 'pedidos' ? `<span class="tab-badge" id="tab-badge-pedidos"
          ${pendingCount ? '' : 'hidden'}>${pendingCount}</span>` : ''}
      </button>`).join('')}</nav>`;
  }
  function wireShell() {
    document.querySelectorAll('[data-tab]').forEach(b =>
      b.onclick = () => { tab = b.dataset.tab; render(); });
    const gear = $('#gear-btn');
    if (gear) gear.onclick = () => { tab = 'ajustes'; render(); };
  }
  async function render() {
    const views = { hoy: viewHoy, pedidos: viewPedidos, chat: viewChat,
      productos: viewProductos, insumos: viewInsumos, ajustes: viewAjustes };
    app.innerHTML = shell('<div class="card muted">Cargando…</div>');
    wireShell();
    try {
      const content = await views[tab]();
      app.innerHTML = shell(content.html);
      wireShell();
      if (content.wire) content.wire();
    } catch (e) {
      app.innerHTML = shell(`<div class="card err">${esc(e.message)}</div>`);
      wireShell();
    }
    window.scrollTo(0, 0);
  }
  const customerLink = () => location.origin + '/p/' + bakery.slug;

  async function viewHoy() {
    const s = await api('/api/summary');
    const html = `
      <h2>Hoy</h2>
      <div class="grid3">
        <div class="stat"><b>${s.today_orders_count ?? s.today_orders.length}</b><span>Pedidos hoy</span></div>
        <div class="stat"><b>$${Number(s.today_sales || 0).toFixed(0)}</b><span>Ventas de hoy</span></div>
        <div class="stat"><b>${s.low_stock_count ?? s.low_stock.length}</b><span>Por agotarse</span></div>
      </div>
      <div class="card"><h3>Ventas de hoy</h3>
        <div class="big">${money(s.today_sales || 0)}</div>
        <div class="muted">Últimos 7 días: ${money(s.week_sales || 0)}</div></div>
      <div class="card"><h3>Próximas entregas</h3>
        ${s.upcoming.length ? s.upcoming.map(o => `
          <div class="row"><span><b>${esc(o.customer_name)}</b>
            <span class="muted">${esc(o.date)} ${esc(o.time)} ·
            ${o.fulfillment === 'delivery' ? 'Delivery' : 'Retiro'}</span></span>
            <b>${money(o.total)}</b></div>`).join('')
          : '<div class="muted">No hay pedidos pendientes.</div>'}
      </div>
      ${s.low_stock.length ? `<div class="card"><h3>Por agotarse</h3>
        ${s.low_stock.map(p => `<div class="row"><span>${esc(p.name)}</span>
          <span class="badge b-low">quedan ${qtyFmt(p.stock)} ${esc(p.unit)}</span></div>`).join('')}
        </div>` : ''}
      <div class="card"><h3>Enlace para tus clientes</h3>
        <div class="link-box">${esc(customerLink())}</div>
        <div class="actions">
          <button class="btn ghost small" id="copy-link">Copiar enlace</button>
          <button class="btn ghost small" id="enable-alerts">Activar alertas con sonido</button>
        </div>
        <div class="muted" style="margin-top:8px">Compártelo con tus clientes:
          al abrirlo ven el menú, piden por el chat y el pedido llega aquí.</div>
      </div>`;
    return { html, wire() {
      $('#copy-link').onclick = async () => {
        try { await navigator.clipboard.writeText(customerLink()); banner('Enlace copiado'); }
        catch { banner(customerLink()); }
      };
      $('#enable-alerts').onclick = async () => {
        beep(1);
        try {
          if ('Notification' in window) await Notification.requestPermission();
        } catch {}
        banner('Alertas activadas mientras el panel esté abierto');
      };
    } };
  }

  async function viewPedidos() {
    const [{ orders }, { products }] = await Promise.all([
      api('/api/orders'), api('/api/products')]);
    let editing = null;
    const orderCard = o => `
      <div class="card">
        <div class="row"><span><b>${esc(o.customer_name)}</b>
          <span class="badge b-${esc(o.status)}">${STATUS_LABEL[o.status] || esc(o.status)}</span>
          <span class="badge ${o.payment === 'pagado' ? 'b-pagado' : 'b-debe'}">
            ${o.payment === 'pagado' ? 'Pagado' : 'Por cobrar'}</span></span>
          <b>${money(o.total)}</b></div>
        <div class="muted">${o.items.map(i =>
          `${qtyFmt(i.qty)} × ${esc(i.product_name)}`).join(' · ')}</div>
        <div class="muted">${esc(o.date)} ${esc(o.time)} ·
          ${o.fulfillment === 'delivery' ? 'Delivery' + (o.address ? ': ' + esc(o.address) : '') : 'Retiro'}
          ${o.phone ? ' · ' + esc(o.phone) : ''}${o.notes ? ' · ' + esc(o.notes) : ''}</div>
        <div class="actions">
          <select data-status="${o.id}" style="width:auto;margin:0;padding:8px">
            ${Object.keys(STATUS_LABEL).map(st =>
              `<option value="${st}" ${o.status === st ? 'selected' : ''}>${STATUS_LABEL[st]}</option>`).join('')}
          </select>
          <button class="btn ghost small" data-pay="${o.id}">
            ${o.payment === 'pagado' ? 'Marcar por cobrar' : 'Marcar pagado'}</button>
          <button class="btn ghost small" data-edit="${o.id}">Editar</button>
          <button class="btn danger small" data-del="${o.id}">Eliminar</button>
        </div>
      </div>`;
    const formHtml = o => `
      <div class="card"><h3>${o ? 'Editar pedido' : 'Pedido nuevo'}</h3>
        <label>Cliente</label>
        <input id="o-name" value="${esc(o ? o.customer_name : '')}">
        <label>Teléfono</label>
        <input id="o-phone" value="${esc(o ? o.phone : '')}">
        <div class="grid2">
          <div><label>¿Cuándo?</label>
            <select id="o-date">${['mañana', 'tarde', 'noche'].map(t =>
              `<option value="${t}" ${o && o.date === t ? 'selected' : ''}>${t[0].toUpperCase() + t.slice(1)}</option>`).join('')}
            </select></div>
          <div><label>Hora</label><input id="o-time" type="time" value="${esc(o ? o.time : '')}"></div>
        </div>
        <label>Entrega</label>
        <select id="o-fulfillment">
          <option value="retiro" ${o && o.fulfillment === 'retiro' ? 'selected' : ''}>Retiro</option>
          <option value="delivery" ${o && o.fulfillment === 'delivery' ? 'selected' : ''}>Delivery</option>
        </select>
        <label>Dirección (delivery)</label>
        <input id="o-address" value="${esc(o ? o.address : '')}">
        <label>Productos</label>
        <div id="o-items"></div>
        <button class="btn ghost small" id="o-add-item">Agregar producto</button>
        <label style="display:block;margin-top:10px">Nota</label>
        <input id="o-notes" value="${esc(o ? o.notes : '')}">
        <div class="actions">
          <button class="btn accent" id="o-save">Guardar pedido</button>
          <button class="btn ghost" id="o-cancel">Cancelar</button>
        </div>
        <div class="err" id="o-err"></div>
      </div>`;
    const html = `<h2>Pedidos</h2><div id="pedidos-box">
      <button class="btn accent block" id="new-order">Pedido nuevo</button>
      ${orders.length ? orders.map(orderCard).join('')
        : '<div class="card muted">Todavía no hay pedidos.</div>'}
      </div>`;
    return { html, wire() {
      const box = $('#pedidos-box');
      function wireList() {
        box.querySelectorAll('[data-status]').forEach(sel =>
          sel.onchange = async () => {
            const r = await api('/api/orders/' + sel.dataset.status, {
              method: 'PATCH', body: { status: sel.value } });
            if (r.warnings && r.warnings.length) banner(r.warnings.join(' · '));
            render();
          });
        box.querySelectorAll('[data-pay]').forEach(b => b.onclick = async () => {
          const o = orders.find(x => x.id === Number(b.dataset.pay));
          await api('/api/orders/' + o.id, { method: 'PATCH',
            body: { payment: o.payment === 'pagado' ? 'pendiente' : 'pagado' } });
          render();
        });
        box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () =>
          showForm(orders.find(x => x.id === Number(b.dataset.edit))));
        box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
          if (!confirm('¿Eliminar este pedido?')) return;
          await api('/api/orders/' + b.dataset.del, { method: 'DELETE' });
          render();
        });
        const nb = $('#new-order');
        if (nb) nb.onclick = () => showForm(null);
      }
      function itemRow(item) {
        const div = document.createElement('div');
        div.className = 'grid2';
        div.innerHTML = `
          <select class="oi-product">${products.map(p =>
            `<option value="${p.id}" data-price="${p.price}" data-name="${esc(p.name)}"
              ${item && item.product_name === p.name ? 'selected' : ''}>
              ${esc(p.name)} — ${money(p.price)}</option>`).join('')}</select>
          <input class="oi-qty" type="number" min="1" step="any"
            value="${item ? item.qty : 1}" placeholder="Cantidad">`;
        return div;
      }
      function showForm(o) {
        editing = o;
        box.innerHTML = formHtml(o);
        const itemsBox = $('#o-items');
        const items = o && o.items.length ? o.items : [null];
        items.forEach(i => itemsBox.appendChild(itemRow(i)));
        $('#o-add-item').onclick = () => itemsBox.appendChild(itemRow(null));
        $('#o-cancel').onclick = render;
        $('#o-save').onclick = async () => {
          const items = [...itemsBox.children].map(div => {
            const sel = $('.oi-product', div);
            const opt = sel.options[sel.selectedIndex];
            return { product_id: Number(sel.value), name: opt.dataset.name,
              price: Number(opt.dataset.price),
              qty: Math.max(0, Number($('.oi-qty', div).value) || 0) };
          }).filter(i => i.qty > 0);
          const body = {
            customer_name: $('#o-name').value.trim(),
            phone: $('#o-phone').value.trim(),
            date: $('#o-date').value, time: $('#o-time').value,
            fulfillment: $('#o-fulfillment').value,
            address: $('#o-address').value.trim(),
            notes: $('#o-notes').value.trim(), items,
          };
          try {
            if (editing) await api('/api/orders/' + editing.id,
              { method: 'PUT', body });
            else await api('/api/orders', { method: 'POST', body });
            render();
          } catch (e) { $('#o-err').textContent = e.message; }
        };
      }
      wireList();
    } };
  }

  async function viewChat() {
    const { conversations } = await api('/api/conversations');
    const html = `<h2>Chat</h2>` + (conversations.length
      ? conversations.map(c => `
        <div class="card"><h3>${esc(c.customer_name)}</h3>
          <div class="chat">${c.messages.map(m =>
            `<div class="msg ${m.sender === 'cliente' ? 'bot' : 'me'}">${esc(m.text)}</div>`).join('')}
          </div>
          <div class="chatbar">
            <input data-reply-input="${c.id}" placeholder="Responder como la panadería">
            <button class="btn accent" data-reply="${c.id}">Enviar</button>
          </div>
          <div class="actions">
            <button class="btn danger small" data-del-conv="${c.id}">Eliminar conversación</button>
          </div>
        </div>`).join('')
      : '<div class="card muted">Todavía no hay conversaciones. Cuando un cliente pida por el chat, aparece aquí.</div>');
    return { html, wire() {
      document.querySelectorAll('[data-reply]').forEach(b => b.onclick = async () => {
        const input = document.querySelector(
          `[data-reply-input="${b.dataset.reply}"]`);
        const text = input.value.trim();
        if (!text) return;
        await api('/api/conversations/' + b.dataset.reply + '/reply',
          { method: 'POST', body: { text } });
        render();
      });
      document.querySelectorAll('[data-del-conv]').forEach(b => b.onclick = async () => {
        if (!confirm('¿Eliminar esta conversación?')) return;
        await api('/api/conversations/' + b.dataset.delConv, { method: 'DELETE' });
        render();
      });
    } };
  }

  async function viewProductos() {
    const { products } = await api('/api/products');
    let filterCat = 'Todo';
    let search = '';
    const html = `<h2>Productos</h2><div id="productos-box"></div>`;
    return { html, wire() {
      const box = $('#productos-box');
      function draw() {
        const list = products.filter(p =>
          (filterCat === 'Todo' || p.menu_category === filterCat) &&
          (!search || p.name.toLowerCase().includes(search)));
        box.innerHTML = `
          <div class="menu-grid">
            ${MENU_CATEGORIES.map(c => `
              <button class="menu-card ${filterCat === c ? 'on' : ''}" data-cat="${esc(c)}">
                ${categoryIcon(c)}<b>${esc(c)}</b>
                <small>${esc(CAT_HINTS[c] || '')}</small></button>`).join('')}
            <button class="menu-card ${filterCat === 'Todo' ? 'on' : ''}" data-cat="Todo">
              ${categoryIcon('Víveres')}<b>Todo</b><small>Todos los productos</small></button>
          </div>
          <input id="p-search" placeholder="Buscar producto" value="${esc(search)}">
          <button class="btn accent block" id="p-new">Agregar producto</button>
          <div id="p-form"></div>
          ${list.length ? list.map(p => `
            <div class="card">
              <div class="row"><span><b>${esc(p.name)}</b>
                <span class="muted">${esc(p.menu_category)}</span></span>
                <b>${p.presentation ? esc(p.presentation) + ' — ' : ''}${money(p.price)}</b></div>
              <div class="muted">Stock: ${qtyFmt(p.stock)} ${esc(p.unit)}</div>
              <div class="actions">
                <button class="btn ghost small" data-stock="${p.id}" data-delta="-1">−1</button>
                <button class="btn ghost small" data-stock="${p.id}" data-delta="1">+1</button>
                <button class="btn ghost small" data-edit="${p.id}">Editar</button>
                <button class="btn danger small" data-del="${p.id}">Eliminar</button>
              </div>
            </div>`).join('')
            : '<div class="card muted">No hay productos en esta categoría.</div>'}`;
        box.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
          filterCat = b.dataset.cat; draw();
        });
        const searchInput = $('#p-search');
        searchInput.oninput = () => {
          search = searchInput.value.trim().toLowerCase();
          const pos = searchInput.selectionStart;
          draw();
          const again = $('#p-search');
          again.focus(); again.setSelectionRange(pos, pos);
        };
        $('#p-new').onclick = () => showForm(null);
        box.querySelectorAll('[data-stock]').forEach(b => b.onclick = async () => {
          await api('/api/products/' + b.dataset.stock + '/adjust',
            { method: 'POST', body: { delta: Number(b.dataset.delta) } });
          render();
        });
        box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () =>
          showForm(products.find(p => p.id === Number(b.dataset.edit))));
        box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
          if (!confirm('¿Eliminar este producto?')) return;
          await api('/api/products/' + b.dataset.del, { method: 'DELETE' });
          render();
        });
      }
      function showForm(p) {
        const form = $('#p-form');
        form.innerHTML = `<div class="card">
          <h3>${p ? 'Editar producto' : 'Producto nuevo'}</h3>
          <label>Nombre</label>
          <input id="pf-name" value="${esc(p ? p.name : '')}"
            placeholder="Ejemplo: Pan francés">
          <label>Categoría</label>
          <select id="pf-category">${MENU_CATEGORIES.map(c =>
            `<option ${p && p.menu_category === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
          <label>Presentación / cómo se vende</label>
          <input id="pf-presentation" value="${esc(p ? p.presentation : '')}"
            placeholder="Ejemplo: Combo 6 panes · 12 panes · 1 litro · 5 galletas">
          <div class="grid2">
            <div><label>Precio de venta $</label>
              <input id="pf-price" type="number" min="0" step="any"
                value="${p ? p.price : ''}" placeholder="0.50"></div>
            <div><label>Stock</label>
              <input id="pf-stock" type="number" step="any"
                value="${p ? p.stock : 0}"></div>
          </div>
          <label>Unidad</label>
          <input id="pf-unit" list="pf-units" value="${esc(p ? p.unit : 'unidad')}"
            placeholder="combo, bolsa, paquete, cartón, kg, gramos, litro…">
          <datalist id="pf-units">${['unidad', 'combo', 'bolsa', 'paquete',
            'cartón', 'kilogramos', 'gramos', 'litro'].map(u =>
            `<option value="${u}">`).join('')}</datalist>
          <div class="actions">
            <button class="btn accent" id="pf-save">Guardar</button>
            <button class="btn ghost" id="pf-cancel">Cancelar</button>
          </div>
          <div class="err" id="pf-err"></div></div>`;
        form.scrollIntoView({ behavior: 'smooth' });
        $('#pf-cancel').onclick = () => { form.innerHTML = ''; };
        $('#pf-save').onclick = async () => {
          const category = $('#pf-category').value;
          const body = {
            name: $('#pf-name').value.trim(),
            kind: category === 'Víveres' ? 'vivere' : 'producto',
            category,
            price: Number($('#pf-price').value) || 0,
            stock: Number($('#pf-stock').value) || 0,
            presentation: $('#pf-presentation').value.trim(),
            unit: $('#pf-unit').value.trim() || 'unidad',
          };
          try {
            if (p) await api('/api/products/' + p.id, { method: 'PUT', body });
            else await api('/api/products', { method: 'POST', body });
            render();
          } catch (e) { $('#pf-err').textContent = e.message; }
        };
      }
      draw();
    } };
  }

  async function viewInsumos() {
    const data = await api('/api/ficha');
    let sub = 'mapa';
    const pct = n => (Number(n || 0) * 100).toFixed(1).replace('.', ',') + '%';
    const html = `<h2>Inventario de Insumos</h2><div id="insumos-box"></div>`;
    return { html, wire() {
      const box = $('#insumos-box');
      const SUBS = [['mapa', 'Mapa de<br>compra'],
        ['preelaborado', 'Preelaborado'], ['final', 'Producto<br>final'],
        ['indice', 'Índice de<br>productos'],
        ['gastos', 'Gastos<br>operativos']];
      const subtabs = () => `<div class="subtabs subtabs5">${SUBS.map(([k, l]) =>
        `<button class="subtab ${sub === k ? 'on' : ''}" data-sub="${k}">${l}</button>`).join('')}</div>`;

      function draw() {
        box.innerHTML = subtabs() + '<div id="sub-body"></div>';
        box.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => {
          sub = b.dataset.sub; draw();
        });
        ({ mapa: drawMapa, preelaborado: () => drawFichas('preelaborado'),
           final: () => drawFichas('final'), indice: drawIndice,
           gastos: drawGastos })[sub]();
      }

      // ----- Mapa de compra -----
      function drawMapa() {
        const el = $('#sub-body');
        el.innerHTML = `
          <button class="btn accent block" id="m-new">Agregar al mapa de compra</button>
          <div id="m-form"></div>
          ${data.mapa.length ? data.mapa.map(p => `
            <div class="card">
              <div class="row"><span><b>${esc(p.name)}</b>
                <span class="muted">${esc(p.category || '')}</span></span>
                <b>${money(p.precio_final)} / ${esc(p.unit)}</b></div>
              <div class="muted">${p.supplier ? 'Proveedor: ' + esc(p.supplier) + ' · ' : ''}
                Compra: ${qtyFmt(p.pack_qty)} ${esc(p.pack_unit || p.unit)} por ${money(p.pack_price)}
                · Precio unitario: ${money(p.precio_unitario)}</div>
              <div class="muted">Uso: ${qtyFmt(p.uso_qty)} · Pérdida: ${qtyFmt(p.perdida_qty)}
                · Limpio: ${qtyFmt(p.limpio)} · % pérdida: ${pct(p.pct_perdida)}
                · Factor de rendimiento: ${pct(p.factor)}</div>
              <div class="muted">Existencia: ${qtyFmt(p.stock)} ${esc(p.unit)}
                ${p.low_stock ? '<span class="badge b-low">por agotarse</span>' : ''}</div>
              <div class="actions">
                <button class="btn ghost small" data-edit="${p.id}">Editar</button>
                <button class="btn danger small" data-del="${p.id}">Eliminar</button>
              </div>
            </div>`).join('')
            : '<div class="card muted">Todavía no hay insumos en el mapa de compra.</div>'}`;
        $('#m-new').onclick = () => mapaForm(null);
        el.querySelectorAll('[data-edit]').forEach(b => b.onclick = () =>
          mapaForm(data.mapa.find(p => p.id === Number(b.dataset.edit))));
        el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
          if (!confirm('¿Eliminar este insumo del mapa de compra?')) return;
          await api('/api/products/' + b.dataset.del, { method: 'DELETE' });
          render();
        });
      }
      function mapaForm(p) {
        const form = $('#m-form');
        form.innerHTML = `<div class="card">
          <h3>${p ? 'Editar insumo' : 'Insumo nuevo'}</h3>
          <label>Producto</label>
          <input id="mf-name" value="${esc(p ? p.name : '')}"
            placeholder="Ejemplo: Harina de trigo panadera">
          <label>Proveedor</label>
          <input id="mf-supplier" value="${esc(p ? p.supplier : '')}">
          <div class="grid2">
            <div><label>Cantidad</label>
              <input id="mf-pack-qty" type="number" min="0" step="any"
                value="${p ? p.pack_qty : ''}" placeholder="25"></div>
            <div><label>Unidad de compra</label>
              <input id="mf-pack-unit" list="mf-units"
                value="${esc(p ? p.pack_unit : '')}" placeholder="kg"></div>
          </div>
          <div class="grid2">
            <div><label>Precio de compra $</label>
              <input id="mf-pack-price" type="number" min="0" step="any"
                value="${p ? p.pack_price : ''}" placeholder="25"></div>
            <div><label>Categoría</label>
              <input id="mf-category" list="mf-cats"
                value="${esc(p ? p.category : '')}"></div>
          </div>
          <datalist id="mf-units"><option value="kg"><option value="litro">
            <option value="unidad"><option value="g"></datalist>
          <datalist id="mf-cats">${data.mapa_categorias.map(c =>
            `<option value="${esc(c)}">`).join('')}</datalist>
          <div class="grid2">
            <div><label>Unidad de uso</label>
              <input id="mf-unit" list="mf-units" value="${esc(p ? p.unit : 'kg')}"></div>
            <div><label>Cantidad de uso</label>
              <input id="mf-uso" type="number" min="0" step="any"
                value="${p ? p.uso_qty : ''}" placeholder="1"></div>
          </div>
          <div class="grid2">
            <div><label>Pérdida</label>
              <input id="mf-perdida" type="number" min="0" step="any"
                value="${p ? p.perdida_qty : 0}"></div>
            <div><label>Existencia</label>
              <input id="mf-stock" type="number" step="any"
                value="${p ? p.stock : 0}"></div>
          </div>
          <label>Stock mínimo</label>
          <input id="mf-min" type="number" min="0" step="any"
            value="${p ? p.min_stock : 0}">
          <div class="muted">El precio unitario, el limpio, el % de pérdida,
            el precio final y el factor se calculan solos.</div>
          <div class="actions">
            <button class="btn accent" id="mf-save">Guardar</button>
            <button class="btn ghost" id="mf-cancel">Cancelar</button>
          </div>
          <div class="err" id="mf-err"></div></div>`;
        form.scrollIntoView({ behavior: 'smooth' });
        $('#mf-cancel').onclick = () => { form.innerHTML = ''; };
        $('#mf-save').onclick = async () => {
          const body = {
            name: $('#mf-name').value.trim(), kind: 'ingrediente',
            supplier: $('#mf-supplier').value.trim(),
            pack_qty: Number($('#mf-pack-qty').value) || 0,
            pack_unit: $('#mf-pack-unit').value.trim(),
            pack_price: Number($('#mf-pack-price').value) || 0,
            category: $('#mf-category').value.trim(),
            unit: $('#mf-unit').value.trim() || 'kg',
            uso_qty: Number($('#mf-uso').value) || 0,
            perdida_qty: Number($('#mf-perdida').value) || 0,
            stock: Number($('#mf-stock').value) || 0,
            min_stock: Number($('#mf-min').value) || 0,
          };
          try {
            if (p) await api('/api/products/' + p.id, { method: 'PUT', body });
            else await api('/api/products', { method: 'POST', body });
            render();
          } catch (e) { $('#mf-err').textContent = e.message; }
        };
      }

      // ----- Preelaborado y Producto final -----
      function fichaResults(f) {
        const items = f.items.map(i => `
          <div class="row"><span>${esc(i.nombre)}
            <span class="muted">${qtyFmt(i.qty)} ${esc(i.unit || '')} ×
            ${money(i.precio_unitario)}${i.cmv !== undefined
              ? ' · CMV ' + pct(i.cmv) : ''}</span></span>
            <span>${money(i.costo)}</span></div>`).join('');
        let extra = '';
        if (f.kind === 'final') {
          const sem = { verde: '🟢 Verde · excelente',
            amarillo: '🟡 Amarillo · aceptable',
            rojo: '🔴 Rojo · acción inmediata' }[f.semaforo] || '';
          extra = `
            <div class="row"><span>Meta CMV</span><span>${pct(f.meta_cmv_pct / 100)}</span></div>
            <div class="row"><span>Precio sugerido</span><b>${money(f.precio_sugerido)}</b></div>
            <div class="row"><span>Precio de venta</span><b>${money(f.precio_menu)}</b></div>
            <div class="row"><span>CMV actual</span><span>${pct(f.cmv_actual)} ${sem}</span></div>
            <div class="row"><span>Utilidad bruta</span><span>${money(f.utilidad_bruta)}</span></div>
            <div class="row"><span>Margen de contribución</span><span>${pct(f.margen_contribucion)}</span></div>
            <div class="row"><span>Gastos operativos</span><span>${pct(f.gastos_operativos_pct)}</span></div>
            <div class="row"><span>Ganancia después de gastos</span><b>${pct(f.ganancia_neta_pct)}</b></div>
            ${f.description ? `<div class="muted" style="margin-top:6px">${esc(f.description)}</div>` : ''}`;
        }
        return `${items}
          <div class="row"><span>Subtotal</span><span>${money(f.subtotal)}</span></div>
          <div class="row"><span>${f.kind === 'final' ? 'Margen de error' : 'Pérdida'} ${pct(f.perdida_pct / 100)}</span>
            <span>${money(f.perdida_monto)}</span></div>
          <div class="row"><span><b>Costo total</b></span><b>${money(f.total)}</b></div>
          <div class="row"><span>Cantidad producida</span>
            <span>${qtyFmt(f.cantidad_producida)} ${esc(f.unidad_producida)}</span></div>
          <div class="row"><span><b>Costo por unidad</b></span>
            <b>${money(f.costo_unidad)}</b></div>${extra}`;
      }
      function drawFichas(kind) {
        const el = $('#sub-body');
        const list = kind === 'preelaborado' ? data.preelaborados : data.finales;
        el.innerHTML = `
          <button class="btn accent block" id="f-new">
            ${kind === 'preelaborado' ? 'Nuevo preelaborado' : 'Nuevo producto final'}</button>
          <div id="f-form"></div>
          ${list.length ? list.map(f => `
            <div class="card"><h3>${esc(f.name)}</h3>${fichaResults(f)}
              <div class="actions">
                <button class="btn ghost small" data-edit="${f.id}">Editar</button>
                <button class="btn danger small" data-del="${f.id}">Eliminar</button>
              </div>
            </div>`).join('')
            : '<div class="card muted">Todavía no hay fichas aquí.</div>'}`;
        $('#f-new').onclick = () => fichaForm(kind, null);
        el.querySelectorAll('[data-edit]').forEach(b => b.onclick = () =>
          fichaForm(kind, list.find(f => f.id === Number(b.dataset.edit))));
        el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
          if (!confirm('¿Eliminar esta ficha?')) return;
          await api('/api/ficha/' + b.dataset.del, { method: 'DELETE' });
          render();
        });
      }
      function fichaForm(kind, f) {
        const form = $('#f-form');
        const sources = [
          ...data.mapa.map(m => ({ type: 'mapa', id: m.id,
            label: m.name + ' — ' + money(m.precio_final) + ' / ' + m.unit,
            unit: m.unit })),
          ...(kind === 'final' ? data.preelaborados.map(x => ({
            type: 'preelaborado', id: x.id,
            label: x.name + ' (preelaborado) — ' + money(x.costo_unidad) +
              ' / ' + x.unidad_producida, unit: x.unidad_producida })) : []),
        ];
        form.innerHTML = `<div class="card">
          <h3>${f ? 'Editar' : 'Nueva'} ${kind === 'preelaborado'
            ? 'ficha de preelaborado' : 'ficha de producto final'}</h3>
          <label>${kind === 'preelaborado' ? 'Nombre de la sub-receta'
            : 'Nombre del producto'}</label>
          <input id="ff-name" value="${esc(f ? f.name : '')}"
            placeholder="Ejemplo: ${kind === 'preelaborado'
              ? 'Masa de cachito' : 'Pan francés'}">
          <label>${kind === 'preelaborado' ? 'Ingredientes' : 'Materia prima'}</label>
          <div id="ff-items"></div>
          <button class="btn ghost small" id="ff-add">Agregar ingrediente</button>
          <div class="grid2" style="margin-top:10px">
            <div><label>${kind === 'preelaborado' ? 'Pérdida %' : 'Margen de error %'}</label>
              <input id="ff-perdida" type="number" min="0" step="any"
                value="${f ? f.perdida_pct : (kind === 'preelaborado' ? 3 : 5)}"></div>
            <div><label>Cantidad producida</label>
              <input id="ff-cantidad" type="number" min="0" step="any"
                value="${f ? f.cantidad_producida : ''}" placeholder="10"></div>
          </div>
          <label>Unidad producida</label>
          <input id="ff-unidad" list="ff-units"
            value="${esc(f ? f.unidad_producida : 'unidad')}">
          <datalist id="ff-units"><option value="unidad"><option value="kg">
            <option value="litro"></datalist>
          ${kind === 'final' ? `
          <div class="grid2">
            <div><label>Meta CMV %</label>
              <input id="ff-meta" type="number" min="0" step="any"
                value="${f ? f.meta_cmv_pct : 35}"></div>
            <div><label>Precio de venta $</label>
              <input id="ff-precio" type="number" min="0" step="any"
                value="${f ? f.precio_menu : ''}"></div>
          </div>
          <label>Categoría</label>
          <input id="ff-category" value="${esc(f ? f.category : '')}">
          <label>Descripción / receta del proceso</label>
          <textarea id="ff-desc" rows="3">${esc(f ? f.description : '')}</textarea>` : ''}
          <div class="muted">Los costos, el precio sugerido y el CMV se
            calculan solos al guardar.</div>
          <div class="actions">
            <button class="btn accent" id="ff-save">Guardar ficha</button>
            <button class="btn ghost" id="ff-cancel">Cancelar</button>
          </div>
          <div class="err" id="ff-err"></div></div>`;
        const itemsBox = $('#ff-items');
        function itemRow(item) {
          const div = document.createElement('div');
          div.className = 'grid2';
          div.innerHTML = `
            <select class="fi-source">${sources.map(src =>
              `<option value="${src.type}:${src.id}" data-unit="${esc(src.unit)}"
                ${item && item.source_type === src.type &&
                  item.source_id === src.id ? 'selected' : ''}>
                ${esc(src.label)}</option>`).join('')}</select>
            <input class="fi-qty" type="number" min="0" step="any"
              value="${item ? item.qty : ''}" placeholder="Cantidad exacta">`;
          return div;
        }
        (f && f.items.length ? f.items : [null])
          .forEach(i => itemsBox.appendChild(itemRow(i)));
        $('#ff-add').onclick = () => itemsBox.appendChild(itemRow(null));
        form.scrollIntoView({ behavior: 'smooth' });
        $('#ff-cancel').onclick = () => { form.innerHTML = ''; };
        $('#ff-save').onclick = async () => {
          const items = [...itemsBox.children].map(div => {
            const sel = $('.fi-source', div);
            if (!sel || !sel.value) return null;
            const [type, id] = sel.value.split(':');
            return { source_type: type, source_id: Number(id),
              qty: Number($('.fi-qty', div).value) || 0,
              unit: sel.options[sel.selectedIndex].dataset.unit || '' };
          }).filter(i => i && i.qty > 0);
          const body = {
            kind, name: $('#ff-name').value.trim(), items,
            perdida_pct: Number($('#ff-perdida').value) || 0,
            cantidad_producida: Number($('#ff-cantidad').value) || 0,
            unidad_producida: $('#ff-unidad').value.trim() || 'unidad',
          };
          if (kind === 'final') {
            body.meta_cmv_pct = Number($('#ff-meta').value) || 0;
            body.precio_menu = Number($('#ff-precio').value) || 0;
            body.category = $('#ff-category').value.trim();
            body.description = $('#ff-desc').value;
          }
          try {
            if (f) await api('/api/ficha/' + f.id, { method: 'PUT', body });
            else await api('/api/ficha', { method: 'POST', body });
            render();
          } catch (e) { $('#ff-err').textContent = e.message; }
        };
      }

      // ----- Índice de productos -----
      function drawIndice() {
        const el = $('#sub-body');
        const idx = data.indice;
        el.innerHTML = `
          <div class="grid2">
            <div class="stat"><b>${pct(idx.mc_promedio)}</b>
              <span>Margen de contribución promedio</span></div>
            <div class="stat"><b>${pct(idx.overall_cmv)}</b>
              <span>CMV general</span></div>
          </div>
          ${idx.productos.length ? idx.productos.map(f => `
            <div class="card">
              <div class="row"><span><b>${esc(f.name)}</b>
                <span class="muted">Producto final ${esc(f.category || '')}</span></span>
                <span>${{ verde: '🟢', amarillo: '🟡', rojo: '🔴' }[f.semaforo] || ''}</span></div>
              <div class="muted">Meta CMV ${pct(f.meta_cmv_pct / 100)} ·
                CMV actual ${pct(f.cmv_actual)} ·
                Costo ${money(f.costo_unidad)} ·
                Precio sugerido ${money(f.precio_sugerido)} ·
                Precio de venta ${money(f.precio_menu)} ·
                Utilidad bruta ${money(f.utilidad_bruta)} ·
                Margen ${pct(f.margen_contribucion)}</div>
            </div>`).join('')
            : '<div class="card muted">Todavía no hay productos finales.</div>'}
          ${idx.preelaborados.length ? '<h3 style="color:#faf7f2;margin:14px 0 4px">Preelaborados</h3>' +
            idx.preelaborados.map(f => `
            <div class="card"><div class="row"><span><b>${esc(f.name)}</b></span>
              <b>${money(f.costo_unidad)} / ${esc(f.unidad_producida)}</b></div></div>`).join('') : ''}`;
      }

      // ----- Gastos operativos -----
      function drawGastos() {
        const el = $('#sub-body');
        const op = data.opex;
        const mc = data.indice.mc_promedio;
        el.innerHTML = `
          <div class="card">
            <div class="row"><span><b>Total de gastos operativos</b></span>
              <b>${money(op.total)} · ${pct(op.pct_total)}</b></div>
            <label style="display:block;margin-top:8px">Venta neta total del mes $</label>
            <input id="g-venta" type="number" min="0" step="any"
              value="${op.venta_neta}">
            ${mc > 0 ? `<div class="muted">Punto de equilibrio:
              ${money(op.total / mc)} en ventas</div>` : ''}
          </div>
          ${op.grupos.map(g => `
            <div class="card"><h3>${esc(g.grupo)}</h3>
              ${g.items.map(i => `
                <div class="grid2" style="align-items:center">
                  <label>${esc(i.concepto)}</label>
                  <input data-opex="${i.id}" type="number" min="0" step="any"
                    value="${i.monto || ''}" placeholder="0">
                </div>`).join('')}
              <div class="row"><span>Subtotal</span>
                <b>${money(g.total)} · ${pct(g.pct)}</b></div>
            </div>`).join('')}
          <button class="btn accent block" id="g-save">Guardar gastos operativos</button>
          <div class="err" id="g-err"></div>`;
        $('#g-save').onclick = async () => {
          try {
            await api('/api/opex', { method: 'PUT', body: {
              venta_neta: Number($('#g-venta').value) || 0,
              items: [...el.querySelectorAll('[data-opex]')].map(input => ({
                id: Number(input.dataset.opex),
                monto: Number(input.value) || 0 })),
            } });
            render();
          } catch (e) { $('#g-err').textContent = e.message; }
        };
      }

      draw();
    } };
  }

  async function viewAjustes() {
    const html = `<h2>Ajustes</h2>
      <div class="card">
        <label>Nombre de la panadería</label>
        <input id="s-name" value="${esc(bakery.name)}">
        <label>Número de WhatsApp de la panadería</label>
        <input id="s-whatsapp" value="${esc(bakery.whatsapp || '')}"
          placeholder="+58 414 0000000">
        <div class="grid2">
          <div><label>Tasa BCV manual (0 = automática)</label>
            <input id="s-bcv" type="number" min="0" step="any"
              value="${bakery.tasa_bcv || 0}"></div>
          <div><label>Tasa variante manual (0 = automática)</label>
            <input id="s-variante" type="number" min="0" step="any"
              value="${bakery.tasa_variante || 0}"></div>
        </div>
        <button class="btn accent block" id="s-save">Guardar ajustes</button>
        <div class="ok" id="s-ok"></div>
      </div>
      <div class="card"><h3>Enlace para tus clientes</h3>
        <div class="link-box">${esc(customerLink())}</div>
      </div>
      <button class="btn ghost block" id="logout">Cerrar sesión</button>`;
    return { html, wire() {
      $('#s-save').onclick = async () => {
        const r = await api('/api/settings', { method: 'PUT', body: {
          name: $('#s-name').value.trim(),
          whatsapp: $('#s-whatsapp').value.trim(),
          tasa_bcv: Number($('#s-bcv').value) || 0,
          tasa_variante: Number($('#s-variante').value) || 0,
        } });
        bakery = r.bakery;
        RATE_BCV = bakery.rate ? bakery.rate.tasa_bcv : 0;
        $('#s-ok').textContent = 'Ajustes guardados.';
        setTimeout(render, 600);
      };
      $('#logout').onclick = async () => {
        await api('/api/logout', { method: 'POST', body: {} }).catch(() => {});
        location.reload();
      };
    } };
  }

  render();
}

// ============ Entrada: sesión, registro y recuperación ============
function authScreen() {
  let mode = 'login';
  function draw(msg = '', ok = false) {
    const titles = { login: 'Entrar', register: 'Crear cuenta de panadería',
      forgotPass: 'Recuperar contraseña', forgotEmail: 'Recuperar correo' };
    app.innerHTML = `
      ${headerHtml('Panadería')}
      <div class="wrap">
        <div class="card">
          <h2 style="margin-top:0;text-align:center">${titles[mode]}</h2>
          ${mode === 'register' ? `<label>Nombre de la panadería</label>
            <input id="a-name" placeholder="Ejemplo: Panadería mi dulce Ayacucho">` : ''}
          ${mode === 'forgotEmail' ? `
            <label>Nombre exacto de la panadería</label>
            <input id="a-name">
            <label>WhatsApp registrado</label>
            <input id="a-whatsapp" placeholder="+58 414 0000000">` : `
            <label>Correo</label>
            <input id="a-email" type="email" placeholder="tucorreo@ejemplo.com">`}
          ${mode === 'login' || mode === 'register' ? `
            <label>Contraseña</label>
            <input id="a-pass" type="password">` : ''}
          ${msg ? `<div class="${ok ? 'ok' : 'err'}">${esc(msg)}</div>` : ''}
          <button class="btn accent block" id="a-go">${titles[mode]}</button>
          <div class="actions" style="justify-content:center">
            ${mode !== 'login' ? '<button class="btn ghost small" data-mode="login">Entrar</button>' : ''}
            ${mode !== 'register' ? '<button class="btn ghost small" data-mode="register">Crear cuenta</button>' : ''}
            ${mode !== 'forgotPass' ? '<button class="btn ghost small" data-mode="forgotPass">¿Olvidaste tu contraseña?</button>' : ''}
            ${mode !== 'forgotEmail' ? '<button class="btn ghost small" data-mode="forgotEmail">¿Olvidaste tu correo?</button>' : ''}
          </div>
        </div>
      </div>`;
    document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
      mode = b.dataset.mode; draw();
    });
    $('#a-go').onclick = async () => {
      try {
        if (mode === 'login') {
          await api('/api/login', { method: 'POST', body: {
            email: $('#a-email').value.trim(), password: $('#a-pass').value } });
          location.reload();
        } else if (mode === 'register') {
          await api('/api/register', { method: 'POST', body: {
            name: $('#a-name').value.trim(),
            email: $('#a-email').value.trim(), password: $('#a-pass').value } });
          location.reload();
        } else if (mode === 'forgotPass') {
          const r = await api('/api/forgot-password', { method: 'POST', body: {
            email: $('#a-email').value.trim() } });
          draw(r.message || 'Si ese correo existe, te enviamos el enlace.', true);
        } else if (mode === 'forgotEmail') {
          const r = await api('/api/forgot-email', { method: 'POST', body: {
            name: $('#a-name').value.trim(),
            phone: $('#a-whatsapp').value.trim() } });
          draw(r.message || '', true);
        }
      } catch (e) { draw(e.message); }
    };
  }
  draw();
}
function resetScreen() {
  const token = new URLSearchParams(location.search).get('token') || '';
  app.innerHTML = `
    ${headerHtml('Panadería')}
    <div class="wrap"><div class="card">
      <h2 style="margin-top:0;text-align:center">Contraseña nueva</h2>
      <label>Escribe tu contraseña nueva</label>
      <input id="r-pass" type="password">
      <div class="err" id="r-err"></div>
      <button class="btn accent block" id="r-go">Guardar contraseña</button>
    </div></div>`;
  $('#r-go').onclick = async () => {
    try {
      await api('/api/reset-password', { method: 'POST',
        body: { token, password: $('#r-pass').value } });
      location.href = '/';
    } catch (e) { $('#r-err').textContent = e.message; }
  };
}
