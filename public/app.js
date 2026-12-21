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
  calculo: line('<rect x="16" y="8" width="32" height="48" rx="4"/><path d="M23 20h18"/><circle cx="24" cy="32" r="1.6"/><circle cx="32" cy="32" r="1.6"/><circle cx="40" cy="32" r="1.6"/><circle cx="24" cy="41" r="1.6"/><circle cx="32" cy="41" r="1.6"/><circle cx="40" cy="41" r="1.6"/><path d="M23 50h18"/>'),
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
// ============ Teclado: Enter confirma, Esc cancela ============
// En chat y formularios el teclado confirma igual que el mouse:
// Enter envía/guarda y Esc cancela/cierra. No toca campos
// multilínea (textarea: Enter es salto de línea), ni botones
// (Enter/Espacio ya los activa el navegador), ni la composición
// de acentos (IME). El guardado se protege contra doble envío.
function formKeys(root, onSave, onCancel) {
  if (!root) return;
  root.onkeydown = e => {
    if (e.isComposing || e.keyCode === 229) return;
    const t = e.target;
    if (t && t.tagName === 'TEXTAREA') return;
    if (e.key === 'Enter' && !e.shiftKey && t && t.tagName === 'INPUT') {
      e.preventDefault();
      if (onSave) onSave();
    } else if (e.key === 'Escape' && onCancel) {
      e.preventDefault();
      onCancel();
    }
  };
}
function guarded(btn, fn) {
  return async (...args) => {
    if (btn.disabled) return;
    btn.disabled = true;
    try { await fn(...args); }
    finally { btn.disabled = false; }
  };
}
function setSplashName(name) {
  const el = document.getElementById('splash-name');
  if (el && name) el.textContent = name;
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


// ============ Avisos push (aunque la app esté cerrada) ============
const pushSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window &&
  'Notification' in window;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
function urlB64ToBytes(str) {
  const pad = '='.repeat((4 - str.length % 4) % 4);
  const raw = atob((str + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
async function currentPushSub() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}
async function enablePush(subscribePath, extraBody) {
  // Devuelve texto de error o '' si quedó activado.
  if (!pushSupported()) {
    return isIos() && !isStandalone()
      ? 'En iPhone primero instala la app: Compartir → Agregar a pantalla de inicio, ábrela desde el icono y vuelve a tocar este botón.'
      : 'Este navegador no admite avisos push. Prueba con Chrome en Android o con la app instalada.';
  }
  const permission = await Notification.requestPermission();
  if (permission === 'denied')
    return 'El permiso de notificaciones está bloqueado en este teléfono. Actívalo en los ajustes del navegador para esta página y vuelve a intentarlo.';
  if (permission !== 'granted')
    return 'No se concedió el permiso de notificaciones.';
  const { public_key } = await api('/api/push/public-key');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: urlB64ToBytes(public_key) });
  const r = await api(subscribePath || '/api/push/subscribe',
    { method: 'POST',
      body: { subscription: sub.toJSON(), ...(extraBody || {}) } });
  return r && r.token ? r.token : '';
}
async function disablePush() {
  const sub = await currentPushSub().catch(() => null);
  if (sub) {
    await api('/api/push/unsubscribe', { method: 'POST',
      body: { endpoint: sub.endpoint } }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
}

// ============ Instalación como icono ============
// Al abrir el enlace (cliente o administrador) siempre sale la opción
// clara de instalar como icono en la pantalla de inicio: un toque si
// Chrome ofrece el aviso, y si no, las instrucciones de ese teléfono
// (iPhone: Compartir → Agregar a pantalla de inicio; Android: menú
// del navegador → Instalar app). El botón sale UNA sola vez, arriba
// y de inmediato (panel, enlace del cliente y pantalla de Entrar),
// solo antes de instalar. Tras instalar desaparece y no vuelve:
// abrir desde el icono (standalone), evento appinstalled, aviso de
// Chrome aceptado, apps relacionadas instaladas y marca guardada
// por ruta (instalar el panel no esconde la opción en el enlace del
// cliente, ni al revés). La marca es v2: la marca anterior podía
// quedar puesta sin instalación real y escondía el botón para
// siempre en el navegador (foto de DARWIN en Hoy sin botón); las
// marcas viejas se borran y la nueva solo se pone al instalar.
let deferredInstall = window.__installPrompt || null;
let installHelpOpen = false;
const installKey = 'app-installed-v2:' + location.pathname;
try {
  localStorage.removeItem('app-installed:' + location.pathname);
  localStorage.removeItem('app-installed');
} catch {}
const isStandalone = () =>
  ['standalone', 'minimal-ui'].some(m =>
    matchMedia('(display-mode: ' + m + ')').matches) ||
  navigator.standalone === true;
const installDone = () => {
  try {
    return isStandalone() || localStorage.getItem(installKey) === '1';
  } catch { return isStandalone(); }
};
function markInstalled() {
  deferredInstall = null;
  window.__installPrompt = null;
  installHelpOpen = false;
  try { localStorage.setItem(installKey, '1'); } catch {}
  const b = $('#install-btn');
  if (b) b.remove();
  const slot = $('#install-slot');
  if (slot) slot.innerHTML = '';
}
function installInstructions() {
  const ua = navigator.userAgent || '';
  if (/FBAN|FBAV|Instagram|WhatsApp|Line\//i.test(ua))
    return 'Estás dentro de otra app: toca el menú ⋮ y elige «Abrir en Chrome». Ya en Chrome, toca este botón otra vez para instalar el icono.';
  if (isIos())
    return 'En iPhone: toca Compartir (el cuadro con la flecha ↑) y luego «Agregar a pantalla de inicio». Queda el icono en tu pantalla, como una app.';
  return 'Toca el menú ⋮ de Chrome (arriba a la derecha) y elige «Instalar app» o «Agregar a pantalla principal». Queda el icono en tu pantalla, como una app.';
}
function showInstallBtn() {
  const slot = $('#install-slot');
  if (!slot) return;
  if (installDone()) { slot.innerHTML = ''; return; }
  slot.innerHTML =
    '<button class="btn accent install-btn" id="install-btn">' +
    'Instalar como icono en mi teléfono</button>' +
    (installHelpOpen
      ? '<div class="install-help" id="install-help">' +
        esc(installInstructions()) + '</div>' : '');
  $('#install-btn').onclick = async () => {
    if (deferredInstall) {
      const promptEvent = deferredInstall;
      deferredInstall = null;
      window.__installPrompt = null;
      promptEvent.prompt();
      const choice = await promptEvent.userChoice.catch(() => null);
      if (choice && choice.outcome === 'accepted') { markInstalled(); return; }
    }
    installHelpOpen = true;
    showInstallBtn();
  };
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
window.addEventListener('installprompt-ready', () => {
  if (installDone()) return;
  deferredInstall = window.__installPrompt;
  showInstallBtn();
});
window.addEventListener('appinstalled', markInstalled);
try {
  ['standalone', 'minimal-ui'].forEach(m =>
    matchMedia('(display-mode: ' + m + ')').addEventListener('change', e => {
      if (e.matches) markInstalled();
    }));
} catch {}
window.addEventListener('focus', checkInstalledRelatedApps);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkInstalledRelatedApps();
});
checkInstalledRelatedApps();


// ============ QR ilustrado para el mostrador ============
// Afiche pizarra oscura con iconos de panadería, como los fondos de
// la app: nombre, QR grande sobre tarjeta blanca y el enlace. Al
// escanearlo, el cliente llega a su menú y puede instalar el icono.
function qrModules(text) {
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  for (let type = 4; type <= 12; type++) {
    try {
      const qr = qrcode(type, 'M');
      qr.addData(text);
      qr.make();
      return qr;
    } catch {}
  }
  return null;
}
function qrPosterSvg(name, url) {
  const qr = qrModules(url);
  if (!qr) return '';
  const n = qr.getModuleCount();
  const box = 520, quiet = 4, cell = box / (n + quiet * 2);
  let path = '';
  for (let r = 0; r < n; r++) {
    let run = 0;
    for (let c = 0; c <= n; c++) {
      if (c < n && qr.isDark(r, c)) { run++; continue; }
      if (run) {
        const x = 140 + (c - run + quiet) * cell, y = 330 + (r + quiet) * cell;
        path += `M${x.toFixed(1)} ${y.toFixed(1)}h${(run * cell).toFixed(1)}` +
          `v${cell.toFixed(1)}h${(-run * cell).toFixed(1)}Z`;
        run = 0;
      }
    }
  }
  const icons = [
    [70, 90, 1.1], [640, 80, 1.2], [60, 880, 1.2], [650, 870, 1.1],
    [90, 470, .9], [660, 460, .9], [370, 60, .8], [360, 910, .8],
  ].map(([x, y, k]) =>
    `<g transform="translate(${x} ${y}) scale(${k})" fill="none" ` +
    `stroke="#ffffff" stroke-opacity=".16" stroke-width="2.4" ` +
    `stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M8 42q0-20 24-20t24 20q0 9-12 9H20Q8 51 8 42Z"/>` +
    `<path d="M21 34l6 8M32 31l6 9M43 34l5 7"/></g>`).join('');
  const safeName = esc(name), safeUrl = esc(url.replace(/^https?:\/\//, ''));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000" ` +
    `role="img" aria-label="Código QR de ${safeName}">` +
    `<rect width="800" height="1000" fill="#1c1917"/>${icons}` +
    `<circle cx="400" cy="150" r="46" fill="none" stroke="#fbbf24" stroke-width="3"/>` +
    `<g transform="translate(368 118)" fill="none" stroke="#fbbf24" ` +
    `stroke-width="3" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M8 42q0-20 24-20t24 20q0 9-12 9H20Q8 51 8 42Z"/>` +
    `<path d="M21 34l6 8M32 31l6 9M43 34l5 7"/></g>` +
    `<text x="400" y="248" text-anchor="middle" fill="#fff7ed" ` +
    `font-family="Georgia,serif" font-size="44" font-weight="700">${safeName}</text>` +
    `<text x="400" y="288" text-anchor="middle" fill="#fbbf24" ` +
    `font-family="system-ui,sans-serif" font-size="25" font-weight="700" ` +
    `letter-spacing="4">ESCANEA Y PIDE</text>` +
    `<rect x="115" y="305" width="570" height="570" rx="36" fill="#ffffff"/>` +
    `<path d="${path}" fill="#1c1917"/>` +
    `<text x="400" y="928" text-anchor="middle" fill="#fff7ed" ` +
    `font-family="system-ui,sans-serif" font-size="27" font-weight="600">` +
    `Menú · Pedidos · Chat</text>` +
    `<text x="400" y="962" text-anchor="middle" fill="#d6d3d1" ` +
    `font-family="system-ui,sans-serif" font-size="20">${safeUrl}</text></svg>`;
}
function downloadQrPoster(name, url) {
  const svg = qrPosterSvg(name, url);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600; canvas.height = 2000;
    canvas.getContext('2d').drawImage(img, 0, 0, 1600, 2000);
    canvas.toBlob(blob => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'qr-panaderia.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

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
  setSplashName(bakery.name);
  const order = { items: [], customer_name: '', phone: '', fulfillment: 'retiro',
    address: '', date: '', time: '', notes: '', payment_method: '' };
  let selectedCat = null;
  let reuseData = false;
  // Dos pantallas separadas: el menú/pedido y el chat. El chat no se
  // cruza con la información del pedido; al regresar al menú, la
  // conversación queda guardada y sigue ahí al volver a abrirla.
  app.innerHTML = `
    <div id="screen-menu">
      ${headerHtml(bakery.name, '<div class="install-slot" id="install-slot"></div>')}
      ${rateBar(rates)}
      <div class="wrap customer-wrap">
        <h2 style="text-align:center">¿Qué quieres pedir hoy?</h2>
        <div id="menu"></div>
        <div id="cart"></div>
        <div class="card" id="flow" hidden>
          <div id="flow-prompt" class="flow-prompt"></div>
          <div id="controls"></div>
        </div>
        <button class="btn ghost block" id="open-chat">Chat con la panadería</button>
      </div>
    </div>
    <div id="screen-chat" hidden>
      ${headerHtml(bakery.name)}
      <div class="wrap customer-wrap">
        <h2 style="text-align:center">Chat</h2>
        <div class="card chat-card">
          <div class="chat" id="chat"></div>
          <input id="chat-msg" placeholder="Escribe tu mensaje">
          <div class="flow-actions">
            <button class="btn back" id="chat-regresar">← Regresar</button>
            <button class="btn accent" id="chat-enviar">Enviar</button>
          </div>
          <div class="err" id="chat-err"></div>
          <button class="btn ghost block" id="chat-push">
            Activar avisos en este teléfono</button>
          <div class="muted" style="text-align:center">Si los activas, te
            avisamos aquí cuando la panadería lea tu pedido.</div>
        </div>
      </div>
    </div>`;
  showInstallBtn();
  checkInstalledRelatedApps();
  const controls = $('#controls');
  const scroll = () => window.scrollTo(0, document.body.scrollHeight);
  // Las preguntas del pedido van en su tarjeta, no en el chat.
  function say(text) {
    $('#flow').hidden = false;
    $('#flow-prompt').textContent = text;
    scroll();
  }
  function hideFlow() { $('#flow').hidden = true; controls.innerHTML = ''; }
  function chips(options, backFn = null) {
    controls.innerHTML = '<div class="chips"></div>' +
      (backFn ? '<div class="flow-actions">' +
        '<button class="btn back" id="flow-back">← Atrás</button></div>' : '') +
      '<div class="err" id="flow-err"></div>';
    const box = controls.firstChild;
    options.forEach(([label, fn]) => {
      const b = document.createElement('button');
      b.className = 'chip'; b.textContent = label;
      b.onclick = () => { controls.innerHTML = ''; fn(); };
      box.appendChild(b);
    });
    if (backFn) $('#flow-back').onclick = () => { controls.innerHTML = ''; backFn(); };
    scroll();
  }
  function flowError(text, input) {
    let e = $('#flow-err');
    if (!e) { e = document.createElement('div'); e.id = 'flow-err'; e.className = 'err'; controls.appendChild(e); }
    e.textContent = text;
    if (input) { input.classList.add('field-error'); input.focus(); }
    scroll();
  }
  function askText(placeholder, fn, optional = false, type = 'text', backFn = null, prefill = '') {
    controls.innerHTML = `
      <input id="chat-input" type="${type}" placeholder="${esc(placeholder)}" value="${esc(prefill)}">
      <div class="flow-actions">
        ${backFn ? '<button class="btn back" id="chat-back">← Atrás</button>' : ''}
        <button class="btn accent" id="chat-send">Enviar</button>
      </div>
      <div class="err" id="flow-err"></div>`;
    const input = $('#chat-input');
    input.focus();
    if (backFn) $('#chat-back').onclick = () => { controls.innerHTML = ''; backFn(); };
    const go = () => {
      const v = input.value.trim();
      if (!v && !optional) {
        flowError('Falta llenar: ' + placeholder + '. Escríbelo para continuar, o toca Atrás para corregir.', input);
        return;
      }
      controls.innerHTML = '';
      fn(v);
    };
    $('#chat-send').onclick = go;
    input.onkeydown = e => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); }
      else if (e.key === 'Escape' && backFn) {
        e.preventDefault(); controls.innerHTML = ''; backFn();
      }
    };
    input.oninput = () => input.classList.remove('field-error');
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
        <span class="qty-ctl"><button class="btn ghost small" data-cart-minus="${i.product_id}">−</button>
        <button class="btn ghost small" data-cart-plus="${i.product_id}">+</button>
        <button class="btn danger small" data-cart-del="${i.product_id}">Quitar</button>
        <b>${money(i.qty * i.price)}</b></span></div>`).join('')}
      <div class="row total-row"><b>Total</b><b>${money(total)}</b></div>
      <div class="err" id="flow-err"></div>
      <div class="flow-actions">
        <button class="btn back" id="cart-back">← Atrás</button>
        <button class="btn accent" id="cart-confirm">Confirmar pedido</button>
      </div></div>`;
    const changeQty = (id, delta) => {
      const i = order.items.find(x => x.product_id === id);
      if (!i) return;
      i.qty += delta;
      if (i.qty <= 0) order.items = order.items.filter(x => x.product_id !== id);
      renderMenu(); renderCart();
    };
    box.querySelectorAll('[data-cart-minus]').forEach(b => b.onclick = () => changeQty(Number(b.dataset.cartMinus), -1));
    box.querySelectorAll('[data-cart-plus]').forEach(b => b.onclick = () => changeQty(Number(b.dataset.cartPlus), 1));
    box.querySelectorAll('[data-cart-del]').forEach(b => b.onclick = () => {
      order.items = order.items.filter(x => x.product_id !== Number(b.dataset.cartDel));
      renderMenu(); renderCart();
    });
    $('#cart-back').onclick = () => { selectedCat = null; renderMenu(); window.scrollTo(0, 0); };
    $('#cart-confirm').onclick = () => {
      if (!order.items.length) { flowError('Falta elegir al menos un producto.'); return; }
      $('#cart').innerHTML = '';
      $('#menu').innerHTML = '';
      if (reuseData && order.customer_name) summary(); else askName();
    };
  }
  function renderMenu(scrollToProducts = false) {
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
      html += `<div class="cat-head" id="cat-products">${categoryIcon(selectedCat, 34)}<h2>${esc(selectedCat)}</h2></div>` +
        (list.length ? '<div class="grid2">' + list.map(p => `
        <div class="product-card">${categoryIcon(selectedCat, 40)}
          <h3>${esc(p.name)}</h3>
          ${p.presentation ? `<div class="presentation">${esc(p.presentation)}</div>` : ''}
          <div class="price-pill">${p.presentation ? esc(p.presentation) + ' — ' : ''}${money(p.price)}</div>
          ${cartQty(p.id) ? `<div class="in-cart">En tu pedido: ${qtyFmt(cartQty(p.id))}</div>` : ''}
          <button class="btn accent small" data-add="${p.id}">Agregar</button>
        </div>`).join('') + '</div>'
        : '<div class="card" style="text-align:center">No hay productos disponibles en esta categoría por ahora.</div>') +
        '<div class="flow-actions">' +
        '<button class="btn back" id="menu-back">← Atrás</button></div>';
    }
    menu.innerHTML = html;
    const menuBack = $('#menu-back');
    if (menuBack) menuBack.onclick = () => {
      selectedCat = null; renderMenu(); window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    menu.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
      selectedCat = b.dataset.cat; renderMenu(true);
    });
    if (scrollToProducts && selectedCat) {
      const target = $('#cat-products');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    menu.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
      const p = products.find(x => x.id === Number(b.dataset.add));
      const found = order.items.find(x => x.product_id === p.id);
      if (found) found.qty += 1;
      else order.items.push({ product_id: p.id, name: p.presentation ? p.name + ' (' + p.presentation + ')' : p.name, qty: 1, price: p.price });
      renderMenu(); renderCart();
    });
  }
  function backToMenu() {
    hideFlow();
    selectedCat = null;
    renderMenu(); renderCart();
    window.scrollTo(0, 0);
  }
  function askName() {
    say('¿A nombre de quién es el pedido?');
    askText('Tu nombre', v => { order.customer_name = v; askFulfillment(); },
      false, 'text', backToMenu, order.customer_name);
  }
  function askFulfillment() {
    say('¿Lo retiras en la panadería o te lo llevamos?');
    chips([
      ['Retiro en la panadería', () => {
        order.fulfillment = 'retiro'; order.address = '';
        askPhone();
      }],
      ['Delivery', () => {
        order.fulfillment = 'delivery'; askAddress();
      }],
    ], askName);
  }
  function askPhone() {
    say('¿Tu número de teléfono? Puedes dejarlo vacío.');
    askText('Teléfono (opcional)', v => {
      order.phone = v; askTurno();
    }, true, 'tel', askFulfillment, order.phone);
  }
  function askAddress() {
    say('¿A qué dirección lo llevamos?');
    askText('Dirección', v => {
      order.address = v; askCell();
    }, false, 'text', askFulfillment, order.address);
  }
  function askCell() {
    say('¿Tu número celular?');
    askText('Número celular', v => {
      order.phone = v; askTurno();
    }, false, 'tel', askAddress, order.phone);
  }
  function askTurno() {
    say('¿Para cuándo lo quieres: mañana, tarde o noche?');
    chips(['Mañana', 'Tarde', 'Noche'].map(t => [t, () => {
      order.date = t.toLowerCase(); askTime();
    }]), () => order.fulfillment === 'delivery' ? askCell() : askPhone());
  }
  function askTime() {
    say('¿A qué hora?');
    askText('Hora', v => { order.time = v; askNotes(); },
      false, 'time', askTurno, order.time);
  }
  function askNotes() {
    say('¿Alguna nota para tu pedido? Puedes dejarlo vacío.');
    askText('Nota (opcional)', v => {
      order.notes = v; askPayment();
    }, true, 'text', askTime, order.notes);
  }
  function askPayment() {
    say('¿Cómo vas a pagar?');
    chips(['Pago móvil', 'Transferencia', 'Pago directo en la panadería']
      .map(m => [m, () => { order.payment_method = m; summary(); }]),
      askNotes);
  }
  function validateOrder() {
    if (!order.items.length) return 'Falta elegir al menos un producto.';
    if (!order.customer_name) return 'Falta llenar: Tu nombre.';
    if (order.fulfillment === 'delivery' && !order.address)
      return 'Falta llenar: Dirección.';
    if (order.fulfillment === 'delivery' && !order.phone)
      return 'Falta llenar: Número celular.';
    if (!['mañana', 'tarde', 'noche'].includes(order.date))
      return 'Falta elegir: mañana, tarde o noche.';
    if (!order.time) return 'Falta llenar: Hora.';
    if (!['Pago móvil', 'Transferencia', 'Pago directo en la panadería']
      .includes(order.payment_method))
      return 'Falta elegir: cómo vas a pagar.';
    return '';
  }
  function summary() {
    const total = order.items.reduce((s, i) => s + i.qty * i.price, 0);
    say('Tu pedido:\n' +
      order.items.map(i => `• ${qtyFmt(i.qty)} × ${i.name} — ${money(i.qty * i.price)}`).join('\n') +
      `\nTotal: ${money(total)}\nA nombre de: ${order.customer_name}` +
      (order.phone ? '\nTeléfono: ' + order.phone : '') +
      `\n${order.fulfillment === 'delivery' ? 'Delivery a: ' + order.address : 'Retiro en la panadería'}` +
      `\n${order.date} · Hora: ${order.time}` +
      (order.payment_method ? '\nPago: ' + order.payment_method : '') +
      (order.notes ? '\nNota: ' + order.notes : '') +
      '\nRevisa que todo esté bien. Si algo está mal, toca Atrás para corregirlo.');
    chips([
      ['Confirmar pedido', () => {
        const err = validateOrder();
        if (err) { say(err); summary(); return; }
        confirm();
      }],
      ['Cambiar productos', backToMenu],
      ['Cambiar mis datos', () => { reuseData = false; askName(); }],
    ], askPayment);
  }
  async function confirm() {
    try {
      const r = await api('/api/public/' + slug + '/order', {
        method: 'POST',
        body: { ...order, chat_token: chatToken },
      });
      if (r.chat_token) {
        chatToken = r.chat_token;
        try { localStorage.setItem(chatKey, chatToken); } catch {}
      }
      say('Pedido recibido. ¡Gracias, ' + order.customer_name + '!\n' +
        'Total: ' + money(r.total) +
        '\nSi necesitas escribirle, toca «Chat con la panadería».');
      beep(1);
      askAnother();
    } catch (e) {
      say('No se pudo enviar el pedido: ' + e.message +
        '\nToca Atrás para corregir o intenta confirmar otra vez.');
      chips([['Confirmar pedido', confirm]], summary);
    }
  }
  function askAnother() {
    say('¿Deseas hacer otro pedido?');
    chips([
      ['Sí, hacer otro pedido', () => {
       
        say('¿Con los mismos datos? (' + order.customer_name +
          (order.phone ? ' · ' + order.phone : '') +
          (order.fulfillment === 'delivery' && order.address
            ? ' · ' + order.address : '') + ')');
        chips([
          ['Sí, con los mismos datos', () => {
           
            reuseData = true;
            order.items = []; order.notes = '';
            backToMenu();
          }],
          ['No, con datos nuevos', () => {
           
            reuseData = false;
            order.items = []; order.customer_name = ''; order.phone = '';
            order.fulfillment = 'retiro'; order.address = '';
            order.date = ''; order.time = ''; order.notes = '';
            order.payment_method = '';
            backToMenu();
          }],
        ], askAnother);
      }],
      ['No, gracias', () => {
       
        say('¡Gracias por tu pedido! Cuando quieras otro, vuelve al menú principal.');
        chips([['Volver al menú principal', () => {
          order.items = []; reuseData = Boolean(order.customer_name);
          backToMenu();
        }]]);
      }],
    ]);
  }
  // ===== Chat en página aparte =====
  // Solo la conversación: nada del pedido entra aquí. Regresar va al
  // menú y la conversación queda guardada (token en el teléfono y
  // mensajes en el servidor) para seguirla al volver a abrirla.
  const chatKey = 'chat-token:' + slug;
  let chatToken = '';
  try { chatToken = localStorage.getItem(chatKey) || ''; } catch {}
  let chatTimer = null;
  function renderChatMessages(messages) {
    const box = $('#chat');
    box.innerHTML = messages.length ? '' :
      '<div class="muted" style="text-align:center">Escríbele a la panadería por aquí.</div>';
    for (const m of messages) {
      const d = document.createElement('div');
      d.className = 'msg ' + (m.sender === 'cliente'
        ? 'msg-cliente msg-mine' : 'msg-panaderia msg-theirs');
      d.textContent = m.text;
      box.appendChild(d);
    }
    scroll();
  }
  async function loadChat() {
    try {
      const r = await api('/api/public/' + slug + '/chat?token=' +
        encodeURIComponent(chatToken));
      if (r.token) {
        chatToken = r.token;
        try { localStorage.setItem(chatKey, chatToken); } catch {}
      }
      renderChatMessages(r.messages || []);
    } catch {}
  }
  function openChat() {
    $('#screen-menu').hidden = true;
    $('#screen-chat').hidden = false;
    window.scrollTo(0, 0);
    loadChat();
    clearInterval(chatTimer);
    chatTimer = setInterval(loadChat, 8000);
  }
  function closeChat() {
    clearInterval(chatTimer);
    $('#screen-chat').hidden = true;
    $('#screen-menu').hidden = false;
    window.scrollTo(0, 0);
  }
  $('#open-chat').onclick = openChat;
  $('#chat-regresar').onclick = closeChat;
  async function sendChat() {
    const input = $('#chat-msg');
    const text = input.value.trim();
    if (!text) { $('#chat-err').textContent = 'Falta llenar: Escribe tu mensaje.'; return; }
    $('#chat-err').textContent = '';
    try {
      const r = await api('/api/public/' + slug + '/chat', {
        method: 'POST',
        body: { token: chatToken, text,
          customer_name: order.customer_name || 'Cliente' },
      });
      chatToken = r.token;
      try { localStorage.setItem(chatKey, chatToken); } catch {}
      input.value = '';
      renderChatMessages(r.messages || []);
    } catch (e) { $('#chat-err').textContent = e.message; }
  }
  const chatSendBtn = $('#chat-enviar');
  chatSendBtn.onclick = guarded(chatSendBtn, sendChat);
  const chatPushBtn = $('#chat-push');
  chatPushBtn.onclick = guarded(chatPushBtn, async () => {
    try {
      const r = await enablePush('/api/public/' + slug + '/push/subscribe',
        { token: chatToken, customer_name: order.customer_name || 'Cliente' });
      if (r && r.length > 40 && !/^[a-f0-9]{36}$/.test(r)) {
        $('#chat-err').textContent = r; return;
      }
      if (r) {
        chatToken = r;
        try { localStorage.setItem(chatKey, chatToken); } catch {}
      }
      $('#chat-err').textContent = '';
      banner('Avisos activados en este teléfono');
      loadChat();
    } catch (e) { $('#chat-err').textContent = e.message; }
  });
  $('#chat-msg').onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault(); chatSendBtn.click();
    } else if (e.key === 'Escape') { e.preventDefault(); closeChat(); }
  };
  renderMenu();
}

// ============ ADMINISTRADOR ============
// Pestañas: Hoy, Pedidos, Chat, Productos, Inventario, Cálculo de costo.
const TABS = [
  ['hoy', 'Hoy', ICONS.hoy],
  ['pedidos', 'Pedidos', ICONS.pedidos],
  ['chat', 'Chat', ICONS.chat],
  ['productos', 'Productos', ICONS.productos],
  ['inventario', 'Inventario', ICONS.insumos],
  ['calculo', 'Cálculo<br>de costo', ICONS.calculo],
];
const STATUS_LABEL = { pendiente: 'Pendiente' };
async function adminApp() {
  let bakery;
  try {
    ({ bakery } = await api('/api/me'));
  } catch { authScreen(); return; }
  RATE_BCV = bakery.rate ? bakery.rate.tasa_bcv : 0;
  document.title = bakery.name;
  setSplashName(bakery.name);
  let tab = 'hoy';
  let pendingCount = 0;
  let lastOrderId = null, lastMsgId = null, lastLowIds = null;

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
      const lowIds = a.low_stock_ids || [];
      if (lastLowIds !== null) {
        const nuevos = (a.low_stock || [])
          .filter(x => !lastLowIds.includes(x.id));
        if (nuevos.length) {
          beep(2);
          notify('Por agotarse', nuevos.map(x => x.name).join(', '));
          if (tab === 'hoy' || tab === 'inventario') render();
        }
      }
      lastLowIds = lowIds;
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
      `<button class="gear" id="gear-btn" aria-label="Ajustes">${ICONS.gear}</button>` +
      '<div class="install-slot" id="install-slot"></div>')}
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
    showInstallBtn();
  }
  async function render() {
    const views = { hoy: viewHoy, pedidos: viewPedidos, chat: viewChat,
      productos: viewProductos, inventario: viewInventario,
      calculo: viewCalculo, ajustes: viewAjustes };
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
        <div class="stat"><b>${s.pending_count ?? 0}</b><span>Pendientes</span></div>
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
      ${s.low_stock.length ? `<div class="card alert-low"><h3>⚠ Por agotarse</h3>
        ${s.low_stock.map(p => `<div class="row"><span>${esc(p.name)}</span>
          <span class="badge b-low">quedan ${qtyFmt(p.stock)} ${esc(p.unit)} (mínimo ${qtyFmt(p.min_stock)})</span></div>`).join('')}
        </div>` : ''}
      <div class="card"><h3>Enlace y QR para tus clientes</h3>
        <div class="link-box">${esc(customerLink())}</div>
        <div class="qr-poster" id="qr-poster"></div>
        <div class="actions" style="justify-content:center">
          <button class="btn ghost small" id="copy-link">Copiar enlace</button>
          <button class="btn accent small" id="download-qr">Descargar QR para imprimir</button>
        </div>
        <div class="muted" style="margin-top:8px">Imprime el QR y ponlo en el
          mostrador: al escanearlo ven el menú, piden por el chat, el pedido
          llega aquí y pueden instalar el icono en su teléfono.</div>
      </div>
      <div class="card"><h3>Avisos en este teléfono</h3>
        <div class="muted" id="push-status">Revisando avisos…</div>
        <div class="actions" id="push-actions"></div>
        <div class="muted" style="margin-top:8px">Con los avisos activados te
          llega una notificación cuando entra un pedido nuevo o un mensaje
          de chat, aunque la app esté cerrada.</div>
      </div>`;
    return { html, wire() {
      $('#qr-poster').innerHTML = qrPosterSvg(bakery.name, customerLink());
      $('#download-qr').onclick = () =>
        downloadQrPoster(bakery.name, customerLink());
      $('#copy-link').onclick = async () => {
        try { await navigator.clipboard.writeText(customerLink()); banner('Enlace copiado'); }
        catch { banner(customerLink()); }
      };
      const pushStatus = $('#push-status');
      const pushActions = $('#push-actions');
      async function drawPush() {
        if (!pushSupported()) {
          pushStatus.textContent = isIos() && !isStandalone()
            ? 'En iPhone los avisos funcionan con la app instalada: Compartir → Agregar a pantalla de inicio, y ábrela desde el icono.'
            : 'Este navegador no admite avisos push.';
          pushActions.innerHTML = '';
          return;
        }
        if (Notification.permission === 'denied') {
          pushStatus.textContent =
            'El permiso de notificaciones está bloqueado en este teléfono. ' +
            'Actívalo en los ajustes del navegador para esta página.';
          pushActions.innerHTML = '';
          return;
        }
        const sub = await currentPushSub().catch(() => null);
        if (sub) {
          // Sincroniza la suscripción con esta panadería (por si el
          // teléfono cambió de cuenta o la base se restauró).
          api('/api/push/subscribe', { method: 'POST',
            body: { subscription: sub.toJSON() } }).catch(() => {});
          pushStatus.textContent =
            'Avisos activados en este teléfono. Te llegarán aunque la app esté cerrada.';
          pushActions.innerHTML =
            '<button class="btn ghost small" id="push-test">Probar aviso</button>' +
            '<button class="btn ghost small" id="push-off">Desactivar avisos</button>';
          $('#push-test').onclick = async () => {
            try {
              await api('/api/push/test', { method: 'POST', body: {} });
              banner('Aviso de prueba enviado a este teléfono');
            } catch (e) { banner(e.message); }
          };
          $('#push-off').onclick = async () => {
            await disablePush(); drawPush();
            banner('Avisos desactivados en este teléfono');
          };
        } else {
          pushStatus.textContent =
            'Todavía no están activados en este teléfono.';
          pushActions.innerHTML =
            '<button class="btn accent small" id="push-on">Activar avisos en este teléfono</button>';
          $('#push-on').onclick = async () => {
            beep(1);
            try {
              const err = await enablePush();
              if (err && err.length > 40) { pushStatus.textContent = err; return; }
              banner('Avisos activados en este teléfono');
              drawPush();
            } catch (e) { pushStatus.textContent = e.message; }
          };
        }
      }
      drawPush();
    } };
  }

  async function viewPedidos() {
    const [{ orders }, { products }] = await Promise.all([
      api('/api/orders'), api('/api/products')]);
    let editing = null;
    const orderCard = o => `
      <div class="card">
        <div class="row"><span><b>${esc(o.customer_name)}</b>
          <span class="badge b-pendiente">Pendiente</span>
          <span class="badge ${o.payment === 'pagado' ? 'b-pagado' : 'b-debe'}">
            ${o.payment === 'pagado' ? 'Pagado' : 'Por cobrar'}</span>
          ${o.read_at ? `<span class="badge b-pagado">Recibido ${esc(new Date(o.read_at).toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' }))}</span>` : ''}</span>
          <b>${money(o.total)}</b></div>
        <div class="muted">${o.items.map(i =>
          `${qtyFmt(i.qty)} × ${esc(i.product_name)}`).join(' · ')}</div>
        <div class="muted">${esc(o.date)} ${esc(o.time)} ·
          ${o.fulfillment === 'delivery' ? 'Delivery' + (o.address ? ': ' + esc(o.address) : '') : 'Retiro'}
          ${o.phone ? ' · ' + esc(o.phone) : ''}${o.notes ? ' · ' + esc(o.notes) : ''}
          ${o.payment_method ? ' · ' + esc(o.payment_method) : ''}</div>
        <div class="actions">
          ${o.read_at ? '' : `<button class="btn accent small" data-read="${o.id}">Recibido</button>`}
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
        <label>¿Cómo va a pagar?</label>
        <select id="o-payment-method">${['Pago móvil', 'Transferencia',
          'Pago directo en la panadería'].map(m =>
          `<option ${o && o.payment_method === m ? 'selected' : ''}>${m}</option>`).join('')}
        </select>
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
        box.querySelectorAll('[data-read]').forEach(b => {
          b.onclick = guarded(b, async () => {
            await api('/api/orders/' + b.dataset.read + '/read',
              { method: 'POST', body: {} });
            banner('Pedido marcado como leído: se le avisó al comprador');
            render();
          });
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
        const oSaveBtn = $('#o-save');
        formKeys(box, () => oSaveBtn.click(), render);
        oSaveBtn.onclick = guarded(oSaveBtn, async () => {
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
            payment_method: $('#o-payment-method').value,
            notes: $('#o-notes').value.trim(), items,
          };
          try {
            if (editing) await api('/api/orders/' + editing.id,
              { method: 'PUT', body });
            else await api('/api/orders', { method: 'POST', body });
            render();
          } catch (e) { $('#o-err').textContent = e.message; }
        });
      }
      wireList();
    } };
  }

  async function viewChat() {
    const { conversations } = await api('/api/conversations');
    // Todas las conversaciones: también la que se crea al hacer un
    // pedido, aunque el cliente no haya escrito todavía, para que el
    // administrador pueda escribirle primero de inmediato.
    const html = `<h2>Chat</h2>` + (conversations.length
      ? conversations.map(c => `
        <div class="card"><h3>${esc(c.customer_name)}</h3>
          <div class="chat">${c.messages.length ? c.messages.map(m =>
            `<div class="msg ${m.sender === 'cliente' ? 'msg-cliente msg-theirs' : 'msg-panaderia msg-mine'}">${esc(m.text)}</div>`).join('')
            : '<div class="muted">Hizo un pedido. Puedes escribirle de una vez, sin esperar que escriba primero.</div>'}
          </div>
          <div class="chatbar">
            <input data-reply-input="${c.id}" placeholder="Escribir como la panadería">
            <button class="btn accent" data-reply="${c.id}">Enviar</button>
          </div>
          <div class="actions">
            <button class="btn danger small" data-del-conv="${c.id}">Eliminar conversación</button>
          </div>
        </div>`).join('')
      : '<div class="card muted">Todavía no hay conversaciones. Cuando un cliente haga un pedido o escriba por el chat, aparece aquí y puedes escribirle de inmediato.</div>');
    return { html, wire() {
      document.querySelectorAll('[data-reply]').forEach(b => {
        const input = document.querySelector(
          `[data-reply-input="${b.dataset.reply}"]`);
        b.onclick = guarded(b, async () => {
          const text = input.value.trim();
          if (!text) return;
          await api('/api/conversations/' + b.dataset.reply + '/reply',
            { method: 'POST', body: { text } });
          render();
        });
        input.onkeydown = e => {
          if (e.isComposing) return;
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault(); b.click();
          } else if (e.key === 'Escape') {
            e.preventDefault(); input.value = ''; input.blur();
          }
        };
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
          // Tocar una categoría lleva al apartado de agregar producto
          // de esa categoría, con la categoría ya seleccionada.
          if (filterCat !== 'Todo') showForm(null, filterCat);
        });
        const searchInput = $('#p-search');
        searchInput.oninput = () => {
          search = searchInput.value.trim().toLowerCase();
          const pos = searchInput.selectionStart;
          draw();
          const again = $('#p-search');
          again.focus(); again.setSelectionRange(pos, pos);
        };
        $('#p-new').onclick = () =>
          showForm(null, filterCat !== 'Todo' ? filterCat : null);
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
      function showForm(p, presetCat = null) {
        const form = $('#p-form');
        form.innerHTML = `<div class="card">
          <h3>${p ? 'Editar producto' : 'Producto nuevo'}</h3>
          <label>Nombre</label>
          <input id="pf-name" value="${esc(p ? p.name : '')}"
            placeholder="Ejemplo: Pan francés">
          <label>Categoría</label>
          <select id="pf-category">${MENU_CATEGORIES.map(c =>
            `<option ${(p ? p.menu_category : presetCat) === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
          <label>Presentación / cómo se vende</label>
          <input id="pf-presentation" value="${esc(p ? p.presentation : '')}"
            placeholder="Ejemplo: Combo 6 panes · 12 panes · 1 litro · 5 galletas">
          <div class="grid2">
            <div><label>Precio de venta $</label>
              <input id="pf-price" type="number" min="0" step="any"
                value="${p ? p.price : ''}"></div>
            <div><label>Stock</label>
              <input id="pf-stock" type="number" step="any"
                value="${p && p.stock ? p.stock : ''}"></div>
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
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        $('#pf-name').focus();
        $('#pf-cancel').onclick = () => { form.innerHTML = ''; };
        const pfSaveBtn = $('#pf-save');
        formKeys(form, () => pfSaveBtn.click(),
          () => { form.innerHTML = ''; });
        pfSaveBtn.onclick = guarded(pfSaveBtn, async () => {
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
        });
      }
      draw();
    } };
  }

  async function viewInventario() {
    const data = await api('/api/inventario');
    const html = `<h2>Inventario</h2><div id="inventario-box"></div>`;
    return { html, wire() {
      const box = $('#inventario-box');
      const low = data.low_stock || [];
      const row = p => `
        <div class="inv-row">
          <span><b>${esc(p.name)}</b>${p.supplier
            ? `<span class="muted"> · ${esc(p.supplier)}</span>` : ''}</span>
          <span>${qtyFmt(p.stock)} ${esc(p.unit)}</span>
          <span>${qtyFmt(p.min_stock)}</span>
          <span class="inv-actions">
            <button class="btn ghost small" data-edit="${p.id}">Editar</button>
            <button class="btn danger small" data-del="${p.id}">Eliminar</button>
          </span>
        </div>`;
      const section = (key, title, list) => `
        <div class="card"><h3>${title}</h3>
          <div class="inv-head"><span>Producto</span>
            <span>Cantidad en stock</span><span>Mínimo</span><span></span></div>
          ${list.length ? list.map(row).join('')
            : '<div class="muted">Todavía no hay nada aquí. Agrégalo tú.</div>'}
          <button class="btn accent block" data-new="${key}">+ Agregar producto</button>
          <div id="inv-form-${key}"></div>
        </div>`;
      function draw() {
        box.innerHTML =
          (low.length ? `<div class="card alert-low"><h3>⚠ Por agotarse</h3>
            ${low.map(p => `<div class="row"><span>${esc(p.name)}</span>
              <span class="badge b-low">quedan ${qtyFmt(p.stock)} ${esc(p.unit)} (mínimo ${qtyFmt(p.min_stock)})</span></div>`).join('')}
            </div>` : '') +
          section('materia', 'Materia prima', data.materia_prima || []) +
          section('venta', 'Productos de venta', data.productos_venta || []);
        box.querySelectorAll('[data-new]').forEach(b => b.onclick = () =>
          showForm(b.dataset.new, null));
        box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
          const all = [...(data.materia_prima || []),
            ...(data.productos_venta || [])];
          const p = all.find(x => x.id === Number(b.dataset.edit));
          const key = (data.materia_prima || []).some(x => x.id === p.id)
            ? 'materia' : 'venta';
          showForm(key, p);
        });
        box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
          if (!confirm('¿Eliminar este producto del inventario?')) return;
          await api('/api/products/' + b.dataset.del, { method: 'DELETE' });
          render();
        });
      }
      function showForm(key, p) {
        const esMateria = key === 'materia';
        const form = $('#inv-form-' + key);
        form.innerHTML = `<div class="inv-form">
          <h3>${p ? 'Editar' : 'Agregar'} ${esMateria ? 'materia prima' : 'producto de venta'}</h3>
          <label>Nombre</label>
          <input id="iv-name" value="${esc(p ? p.name : '')}"
            placeholder="${esMateria
              ? 'Ejemplo: Harina panadera · Levadura · Azúcar'
              : 'Ejemplo: Refresco 1 litro · Refresco 2 litros · Jamón'}">
          ${esMateria ? '' : `<label>Categoría</label>
          <select id="iv-category">${['Víveres', 'Charcutería', 'Bebidas']
            .map(c => `<option ${p && p.menu_category === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>`}
          <div class="grid3">
            <div><label>Cantidad en stock</label>
              <input id="iv-stock" type="number" min="0" step="any"
                value="${p ? p.stock : ''}"></div>
            <div><label>Unidad</label>
              <input id="iv-unit" list="iv-units"
                value="${esc(p ? p.unit : '')}"
                placeholder="sacos, caja, bulto…">
              <datalist id="iv-units">${['sacos', 'caja', 'bulto', 'kg',
                'gramos', 'litro', 'paquetes', 'unidades', 'cartón', 'bolsa']
                .map(u => `<option value="${u}">`).join('')}</datalist></div>
            <div><label>Mínimo</label>
              <input id="iv-min" type="number" min="0" step="any"
                value="${p ? p.min_stock : ''}"></div>
          </div>
          <div class="grid2">
            <div><label>Proveedor (opcional)</label>
              <input id="iv-supplier" value="${esc(p ? p.supplier : '')}"></div>
            <div><label>Precio de compra $ (opcional)</label>
              <input id="iv-buy" type="number" min="0" step="any"
                value="${p && p.pack_price ? p.pack_price : ''}"></div>
          </div>
          ${esMateria ? '' : `<label>Precio de venta $ (opcional)</label>
          <input id="iv-price" type="number" min="0" step="any"
            value="${p && p.price ? p.price : ''}">`}
          <div class="actions">
            <button class="btn accent" id="iv-save">Guardar</button>
            <button class="btn ghost" id="iv-cancel">Cancelar</button>
          </div>
          <div class="err" id="iv-err"></div>
        </div>`;
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        $('#iv-name').focus();
        $('#iv-cancel').onclick = () => { form.innerHTML = ''; };
        const ivSaveBtn = $('#iv-save');
        formKeys(form, () => ivSaveBtn.click(),
          () => { form.innerHTML = ''; });
        ivSaveBtn.onclick = guarded(ivSaveBtn, async () => {
          const body = {
            name: $('#iv-name').value.trim(),
            kind: esMateria ? 'ingrediente' : 'vivere',
            category: esMateria ? (p ? p.category : '')
              : $('#iv-category').value,
            stock: Number($('#iv-stock').value) || 0,
            unit: $('#iv-unit').value.trim() || 'unidad',
            min_stock: Number($('#iv-min').value) || 0,
            supplier: $('#iv-supplier').value.trim(),
            pack_price: Number($('#iv-buy').value) || 0,
            price: esMateria ? 0 : (Number($('#iv-price').value) || 0),
            presentation: p ? p.presentation : '',
          };
          try {
            if (p) await api('/api/products/' + p.id, { method: 'PUT', body });
            else await api('/api/products', { method: 'POST', body });
            render();
          } catch (e) { $('#iv-err').textContent = e.message; }
        });
      }
      draw();
    } };
  }

  async function viewCalculo() {
    const { calculos } = await api('/api/calculos');
    const html = `<h2>Cálculo de costo</h2><div id="calculo-box"></div>`;
    return { html, wire() {
      const box = $('#calculo-box');
      const calcPrice = (cost, pct) =>
        Math.round(cost * (1 + pct / 100) * 100) / 100;
      function draw() {
        box.innerHTML = `
          <button class="btn accent block" id="c-new">+ Agregar cálculo</button>
          <div id="c-form"></div>
          ${calculos.length ? `
          <div class="card">
            <div class="calc-head"><span>Producto</span><span>Costo $</span>
              <span>% ganancia</span><span>Precio de venta</span><span></span></div>
            ${calculos.map(c => `
            <div class="calc-row">
              <span><b>${esc(c.name)}</b>
                <span class="muted">${esc(c.category)}</span></span>
              <span>$${Number(c.cost).toFixed(2)}</span>
              <span>${qtyFmt(c.gain_pct)}%</span>
              <span><b class="calc-price">${money(c.price)}</b>
                <span class="muted">ganancia ${money(c.gain)}</span></span>
              <span class="inv-actions">
                <button class="btn ghost small" data-use="${c.id}">Usar como precio</button>
                <button class="btn ghost small" data-edit="${c.id}">Editar</button>
                <button class="btn danger small" data-del="${c.id}">Eliminar</button>
              </span>
            </div>`).join('')}
          </div>`
          : '<div class="card muted">Todavía no hay cálculos. Agrega el primero: el producto, cuánto te cuesta y el porcentaje de ganancia que quieres obtener.</div>'}`;
        $('#c-new').onclick = () => showForm(null);
        box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () =>
          showForm(calculos.find(c => c.id === Number(b.dataset.edit))));
        box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
          if (!confirm('¿Eliminar este cálculo?')) return;
          await api('/api/calculos/' + b.dataset.del, { method: 'DELETE' });
          render();
        });
        box.querySelectorAll('[data-use]').forEach(b => b.onclick = async () => {
          const c = calculos.find(x => x.id === Number(b.dataset.use));
          try {
            const r = await api('/api/calculos/' + c.id + '/usar-precio',
              { method: 'POST', body: {} });
            banner(r.created
              ? c.name + ' quedó en Productos a ' + money(r.price)
              : 'Precio de ' + c.name + ' actualizado a ' + money(r.price));
          } catch (e) { banner(e.message); }
        });
      }
      function showForm(c) {
        const form = $('#c-form');
        form.innerHTML = `<div class="card">
          <h3>${c ? 'Editar cálculo' : 'Cálculo nuevo'}</h3>
          <label>Producto</label>
          <input id="cf-name" value="${esc(c ? c.name : '')}"
            placeholder="Ejemplo: Pan campesino">
          <label>Categoría</label>
          <select id="cf-category">${MENU_CATEGORIES.map(cat =>
            `<option ${c && c.category === cat ? 'selected' : ''}>${cat}</option>`).join('')}
          </select>
          <div class="grid2">
            <div><label>Costo $</label>
              <input id="cf-cost" type="number" min="0" step="any"
                value="${c ? c.cost : ''}"></div>
            <div><label>% de ganancia que quieres obtener</label>
              <input id="cf-pct" type="number" min="0" step="any"
                value="${c ? c.gain_pct : ''}"></div>
          </div>
          <div class="calc-box" id="cf-live"></div>
          <div class="actions">
            <button class="btn accent" id="cf-save">Guardar</button>
            <button class="btn ghost" id="cf-cancel">Cancelar</button>
          </div>
          <div class="err" id="cf-err"></div></div>`;
        form.scrollIntoView({ behavior: 'smooth' });
        function live() {
          const cost = Number($('#cf-cost').value) || 0;
          const pct = Number($('#cf-pct').value) || 0;
          const price = calcPrice(cost, pct);
          $('#cf-live').innerHTML = `
            <div class="row"><span>Costo</span><b>${money(cost)}</b></div>
            <div class="row"><span>Ganancia (${qtyFmt(pct)}%)</span>
              <b>${money(Math.round((price - cost) * 100) / 100)}</b></div>
            <div class="row total-row"><span>Precio de venta</span>
              <b class="calc-price">${money(price)}</b></div>`;
        }
        $('#cf-cost').oninput = live;
        $('#cf-pct').oninput = live;
        live();
        $('#cf-name').focus();
        $('#cf-cancel').onclick = () => { form.innerHTML = ''; };
        const cfSaveBtn = $('#cf-save');
        formKeys(form, () => cfSaveBtn.click(),
          () => { form.innerHTML = ''; });
        cfSaveBtn.onclick = guarded(cfSaveBtn, async () => {
          const body = {
            name: $('#cf-name').value.trim(),
            category: $('#cf-category').value,
            cost: Number($('#cf-cost').value) || 0,
            gain_pct: Number($('#cf-pct').value) || 0,
          };
          try {
            if (c) await api('/api/calculos/' + c.id, { method: 'PUT', body });
            else await api('/api/calculos', { method: 'POST', body });
            render();
          } catch (e) { $('#cf-err').textContent = e.message; }
        });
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
      const sSaveBtn = $('#s-save');
      formKeys(app, () => sSaveBtn.click(),
        () => { tab = 'hoy'; render(); });
      sSaveBtn.onclick = guarded(sSaveBtn, async () => {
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
      });
      $('#logout').onclick = async () => {
        await disablePush().catch(() => {});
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
      ${headerHtml('Panadería',
        '<div class="install-slot" id="install-slot"></div>')}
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
    showInstallBtn();
    document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
      mode = b.dataset.mode; draw();
    });
    const aGoBtn = $('#a-go');
    formKeys(app, () => aGoBtn.click(),
      () => { if (mode !== 'login') { mode = 'login'; draw(); } });
    aGoBtn.onclick = guarded(aGoBtn, async () => {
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
          if (r.email_configured === false) {
            draw('Aviso: el correo de recuperación todavía no está ' +
              'configurado en el servidor, así que el enlace no puede ' +
              'llegar a tu correo. Contacta al administrador de la app ' +
              'para recuperar tu acceso.', false);
          } else {
            draw(r.message || 'Si ese correo existe, te enviamos el enlace.', true);
          }
        } else if (mode === 'forgotEmail') {
          const r = await api('/api/forgot-email', { method: 'POST', body: {
            name: $('#a-name').value.trim(),
            phone: $('#a-whatsapp').value.trim() } });
          draw(r.message || '', true);
        }
      } catch (e) { draw(e.message); }
    });
  }
  draw();
}
function resetScreen() {
  const token = new URLSearchParams(location.search).get('token') || '';
  app.innerHTML = `
    ${headerHtml('Panadería',
      '<div class="install-slot" id="install-slot"></div>')}
    <div class="wrap"><div class="card">
      <h2 style="margin-top:0;text-align:center">Contraseña nueva</h2>
      <label>Escribe tu contraseña nueva</label>
      <input id="r-pass" type="password">
      <div class="err" id="r-err"></div>
      <button class="btn accent block" id="r-go">Guardar contraseña</button>
    </div></div>`;
  showInstallBtn();
  const rGoBtn = $('#r-go');
  formKeys(app, () => rGoBtn.click(), null);
  rGoBtn.onclick = guarded(rGoBtn, async () => {
    try {
      await api('/api/reset-password', { method: 'POST',
        body: { token, password: $('#r-pass').value } });
      location.href = '/';
    } catch (e) { $('#r-err').textContent = e.message; }
  });
}
