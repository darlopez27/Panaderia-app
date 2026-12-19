# Panadería Artesanal — micro app conectada

Aplicación completa y conectada para panaderías artesanales, lista para
montar **gratis en Render** y probar desde el teléfono.

- **Cliente:** abre el enlace de su panadería, lo agrega como **icono en su
  teléfono** y pide por el chat **el chat de pedidos**. El pedido queda
  **guardado directamente en la aplicación de la panadería** (no va a WhatsApp).
- **Administrador (dueño):** Hoy, Pedidos, Chat/Conversaciones, Inventario,
  Costos y precios, Clientes y Ajustes con número de WhatsApp.
- **Multi-negocio:** un solo hosting sirve para muchas panaderías. Cada una
  crea su cuenta y tiene sus datos separados. Ninguna ve los datos de otra.

## Cómo montarla en Render gratis (paso a paso)

Necesitas dos cuentas gratuitas: **GitHub** (donde vive el código) y
**Render** (donde corre la aplicación).

### 1. Subir el código a GitHub
1. Entra a https://github.com y crea tu cuenta gratis.
2. Toca **New repository**, ponle nombre `panaderia-app` y créalo.
3. En la página del repositorio toca **uploading an existing file** y sube
   **todos los archivos de esta carpeta** (menos la carpeta `node_modules`
   si existe). Confirma con **Commit changes**.

### 2. Crear el servicio en Render
1. Entra a https://render.com y crea tu cuenta gratis (puedes entrar con GitHub).
2. Toca **New +** → **Blueprint**.
3. Conecta tu GitHub y elige el repositorio `panaderia-app`.
4. Render lee el archivo `render.yaml` y crea solo: el servicio web
   `panaderia-app` y la base de datos `panaderia-db`, ambos en plan **Free**.
5. Toca **Apply** y espera unos minutos hasta que diga **Live**.

### 3. Probar desde tu teléfono
1. Render te da una dirección tipo `https://panaderia-app.onrender.com`.
   Ábrela en el navegador de tu teléfono.
2. Toca **«¿Primera vez? Crear cuenta de panadería»**, escribe el nombre de
   tu panadería, tu correo y una clave. Ya eres el administrador.
3. En **Ingredientes** carga la materia prima una vez; en **Productos** lo vendible; en **Fichas** la receta individual de cada elaborado.
   (Sin productos con precio, el chat no tiene qué ofrecer.)
4. En **Ajustes** guarda tu número de WhatsApp con código de país.
5. En **Hoy** copia tu **enlace de clientes** (termina en `/p/tu-panaderia`).
6. Abre ese enlace en otro teléfono o en una ventana privada: eres el cliente.
   Agrega el icono a la pantalla de inicio y haz un pedido por el chat.
7. Vuelve a tu panel: el pedido está en **Pedidos** y la conversación en
   **Chat**. Así se lo compartes a tus clientes reales: WhatsApp, Instagram
   o un código QR en el local.

## Límites honestos del plan gratuito

- **Se duerme:** tras 15 minutos sin visitas, el servicio gratuito de Render
  se apaga. La primera visita después tarda **como 1 minuto** en despertar.
  Para clientes reales eso es lento; el plan pagado lo evita.
- **Base de datos:** la Postgres gratuita de Render **caduca a los 30 días**.
  Antes de que caduque hay que pasar a un plan pagado o migrar, si no, se
  pierden los datos. Para probar está bien; para vender el servicio, no.
- **Ruta de crecimiento:** cuando una panadería real lo use, pasar a
  **Railway ($5/mes)** o al plan pagado de Render. Ese costo se cubre con la
  mensualidad que le cobres a cada panadería, y un solo hosting sirve para
  todas.

## Correrla en tu computadora (opcional)

```
npm install
npm start
```

Abre http://localhost:3000 — sin `DATABASE_URL` usa SQLite local
(archivo `panaderia.db`), solo para pruebas.

Pruebas automáticas de punta a punta:

```
npm test
```

## Estructura

- `server.js` — servidor completo (cuentas, pedidos, productos, fichas, ingredientes, costos,
  clientes, conversaciones, chat público). Postgres si existe
  `DATABASE_URL`; SQLite local si no.
- `public/` — la aplicación que se ve en el teléfono (administrador +
  chat del cliente), con manifiesto e icono para «Agregar a pantalla de inicio».
- `render.yaml` — despliegue en Render con un clic (Blueprint).
- `test/smoke.mjs` — prueba automática: registro, producto, pedido del
  cliente por el chat, aparición en el panel y aislamiento entre panaderías.

## Elaborados, víveres, costos, edición y alertas

- **Secciones separadas:** Productos vendibles, Fichas e Ingredientes. Tipos: 🥐 *Elaborado* (todo lo que se hace en la
  panadería: pan, dulces, galletas, pan de jamón, cachitos…), 🛒 *Vívere /
  reventa* (refresco, harinas, atún, helado, mantequilla, harina PAN, harina
  de trigo, mayonesa…) y 🧂 *Ingrediente* (harina, azúcar, sal, agua…).
- **Víveres:** se pone el precio de compra al proveedor y el precio de venta;
  ganancia por unidad, margen %, precios sugeridos 30/40/50%, ganancia si se
  vende todo el stock y alerta **PÉRDIDA** se calculan solos. El chat vende
  elaborados y víveres; al entregar se descuenta el stock del vívere.

- **Receta por producto** (Costos → Agregar receta): ingredientes por tanda
  (con su costo por kg/litro desde Ingredientes), unidades que salen, merma %,
  gas/luz, empaque, mano de obra y otros. Costo por unidad =
  (ingredientes + extras) ÷ (unidades × (1 − merma%)). Muestra ganancia,
  margen, precios sugeridos 30/40/50% y alerta roja **PÉRDIDA** si el precio
  no cubre el costo. Si cambia el costo de un ingrediente, todo se recalcula.
  Sin receta se usa el costo manual.
- **Descuento al entregar:** al pasar un pedido a *entregado* se descuentan
  los ingredientes de la receta del elaborado y el stock del vívere (una sola
  vez) y avisa si falta stock.
- **Editar y eliminar** en Pedidos, Clientes, Conversaciones, Productos, Fichas, Ingredientes y
  recetas, con confirmación.
- **Alertas:** con el panel abierto, un pedido nuevo suena (3 pitidos), sale
  aviso visual y marca la pestaña Pedidos. Botón «Activar alertas con sonido»
  en Hoy/Ajustes para aceptar notificaciones del navegador. Al cliente, con su
  chat abierto, le llega mensaje + sonido cuando el pedido pasa a horneando,
  listo o entregado, o cuando la panadería responde.
- **Limitación honesta:** si la aplicación está cerrada no hay aviso (eso
  requiere notificaciones push del servidor, no incluido en esta versión).

## Mejoras de las plantillas de costeo + bolívares BCV

- **Mapa de compras:** proveedor, categoría, presentación (cantidad +
  unidad de compra kg/litro/unidad) y precio de la presentación; el
  precio unitario se calcula solo.
- **Factor de rendimiento:** % de pérdida al limpiar/preparar cada
  ingrediente; el precio final utilizable entra en las recetas.
- **Pre-elaborados:** sub-recetas (masa, relleno) con su receta, usable
  como ingrediente del producto final; el costo se suma solo.
- **Categorías** con lista sugerida y filtro en Productos y Costos.
- **Semáforo de costos:** 🟢 margen 30% o más · 🟡 10% a 29% ·
  🔴 menos de 10% o pérdida.
- **Bolívares:** barra fija con la tasa BCV oficial automática
  (dolarapi.com, se revisa cada 6 horas y queda guardada la última
  conocida) y la variante; todos los montos se muestran en $ y Bs.
  En Ajustes se puede poner tasa manual (0 = automática).
- **Ganancia por bulto** en víveres y **margen promedio final** en Costos.


## Menú por categorías y finanzas completas

- El cliente ve primero un **menú con ilustraciones**: Panadería,
  Pastelería, Charcutería, Víveres y Bebidas no alcohólicas (y cualquier
  categoría propia). Al tocar una categoría salen sus productos con precio
  en $ y Bs, carrito y confirmación por el chat. Solo se muestra el nombre
  de la panadería.
- El botón **Instalar** desaparece cuando la aplicación ya está instalada
  en el teléfono (modo standalone / evento de instalación).
- En **Costos** se cargan los **costos fijos del mes**: agua, gas, luz,
  salarios de empleados, punto de venta, internet, alquiler y otros, más
  las unidades elaboradas estimadas al mes. Ese total se reparte por unidad
  y se suma al costo de la receta (ingredientes con cantidades y precios +
  extras), dando costo total real, precio de venta al público sugerido
  según margen meta, ganancia por producto, margen, CMV y semáforo.
- En reventa (víveres) se puede poner el **% de ganancia** sobre el costo
  del proveedor y el precio de venta se calcula solo; o precio manual.
- **Productos** del administrador también va agrupado por el menú de
  categorías, con buscador, para que muchos productos no tapen la pantalla.


## Orden de trabajo (corrección de DARWIN)
1. **🧂 Ingredientes:** levadura, harina de trigo panadera, aceite, azúcar, sal y agua se cargan una sola vez en el mapa de compras. **No se venden** y nunca salen en Productos ni en el menú del cliente.
2. **🥐 Productos:** solo lo vendible (elaborados y víveres de reventa).
3. **🧾 Fichas:** cada pan/producto tiene su ficha individual (francés, campesino, canilla, gallego…): ingredientes con cantidad y precio, costo de producción, subtotal, pérdida, cantidad producida, costo total, costo por unidad, meta CMV y precio de venta. Los ingredientes compartidos se reutilizan con variantes por producto.
4. **💰 Costos:** costos fijos, semáforo, margen promedio y rentabilidad.
5. El cliente **no recibe mensajes de estado** del pedido; solo respuestas manuales de la panadería en el chat.
