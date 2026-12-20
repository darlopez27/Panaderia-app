# Panadería — micro app conectada

Aplicación simple y elegante para panaderías, lista para montar en
Render y probar desde el teléfono. Un solo hosting sirve para muchas
panaderías: cada una crea su cuenta y sus datos quedan separados.

## Cómo se usa

**Administrador** (el dueño, con su cuenta). Pestañas de abajo:

- **Hoy:** pedidos y ventas del día, pendientes, próximas entregas y
  el enlace para clientes. La alerta «Por agotarse» solo aparece
  cuando algo llega a su mínimo.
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
4. Arrastra `server.js` y la carpeta `public` completa.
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

## Recuperación de contraseña por correo

El enlace de recuperación llega por correo solo si el servidor tiene
SMTP configurado. En Render → servicio → **Environment** agrega
`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` y
`APP_URL` (ver `.env.example`).

## Archivos

- `server.js` — servidor completo (cuentas, pedidos, productos,
  insumos, chat, tasa BCV, recuperación de cuenta).
- `public/` — interfaz del administrador y del cliente.
- `test/smoke.mjs` — pruebas automáticas: `npm test`.
- `render.yaml` — configuración para Render.

Correrla en tu computadora: `npm install` y `npm start`
(usa SQLite local si no hay `DATABASE_URL`).
