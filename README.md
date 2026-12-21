# Panadería — micro app conectada

Aplicación simple y elegante para panaderías, lista para montar en
Render y probar desde el teléfono. Un solo hosting sirve para muchas
panaderías: cada una crea su cuenta y sus datos quedan separados.

## Cómo se usa

**Administrador** (el dueño, con su cuenta). Pestañas de abajo:

- **Hoy:** pedidos y ventas del día, pendientes, próximas entregas,
  el enlace para clientes y la tarjeta **Avisos en este teléfono**.
  La alerta «Por agotarse» solo aparece cuando algo llega a su mínimo.
- **Pedidos:** pedidos recibidos y manuales, solo **Pendiente** como
  control de entrega, pago, editar y eliminar.
- **Chat:** conversaciones con los clientes; responde como la panadería.
- **Productos:** lo vendible por categoría — Panadería, Pastelería,
  Charcutería, Bebidas y Víveres — con presentación libre escrita por
  el dueño (Combo 6 panes, 1 litro, 5 galletas…), precio en $ y Bs
  (tasa BCV oficial automática, con la fecha de hoy) y stock.
- **Inventario:** simple, en dos secciones que el dueño agrega a
  mano con **+ Agregar producto**: *Materia prima* (harina, levadura,
  azúcar…; no se vende ni sale en el menú) y *Productos de venta*
  (víveres, charcutería, refrescos y bebidas; cada presentación en
  su renglón, por ejemplo Refresco 1 litro, 2 litros y 3 litros).
  Cada renglón lleva cantidad en stock con unidad libre (10 sacos,
  1 caja, 1 bulto), mínimo, proveedor y precio de compra opcionales.
  Los elaborados del día (pan francés, campesino, canilla, dulces)
  no van en Inventario: están en Productos. Al confirmar un pedido
  se descuenta el stock del producto de venta y, si llega al mínimo,
  salta la alerta «Por agotarse» en Hoy e Inventario.
- **Cálculo de costo:** el dueño agrega cada producto con su costo
  en $ y el porcentaje de ganancia que quiere obtener; el precio de
  venta sale solo (costo × (1 + %/100)) en $ y Bs, con la ganancia.
  Ejemplo: pan campesino costo $1, ganancia 30%, venta $1,30. Con
  **Usar como precio** ese precio queda puesto en Productos.

Los pedidos se piden para **mañana, tarde o noche** con su hora; el
delivery pide dirección y número celular. El cliente puede tocar
**Atrás** en cada paso para corregir, la app avisa si falta llenar
algo y, al confirmar, pregunta si desea hacer otro pedido y si es
con los mismos datos. En el chat, los mensajes del cliente y de la
panadería tienen colores distintos. El fondo es oscuro estilo
pizarra con iconos variados de panadería y tarjetas claras.

Al confirmar, el cliente elige cómo va a pagar: **Pago móvil**,
**Transferencia** o **Pago directo en la panadería**, y el
administrador lo ve en Pedidos.

El engranaje de arriba abre los ajustes: nombre, WhatsApp, tasa BCV
manual (0 = automática), enlace de clientes y cerrar sesión. En la
pantalla de entrada están «¿Olvidaste tu contraseña?» y
«¿Olvidaste tu correo?».

**Cliente:** abre el enlace de su panadería (`/p/su-panaderia`), ve el
menú por categorías con precios en $ y Bs, agrega productos y confirma
el pedido por el chat interno. El pedido queda guardado directamente en
la aplicación. Puede instalar el enlace como icono en su teléfono; una
vez instalado, la opción de instalar desaparece.

## Actualizar en GitHub y Render

1. Descarga el zip y descomprímelo en una carpeta nueva.
2. Entra a tu repositorio en GitHub.
3. Toca **Add file** → **Upload files**.
4. Arrastra `server.js` y la carpeta `public` completa. (Esta versión
   no necesita archivos nuevos en GitHub: los avisos push no usan
   librerías nuevas.)
5. Toca el botón verde **Commit changes**. Render actualiza solo en
   pocos minutos y los datos se quedan.

## Montarla desde cero (Render gratis)

1. Sube estos archivos a un repositorio de GitHub.
2. En Render: **New +** → **Blueprint**, conecta el repositorio y toca
   **Apply**. Se crean el servicio web y la base de datos Postgres.
3. Abre la dirección que te da Render y crea la cuenta de tu panadería.

Límites del plan gratuito: el servicio se duerme tras 15 minutos sin
visitas (la primera visita tarda como 1 minuto) y la Postgres gratuita
caduca a los 30 días. Antes de vender el servicio hay que pasar a un
plan pagado (por ejemplo Railway, $5/mes).

## Avisos push (pedido nuevo y chat, aunque la app esté cerrada)

En la pestaña **Hoy**, tarjeta **Avisos en este teléfono**, el dueño
toca **Activar avisos en este teléfono** y acepta el permiso. Desde
ahí le llega una notificación cuando entra un pedido nuevo o un
mensaje de chat del cliente, aunque la app esté cerrada. Puede
probarla con **Probar aviso** y quitarla con **Desactivar avisos**.
Cada panadería solo recibe los avisos de sus propios pedidos y chats;
si un teléfono cambia de cuenta, sus avisos pasan a la cuenta nueva,
y al cerrar sesión se quitan de ese teléfono.

- **Android (Chrome):** funciona directo, con o sin icono instalado.
- **iPhone:** Apple solo permite avisos push si la app está instalada
  en la pantalla de inicio (Compartir → Agregar a pantalla de inicio)
  y se abre desde el icono. Sin instalar, no hay avisos en iPhone.
- Si el permiso quedó bloqueado, hay que activarlo en los ajustes del
  navegador para esta página; la app lo explica en pantalla.
- No hay que configurar claves: las VAPID se generan solas la primera
  vez y quedan guardadas en la base de datos. Solo se recomienda
  poner `VAPID_SUBJECT=mailto:tu-correo@ejemplo.com` en el entorno
  (ver `.env.example`). La clave privada nunca llega al navegador.
- Ojo con el plan gratuito de Render: si el servicio está dormido, el
  primer pedido tarda como 1 minuto en despertar el servidor y el
  aviso sale al despertar. En hosting pago no se duerme.

## Recuperación de contraseña por correo

El enlace de recuperación llega por correo solo si el servidor tiene
correo configurado. Si no lo está, la app lo dice en pantalla («el
correo de recuperación todavía no está configurado en el servidor»)
en vez de prometer un correo que nunca llega.

**Ojo con Render gratuito:** bloquea los puertos SMTP salientes
(25/465/587), así que el correo por SMTP (Gmail o Brevo SMTP) nunca
sale y en Logs se ve «No se pudo enviar el correo de recuperación».
La vía que sí funciona es la **API HTTPS de Brevo** (puerto 443).
La app la usa primero si `BREVO_API_KEY` está presente; SMTP queda
de respaldo para hostings que sí permitan esos puertos.

Pasos exactos:

1. Crea tu cuenta gratuita en **brevo.com** (Sign up free) y
   confirma el correo de registro.
2. Verifica tu correo como remitente: en Brevo entra a
   **Settings → Senders** (remitentes), agrega tu correo (puede ser
   tu Gmail) y confirma el código que llega a ese correo. Sin
   remitente verificado, Brevo rechaza el envío.
3. Entra a **Settings → SMTP & API → API Keys** y toca
   **Generate a new API key**. Ponle un nombre como «Panadería» y
   copia la clave en ese momento: solo se muestra una vez. Es la
   clave API (empieza por `xkeysib-`), **no** la clave SMTP ni la
   clave de tu cuenta.
4. En Render → tu servicio **panaderia-app** → **Environment** →
   **Edit** → **+ Add variable**: agrega `BREVO_API_KEY` con esa
   clave. Deja `SMTP_FROM` con tu correo verificado (o agrega
   `BREVO_FROM` si quieres otro remitente) y `APP_URL` con la
   dirección de la app. Toca **Save, rebuild, and deploy**.
5. Cuando Render diga **Live**, entra a la app, toca «¿Olvidaste tu
   contraseña?», escribe tu correo y revisa tu bandeja (y correo no
   deseado): debe llegar el enlace. Vence en 1 hora y sirve una
   sola vez.

| Variable | Valor de ejemplo |
|---|---|
| `BREVO_API_KEY` | tu clave API de Brevo (`xkeysib-…`) |
| `SMTP_FROM` | `Panadería <tu-correo-verificado@ejemplo.com>` |
| `APP_URL` | `https://panaderia-app-2shf.onrender.com` |

Respaldo SMTP (opcional, solo funciona si el hosting permite los
puertos SMTP; en Render gratuito no): `SMTP_HOST`, `SMTP_PORT`,
`SMTP_USER` y `SMTP_PASS` — con Brevo serían `smtp-relay.brevo.com`,
`587`, tu correo verificado y tu clave SMTP; con Gmail,
`smtp.gmail.com`, `587`, tu Gmail y una **contraseña de aplicación**
de Google (requiere verificación en 2 pasos; no es tu clave normal).
Nunca compartas estas claves por chat ni las subas a GitHub: van solo
en las variables de entorno del hosting.

## Pasar a hosting pago sin perder datos (antes de vender)

La app ya está lista: funciona igual con cualquier Postgres pago
poniendo su `DATABASE_URL` (SSL automático; `PGSSL=off` solo si el
proveedor lo pide) y responde en `/health` para el chequeo del
proveedor. Ejemplo con **Railway** (plan Hobby, unos $5/mes):

1. En Railway crea un proyecto nuevo y agrega un servicio
   **PostgreSQL** y un servicio desde tu repositorio de GitHub
   (el mismo de la app; `railway.json` ya trae el arranque y el
   chequeo `/health`).
2. Copia los datos de Render a Railway sin perder nada. En Render →
   tu base de datos → copia la **External Database URL**; en Railway
   → PostgreSQL → Variables copia `DATABASE_PUBLIC_URL`. Desde una
   computadora con PostgreSQL instalado:
   `pg_dump "URL_EXTERNA_DE_RENDER" | psql "URL_PUBLICA_DE_RAILWAY"`
   Esto copia panaderías, productos, pedidos, chats, suscripciones
   de avisos y las claves VAPID guardadas.
3. En el servicio web de Railway → **Variables** pon:
   `DATABASE_URL` referenciando la del Postgres de Railway
   (`${{Postgres.DATABASE_URL}}`), un `SESSION_SECRET` nuevo y largo,
   `APP_URL` con la dirección nueva, `BREVO_API_KEY` y `SMTP_FROM`
   de arriba y `VAPID_SUBJECT`. No definas `PORT`.
4. Genera el dominio en Railway (Settings → Networking → Generate
   Domain), abre la app, entra con tu cuenta y comprueba que están
   tus productos y pedidos. Activa los avisos en tu teléfono y manda
   un pedido de prueba desde el enlace de clientes.
5. Recién cuando todo funcione, comparte el enlace nuevo con las
   panaderías y apaga/borra el servicio gratuito de Render. Haz la
   migración **antes** de que la Postgres gratuita de Render caduque
   (30 días desde que se creó): si caduca sin copia, los datos se
   pierden.

## Archivos

- `server.js` — servidor completo (cuentas, pedidos, productos,
  insumos, chat, tasa BCV, recuperación de cuenta, avisos push).
- `public/` — interfaz del administrador y del cliente (incluye el
  service worker que muestra los avisos push).
- `test/smoke.mjs` — pruebas automáticas: `npm test`.
- `render.yaml` — configuración para Render.
- `railway.json` — arranque y chequeo de salud para Railway.
- `.env.example` — variables de entorno con ejemplos.

Correrla en tu computadora: `npm install` y `npm start`
(usa SQLite local si no hay `DATABASE_URL`).
