# Panadería Artesanal — micro app conectada

Aplicación completa y conectada para panaderías artesanales, lista para
montar **gratis en Render** y probar desde el teléfono.

- **Cliente:** abre el enlace de su panadería, lo agrega como **icono en su
  teléfono** y pide por el chat **«Tu agente personal»**. El pedido queda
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
3. En **Inventario** agrega tus productos con costo y precio.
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

- `server.js` — servidor completo (cuentas, pedidos, inventario, costos,
  clientes, conversaciones, chat público). Postgres si existe
  `DATABASE_URL`; SQLite local si no.
- `public/` — la aplicación que se ve en el teléfono (administrador +
  chat del cliente), con manifiesto e icono para «Agregar a pantalla de inicio».
- `render.yaml` — despliegue en Render con un clic (Blueprint).
- `test/smoke.mjs` — prueba automática: registro, producto, pedido del
  cliente por el chat, aparición en el panel y aislamiento entre panaderías.
