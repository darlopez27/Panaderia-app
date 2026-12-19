const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Number(n || 0).toFixed(2);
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

// ============ CLIENTE: chat Tu agente personal ============
// Instalación como icono: el navegador no permite instalar en silencio;
// se guarda el evento y se ofrece con un botón discreto en el encabezado.
let deferredInstall = null;
const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function showInstallBtn() {
  const b = $('#install-btn');
  if (b && deferredInstall && !isStandalone()) b.hidden = false;
}
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredInstall = e;
  showInstallBtn();
});
window.addEventListener('appinstalled', () => {
  deferredInstall = null;
  const b = $('#install-btn');
  if (b) b.hidden = true;
});
const slugMatch = location.pathname.match(/^\/p\/([a-z0-9-]+)/);
if (slugMatch) customerChat(slugMatch[1]); else adminApp();

async function customerChat(slug) {
  let bakery, products;
  try {
    ({ bakery, products } = await api('/api/public/' + slug));
  } catch {
    app.innerHTML = '<div class="wrap"><div class="card">Panadería no encontrada. Revisa el enlace.</div></div>';
    return;
  }
  document.title = bakery.name + ' — Tu agente personal';
  const order = { items: [], customer_name: '', phone: '', fulfillment: 'retiro',
    address: '', date: '', time: '', notes: '' };
  const transcript = [];
  app.innerHTML = `
    <header class="top"><div class="in"><div><h1>🍞 ${esc(bakery.name)}</h1>
    <small>Tu agente personal</small></div>
    <button class="btn install small" id="install-btn" hidden>📲 Instalar</button>
    </div></header>
    <div class="wrap">
      <div class="chat" id="chat"></div>
      <div id="controls"></div>
    </div>`;
  const installBtn = $('#install-btn');
  installBtn.onclick = async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice.catch(() => {});
    deferredInstall = null;
    installBtn.hidden = true;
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

  function askProduct() {
    if (!products.length) {
      say('Todavía no hay productos cargados.');
      return;
    }
    say(order.items.length ? '¿Quieres agregar algo más?' :
      `¡Hola! Soy Tu agente personal de ${bakery.name}. ¿Qué quieres pedir?`);
    chips(products.map(p => [`${p.name} — ${money(p.price)}`, () => askQty(p)])
      .concat(order.items.length ? [['✅ Eso es todo', askName]] : []));
  }
  function askQty(p) {
    say(`¿Cuántos ${p.name} quieres?`);
    chips([1, 2, 3, 4, 6, 12].map(n => [String(n), () => {
      order.items.push({ product_id: p.id, name: p.name, qty: n, price: p.price });
      askProduct();
    }]).concat([['Otra cantidad', () => askText('Cantidad', v => {
      order.items.push({ product_id: p.id, name: p.name, qty: Math.max(1, parseInt(v) || 1), price: p.price });
      askProduct();
    })]]));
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
    } catch (e) {
      say('Hubo un error guardando el pedido: ' + e.message + '. Inténtalo otra vez.');
      chips([['Reintentar', confirm]]);
    }
  }
  askProduct();
}

// ============ ADMINISTRADOR ============
async function adminApp() {
  let bakery = null;
  try { bakery = (await api('/api/me')).bakery; } catch {}
  if (!bakery) return authScreen();
  let tab = 'hoy';
  const tabs = [['hoy', '🏠', 'Hoy'], ['pedidos', '🧾', 'Pedidos'],
    ['chat', '💬', 'Chat'], ['inventario', '📦', 'Inventario'],
    ['costos', '💰', 'Costos'], ['clientes', '👥', 'Clientes'],
    ['ajustes', '⚙️', 'Ajustes']];
  function shell(content) {
    app.innerHTML = `
      <header class="top"><div class="in"><div><h1>🍞 ${esc(bakery.name)}</h1>
      <small>Panel del administrador</small></div></div></header>
      <div class="wrap">${content}</div>
      <nav class="tabs">${tabs.map(([id, ic, label]) =>
        `<button data-tab="${id}" class="${tab === id ? 'on' : ''}">
         <span class="ic">${ic}</span>${label}</button>`).join('')}</nav>`;
    document.querySelectorAll('[data-tab]').forEach(b =>
      b.onclick = () => { tab = b.dataset.tab; render(); });
  }
  async function render() {
    shell('<p class="muted">Cargando…</p>');
    try {
      if (tab === 'hoy') await viewHoy();
      else if (tab === 'pedidos') await viewPedidos();
      else if (tab === 'chat') await viewChat();
      else if (tab === 'inventario') await viewInventario();
      else if (tab === 'costos') await viewCostos();
      else if (tab === 'clientes') await viewClientes();
      else viewAjustes();
    } catch (e) { shell('<div class="card err">' + esc(e.message) + '</div>'); }
  }

  async function viewHoy() {
    const s = await api('/api/summary');
    const link = location.origin + '/p/' + bakery.slug;
    shell(`
      <div class="card"><h3>💬 Pedidos por chat — Tu agente personal</h3>
      <p class="muted">Comparte este enlace con tus clientes (WhatsApp, Instagram o QR en el local).
      Al abrirlo pueden agregarlo como icono en su teléfono y pedir por el chat.
      El pedido llega guardado aquí, sin pasar por WhatsApp.</p>
      <input readonly value="${link}" onclick="this.select()">
      <button class="btn block" id="copy">Copiar enlace de clientes</button>
      ${bakery.whatsapp ? `<a class="btn wa block" href="https://wa.me/${esc(bakery.whatsapp.replace('+', ''))}" target="_blank">${waIcon} WhatsApp de la panadería: ${esc(bakery.whatsapp)}</a>` : '<p class="muted">Agrega tu número de WhatsApp en Ajustes.</p>'}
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
    $('#copy').onclick = async () => {
      await navigator.clipboard.writeText(link).catch(() => {});
      $('#copy').textContent = '✅ Enlace copiado';
    };
  }

  async function viewPedidos() {
    const { orders } = await api('/api/orders');
    const next = { pendiente: 'horneando', horneando: 'listo', listo: 'entregado' };
    shell(`<h2>🧾 Pedidos</h2>` + (orders.length ? orders.map(o => `
      <div class="card">
        <div class="row"><b>#${o.id} ${esc(o.customer_name)}</b>
        <span class="badge b-${o.status}">${o.status}</span></div>
        <p class="muted">${o.source === 'chat' ? '💬 Por chat (Tu agente personal)' : '✍️ Manual'} ·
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
      </div>`).join('') : '<div class="card muted">Todavía no hay pedidos. Comparte tu enlace de clientes desde Hoy.</div>'));
    document.querySelectorAll('[data-next]').forEach(b => b.onclick = async () => {
      await api('/api/orders/' + b.dataset.next, { method: 'PATCH', body: { status: b.dataset.to } });
      render();
    });
    document.querySelectorAll('[data-pay]').forEach(b => b.onclick = async () => {
      const o = orders.find(x => x.id == b.dataset.pay);
      await api('/api/orders/' + b.dataset.pay, { method: 'PATCH',
        body: { payment: o.payment === 'pagado' ? 'pendiente' : 'pagado' } });
      render();
    });
  }

  async function viewChat() {
    const { conversations } = await api('/api/conversations');
    shell('<h2>💬 Conversaciones — Tu agente personal</h2>' +
      (conversations.length ? conversations.map(c => `
      <div class="card"><div class="row"><b>${esc(c.customer_name)}</b>
      <span class="muted">Pedido #${c.order_id || '—'}</span></div>
      <div class="chat">${c.messages.map(m =>
        `<div class="msg ${m.sender === 'cliente' ? 'me' : 'bot'}">${esc(m.text)}</div>`).join('')}</div>
      <div class="chatbar"><input id="reply-${c.id}" placeholder="Responder como la panadería…">
      <button class="btn" data-reply="${c.id}">Enviar</button></div></div>`).join('')
      : '<div class="card muted">Aún no hay conversaciones. Cuando un cliente pida por el chat, aparecerá aquí.</div>'));
    document.querySelectorAll('[data-reply]').forEach(b => b.onclick = async () => {
      const input = $('#reply-' + b.dataset.reply);
      if (!input.value.trim()) return;
      await api(`/api/conversations/${b.dataset.reply}/reply`,
        { method: 'POST', body: { text: input.value.trim() } });
      render();
    });
  }

  async function viewInventario() {
    const { products } = await api('/api/products');
    shell(`<h2>📦 Inventario</h2>
      <div class="card"><h3>Agregar producto o ingrediente</h3>
      <label>Nombre</label><input id="p-name" placeholder="Ej. Pan campesino / Harina">
      <div class="grid2"><div><label>Tipo</label><select id="p-kind">
        <option value="producto">Producto (se vende)</option>
        <option value="ingrediente">Ingrediente</option></select></div>
      <div><label>Unidad</label><input id="p-unit" value="unidad"></div></div>
      <div class="grid2"><div><label>Costo $</label><input id="p-cost" type="number" step="0.01" value="0"></div>
      <div><label>Precio $</label><input id="p-price" type="number" step="0.01" value="0"></div></div>
      <div class="grid2"><div><label>Stock</label><input id="p-stock" type="number" step="0.1" value="0"></div>
      <div><label>Mínimo</label><input id="p-min" type="number" step="0.1" value="0"></div></div>
      <button class="btn block" id="p-add">Agregar</button></div>` +
      products.map(p => `<div class="card"><div class="row">
        <span><b>${esc(p.name)}</b> <span class="muted">${p.kind}</span>
        ${p.stock <= p.min_stock ? '<span class="badge b-low">Stock bajo</span>' : ''}</span>
        <span><button class="btn ghost small" data-adj="${p.id}" data-d="-1">−</button>
        <b> ${p.stock} ${esc(p.unit)} </b>
        <button class="btn ghost small" data-adj="${p.id}" data-d="1">+</button>
        <button class="btn ghost small" data-del="${p.id}">🗑</button></span></div>
        <p class="muted">Costo ${money(p.cost)} · Precio ${money(p.price)} · Mínimo ${p.min_stock}</p></div>`).join(''));
    $('#p-add').onclick = async () => {
      await api('/api/products', { method: 'POST', body: {
        name: $('#p-name').value, kind: $('#p-kind').value, unit: $('#p-unit').value,
        cost: $('#p-cost').value, price: $('#p-price').value,
        stock: $('#p-stock').value, min_stock: $('#p-min').value } });
      render();
    };
    document.querySelectorAll('[data-adj]').forEach(b => b.onclick = async () => {
      await api(`/api/products/${b.dataset.adj}/adjust`,
        { method: 'POST', body: { delta: Number(b.dataset.d) } });
      render();
    });
    document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (confirm('¿Eliminar este artículo?')) {
        await api('/api/products/' + b.dataset.del, { method: 'DELETE' }); render();
      }
    });
  }

  async function viewCostos() {
    const { products } = await api('/api/products');
    const sell = products.filter(p => p.kind === 'producto');
    shell('<h2>💰 Costos y precios</h2>' + (sell.length ? sell.map(p => {
      const profit = p.price - p.cost;
      const margin = p.price > 0 ? Math.round(profit / p.price * 100) : 0;
      const sug = m => p.cost > 0 ? money(p.cost / (1 - m)) : '—';
      return `<div class="card"><div class="row"><b>${esc(p.name)}</b>
        <span class="badge ${margin >= 40 ? 'b-pagado' : 'b-debe'}">Margen ${margin}%</span></div>
        <div class="row"><span>Costo de producción</span><span>${money(p.cost)}</span></div>
        <div class="row"><span>Precio de venta</span><span>${money(p.price)}</span></div>
        <div class="row"><span>Ganancia por unidad</span><b>${money(profit)}</b></div>
        <p class="muted">Precio sugerido: margen 30% → ${sug(.3)} · 40% → ${sug(.4)} · 50% → ${sug(.5)}</p></div>`;
    }).join('') : '<div class="card muted">Agrega productos con costo y precio en Inventario.</div>'));
  }

  async function viewClientes() {
    const { customers } = await api('/api/customers');
    shell(`<h2>👥 Clientes</h2>
      <div class="card"><h3>Agregar cliente</h3>
      <label>Nombre</label><input id="c-name">
      <label>Teléfono</label><input id="c-phone">
      <label>Dirección</label><input id="c-address">
      <button class="btn block" id="c-add">Agregar</button></div>` +
      customers.map(c => `<div class="card"><div class="row"><b>${esc(c.name)}</b>
        ${c.debt > 0 ? `<span class="badge b-debe">Debe ${money(c.debt)}</span>` : ''}</div>
        <p class="muted">${esc(c.phone)} ${esc(c.address)}<br>
        ${c.orders_count} pedidos · Comprado ${money(c.total_bought)}</p>
        ${c.phone ? `<a class="btn wa small" target="_blank" href="https://wa.me/${esc(c.phone.replace(/[^0-9]/g, ''))}">${waIcon} WhatsApp</a>` : ''}
        </div>`).join(''));
    $('#c-add').onclick = async () => {
      await api('/api/customers', { method: 'POST', body: {
        name: $('#c-name').value, phone: $('#c-phone').value, address: $('#c-address').value } });
      render();
    };
  }

  function viewAjustes() {
    shell(`<h2>⚙️ Ajustes</h2>
      <div class="card"><label>Nombre de la panadería</label>
      <input id="s-name" value="${esc(bakery.name)}">
      <label>Número de WhatsApp (con código de país)</label>
      <input id="s-wa" value="${esc(bakery.whatsapp)}" placeholder="+58 414 1234567">
      <button class="btn block" id="s-save">Guardar</button>
      <p class="ok" id="s-msg"></p></div>
      <div class="card"><h3>Enlace de clientes</h3>
      <input readonly value="${location.origin}/p/${bakery.slug}" onclick="this.select()">
      <p class="muted">Ese enlace es el que compartes. Cada cliente lo agrega como icono en su teléfono.</p></div>
      <button class="btn ghost block" id="logout">Cerrar sesión</button>`);
    $('#s-save').onclick = async () => {
      bakery = (await api('/api/settings', { method: 'PUT',
        body: { name: $('#s-name').value, whatsapp: $('#s-wa').value } })).bakery;
      $('#s-msg').textContent = '✅ Guardado';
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
      <p class="muted">Pedidos, inventario, costos y clientes.<br>
      Tu agente personal atiende el chat de tus clientes.</p></div>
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
