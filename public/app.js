const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let RATE_BCV = 0; // tasa efectiva (BCV oficial automática o manual)
const bsFmt = n => 'Bs ' + Number(n || 0).toLocaleString('es-VE',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = n => '$' + Number(n || 0).toFixed(2) +
  (RATE_BCV > 0 ? ' · ' + bsFmt(Number(n || 0) * RATE_BCV) : '');
const moneyUsd = n => '$' + Number(n || 0).toFixed(2);
function rateBar(rates) {
  if (!rates || !(rates.tasa_bcv > 0))
    return '<div class="rate-bar">💵 Tasa BCV: actualizando…</div>';
  const fecha = rates.fecha ? new Date(rates.fecha).toLocaleDateString('es-VE') : '';
  return `<div class="rate-bar">💵 <b>$1 = ${bsFmt(rates.tasa_bcv)}</b> BCV oficial${fecha ? ' · ' + fecha : ''}` +
    (rates.tasa_variante > 0 ? ` &nbsp;|&nbsp; Variante: ${bsFmt(rates.tasa_variante)}` : '') +
    '</div>';
}
const semaforoBadge = p => !p.semaforo ? '' :
  `<span class="badge sem-${p.semaforo}">${p.semaforo === 'verde' ? '🟢' :
    p.semaforo === 'amarillo' ? '🟡' : '🔴'} Margen ${Math.round(p.margin_pct)}%</span>`;
const MENU_CATEGORIES = ['Panadería','Pastelería','Charcutería','Víveres',
  'Bebidas no alcohólicas'];
const CATEGORY_SUGGESTIONS = [...MENU_CATEGORIES,'Dulces y galletas',
  'Lácteos y huevos','Carnes rojas y blancas','Pescados y mariscos',
  'Frutas y vegetales','Granos y cereales','Aceites, grasas y vinagres','Especias y condimentos',
  'Salsas y aderezos envasados','Azúcares y edulcorantes','Procesados','Pre-elaborado',
  'Bebidas (no alcohólicas)','Bebidas alcohólicas','Envases y desechables',
  'Limpieza y sanitización','Otros'];
// Ilustraciones dibujadas (SVG propio, sin imágenes externas ni emojis)
function categoryArt(cat) {
  const art = {
    'Panadería': '<ellipse cx="50" cy="62" rx="34" ry="20" fill="#e8a04c"/><path d="M28 54q6-8 14-2M45 50q6-8 14-2M62 54q6-8 12-2" stroke="#fff3df" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M22 70q28 12 56 0" stroke="#b3541e" stroke-width="4" fill="none" stroke-linecap="round"/>',
    'Pastelería': '<rect x="24" y="52" width="52" height="28" rx="5" fill="#f6c6d8"/><path d="M24 58q9 10 17 0t17 0 18 0v-6H24z" fill="#fff"/><rect x="32" y="36" width="36" height="18" rx="4" fill="#f9dce8"/><circle cx="50" cy="30" r="7" fill="#d64570"/><path d="M50 23q4-8 12-8" stroke="#2e7d32" stroke-width="4" fill="none" stroke-linecap="round"/>',
    'Charcutería': '<circle cx="38" cy="58" r="22" fill="#f3c969"/><circle cx="31" cy="50" r="5" fill="#fff3df"/><circle cx="45" cy="64" r="6" fill="#fff3df"/><circle cx="42" cy="48" r="3" fill="#fff3df"/><rect x="58" y="38" width="26" height="40" rx="12" fill="#c65b4e"/><circle cx="70" cy="50" r="4" fill="#f6d7c8"/><circle cx="76" cy="64" r="3" fill="#f6d7c8"/>',
    'Víveres': '<path d="M24 42h52l-6 38H30z" fill="#d98e4a"/><path d="M36 42q14-24 28 0" stroke="#8a4b16" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M32 56h36M35 68h30" stroke="#fff3df" stroke-width="5" stroke-linecap="round"/><rect x="42" y="24" width="16" height="20" rx="3" fill="#7fb069"/>',
    'Bebidas no alcohólicas': '<path d="M42 22h16v10l6 10v38a6 6 0 0 1-6 6H42a6 6 0 0 1-6-6V42l6-10z" fill="#4aa3c7"/><rect x="42" y="14" width="16" height="9" rx="2" fill="#b3541e"/><rect x="38" y="54" width="24" height="18" rx="3" fill="#fff3df"/><circle cx="50" cy="63" r="5" fill="#e8a04c"/>',
  };
  const body = art[cat] || '<path d="M28 36h44l-5 46H33z" fill="#e8a04c"/><path d="M38 36q12-18 24 0" stroke="#b3541e" stroke-width="6" fill="none" stroke-linecap="round"/><circle cx="50" cy="58" r="11" fill="#fff3df"/>';
  return `<svg class="cat-art" viewBox="0 0 100 100" role="img" aria-label="${esc(cat)}">${body}</svg>`;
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
const waIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style="vertical-align:-3px"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1.1 2.2 1.4 2.5 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.1z"/></svg>';

// ============ Alertas: sonido + aviso visual ============
// Sonido generado en el navegador (sin archivos). El navegador solo
// deja sonar después de que la persona tocó algo en la página.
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

// ============ CLIENTE: menú y chat de pedidos ============
// Instalación como icono: el navegador no permite instalar en silencio;
// se guarda el evento y se ofrece con un botón discreto en el encabezado.
let deferredInstall = null;
const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const installDone = () => isStandalone() ||
  localStorage.getItem('app-installed') === '1';
function hideInstallBtn() {
  const b = $('#install-btn');
  if (b) b.hidden = true;
}
function showInstallBtn() {
  const b = $('#install-btn');
  if (b && deferredInstall && !installDone()) b.hidden = false;
  else hideInstallBtn();
}
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  if (installDone()) return;
  deferredInstall = e;
  showInstallBtn();
});
// Ya instalada: el botón de instalación desaparece para siempre.
window.addEventListener('appinstalled', () => {
  deferredInstall = null;
  localStorage.setItem('app-installed', '1');
  hideInstallBtn();
});
try {
  matchMedia('(display-mode: standalone)').addEventListener('change', e => {
    if (e.matches) { localStorage.setItem('app-installed', '1'); hideInstallBtn(); }
  });
  if (navigator.getInstalledRelatedApps)
    navigator.getInstalledRelatedApps().then(apps => {
      if (apps && apps.length) {
        localStorage.setItem('app-installed', '1'); hideInstallBtn();
      }
    }).catch(() => {});
} catch {}
const slugMatch = location.pathname.match(/^\/p\/([a-z0-9-]+)/);
if (slugMatch) customerChat(slugMatch[1]); else adminApp();

async function customerChat(slug) {
  let bakery, products, categories, rates;
  try {
    ({ bakery, products, categories, rates } = await api('/api/public/' + slug));
    categories = categories && categories.length ? categories
      : [...new Set(products.map(p => p.menu_category || 'Panadería'))]
          .map(name => ({ name, count: products.filter(p =>
            (p.menu_category || 'Panadería') === name).length }));
    RATE_BCV = rates ? rates.tasa_bcv : 0;
  } catch {
    app.innerHTML = '<div class="wrap"><div class="card">Panadería no encontrada. Revisa el enlace.</div></div>';
    return;
  }
  document.title = bakery.name;
  const order = { items: [], customer_name: '', phone: '', fulfillment: 'retiro',
    address: '', date: '', time: '', notes: '' };
  const transcript = [];
  app.innerHTML = `
    <header class="top hero"><div class="in"><div><h1>🍞 ${esc(bakery.name)}</h1>
    <small>Panadería · Pastelería · Charcutería · Víveres</small></div>
    <button class="btn install small" id="install-btn" hidden>📲 Instalar</button>
    </div></header>${rateBar(rates)}
    <div class="wrap customer-wrap">
      <section class="menu-hero">
        <h2>¿Qué quieres pedir hoy?</h2>
        <p>Elige una categoría, agrega tus productos y confirma por el chat.</p>
      </section>
      <div id="menu"></div>
      <div id="cart"></div>
      <div class="chat" id="chat"></div>
      <div id="controls"></div>
    </div>`;
  const installBtn = $('#install-btn');
  installBtn.onclick = async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    const choice = await deferredInstall.userChoice.catch(() => null);
    if (choice && choice.outcome === 'accepted')
      localStorage.setItem('app-installed', '1');
    deferredInstall = null;
    hideInstallBtn();
  };
  showInstallBtn();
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
      b.onclick = () => { say(label, 'me'); controls.innerHTML = ''; fn(); };
      box.appendChild(b);
    });
    scroll();
  }
  function askText(placeholder, fn, optional = false) {
    controls.innerHTML = `<div class="chatbar">
      <input id="txt" placeholder="${placeholder}" autocomplete="off">
      <button class="btn" id="send">Enviar</button></div>
      ${optional ? '<button class="btn ghost block" id="skip">Saltar</button>' : ''}`;
    const input = $('#txt'); input.focus();
    const go = () => { const v = input.value.trim(); if (!v && !optional) return;
      say(v || '(sin dato)', 'me'); controls.innerHTML = ''; fn(v); };
    $('#send').onclick = go;
    input.onkeydown = e => { if (e.key === 'Enter') go(); };
    if (optional) $('#skip').onclick = () => { say('(saltar)', 'me'); controls.innerHTML = ''; fn(''); };
    scroll();
  }

  let cat = null; // categoría del menú abierta
  const menuBox = $('#menu'), cartBox = $('#cart');
  const cartQty = id => order.items.filter(i => i.product_id === id)
    .reduce((a, i) => a + i.qty, 0);
  function renderCart() {
    if (!order.items.length) { cartBox.innerHTML = ''; return; }
    const total = order.items.reduce((a, i) => a + i.qty * i.price, 0);
    cartBox.innerHTML = `<section class="card cart-card">
      <h3>Tu pedido</h3>
      ${order.items.map((i, k) => `<div class="row"><span>
        <b>${i.qty} × ${esc(i.name)}</b><br><small class="muted">${money(i.price)} c/u</small></span>
        <span class="qty-ctl">
          <button class="btn ghost small" data-cart-dec="${k}">−</button>
          <button class="btn ghost small" data-cart-inc="${k}">+</button>
          <b>${money(i.qty * i.price)}</b></span></div>`).join('')}
      <div class="row total-row"><span>Total</span><b>${money(total)}</b></div>
      <button class="btn block" id="cart-confirm">Confirmar pedido</button>
      <button class="btn ghost block" id="cart-more">Seguir comprando</button>
    </section>`;
    cartBox.querySelectorAll('[data-cart-inc]').forEach(b => b.onclick = () => {
      order.items[+b.dataset.cartInc].qty++; renderCart(); renderMenu(false);
    });
    cartBox.querySelectorAll('[data-cart-dec]').forEach(b => b.onclick = () => {
      const i = order.items[+b.dataset.cartDec];
      i.qty--; if (i.qty <= 0) order.items.splice(+b.dataset.cartDec, 1);
      renderCart(); renderMenu(false);
    });
    $('#cart-confirm').onclick = () => {
      say('Quiero confirmar mi pedido.', 'me');
      menuBox.innerHTML = ''; cartBox.innerHTML = '';
      askName();
    };
    $('#cart-more').onclick = () => { cat = null; renderMenu(); };
  }
  function renderMenu(scrollTop = true) {
    if (!products.length) {
      menuBox.innerHTML = '<div class="card">Todavía no hay productos cargados.</div>';
      return;
    }
    if (!cat) {
      menuBox.innerHTML = `<div class="menu-grid">${categories.map(c => `
        <button class="menu-card" data-menu-cat="${esc(c.name)}">
          ${categoryArt(c.name)}
          <b>${esc(c.name)}</b>
          <small>${c.count} producto${c.count === 1 ? '' : 's'}</small>
        </button>`).join('')}</div>`;
      menuBox.querySelectorAll('[data-menu-cat]').forEach(b => b.onclick = () => {
        cat = b.dataset.menuCat;
        say(cat, 'me');
        renderMenu();
      });
    } else {
      const list = products.filter(p => (p.menu_category || 'Panadería') === cat);
      menuBox.innerHTML = `
        <button class="btn ghost small" id="menu-back">← Categorías</button>
        <div class="cat-head">${categoryArt(cat)}<h2>${esc(cat)}</h2></div>
        <div class="product-grid">${list.map(p => `
          <article class="product-card">
            ${categoryArt(cat)}
            <h3>${esc(p.name)}</h3>
            <p class="price-pill">${money(p.price)}</p>
            ${cartQty(p.id) ? `<p class="in-cart">En tu pedido: ${cartQty(p.id)}</p>` : ''}
            <button class="btn small block" data-add="${p.id}">Agregar</button>
          </article>`).join('') || '<div class="card">Sin productos en esta categoría.</div>'}
        </div>`;
      $('#menu-back').onclick = () => { cat = null; renderMenu(); };
      menuBox.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
        const p = products.find(x => x.id == b.dataset.add);
        const existing = order.items.find(i => i.product_id === p.id);
        if (existing) existing.qty++;
        else order.items.push({ product_id: p.id, name: p.name, qty: 1, price: p.price });
        banner('Agregado: ' + p.name);
        renderCart(); renderMenu(false);
      });
    }
    if (scrollTop) window.scrollTo(0, 0);
  }
  function askProduct() {
    say(`¡Hola! Bienvenido a ${bakery.name}. Elige una categoría del menú y agrega lo que quieras pedir.`);
    renderMenu();
    renderCart();
  }
  function askName() { say('¿A nombre de quién es el pedido?');
    askText('Tu nombre', v => { order.customer_name = v; askPhone(); }); }
  function askPhone() { say('¿Tu número de teléfono? (opcional, para avisarte)');
    askText('Ej. 0414 1234567', v => { order.phone = v; askFulfillment(); }, true); }
  function askFulfillment() {
    say('¿Retiras en la panadería o te lo llevamos (delivery)?');
    chips([['🏪 Retiro', () => { order.fulfillment = 'retiro'; askDate(); }],
           ['🛵 Delivery', () => { order.fulfillment = 'delivery';
             say('¿Cuál es tu dirección?');
             askText('Dirección', v => { order.address = v; askDate(); }); }]]);
  }
  function askDate() {
    say('¿Para cuándo lo quieres?');
    const fmt = d => d.toISOString().slice(0, 10);
    const today = new Date(), tomorrow = new Date(Date.now() + 864e5);
    chips([['Hoy', () => { order.date = fmt(today); askTime(); }],
           ['Mañana', () => { order.date = fmt(tomorrow); askTime(); }],
           ['Otra fecha', () => askText('Fecha (AAAA-MM-DD)', v => { order.date = v; askTime(); })]]);
  }
  function askTime() {
    say('¿A qué hora?');
    chips(['8:00', '10:00', '12:00', '16:00', '18:00'].map(t =>
      [t, () => { order.time = t; askNotes(); }])
      .concat([['Otra hora', () => askText('Hora', v => { order.time = v; askNotes(); })]]));
  }
  function askNotes() {
    say('¿Alguna nota? (opcional)');
    askText('Ej. sin azúcar, bien tostado…', v => { order.notes = v; summary(); }, true);
  }
  function summary() {
    const total = order.items.reduce((s, i) => s + i.qty * i.price, 0);
    say('Este es tu pedido:\n' +
      order.items.map(i => `• ${i.qty} × ${i.name} — ${money(i.qty * i.price)}`).join('\n') +
      `\nTotal: ${money(total)}\nNombre: ${order.customer_name}` +
      `\n${order.fulfillment === 'delivery' ? 'Delivery a: ' + order.address : 'Retiro en panadería'}` +
      `\nFecha: ${order.date} ${order.time}` +
      (order.notes ? `\nNota: ${order.notes}` : '') +
      '\n¿Confirmas el pedido?');
    chips([['✅ Sí, confirmar', confirm], ['↩️ Empezar de nuevo', () => location.reload()]]);
  }
  async function confirm() {
    try {
      const r = await api('/api/public/' + slug + '/order', {
        method: 'POST',
        body: { ...order, items: order.items.map(i => ({ product_id: i.product_id, qty: i.qty })),
                messages: transcript },
      });
      say(`🎉 ¡Pedido guardado! Número #${r.order_id}, total ${money(r.total)}. ` +
          `La panadería ya lo tiene en su aplicación. ¡Gracias!`);
      controls.innerHTML = '<button class="btn block" onclick="location.reload()">Hacer otro pedido</button>';
      watchOrder(r.token);
    } catch (e) {
      say('Hubo un error guardando el pedido: ' + e.message + '. Inténtalo otra vez.');
      chips([['Reintentar', confirm]]);
    }
  }
  // Solo respuestas manuales de la panadería. Sin estados del pedido:
  // Ningún aviso automático de avance para el cliente.
  function watchOrder(token) {
    if (!token) return;
    let lastMsgId = 0;
    setInterval(async () => {
      try {
        const d = await api('/api/order-status?token=' + encodeURIComponent(token));
        for (const m of d.messages) {
          if (m.id > lastMsgId) {
            lastMsgId = m.id;
            say(m.text);
            beep(2);
            notify('🔔 ' + bakery.name, m.text);
          }
        }
      } catch {}
    }, 12000);
  }
  askProduct();
}

// ============ ADMINISTRADOR ============
async function adminApp() {
  let bakery = null;
  try { bakery = (await api('/api/me')).bakery; } catch {}
  if (!bakery) return authScreen();
  let tab = 'hoy';
  let invCat = '', costosCat = '', invSearch = '', openRecipeId = null;
  let pendingBadge = 0;
  // Alertas del administrador: pregunta cada 12 s si entró un pedido
  // nuevo; si sí, suena, sale el aviso y se marca la pestaña Pedidos.
  let alertBaseline = null;
  async function pollAlerts() {
    try {
      const a = await api('/api/alerts');
      pendingBadge = a.pending_count;
      if (alertBaseline === null) {
        alertBaseline = a.latest_order_id;
      } else if (a.latest_order_id > alertBaseline) {
        alertBaseline = a.latest_order_id;
        beep(3);
        notify('🧾 ¡Pedido nuevo!',
          a.latest_order ? `${a.latest_order.customer_name} — ${money(a.latest_order.total)}` : '');
        if (tab === 'pedidos' || tab === 'hoy' || tab === 'chat') render();
      }
      const badge = $('.tab-badge');
      if (badge) badge.textContent = pendingBadge || '';
    } catch {}
  }
  pollAlerts();
  setInterval(pollAlerts, 12000);
  const tabs = [['hoy', '🏠', 'Hoy'], ['pedidos', '🧾', 'Pedidos'],
    ['chat', '💬', 'Chat'], ['productos', '🥐', 'Productos'],
    ['fichas', '🧾', 'Fichas'], ['ingredientes', '🧂', 'Ingredientes'],
    ['costos', '💰', 'Costos'], ['clientes', '👥', 'Clientes'],
    ['ajustes', '⚙️', 'Ajustes']];
  function shell(content) {
    RATE_BCV = bakery.rate ? bakery.rate.tasa_bcv : (bakery.tasa_bcv_efectiva || 0);
    app.innerHTML = `
      <header class="top"><div class="in"><div><h1>🍞 ${esc(bakery.name)}</h1>
      <small>Panel del administrador</small></div></div></header>${rateBar(bakery.rate)}
      <div class="wrap">${content}</div>
      <nav class="tabs">${tabs.map(([id, ic, label]) =>
        `<button data-tab="${id}" class="${tab === id ? 'on' : ''}">
         <span class="ic">${ic}</span>${label}${id === 'pedidos' && pendingBadge
           ? `<span class="tab-badge">${pendingBadge}</span>` : ''}</button>`).join('')}</nav>`;
    document.querySelectorAll('[data-tab]').forEach(b =>
      b.onclick = () => { tab = b.dataset.tab; render(); });
  }
  async function render() {
    shell('<p class="muted">Cargando…</p>');
    try {
      if (tab === 'hoy') await viewHoy();
      else if (tab === 'pedidos') await viewPedidos();
      else if (tab === 'chat') await viewChat();
      else if (tab === 'productos') await viewProductos();
      else if (tab === 'fichas') await viewFichas();
      else if (tab === 'ingredientes') await viewIngredientes();
      else if (tab === 'costos') await viewCostos();
      else if (tab === 'clientes') await viewClientes();
      else viewAjustes();
    } catch (e) { shell('<div class="card err">' + esc(e.message) + '</div>'); }
  }

  async function viewHoy() {
    const s = await api('/api/summary');
    const link = location.origin + '/p/' + bakery.slug;
    shell(`
      <div class="card"><h3>💬 Pedidos por chat</h3>
      <p class="muted">Comparte este enlace con tus clientes (WhatsApp, Instagram o QR en el local).
      Al abrirlo pueden agregarlo como icono en su teléfono y pedir por el chat.
      El pedido llega guardado aquí, sin pasar por WhatsApp.</p>
      <input readonly value="${link}" onclick="this.select()">
      <button class="btn block" id="copy">Copiar enlace de clientes</button>
      ${bakery.whatsapp ? `<a class="btn wa block" href="https://wa.me/${esc(bakery.whatsapp.replace('+', ''))}" target="_blank">${waIcon} WhatsApp de la panadería: ${esc(bakery.whatsapp)}</a>` : '<p class="muted">Agrega tu número de WhatsApp en Ajustes.</p>'}
      <button class="btn ghost block" id="alerts-on">🔔 Activar alertas con sonido</button>
      <p class="muted">Con la aplicación abierta, cuando entre un pedido nuevo sonará una alerta y saldrá un aviso. Si aceptas las notificaciones del navegador, también te avisará aunque estés en otra pestaña.</p>
      </div>
      <div class="grid2">
        <div class="card"><div class="muted">Pedidos pendientes</div><div class="big">${s.pending_count}</div></div>
        <div class="card"><div class="muted">Ventas de la semana</div><div class="big">${money(s.week_sales)}</div></div>
      </div>
      <h2>👨‍🍳 Producción por hornear</h2>
      <div class="card">${Object.keys(s.production).length
        ? Object.entries(s.production).map(([n, q]) =>
          `<div class="row"><span>${esc(n)}</span><b>× ${q}</b></div>`).join('')
        : '<p class="muted">Nada pendiente por hornear.</p>'}</div>
      <h2>⚠️ Stock bajo (${s.low_stock.length})</h2>
      <div class="card">${s.low_stock.length
        ? s.low_stock.map(p => `<div class="row"><span>${esc(p.name)}</span>
          <span class="badge b-low">${p.stock} ${esc(p.unit)}</span></div>`).join('')
        : '<p class="muted">Todo el stock está bien.</p>'}</div>
      <h2>🛵 Próximas entregas</h2>
      <div class="card">${s.upcoming.length
        ? s.upcoming.map(o => `<div class="row"><span><b>${esc(o.customer_name)}</b>
          <span class="muted">${esc(o.date)} ${esc(o.time)}</span></span>
          <span class="badge b-${o.status}">${o.status}</span></div>`).join('')
        : '<p class="muted">Sin pedidos activos.</p>'}</div>`);
    $('#alerts-on').onclick = async () => {
      beep(2);
      if ('Notification' in window && Notification.permission === 'default')
        await Notification.requestPermission().catch(() => {});
      banner('🔔 Alertas activadas');
    };
    $('#copy').onclick = async () => {
      await navigator.clipboard.writeText(link).catch(() => {});
      $('#copy').textContent = '✅ Enlace copiado';
    };
  }

  async function viewPedidos() {
    const { orders } = await api('/api/orders');
    const next = { pendiente: 'horneando', horneando: 'listo', listo: 'entregado' };
    shell(`<h2>🧾 Pedidos</h2><div id="warn"></div>` + (orders.length ? orders.map(o => `
      <div class="card" id="order-${o.id}">
        <div class="row"><b>#${o.id} ${esc(o.customer_name)}</b>
        <span class="badge b-${o.status}">${o.status}</span></div>
        <p class="muted">${o.source === 'chat' ? '💬 Por chat' : '✍️ Manual'} ·
        ${esc(o.date)} ${esc(o.time)} · ${o.fulfillment === 'delivery' ? '🛵 ' + esc(o.address) : '🏪 Retiro'}
        ${o.phone ? ' · 📞 ' + esc(o.phone) : ''}</p>
        ${o.items.map(i => `<div class="row"><span>${i.qty} × ${esc(i.product_name)}</span>
          <span>${money(i.qty * i.price)}</span></div>`).join('')}
        ${o.notes ? `<p class="muted">Nota: ${esc(o.notes)}</p>` : ''}
        <div class="row"><b>Total</b><b>${money(o.total)}</b></div>
        <div class="row"><span class="badge ${o.payment === 'pagado' ? 'b-pagado' : 'b-debe'}">
          ${o.payment === 'pagado' ? 'Pagado' : 'Debe'}</span>
          <span>
          ${o.phone ? `<a class="btn wa small" target="_blank" href="https://wa.me/${esc(o.phone.replace(/[^0-9]/g, ''))}?text=${encodeURIComponent('Hola ' + o.customer_name + ', tu pedido #' + o.id + ' está ' + o.status)}">${waIcon}</a>` : ''}
          <button class="btn ghost small" data-pay="${o.id}">${o.payment === 'pagado' ? 'Marcar debe' : 'Marcar pagado'}</button>
          ${next[o.status] ? `<button class="btn small" data-next="${o.id}" data-to="${next[o.status]}">Pasar a ${next[o.status]}</button>` : ''}
          </span></div>
        <div class="row"><span class="muted">Administrar</span><span>
          <button class="btn ghost small" data-edit="${o.id}">✏️ Editar</button>
          <button class="btn ghost small danger" data-del-order="${o.id}">🗑 Eliminar</button>
        </span></div>
        <div id="edit-${o.id}"></div>
      </div>`).join('') : '<div class="card muted">Todavía no hay pedidos. Comparte tu enlace de clientes desde Hoy.</div>'));
    document.querySelectorAll('[data-next]').forEach(b => b.onclick = async () => {
      const r = await api('/api/orders/' + b.dataset.next,
        { method: 'PATCH', body: { status: b.dataset.to } });
      if (r.warnings && r.warnings.length)
        banner('⚠️ ' + r.warnings.join(' · '));
      else if (b.dataset.to === 'entregado')
        banner('✅ Entregado. Ingredientes descontados de Ingredientes.');
      render();
    });
    document.querySelectorAll('[data-pay]').forEach(b => b.onclick = async () => {
      const o = orders.find(x => x.id == b.dataset.pay);
      await api('/api/orders/' + b.dataset.pay, { method: 'PATCH',
        body: { payment: o.payment === 'pagado' ? 'pendiente' : 'pagado' } });
      render();
    });
    document.querySelectorAll('[data-del-order]').forEach(b => b.onclick = async () => {
      if (confirm('¿Eliminar este pedido para siempre?')) {
        await api('/api/orders/' + b.dataset.delOrder, { method: 'DELETE' });
        render();
      }
    });
    document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
      const o = orders.find(x => x.id == b.dataset.edit);
      const box = $('#edit-' + o.id);
      box.innerHTML = `
        <label>Cliente</label><input id="e-name-${o.id}" value="${esc(o.customer_name)}">
        <div class="grid2"><div><label>Teléfono</label>
        <input id="e-phone-${o.id}" value="${esc(o.phone)}"></div>
        <div><label>Entrega</label><select id="e-ful-${o.id}">
          <option value="retiro" ${o.fulfillment === 'retiro' ? 'selected' : ''}>Retiro</option>
          <option value="delivery" ${o.fulfillment === 'delivery' ? 'selected' : ''}>Delivery</option>
        </select></div></div>
        <label>Dirección</label><input id="e-addr-${o.id}" value="${esc(o.address)}">
        <div class="grid2"><div><label>Fecha</label>
        <input id="e-date-${o.id}" value="${esc(o.date)}" placeholder="AAAA-MM-DD"></div>
        <div><label>Hora</label><input id="e-time-${o.id}" value="${esc(o.time)}"></div></div>
        <label>Productos (cantidad × precio)</label>
        ${o.items.map((i, k) => `<div class="grid2">
          <div><input id="e-item-name-${o.id}-${k}" value="${esc(i.product_name)}"></div>
          <div class="grid2"><input id="e-item-qty-${o.id}-${k}" type="number" step="0.1" value="${i.qty}">
          <input id="e-item-price-${o.id}-${k}" type="number" step="0.01" value="${i.price}"></div>
        </div>`).join('')}
        <label>Nota</label><input id="e-notes-${o.id}" value="${esc(o.notes)}">
        <button class="btn block" id="e-save-${o.id}">Guardar cambios</button>
        <button class="btn ghost block" id="e-cancel-${o.id}">Cancelar</button>`;
      $('#e-cancel-' + o.id).onclick = () => { box.innerHTML = ''; };
      $('#e-save-' + o.id).onclick = async () => {
        const items = o.items.map((i, k) => ({
          product_id: i.product_id,
          name: $('#e-item-name-' + o.id + '-' + k).value,
          qty: Number($('#e-item-qty-' + o.id + '-' + k).value) || 0,
          price: Number($('#e-item-price-' + o.id + '-' + k).value) || 0,
        })).filter(i => i.name && i.qty > 0);
        await api('/api/orders/' + o.id, { method: 'PUT', body: {
          customer_name: $('#e-name-' + o.id).value,
          phone: $('#e-phone-' + o.id).value,
          fulfillment: $('#e-ful-' + o.id).value,
          address: $('#e-addr-' + o.id).value,
          date: $('#e-date-' + o.id).value,
          time: $('#e-time-' + o.id).value,
          notes: $('#e-notes-' + o.id).value,
          items } });
        banner('✅ Pedido actualizado');
        render();
      };
    });
  }

  async function viewChat() {
    const { conversations } = await api('/api/conversations');
    shell('<h2>💬 Conversaciones</h2>' +
      (conversations.length ? conversations.map(c => `
      <div class="card"><div class="row"><b>${esc(c.customer_name)}</b>
      <span><span class="muted">Pedido #${c.order_id || '—'}</span>
      <button class="btn ghost small danger" data-del-conv="${c.id}">🗑 Eliminar</button></span></div>
      <div class="chat">${c.messages.map(m =>
        `<div class="msg ${m.sender === 'cliente' ? 'me' : 'bot'}">${esc(m.text)}</div>`).join('')}</div>
      <div class="chatbar"><input id="reply-${c.id}" placeholder="Responder como la panadería…">
      <button class="btn" data-reply="${c.id}">Enviar</button></div></div>`).join('')
      : '<div class="card muted">Aún no hay conversaciones. Cuando un cliente pida por el chat, aparecerá aquí.</div>'));
    document.querySelectorAll('[data-del-conv]').forEach(b => b.onclick = async () => {
      if (confirm('¿Eliminar esta conversación para siempre?')) {
        await api('/api/conversations/' + b.dataset.delConv, { method: 'DELETE' });
        render();
      }
    });
    document.querySelectorAll('[data-reply]').forEach(b => b.onclick = async () => {
      const input = $('#reply-' + b.dataset.reply);
      if (!input.value.trim()) return;
      await api(`/api/conversations/${b.dataset.reply}/reply`,
        { method: 'POST', body: { text: input.value.trim() } });
      render();
    });
  }

  async function viewProductos() {
    const data = await api('/api/products');
    const products = data.sellable || data.products.filter(p =>
      p.kind === 'producto' || p.kind === 'vivere');
    shell(`<h2>🥐 Productos vendibles</h2>
      <div class="card"><p class="muted">Aquí va <b>solo lo que se vende al cliente</b>:
      elaborados (pan francés, campesino, canilla, gallego, dulces…) y víveres de reventa.
      La levadura, la harina, el aceite y el azúcar <b>no se venden</b>: van en la pestaña
      <b>🧂 Ingredientes</b>. La receta de cada pan va en <b>🧾 Fichas</b>, una por producto.</p></div>
      <div class="card"><h3 id="p-title">Agregar producto vendible</h3>
      <label>Nombre</label><input id="p-name" placeholder="Ej. Cachito de jamón / Refresco 2L / Harina">
      <div class="grid2"><div><label>Tipo</label><select id="p-kind">
        <option value="producto">🥐 Elaborado vendible (pan francés, campesino, canilla, gallego, dulces…)</option>
        <option value="vivere">🛒 Vívere / reventa (refresco, atún, helado, harina PAN, mayonesa…)</option></select></div>
      <div><label>Unidad</label><input id="p-unit" value="unidad" placeholder="unidad, kg, litro…"></div></div>
      <div class="grid2"><div id="p-cost-wrap"><label id="p-cost-label">Costo por unidad $</label>
      <input id="p-cost" type="number" step="0.01" value="0">
      <p class="muted" id="p-cost-help"></p></div>
      <div id="p-recipe-note" class="card" hidden><b>🧾 El costo sale de la receta</b>
      <p class="muted">No pongas costo aquí: primero guarda el producto y luego agrega
      cada ingrediente con su cantidad en Fichas. Ahí se calcula el costo por unidad
      y el precio de venta sugerido.</p></div>
      <div><label id="p-price-label">Precio de venta $</label><input id="p-price" type="number" step="0.01" value="0">
      <p class="muted" id="p-price-help"></p>
      <p class="muted" id="p-gain"></p></div></div>
      <div id="p-gainpct-row" hidden><label>% de ganancia sobre el costo (reventa)</label>
      <input id="p-gain-pct" type="number" step="0.1" min="0" value="0">
      <p class="muted">Si pones un % (ej. 50), el precio de venta se calcula solo:
      costo + ese % de ganancia. Déjalo en 0 para poner el precio a mano.</p></div>
      <div class="grid2"><div><label>Stock</label><input id="p-stock" type="number" step="0.1" value="0"></div>
      <div><label>Mínimo</label><input id="p-min" type="number" step="0.1" value="0"></div></div>
      <h3>🗺️ Mapa de compras</h3>
      <div class="grid2"><div><label>Categoría</label>
      <input id="p-category" list="cat-list" placeholder="Ej. Granos y cereales">
      <datalist id="cat-list">${CATEGORY_SUGGESTIONS.map(c => `<option value="${c}">`).join('')}</datalist></div>
      <div><label>Proveedor</label><input id="p-supplier" placeholder="Nombre del proveedor"></div></div>
      <div class="grid2"><div><label>Cantidad de la presentación</label>
      <input id="p-pack-qty" type="number" step="0.001" value="0" placeholder="Ej. 25 (saco) o 12 (bulto)"></div>
      <div><label>Unidad de compra</label><select id="p-pack-unit">
        <option value="">—</option><option value="kg">kg</option>
        <option value="litro">litro</option><option value="unidad">unidad</option></select></div></div>
      <div class="grid2"><div><label>Precio de compra de la presentación $</label>
      <input id="p-pack-price" type="number" step="0.01" value="0"></div>
      <div><label>% pérdida al limpiar/preparar (rendimiento)</label>
      <input id="p-loss" type="number" step="0.1" min="0" max="95" value="0"></div></div>
      <p class="muted" id="p-pack-help">Si llenas la presentación, el precio unitario se calcula solo: precio de la presentación ÷ cantidad.</p>
      <button class="btn block" id="p-add">Agregar</button>
      <button class="btn ghost block" id="p-cancel" hidden>Cancelar edición</button></div>` +
      `<div class="card"><label>Buscar en productos vendibles</label>
        <input id="inv-search" placeholder="Nombre, categoría o proveedor…" value="${esc(invSearch)}">
        <div class="menu-grid admin-menu">
          <button class="menu-card ${!invCat ? 'on' : ''}" data-inv-cat="">
            ${categoryArt('Víveres')}<b>Todo</b><small>${products.length} artículos</small></button>
          ${[...new Set(products.filter(p => p.kind === 'producto' || p.kind === 'vivere')
              .map(p => p.menu_category || 'Panadería'))]
            .sort((a, b) => (MENU_CATEGORIES.indexOf(a) < 0 ? 99 : MENU_CATEGORIES.indexOf(a)) -
                            (MENU_CATEGORIES.indexOf(b) < 0 ? 99 : MENU_CATEGORIES.indexOf(b)))
            .map(c => `<button class="menu-card ${invCat === c ? 'on' : ''}" data-inv-cat="${esc(c)}">
              ${categoryArt(c)}<b>${esc(c)}</b>
              <small>${products.filter(p => p.menu_category === c).length} productos</small></button>`).join('')}
        </div></div>` +
      (() => {
        const q = invSearch.trim().toLowerCase();
        const match = p => !q || [p.name, p.category, p.menu_category, p.supplier]
          .join(' ').toLowerCase().includes(q);
        const groups = [];
        const sellable = products.filter(p =>
          (p.kind === 'producto' || p.kind === 'vivere') && match(p) &&
          (!invCat || p.menu_category === invCat));
        for (const c of [...new Set(sellable.map(p => p.menu_category || 'Panadería'))]
          .sort((a, b) => (MENU_CATEGORIES.indexOf(a) < 0 ? 99 : MENU_CATEGORIES.indexOf(a)) -
                          (MENU_CATEGORIES.indexOf(b) < 0 ? 99 : MENU_CATEGORIES.indexOf(b))))
          groups.push([c, sellable.filter(p => (p.menu_category || 'Panadería') === c)]);
        return groups;
      })().map(([title, list]) => {
        if (!list.length) return '';
        return `<div class="cat-head">${categoryArt(title)}<h2>${esc(title)} (${list.length})</h2></div>` + list.map(p => `<div class="card"><div class="row">
        <span><b>${esc(p.name)}</b>
        ${p.stock <= p.min_stock ? '<span class="badge b-low">Stock bajo</span>' : ''}
        ${p.kind === 'producto' && !(p.price > 0) ? '<span class="badge">Precio por definir</span>' : ''}
        ${p.kind === 'producto' && !p.recipe ? '<span class="badge">Sin receta</span>' : ''}
        ${p.loss ? '<span class="badge b-low">⚠️ PÉRDIDA</span>' : ''}</span>
        <span><button class="btn ghost small" data-adj="${p.id}" data-d="-1">−</button>
        <b> ${Number(p.stock).toFixed(2).replace(/\.?0+$/, '')} ${esc(p.unit)} </b>
        <button class="btn ghost small" data-adj="${p.id}" data-d="1">+</button></span></div>
        <p class="muted">${p.kind === 'vivere'
          ? `Compra al proveedor ${money(p.cost)} · Venta ${money(p.price)} ·
             Ganancia <b class="${p.profit < 0 ? 'err' : 'ok'}">${money(p.profit)}</b> por unidad ·
             Margen ${Math.round(p.margin_pct)}% · Mínimo ${p.min_stock}`
          : p.recipe
          ? `Costo real por receta: <b>${money(p.real_cost)}</b> · ${p.price > 0 ? `Precio ${money(p.price)} · Ganancia ${money(p.profit)}` : 'Precio por definir'} · Mínimo ${p.min_stock}`
          : p.kind === 'producto'
          ? `Sin receta todavía: el costo se calcula al agregar los ingredientes · ${p.price > 0 ? 'Precio ' + money(p.price) : 'Precio por definir'} · Mínimo ${p.min_stock}`
          : `Costo ${money(p.cost)} · Precio ${money(p.price)} · Mínimo ${p.min_stock}`}</p>
        <p class="muted">${semaforoBadge(p)}
        ${p.category ? `🏷️ ${esc(p.category)} · ` : ''}${p.supplier ? `Proveedor: ${esc(p.supplier)} · ` : ''}
        ${p.pack_qty > 0 ? `Presentación: ${p.pack_qty} ${esc(p.pack_unit || p.unit)} por ${money(p.pack_price)} → precio unitario <b>${money(p.unit_cost)}</b> · ` : ''}
        ${p.loss_pct > 0 ? `Rendimiento ${Math.round(p.factor_rendimiento * 100)}% (pérdida ${p.loss_pct}%) → precio final utilizable <b>${money(p.usable_cost)}</b> · ` : ''}
        ${p.kind === 'preelaborado' && p.recipe ? `Costo por ${esc(p.unit)}: <b>${money(p.real_cost)}</b> · ` : ''}
        ${p.kind === 'vivere' && p.gain_pct > 0 ? `Ganancia puesta: <b>${p.gain_pct}%</b> sobre el costo · ` : ''}
        ${p.kind === 'vivere' && p.pack_qty > 0 ? `Ganancia por bulto: <b>${money(p.profit_bulto)}</b> · ` : ''}
        ${p.price > 0 ? `Precio: ${money(p.price)}` : ''}</p>
        <div class="row"><span class="muted">Administrar</span><span>
          ${p.kind === 'producto' ? `<button class="btn small" data-go-recipe="${p.id}">🧾 ${p.recipe ? 'Ver ficha y precio' : 'Agregar ficha ahora'}</button>` : ''}
          <button class="btn ghost small" data-edit-prod="${p.id}">✏️ Editar</button>
          <button class="btn ghost small danger" data-del="${p.id}">🗑 Eliminar</button>
        </span></div></div>`).join('');
      }).join(''));
    // Etiquetas según el tipo elegido + ganancia automática del vívere
    const kindHelp = () => {
      const k = $('#p-kind').value;
      const esElaborado = k === 'producto';
      $('#p-cost-wrap').hidden = esElaborado;
      $('#p-recipe-note').hidden = !esElaborado;
      $('#p-price-label').textContent = k === 'producto'
        ? 'Precio de venta $ (opcional por ahora)' : 'Precio de venta $';
      $('#p-price-help').textContent = k === 'producto'
        ? 'Déjalo en 0 si todavía no sabes el precio: primero la receta calcula el costo y te sugiere el precio. Mientras esté en 0, el producto no sale en el menú del cliente.'
        : '';
      $('#p-gainpct-row').hidden = k !== 'vivere';
      if (k === 'vivere' && Number($('#p-gain-pct').value) > 0) {
        const qty = Number($('#p-pack-qty').value) || 0;
        const pp = Number($('#p-pack-price').value) || 0;
        const unit = qty > 0 && pp > 0 ? pp / qty : Number($('#p-cost').value) || 0;
        if (unit > 0) $('#p-price').value =
          (unit * (1 + Number($('#p-gain-pct').value) / 100)).toFixed(2);
      }
      $('#p-cost-label').textContent = k === 'vivere'
        ? 'Precio de compra al proveedor $' : 'Costo por unidad $';
      $('#p-cost-help').textContent = k === 'vivere'
        ? 'Lo que le pagas al proveedor por cada unidad. La ganancia y el margen se calculan solos.'
        : 'El costo sale de su ficha técnica en Fichas.';
      const cost = esElaborado ? 0 : Number($('#p-cost').value) || 0, price = Number($('#p-price').value) || 0;
      $('#p-gain').innerHTML = (!esElaborado && price > 0)
        ? (price <= cost
          ? '<b class="err">⚠️ PÉRDIDA: vendes por debajo del costo</b>'
          : `Ganancia <b class="ok">${money(price - cost)}</b> por unidad · Margen ${Math.round((price - cost) / price * 100)}%`)
        : '';
    };
    const packHelp = () => {
      const qty = Number($('#p-pack-qty').value) || 0;
      const pp = Number($('#p-pack-price').value) || 0;
      const loss = Math.min(95, Math.max(0, Number($('#p-loss').value) || 0));
      if (qty > 0 && pp > 0) {
        const unit = pp / qty;
        $('#p-pack-help').innerHTML =
          `Precio unitario automático: <b>${money(unit)}</b>` +
          (loss > 0 ? ` · con ${loss}% de pérdida, precio final utilizable: <b>${money(unit / (1 - loss / 100))}</b>` : '');
      } else {
        $('#p-pack-help').textContent =
          'Si llenas la presentación, el precio unitario se calcula solo: precio de la presentación ÷ cantidad.';
      }
    };
    $('#p-kind').onchange = kindHelp;
    $('#p-cost').oninput = kindHelp;
    $('#p-price').oninput = kindHelp;
    $('#p-gain-pct').oninput = kindHelp;
    ['p-pack-qty', 'p-pack-price', 'p-loss'].forEach(id =>
      $('#' + id).oninput = () => { packHelp(); kindHelp(); });
    document.querySelectorAll('[data-inv-cat]').forEach(b => b.onclick = () => {
      invCat = b.dataset.invCat; render();
    });
    const invSearchEl = $('#inv-search');
    if (invSearchEl) invSearchEl.oninput = () => {
      invSearch = invSearchEl.value;
      clearTimeout(invSearchEl._t);
      invSearchEl._t = setTimeout(render, 350);
    };
    kindHelp(); packHelp();
    let editingId = null;
    const form = () => ({
      name: $('#p-name').value, kind: $('#p-kind').value, unit: $('#p-unit').value,
      cost: $('#p-kind').value === 'producto' ? 0 : $('#p-cost').value, price: $('#p-price').value,
      stock: $('#p-stock').value, min_stock: $('#p-min').value,
      category: $('#p-category').value, supplier: $('#p-supplier').value,
      pack_qty: $('#p-pack-qty').value, pack_unit: $('#p-pack-unit').value,
      pack_price: $('#p-pack-price').value, loss_pct: $('#p-loss').value,
      gain_pct: $('#p-gain-pct').value });
    $('#p-add').onclick = async () => {
      const f = form();
      if (editingId) {
        await api('/api/products/' + editingId, { method: 'PUT', body: f });
        banner('✅ Cambios guardados');
        render();
      } else {
        const r = await api('/api/products', { method: 'POST', body: f });
        if (f.kind === 'producto') {
          openRecipeId = r.id;
          tab = 'fichas';
          banner('✅ Guardado. Ahora completa su ficha: ingredientes y cantidades');
          render();
        } else {
          banner('✅ Agregado');
          render();
        }
      }
    };
    document.querySelectorAll('[data-go-recipe]').forEach(b => b.onclick = () => {
      openRecipeId = Number(b.dataset.goRecipe);
      tab = 'fichas';
      render();
    });
    $('#p-cancel').onclick = () => render();
    document.querySelectorAll('[data-edit-prod]').forEach(b => b.onclick = () => {
      const p = products.find(x => x.id == b.dataset.editProd);
      editingId = p.id;
      $('#p-title').textContent = '✏️ Editando: ' + p.name;
      $('#p-name').value = p.name; $('#p-kind').value = p.kind;
      $('#p-unit').value = p.unit; $('#p-cost').value = p.cost;
      $('#p-price').value = p.price; $('#p-stock').value = p.stock;
      $('#p-min').value = p.min_stock;
      $('#p-category').value = p.category || '';
      $('#p-supplier').value = p.supplier || '';
      $('#p-pack-qty').value = p.pack_qty || 0;
      $('#p-pack-unit').value = p.pack_unit || '';
      $('#p-pack-price').value = p.pack_price || 0;
      $('#p-loss').value = p.loss_pct || 0;
      $('#p-gain-pct').value = p.gain_pct || 0;
      $('#p-add').textContent = 'Guardar cambios';
      $('#p-cancel').hidden = false;
      kindHelp();
      window.scrollTo(0, 0);
    });
    document.querySelectorAll('[data-adj]').forEach(b => b.onclick = async () => {
      await api(`/api/products/${b.dataset.adj}/adjust`,
        { method: 'POST', body: { delta: Number(b.dataset.d) } });
      render();
    });
    document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (confirm('¿Eliminar este artículo para siempre?')) {
        await api('/api/products/' + b.dataset.del, { method: 'DELETE' }); render();
      }
    });
  }


  // ===== INGREDIENTES: mapa de compras. NO se venden al cliente. =====
  async function viewIngredientes() {
    const data = await api('/api/products');
    const ingredients = data.ingredients || data.products.filter(p => p.kind === 'ingrediente');
    shell(`<h2>🧂 Ingredientes — mapa de compras</h2>
      <div class="card"><p class="muted"><b>Estos no se venden.</b> Levadura, harina de trigo
      panadera, aceite, azúcar, sal, agua… son materia prima para elaborar. Se cargan
      <b>una sola vez</b> aquí y se usan en la ficha de cada pan (francés, campesino,
      canilla, gallego…), cada uno con sus cantidades y variantes. Nunca salen en el
      menú del cliente ni en Productos vendibles.</p></div>
      <div class="card"><h3 id="i-title">Agregar ingrediente</h3>
      <label>Nombre</label><input id="i-name" placeholder="Ej. Harina de trigo panadera / Levadura / Aceite / Azúcar">
      <div class="grid2"><div><label>Unidad de uso</label>
      <select id="i-unit"><option value="kg">kg</option><option value="g">g</option>
      <option value="litro">litro</option><option value="unidad">unidad</option></select></div>
      <div><label>Categoría</label><input id="i-category" list="icat-list" placeholder="Ej. Granos y cereales">
      <datalist id="icat-list">${CATEGORY_SUGGESTIONS.map(c => `<option value="${c}">`).join('')}</datalist></div></div>
      <div class="grid2"><div><label>Proveedor</label><input id="i-supplier" placeholder="Nombre del proveedor"></div>
      <div><label>Costo por kg / g / litro / unidad $</label>
      <input id="i-cost" type="number" step="0.0001" min="0" value="0"></div></div>
      <h3>Presentación que compras</h3>
      <div class="grid2"><div><label>Cantidad de la presentación</label>
      <input id="i-pack-qty" type="number" step="0.001" min="0" value="0" placeholder="Ej. 25 (saco de 25 kg)"></div>
      <div><label>Unidad de compra</label><select id="i-pack-unit">
      <option value="">—</option><option value="kg">kg</option><option value="g">g</option>
      <option value="litro">litro</option><option value="unidad">unidad</option></select></div></div>
      <div class="grid2"><div><label>Precio de compra de la presentación $</label>
      <input id="i-pack-price" type="number" step="0.01" min="0" value="0"></div>
      <div><label>% pérdida al limpiar/preparar (rendimiento)</label>
      <input id="i-loss" type="number" step="0.1" min="0" max="95" value="0"></div></div>
      <p class="muted" id="i-pack-help">Si llenas la presentación, el precio unitario se calcula solo: precio ÷ cantidad.</p>
      <div class="grid2"><div><label>Stock</label><input id="i-stock" type="number" step="0.1" value="0"></div>
      <div><label>Mínimo</label><input id="i-min" type="number" step="0.1" value="0"></div></div>
      <button class="btn block" id="i-add">Agregar ingrediente</button>
      <button class="btn ghost block" id="i-cancel" hidden>Cancelar edición</button></div>` +
      (ingredients.length ? ingredients.map(p => `<div class="card">
        <div class="row"><span><b>🧂 ${esc(p.name)}</b>
        <span class="badge">No se vende</span>
        ${p.stock <= p.min_stock ? '<span class="badge b-low">Stock bajo</span>' : ''}</span>
        <span><button class="btn ghost small" data-i-adj="${p.id}" data-d="-1">−</button>
        <b> ${Number(p.stock).toFixed(2).replace(/\.?0+$/, '')} ${esc(p.unit)} </b>
        <button class="btn ghost small" data-i-adj="${p.id}" data-d="1">+</button></span></div>
        <p class="muted">${p.category ? '🏷️ ' + esc(p.category) + ' · ' : ''}${p.supplier ? 'Proveedor: ' + esc(p.supplier) + ' · ' : ''}
        Precio unitario: <b>${money(p.unit_cost)}/${esc(p.unit)}</b>
        ${p.pack_qty > 0 ? ` · Presentación: ${p.pack_qty} ${esc(p.pack_unit || p.unit)} por ${money(p.pack_price)}` : ''}
        ${p.loss_pct > 0 ? ` · Rendimiento ${Math.round(p.factor_rendimiento * 100)}% (pérdida ${p.loss_pct}%) → precio final utilizable <b>${money(p.usable_cost)}/${esc(p.unit)}</b>` : ''}
        · Mínimo ${p.min_stock} ${esc(p.unit)}</p>
        <div class="row"><span class="muted">Administrar</span><span>
          <button class="btn ghost small" data-i-edit="${p.id}">✏️ Editar</button>
          <button class="btn ghost small danger" data-i-del="${p.id}">🗑 Eliminar</button>
        </span></div></div>`).join('')
      : '<div class="card muted">Todavía no hay ingredientes. Carga primero la harina, la levadura, la sal, el azúcar, el aceite… una sola vez.</div>'));
    const packHelp = () => {
      const qty = Number($('#i-pack-qty').value) || 0;
      const pp = Number($('#i-pack-price').value) || 0;
      const loss = Math.min(95, Math.max(0, Number($('#i-loss').value) || 0));
      $('#i-pack-help').innerHTML = qty > 0 && pp > 0
        ? `Precio unitario automático: <b>${money(pp / qty)}</b>` +
          (loss > 0 ? ` · con ${loss}% de pérdida, precio final utilizable: <b>${money((pp / qty) / (1 - loss / 100))}</b>` : '')
        : 'Si llenas la presentación, el precio unitario se calcula solo: precio ÷ cantidad.';
    };
    ['i-pack-qty','i-pack-price','i-loss'].forEach(id => $('#' + id).oninput = packHelp);
    let editingId = null;
    $('#i-add').onclick = async () => {
      const body = { name: $('#i-name').value, kind: 'ingrediente',
        unit: $('#i-unit').value, category: $('#i-category').value,
        supplier: $('#i-supplier').value, cost: Number($('#i-cost').value) || 0,
        price: 0, pack_qty: Number($('#i-pack-qty').value) || 0,
        pack_unit: $('#i-pack-unit').value,
        pack_price: Number($('#i-pack-price').value) || 0,
        loss_pct: Number($('#i-loss').value) || 0,
        stock: Number($('#i-stock').value) || 0,
        min_stock: Number($('#i-min').value) || 0 };
      if (!body.name.trim()) return banner('Escribe el nombre del ingrediente');
      if (editingId) await api('/api/products/' + editingId, { method: 'PUT', body });
      else await api('/api/products', { method: 'POST', body });
      banner(editingId ? '✅ Ingrediente actualizado' : '✅ Ingrediente agregado');
      render();
    };
    $('#i-cancel').onclick = () => render();
    document.querySelectorAll('[data-i-edit]').forEach(b => b.onclick = () => {
      const p = ingredients.find(x => x.id == b.dataset.iEdit);
      editingId = p.id;
      $('#i-title').textContent = '✏️ Editando ingrediente: ' + p.name;
      $('#i-name').value = p.name; $('#i-unit').value = p.unit;
      $('#i-category').value = p.category || ''; $('#i-supplier').value = p.supplier || '';
      $('#i-cost').value = p.cost; $('#i-pack-qty').value = p.pack_qty || 0;
      $('#i-pack-unit').value = p.pack_unit || ''; $('#i-pack-price').value = p.pack_price || 0;
      $('#i-loss').value = p.loss_pct || 0; $('#i-stock').value = p.stock;
      $('#i-min').value = p.min_stock;
      $('#i-add').textContent = 'Guardar cambios'; $('#i-cancel').hidden = false;
      packHelp(); window.scrollTo(0, 0);
    });
    document.querySelectorAll('[data-i-adj]').forEach(b => b.onclick = async () => {
      await api(`/api/products/${b.dataset.iAdj}/adjust`,
        { method: 'POST', body: { delta: Number(b.dataset.d) } });
      render();
    });
    document.querySelectorAll('[data-i-del]').forEach(b => b.onclick = async () => {
      if (confirm('¿Eliminar este ingrediente para siempre?')) {
        await api('/api/products/' + b.dataset.iDel, { method: 'DELETE' }); render();
      }
    });
  }

  async function viewFichas() { return viewCostosFichas('fichas'); }
  async function viewCostos() { return viewCostosFichas('costos'); }
  async function viewCostosFichas(mode) {
    const { products: allProducts, viveres: allViveres = [], preelaborados = [],
            ingredients, summary = {}, categories = [], overhead = {} } =
      await api('/api/costs');
    const products = allProducts.filter(p => !costosCat || p.category === costosCat);
    const viveres = allViveres.filter(p => !costosCat || p.category === costosCat);
    const preList = preelaborados.filter(p => !costosCat || p.category === costosCat);
    const esFichas = mode === 'fichas';
    shell((esFichas
      ? `<h2>🧾 Fichas técnicas</h2>
        <div class="card"><p class="muted">Cada producto tiene <b>su ficha individual</b>:
        pan francés, pan campesino, pan canilla, pan gallego… En su ficha se incorporan
        todos sus ingredientes con cantidad y precio, se saca el costo de producción de
        cada uno, el subtotal, la pérdida, la cantidad producida, el costo total y el
        costo por unidad. Después de esos cálculos sale el precio de venta.
        Los ingredientes se cargan una vez en <b>🧂 Ingredientes</b> y se reutilizan.</p>
        <h3>Crear producto y su ficha</h3>
        <label>Nombre</label><input id="f-name" placeholder="Ej. Pan francés / Pan campesino / Masa de cachito">
        <div class="grid2"><div><label>Tipo</label><select id="f-kind">
          <option value="producto">🥐 Producto final vendible</option>
          <option value="preelaborado">🍯 Pre-elaborado (masa, relleno, sub-receta)</option></select></div>
        <div><label>Categoría</label><input id="f-category" list="fcat-list" placeholder="Panadería">
        <datalist id="fcat-list">${MENU_CATEGORIES.map(c => `<option value="${c}">`).join('')}</datalist></div></div>
        <div class="grid2"><div><label>Unidad</label><input id="f-unit" value="unidad"></div>
        <div><label>Stock</label><input id="f-stock" type="number" step="0.1" value="0"></div></div>
        <button class="btn block" id="f-add">Crear y abrir su ficha</button></div>`
      : '<h2>💰 Costos y rentabilidad</h2>' +
        '<div class="card"><p class="muted">Resumen del negocio: costos fijos, semáforo, ' +
        'margen promedio y rentabilidad de víveres. Las recetas individuales van en ' +
        '<b>🧾 Fichas</b> y la materia prima en <b>🧂 Ingredientes</b>.</p></div>') +
      (esFichas ? '' : `<div class="grid2">
        <div class="card"><div class="muted">Ganancia si vendes todo el stock de víveres</div>
        <div class="big">${money(summary.viveres_stock_profit)}</div></div>
        <div class="card"><div class="muted">Productos en pérdida</div>
        <div class="big ${summary.loss_count ? 'err' : 'ok'}">${summary.loss_count || 0}</div></div>
        <div class="card"><div class="muted">Margen promedio final</div>
        <div class="big">${Math.round(summary.margen_promedio_final || 0)}%</div></div>
        <div class="card"><div class="muted">🚦 Semáforo de costos</div>
        <p>🟢 ${summary.semaforo?.verde || 0} &nbsp; 🟡 ${summary.semaforo?.amarillo || 0}
        &nbsp; 🔴 ${summary.semaforo?.rojo || 0}</p>
        <p class="muted">🟢 margen 30% o más · 🟡 10% a 29% · 🔴 menos de 10% o pérdida</p></div>
      </div>`) +
      (esFichas ? '' : `<div class="card overhead-card"><h3>🏭 Costos fijos del mes (gastos del negocio)</h3>
        <p class="muted">Agua, gas, luz, salarios, punto de venta, internet y alquiler
        se reparten entre las unidades elaboradas del mes y se suman al costo de cada
        producto, para que el precio de venta cubra todo y no haya pérdidas.</p>
        <div class="grid2">
          <div><label>Agua $/mes</label><input id="oh-agua" type="number" step="0.01" value="${overhead.agua || 0}"></div>
          <div><label>Gas $/mes</label><input id="oh-gas" type="number" step="0.01" value="${overhead.gas || 0}"></div>
          <div><label>Luz / electricidad $/mes</label><input id="oh-luz" type="number" step="0.01" value="${overhead.luz || 0}"></div>
          <div><label>Salarios de empleados $/mes</label><input id="oh-salarios" type="number" step="0.01" value="${overhead.salarios || 0}"></div>
          <div><label>Punto de venta $/mes</label><input id="oh-punto" type="number" step="0.01" value="${overhead.punto_venta || 0}"></div>
          <div><label>Internet $/mes</label><input id="oh-internet" type="number" step="0.01" value="${overhead.internet || 0}"></div>
          <div><label>Alquiler $/mes</label><input id="oh-alquiler" type="number" step="0.01" value="${overhead.alquiler || 0}"></div>
          <div><label>Otros gastos $/mes</label><input id="oh-otros" type="number" step="0.01" value="${overhead.otros || 0}"></div>
          <div><label>Unidades elaboradas al mes (estimado)</label>
          <input id="oh-unidades" type="number" step="1" value="${overhead.unidades_mes || 0}"></div>
          <div><label>Margen meta % (precio al público)</label>
          <input id="oh-meta" type="number" step="1" min="0" max="90" value="${overhead.target_margin_pct ?? 40}"></div>
        </div>
        <p class="muted">Total fijo del mes: <b>${money(overhead.monthly_total)}</b> ·
        por unidad elaborada: <b>${money(overhead.per_unit)}</b>
        ${overhead.unidades_mes ? `(${money(overhead.monthly_total)} ÷ ${overhead.unidades_mes} unidades)` : '— pon las unidades del mes para repartirlo'}</p>
        <button class="btn block" id="oh-save">Guardar costos fijos y recalcular</button></div>`) +
      (categories.length ? `<div class="card"><label>Filtrar por categoría</label>
        <select id="costos-cat"><option value="">Todas las categorías</option>
        ${categories.map(c => `<option value="${esc(c)}" ${costosCat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
        </select></div>` : '') +
      (esFichas ? '<h2>🥐 Ficha de cada elaborado</h2>' : '<h2>🥐 Rentabilidad de elaborados</h2>') +
      '<div class="card"><p class="muted">Sirve para <b>todo lo elaborado</b>: pan, dulces, ' +
      'galletas, pan de jamón, cachitos… El costo real sale de la <b>receta</b>: ' +
      'ingredientes de la tanda (harina, azúcar, sal, agua…) + gas/luz, empaque y mano de obra, ' +
      'dividido entre las unidades que salen, descontando la merma. Los ingredientes se ' +
      'cargan una vez en Ingredientes y los cálculos son automáticos. Si cambia el ' +
      'precio de un ingrediente, el costo se recalcula solo. Si el precio de venta no cubre ' +
      'el costo, sale <b>⚠️ PÉRDIDA</b> en rojo.</p></div>' +
      (products.length ? products.map(p => {
      const d = p.cost_detail;
      return `<div class="card ${p.loss ? 'loss-card' : ''}">
        <div class="row"><b>${esc(p.name)}</b>
        ${p.loss ? '<span class="badge b-low">⚠️ PÉRDIDA: vendes por debajo del costo</span>'
                 : semaforoBadge(p)}</div>
        ${p.category || p.supplier ? `<p class="muted">${p.category ? '🏷️ ' + esc(p.category) + ' · ' : ''}${p.supplier ? 'Proveedor: ' + esc(p.supplier) : ''}</p>` : ''}
        ${d ? `
        <p class="muted">Receta: tanda de ${d.yield_units} unidades · merma ${d.waste_pct}% ·
        vendibles ${d.sellable_units.toFixed(1)}</p>
        <p class="muted"><b>Materia prima</b> · precio unitario del mapa de compras · unidad · cantidad exacta · costo de producción · CMV</p>
        ${p.recipe.items.map(i => `<div class="row"><span>${esc(i.name)}
          <span class="muted">${money(i.unit_cost)}/${esc(i.unit)} × ${i.qty} ${esc(i.unit)}</span></span>
          <span>${money(i.line_cost)} <span class="muted">CMV ${Math.round(i.cmv_pct || 0)}%</span></span></div>`).join('')}
        <div class="row"><span>Sub-total</span><span>${money(d.ingredient_cost_batch)}</span></div>
        <div class="row"><span>Extras (gas/luz, empaque, mano de obra)</span><span>${money(d.extras_batch)}</span></div>
        <div class="row"><span>Pérdida / merma</span><span>${d.waste_pct}%</span></div>
        <div class="row"><span>Cantidad producida</span><span>${d.yield_units} unidades · vendibles ${d.sellable_units.toFixed(1)}</span></div>
        <div class="row"><span>Costo total</span><b>${money(d.batch_cost)}</b></div>
        <div class="row"><span>Costo por unidad</span><b>${money(d.direct_cost_unit)}</b></div>`
        : '<p class="muted">Sin receta todavía. Agrega cada ingrediente con su cantidad para calcular el costo por unidad y después el precio de venta.</p>'}
        <div class="row"><span>Costo directo (ingredientes + extras)</span><span>${money(p.direct_cost)}</span></div>
        <div class="row"><span>Costos fijos asignados (agua, gas, luz, salarios, punto de venta, internet…)</span><span>${money(p.overhead_cost_unit)}</span></div>
        <div class="row"><span>Costo total real por unidad</span><b>${money(p.real_cost)}</b></div>
        <div class="row"><span>Precio menú — Precio de venta al público</span><span>${p.price > 0 ? money(p.price) : '<b>Precio por definir</b> (no sale en el menú del cliente)'}</span></div>
        <div class="row"><span>Meta CMV</span><span>${Math.round(p.target_cmv_pct || 0)}%</span></div>
        <div class="row"><span>Precio sugerido (costo ÷ meta CMV)</span><b>${p.recipe ? money(p.suggested_meta_cmv || p.suggested_meta) : '— primero la receta'}</b></div>
        ${p.recipe && (p.suggested_meta_cmv || p.suggested_meta) > 0 ? `<button class="btn block" data-use-suggested="${p.id}">✅ Usar precio sugerido ${money(p.suggested_meta_cmv || p.suggested_meta)}</button>` : ''}
        <div class="row"><span>Utilidad bruta por unidad</span>
          <b class="${p.price > 0 && p.profit < 0 ? 'err' : 'ok'}">${p.price > 0 ? money(p.utilidad_bruta ?? p.profit) : '—'}</b></div>
        <div class="row"><span>Margen de contribución</span><span>${p.price > 0 ? Math.round(p.margen_contribucion_pct ?? p.margin_pct) + '%' : '—'}</span></div>
        <div class="row"><span>CMV actual</span><span>${p.price > 0 ? Math.round(p.cmv_actual_pct ?? p.cmv_pct) + '%' : '—'} ${p.semaforo_cmv ? '· Semáforo CMV: ' + (p.semaforo_cmv === 'verde' ? '🟢 ≤35% excelente' : p.semaforo_cmv === 'amarillo' ? '🟡 36–39% aceptable' : '🔴 ≥40% acción inmediata') : ''}</span></div>
        ${p.description ? `<p class="muted"><b>Descripción / receta:</b><br>${esc(p.description).replace(/\n/g, '<br>')}</p>` : ''}
        <p class="muted">Margen ${Math.round(p.margin_pct)}% · CMV (costo/precio) ${Math.round(p.cmv_pct || 0)}% ·
        Precio sugerido: margen 30% → ${money(p.suggested[30])} ·
        40% → ${money(p.suggested[40])} · 50% → ${money(p.suggested[50])}</p>
        <div class="row"><span class="muted">Receta</span><span>
          <button class="btn ghost small" data-recipe="${p.id}">🧾 ${p.recipe ? 'Editar receta' : 'Agregar receta'}</button>
          ${p.recipe ? `<button class="btn ghost small danger" data-del-recipe="${p.id}">🗑 Quitar receta</button>` : ''}
        </span></div>
        <div id="recipe-${p.id}"></div>
      </div>`;
    }).join('') : '<div class="card muted">Crea el producto arriba y carga sus ingredientes en Ingredientes.</div>') +
      (!esFichas ? '' : '<h2>🍯 Pre-elaborados (sub-recetas)</h2>' +
      '<div class="card"><p class="muted">Preparaciones base (masa, relleno…) con su propia ' +
      'receta. Se usan como ingrediente en el producto final y su costo se suma solo.</p></div>' +
      (preList.length ? preList.map(p => `<div class="card">
        <div class="row"><b>🍯 ${esc(p.name)}</b><span class="muted">${esc(p.category || '')}</span></div>
        ${p.cost_detail ? `<p class="muted">Tanda de ${p.cost_detail.yield_units} ${esc(p.unit)} ·
        costo tanda ${money(p.cost_detail.batch_cost)}</p>
        ${p.recipe.items.map(i => `<div class="row"><span>${esc(i.name)}
          <span class="muted">${i.qty} ${esc(i.unit)} × ${money(i.unit_cost)}</span></span>
          <span>${money(i.line_cost)}</span></div>`).join('')}`
        : '<p class="muted">Sin receta todavía.</p>'}
        ${p.cost_detail ? `<div class="row"><span>Sub-total</span><span>${money(p.cost_detail.ingredient_cost_batch)}</span></div>
        <div class="row"><span>Pérdida / merma</span><span>${p.cost_detail.waste_pct}%</span></div>
        <div class="row"><span>Costo total</span><b>${money(p.cost_detail.batch_cost)}</b></div>` : ''}
        <div class="row"><span>Cantidad producida</span><span>${p.cost_detail ? p.cost_detail.yield_units : '—'} ${esc(p.unit)}</span></div>
        <div class="row"><span>Costo por unidad (${esc(p.unit)})</span><b>${money(p.real_cost)}</b></div>
        ${p.description ? `<p class="muted"><b>Descripción / sub-receta:</b><br>${esc(p.description).replace(/\n/g, '<br>')}</p>` : ''}
        ${p.loss_pct > 0 ? `<div class="row"><span>Precio final utilizable (rendimiento ${Math.round(p.factor_rendimiento * 100)}%)</span><b>${money(p.usable_cost)}</b></div>` : ''}
        <div class="row"><span class="muted">Receta</span><span>
          <button class="btn ghost small" data-recipe="${p.id}">🧾 ${p.recipe ? 'Editar receta' : 'Agregar receta'}</button>
          ${p.recipe ? `<button class="btn ghost small danger" data-del-recipe="${p.id}">🗑 Quitar receta</button>` : ''}
        </span></div>
        <div id="recipe-${p.id}"></div>
      </div>`).join('')
      : '<div class="card muted">Todavía no hay pre-elaborados. Créalos arriba como «Pre-elaborado».</div>')) +
      (esFichas ? '' : '<h2>🛒 Víveres (reventa)</h2>' +
      '<div class="card"><p class="muted">Lo que compras a un proveedor y revendes: refresco, ' +
      'harinas, atún, helado, mantequilla, harina PAN, harina de trigo, mayonesa… Pones el ' +
      '<b>precio de compra al proveedor</b> y el <b>precio de venta</b> en Productos, y la ' +
      'ganancia por unidad y el margen se calculan solos.</p></div>' +
      (viveres.length ? viveres.map(p => `<div class="card ${p.loss ? 'loss-card' : ''}">
        <div class="row"><b>🛒 ${esc(p.name)}</b>
        ${p.loss ? '<span class="badge b-low">⚠️ PÉRDIDA: vendes por debajo de la compra</span>'
                 : semaforoBadge(p)}</div>
        ${p.category || p.supplier ? `<p class="muted">${p.category ? '🏷️ ' + esc(p.category) + ' · ' : ''}${p.supplier ? 'Proveedor: ' + esc(p.supplier) : ''}</p>` : ''}
        <div class="row"><span>Compra al proveedor</span><span>${money(p.cost)}</span></div>
        <div class="row"><span>Precio de venta</span><span>${money(p.price)}</span></div>
        <div class="row"><span>Ganancia por unidad</span>
          <b class="${p.profit < 0 ? 'err' : 'ok'}">${money(p.profit)}</b></div>
        ${p.gain_pct > 0 ? `<div class="row"><span>% de ganancia puesto</span><span>${p.gain_pct}% sobre el costo</span></div>` : ''}
        <div class="row"><span>Stock</span><span>${p.stock} ${esc(p.unit)}
          ${p.stock <= p.min_stock ? '<span class="badge b-low">Stock bajo</span>' : ''}</span></div>
        ${p.pack_qty > 0 ? `<div class="row"><span>Presentación / bulto</span>
          <span>${p.pack_qty} ${esc(p.pack_unit || p.unit)} · compra ${money(p.pack_price)} · venta ${money(p.sale_bulto)}</span></div>
        <div class="row"><span>Ganancia por bulto</span>
          <b class="${p.profit_bulto < 0 ? 'err' : 'ok'}">${money(p.profit_bulto)}</b></div>` : ''}
        <div class="row"><span>Ganancia si vendes todo el stock</span>
          <b class="${p.stock_profit < 0 ? 'err' : 'ok'}">${money(p.stock_profit)}</b></div>
        <p class="muted">Precio sugerido: margen 30% → ${money(p.suggested[30])} ·
        40% → ${money(p.suggested[40])} · 50% → ${money(p.suggested[50])}</p>
        <div class="row"><span class="muted">Editar compra, venta o stock en Productos</span><span>
          <button class="btn ghost small danger" data-del-vivere="${p.id}">🗑 Eliminar</button>
        </span></div>
      </div>`).join('')
      : '<div class="card muted">Todavía no hay víveres. Agrégalos en Productos como «Vívere / reventa».</div>')));
    const fAdd = $('#f-add');
    if (fAdd) fAdd.onclick = async () => {
      const name = $('#f-name').value.trim();
      if (!name) return banner('Escribe el nombre del producto');
      const r = await api('/api/products', { method: 'POST', body: {
        name, kind: $('#f-kind').value, category: $('#f-category').value || 'Panadería',
        unit: $('#f-unit').value || 'unidad', cost: 0, price: 0,
        stock: Number($('#f-stock').value) || 0, min_stock: 0 } });
      openRecipeId = r.id;
      banner('✅ Creado. Ahora completa su ficha individual');
      render();
    };
    const costosCatSel = $('#costos-cat');
    if (costosCatSel) costosCatSel.onchange = () => { costosCat = costosCatSel.value; render(); };
    const ohSave = $('#oh-save');
    if (ohSave) ohSave.onclick = async () => {
      const r = await api('/api/settings', { method: 'PUT', body: {
        oh_agua: Number($('#oh-agua').value) || 0,
        oh_gas: Number($('#oh-gas').value) || 0,
        oh_luz: Number($('#oh-luz').value) || 0,
        oh_salarios: Number($('#oh-salarios').value) || 0,
        oh_punto_venta: Number($('#oh-punto').value) || 0,
        oh_internet: Number($('#oh-internet').value) || 0,
        oh_alquiler: Number($('#oh-alquiler').value) || 0,
        oh_otros: Number($('#oh-otros').value) || 0,
        oh_unidades_mes: Number($('#oh-unidades').value) || 0,
        target_margin_pct: Number($('#oh-meta').value) || 0 } });
      bakery = r.bakery;
      banner('✅ Costos fijos guardados, precios recalculados');
      render();
    };
    document.querySelectorAll('[data-del-vivere]').forEach(b => b.onclick = async () => {
      if (confirm('¿Eliminar este vívere para siempre?')) {
        await api('/api/products/' + b.dataset.delVivere, { method: 'DELETE' });
        render();
      }
    });
    document.querySelectorAll('[data-del-recipe]').forEach(b => b.onclick = async () => {
      if (confirm('¿Quitar la receta? El costo volverá al manual.')) {
        await api(`/api/products/${b.dataset.delRecipe}/recipe`, { method: 'DELETE' });
        render();
      }
    });
    document.querySelectorAll('[data-recipe]').forEach(b => b.onclick = () => {
      const p = [...products, ...preList].find(x => x.id == b.dataset.recipe);
      const box = $('#recipe-' + p.id);
      const recipeIngredients = [...ingredients,
        ...preelaborados.filter(x => x.id !== p.id)];
      const quickAdd = `
        <div class="card"><h4>➕ Agregar ingrediente que falta (va a Ingredientes, no se vende)</h4>
        <div class="grid2">
          <div><label>Nombre</label><input id="qi-name-${p.id}" placeholder="Ej. Harina de trigo"></div>
          <div><label>Unidad</label><input id="qi-unit-${p.id}" value="kg" placeholder="kg, litro, unidad"></div>
        </div>
        <label>Costo por kg / litro / unidad $</label>
        <input id="qi-cost-${p.id}" type="number" step="0.01" min="0" value="0">
        <button class="btn ghost block" id="qi-add-${p.id}">Agregar ingrediente</button></div>`;
      const wireQuickAdd = () => {
        const btn = $('#qi-add-' + p.id);
        if (!btn) return;
        btn.onclick = async () => {
          const name = $('#qi-name-' + p.id).value.trim();
          if (!name) return banner('Escribe el nombre del ingrediente');
          await api('/api/products', { method: 'POST', body: {
            name, kind: 'ingrediente', unit: $('#qi-unit-' + p.id).value || 'kg',
            cost: Number($('#qi-cost-' + p.id).value) || 0, price: 0,
            stock: 0, min_stock: 0 } });
          openRecipeId = p.id;
          banner('✅ Ingrediente agregado, ya puedes poner su cantidad');
          render();
        };
      };
      if (!recipeIngredients.length) {
        box.innerHTML = '<p class="muted">Todavía no hay ingredientes. Agrega el primero aquí mismo:</p>' + quickAdd;
        wireQuickAdd();
        return;
      }
      const cur = {};
      if (p.recipe) p.recipe.items.forEach(i => { cur[i.ingredient_id] = i.qty; });
      box.innerHTML = `
        <h3>🧾 ${p.kind === 'preelaborado' ? 'Ficha técnica pre-elaborado' : 'Ficha técnica producto final'}: ${esc(p.name)} (una tanda)</h3>
        <p class="muted">Materia prima del mapa de compras: el precio unitario carga automático. Pon la unidad y la cantidad exacta; el costo de producción de cada ingrediente se suma solo.</p>
        ${recipeIngredients.map(ing => `<div class="grid2">
          <div><label>${ing.kind === 'preelaborado' ? '🍯 ' : ''}${esc(ing.name)} <span class="muted">(${money(ing.usable_cost ?? ing.cost)}/${esc(ing.unit)})</span></label></div>
          <div><input id="r-qty-${p.id}-${ing.id}" type="number" step="0.001" min="0"
            value="${cur[ing.id] ?? ''}" placeholder="Cantidad en ${esc(ing.unit)}"></div>
        </div>`).join('')}
        <div class="grid2">
          <div><label>Cantidad producida por tanda (${esc(p.unit)})</label>
          <input id="r-yield-${p.id}" type="number" step="0.1" min="0.1"
            value="${p.recipe ? p.recipe.yield_units : 1}"></div>
          <div><label>Margen de error / merma %</label>
          <input id="r-waste-${p.id}" type="number" step="0.1" min="0" max="95"
            value="${p.recipe ? p.recipe.waste_pct : 0}"></div>
        </div>
        <div class="grid2">
          <div><label>Gas / electricidad por tanda $</label>
          <input id="r-gas-${p.id}" type="number" step="0.01"
            value="${p.recipe ? p.recipe.extra_gas : 0}"></div>
          <div><label>Empaque por tanda $</label>
          <input id="r-pack-${p.id}" type="number" step="0.01"
            value="${p.recipe ? p.recipe.extra_packaging : 0}"></div>
        </div>
        <div class="grid2">
          <div><label>Mano de obra por tanda $</label>
          <input id="r-labor-${p.id}" type="number" step="0.01"
            value="${p.recipe ? p.recipe.extra_labor : 0}"></div>
          <div><label>Otros gastos por tanda $</label>
          <input id="r-other-${p.id}" type="number" step="0.01"
            value="${p.recipe ? p.recipe.extra_other : 0}"></div>
        </div>
        <div class="grid2">
          <div><label>Meta CMV % (costo ÷ precio)</label>
          <input id="r-cmv-${p.id}" type="number" step="0.1" min="0" max="95"
            value="${p.recipe && p.recipe.target_cmv_pct ? p.recipe.target_cmv_pct : ''}"
            placeholder="Ej. 35"></div>
          <div><p class="muted">Precio sugerido = costo total ÷ meta CMV. Si lo dejas vacío se usa el margen meta de costos fijos.</p></div>
        </div>
        <label>Descripción / receta del proceso (paso a paso)</label>
        <textarea id="r-desc-${p.id}" rows="4" placeholder="1. Mezclar… 2. Amasar… 3. Hornear…">${p.recipe ? esc(p.recipe.description || '') : ''}</textarea>
        ${quickAdd}
        <button class="btn block" id="r-save-${p.id}">Guardar receta y calcular costo</button>
        <button class="btn ghost block" id="r-cancel-${p.id}">Cancelar</button>`;
      wireQuickAdd();
      $('#r-cancel-' + p.id).onclick = () => { box.innerHTML = ''; };
      $('#r-save-' + p.id).onclick = async () => {
        const items = recipeIngredients
          .map(ing => ({ ingredient_id: ing.id,
                         qty: Number($('#r-qty-' + p.id + '-' + ing.id).value) || 0 }))
          .filter(i => i.qty > 0);
        await api(`/api/products/${p.id}/recipe`, { method: 'PUT', body: {
          yield_units: Number($('#r-yield-' + p.id).value) || 1,
          waste_pct: Number($('#r-waste-' + p.id).value) || 0,
          extra_gas: Number($('#r-gas-' + p.id).value) || 0,
          extra_packaging: Number($('#r-pack-' + p.id).value) || 0,
          extra_labor: Number($('#r-labor-' + p.id).value) || 0,
          extra_other: Number($('#r-other-' + p.id).value) || 0,
          description: $('#r-desc-' + p.id).value,
          target_cmv_pct: Number($('#r-cmv-' + p.id).value) || 0,
          items } });
        banner('✅ Receta guardada: revisa el costo total y toca «Usar precio sugerido»');
        render();
      };
    });
    document.querySelectorAll('[data-use-suggested]').forEach(b => b.onclick = async () => {
      const r = await api(`/api/products/${b.dataset.useSuggested}/use-suggested-price`,
        { method: 'POST', body: {} });
      banner('✅ Precio de venta puesto en ' + money(r.price) + '. Ya sale en el menú del cliente');
      render();
    });
    if (openRecipeId) {
      const btn = document.querySelector(`[data-recipe="${openRecipeId}"]`);
      openRecipeId = null;
      if (btn) { btn.click(); btn.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    }
  }

  async function viewClientes() {
    const { customers } = await api('/api/customers');
    shell(`<h2>👥 Clientes</h2>
      <div class="card"><h3 id="c-title">Agregar cliente</h3>
      <label>Nombre</label><input id="c-name">
      <label>Teléfono</label><input id="c-phone">
      <label>Dirección</label><input id="c-address">
      <button class="btn block" id="c-add">Agregar</button>
      <button class="btn ghost block" id="c-cancel" hidden>Cancelar edición</button></div>` +
      customers.map(c => `<div class="card"><div class="row"><b>${esc(c.name)}</b>
        ${c.debt > 0 ? `<span class="badge b-debe">Debe ${money(c.debt)}</span>` : ''}</div>
        <p class="muted">${esc(c.phone)} ${esc(c.address)}<br>
        ${c.orders_count} pedidos · Comprado ${money(c.total_bought)}</p>
        <div class="row"><span>
        ${c.phone ? `<a class="btn wa small" target="_blank" href="https://wa.me/${esc(c.phone.replace(/[^0-9]/g, ''))}">${waIcon} WhatsApp</a>` : ''}
        </span><span>
          <button class="btn ghost small" data-edit-cust="${c.id}">✏️ Editar</button>
          <button class="btn ghost small danger" data-del-cust="${c.id}">🗑 Eliminar</button>
        </span></div></div>`).join(''));
    let editingId = null;
    $('#c-add').onclick = async () => {
      const body = { name: $('#c-name').value, phone: $('#c-phone').value,
                     address: $('#c-address').value };
      if (editingId) await api('/api/customers/' + editingId, { method: 'PUT', body });
      else await api('/api/customers', { method: 'POST', body });
      banner(editingId ? '✅ Cliente actualizado' : '✅ Cliente agregado');
      render();
    };
    $('#c-cancel').onclick = () => render();
    document.querySelectorAll('[data-edit-cust]').forEach(b => b.onclick = () => {
      const c = customers.find(x => x.id == b.dataset.editCust);
      editingId = c.id;
      $('#c-title').textContent = '✏️ Editando: ' + c.name;
      $('#c-name').value = c.name; $('#c-phone').value = c.phone;
      $('#c-address').value = c.address;
      $('#c-add').textContent = 'Guardar cambios';
      $('#c-cancel').hidden = false;
      window.scrollTo(0, 0);
    });
    document.querySelectorAll('[data-del-cust]').forEach(b => b.onclick = async () => {
      if (confirm('¿Eliminar este cliente para siempre? Sus pedidos quedan guardados.')) {
        await api('/api/customers/' + b.dataset.delCust, { method: 'DELETE' });
        render();
      }
    });
  }

  function viewAjustes() {
    shell(`<h2>⚙️ Ajustes</h2>
      <div class="card"><label>Nombre de la panadería</label>
      <input id="s-name" value="${esc(bakery.name)}">
      <label>Número de WhatsApp (con código de país)</label>
      <input id="s-wa" value="${esc(bakery.whatsapp)}" placeholder="+58 414 1234567">
      <h3>💵 Tasa del dólar (bolívares)</h3>
      <p class="muted">La tasa BCV oficial se actualiza sola cada día
      ${bakery.rate?.bcv_automatica ? `(hoy: <b>$1 = ${bsFmt(bakery.rate.bcv_automatica)}</b>${bakery.rate.fecha ? ', ' + new Date(bakery.rate.fecha).toLocaleDateString('es-VE') : ''})` : ''}.
      Todos los precios, costos, ganancias y pedidos se muestran en $ y en Bs.
      Si quieres mandar tú, escribe una tasa manual; deja 0 para usar la automática.</p>
      <div class="grid2"><div><label>Tasa BCV manual (0 = automática)</label>
      <input id="s-tasa-bcv" type="number" step="0.01" value="${bakery.tasa_bcv || 0}"></div>
      <div><label>Tasa variante manual (0 = automática${bakery.rate?.variante_automatica ? ': ' + bsFmt(bakery.rate.variante_automatica) : ''})</label>
      <input id="s-tasa-variante" type="number" step="0.01" value="${bakery.tasa_variante || 0}"></div></div>
      <button class="btn block" id="s-save">Guardar</button>
      <p class="ok" id="s-msg"></p></div>
      <div class="card"><h3>Enlace de clientes</h3>
      <input readonly value="${location.origin}/p/${bakery.slug}" onclick="this.select()">
      <p class="muted">Ese enlace es el que compartes. Cada cliente lo agrega como icono en su teléfono.</p></div>
      <div class="card"><h3>🔔 Alertas</h3>
      <p class="muted">Sonido y aviso cuando entra un pedido nuevo, con la aplicación abierta.
      Acepta las notificaciones del navegador para que te avise aunque estés en otra pestaña.</p>
      <button class="btn block" id="alerts-on">Activar alertas con sonido</button></div>
      <button class="btn ghost block" id="logout">Cerrar sesión</button>`);
    $('#s-save').onclick = async () => {
      bakery = (await api('/api/settings', { method: 'PUT',
        body: { name: $('#s-name').value, whatsapp: $('#s-wa').value,
                tasa_bcv: Number($('#s-tasa-bcv').value) || 0,
                tasa_variante: Number($('#s-tasa-variante').value) || 0 } })).bakery;
      RATE_BCV = bakery.rate ? bakery.rate.tasa_bcv : RATE_BCV;
      $('#s-msg').textContent = '✅ Guardado';
    };
    $('#alerts-on').onclick = async () => {
      beep(2);
      if ('Notification' in window && Notification.permission === 'default')
        await Notification.requestPermission().catch(() => {});
      banner('🔔 Alertas activadas');
    };
    $('#logout').onclick = async () => {
      await api('/api/logout', { method: 'POST' }); location.reload();
    };
  }
  render();
}

function authScreen() {
  let mode = 'login';
  function draw(msg = '') {
    app.innerHTML = `<div class="wrap">
      <div style="text-align:center;padding:36px 0 8px"><div style="font-size:56px">🍞</div>
      <h1>Panadería Artesanal</h1>
      <p class="muted">Productos, fichas, ingredientes, costos y clientes.<br>
      El chat atiende los pedidos de tus clientes.</p></div>
      <div class="card">
      ${mode === 'register' ? '<label>Nombre de la panadería</label><input id="a-name" placeholder="Ej. Panadería La Espiga">' : ''}
      <label>Correo</label><input id="a-email" type="email" autocomplete="email">
      <label>Clave</label><input id="a-pass" type="password" autocomplete="current-password">
      ${msg ? `<p class="err">${esc(msg)}</p>` : ''}
      <button class="btn block" id="a-go">${mode === 'login' ? 'Entrar' : 'Crear mi panadería'}</button>
      <button class="btn ghost block" id="a-switch">
        ${mode === 'login' ? '¿Primera vez? Crear cuenta de panadería' : 'Ya tengo cuenta, entrar'}</button>
      </div></div>`;
    $('#a-switch').onclick = () => { mode = mode === 'login' ? 'register' : 'login'; draw(); };
    $('#a-go').onclick = async () => {
      try {
        await api(mode === 'login' ? '/api/login' : '/api/register', { method: 'POST', body: {
          name: $('#a-name')?.value, email: $('#a-email').value, password: $('#a-pass').value } });
        location.reload();
      } catch (e) { draw(e.message); }
    };
  }
  draw();
}
