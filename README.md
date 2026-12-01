# SindySkinCare

Tienda en línea, API y panel de administración de SindySkinCare.

| Carpeta | Qué es |
|---|---|
| `backend/` | API en Node + Express + Prisma (TypeScript). MySQL/MariaDB. |
| `admin/` | Panel de administración en React + Vite + Mantine. Se sirve en `/admin`. |
| `store/` | Tienda pública en React + Vite. Se sirve en la raíz del dominio. |
| `docs/` | Plantillas de Excel de ejemplo. |
| `brand/` | Colores y tipografías de la marca, compartidos por el panel y la tienda, y el logo sin fondo en `brand/logo/` (ver `brand/README.md`). |

En producción todo corre en **una sola app de Heroku**: `dominio.com/api` (API), `dominio.com/admin` (panel) y `dominio.com` (tienda).

## Correrlo en tu computadora (XAMPP)

Necesitas **Node 20 o 22** y XAMPP con MySQL encendido.

1. En phpMyAdmin crea una base de datos llamada `sindyskincare` con cotejamiento `utf8mb4_unicode_ci`.
2. Configura el backend:
   ```bash
   cd backend
   copy .env.example .env      # en Windows (en Mac/Linux: cp)
   ```
   Abre `backend/.env` y llena los datos de la base: `DB_HOST="localhost"`, `DB_PORT="3306"`, `DB_NAME="sindyskincare"`, `DB_USER="root"` y `DB_PASS` (vacía en XAMPP). Luego cambia `JWT_SECRET` por una cadena larga. Puedes generar una con:
   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```
3. Instala, crea las tablas y carga los datos iniciales (desde la raíz del proyecto):
   ```bash
   npm run install:all
   cd backend
   npm run db:deploy
   npm run seed
   ```
   Usa siempre los scripts `npm run db:deploy`, `db:migrate` y `db:studio` (o `npm run prisma -- <comando>`) en lugar de `npx prisma …`: arman la conexión con las variables `DB_*`, que Prisma por sí solo no entiende.
   `seed` crea el administrador (correo y contraseña de `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD` en `.env`), categorías y marcas base, menú, secciones de portada y páginas. **Cambia la contraseña al entrar** (menú de usuario → Cambiar contraseña).
4. Arranca la API, el panel y la tienda en tres terminales:
   ```bash
   npm run dev:api      # http://localhost:4000
   npm run dev:admin    # http://localhost:5173/admin
   npm run dev:store    # http://localhost:5174
   ```

> Si cambias `backend/prisma/schema.prisma`, crea una migración con `npm --prefix backend run db:migrate`.
>
> Al traer cambios que incluyen una migración nueva (carpeta `backend/prisma/migrations`), aplícala a tu base local con `npm --prefix backend run db:deploy`. Por ejemplo, la de devoluciones en el pedido (`20261130220000_devoluciones_pedido`).

## Cómo funciona la tienda

- **Catálogo**: menú con Productos, Necesidad de piel, Marcas, Kits y Ofertas (los desplegables se llenan solos con tus categorías y marcas), buscador con sugerencias, filtros por categoría, necesidad, marca, precio y disponibilidad, y orden por destacados, más nuevos, precio y nombre. Productos por página: *Configuración > Tienda en línea*.
- **Ficha**: galería, presentaciones con su precio, ofertas, "Últimas unidades" (según el *Stock mínimo general*), "Agotado" (no se puede agregar), descripción, ingredientes, modo de uso, precauciones, contenido del kit y productos relacionados.
- **Compra**: carrito con cupón y aviso de cuánto falta para el envío gratis → datos del cliente (sin crear cuenta), envío a domicilio o **recoger en tienda** (dirección y horario en *Configuración > Tienda en línea*) → pago por transferencia con las cuentas de *Configuración* → el pedido se registra en el panel como *Pendiente de pago* (número `SSC-…`) y se abre WhatsApp con el detalle para que el cliente lo envíe con su comprobante.
- Los precios, ofertas, stock, cupón y envío siempre los calcula el servidor. El stock se aparta al crear el pedido y se descuenta al despachar.
- **Mantenimiento**: si está activo, la tienda muestra el aviso; con sesión en el panel la ves normal con una barra de aviso.
- API pública: `GET /api/public/store`, `/home`, `/products`, `/products/:slug`, `/search`, `/pages/:slug`, `/maintenance`; `POST /api/public/cart/quote` y `/orders` (máximo 10 pedidos cada 15 minutos por IP).

## Qué incluye el panel

- **Tablero**: pagos por revisar, pedidos por despachar, lotes por vencer y vencidos, stock bajo y ventas del mes.
- **Productos**: nombre, marca, categorías, textos (descripción, modo de uso, ingredientes, precauciones), hasta 3 imágenes (configurable), etiquetas Novedad/Destacado, visible u oculto. Cada **presentación** (20 oz, 40 oz…) tiene su SKU, precio, código de barras y mínimo de stock. El SKU se sugiere solo (ej. `CER-LIMP-20OZ`) y se puede editar.
- **Kits**: un producto marcado como kit lista sus componentes; al despacharlo se descuenta el inventario de cada componente.
- **Inventario por lotes**: cada entrada crea un lote con costo (interno) y vencimiento. Ajustes manuales con motivo obligatorio: merma, devolución y conteo físico. Historial completo de movimientos con usuario y fecha.
- **Carga desde Excel**: dos plantillas (productos y entradas de inventario) con listas desplegables de marcas y categorías. Vista previa con errores por fila antes de confirmar; todo se aplica en una sola transacción. Marcas y categorías se comparan sin importar mayúsculas ni tildes.
- **Pedidos**: los pedidos de la tienda llegan como *Pendiente de pago*; el cliente manda su comprobante por WhatsApp y aquí se marca como pagado. El stock se aparta al crear el pedido y **se descuenta al despachar**, eligiendo el lote (o automático: el que vence antes). Pedidos manuales para ventas por WhatsApp.
- **Ofertas** por presentación: precio fijo o porcentaje, con fechas opcionales. **Cupones** con porcentaje o monto, compra mínima, límite de usos y opción de mostrarlo en la tienda como cupón vigente.
- **Sitio web**: banners programables por fecha, secciones de la portada (orden, mostrar/ocultar, elementos elegidos), menú y botones, páginas informativas, redes sociales y **página de mantenimiento** (activar/desactivar, título, mensaje, imagen, fecha estimada de regreso con apagado automático opcional, contacto y vista previa para usuarios del panel). La tienda consulta `GET /api/public/maintenance`: si responde `active: true` y `preview: false`, muestra el aviso en lugar de la tienda. El panel y la API siguen funcionando.
- **Configuración**: días de alerta de vencimiento (60 por defecto), stock mínimo general, ocultar lotes vencidos, imágenes por producto, envío gratis desde, barra de anuncio, WhatsApp y cuentas bancarias.
- **Reportes** (con exportación a Excel): ventas y ganancia con costo real del lote, productos por vencer, valor del inventario y mermas.
- **Usuarios**: Administrador (todo) y Operador (inventario y pedidos, sin costos ni ganancias).

## Pruebas automáticas

En `backend/tests/` hay pruebas de punta a punta de todo el flujo, contra la API real y una base de datos **de pruebas**: usuarios y permisos, alta de productos y presentaciones, lotes y vencimientos, ajustes y devoluciones, carga desde Excel, compras en la tienda (envío y recoger en tienda), pedidos manuales, pago, despacho por lotes, cancelaciones, kits, ofertas, cupones, reportes, sitio web y mantenimiento.

1. En phpMyAdmin crea una base **vacía** llamada `sindyskincare_test` (cotejamiento `utf8mb4_unicode_ci`). Las pruebas borran sus datos cada vez, por eso el nombre **debe terminar en `_test`**: si no, se niegan a correr. Nunca uses la base `sindyskincare`.
2. Desde la raíz del proyecto:
   ```bash
   npm test
   ```
   La primera vez crea las tablas. Usa el servidor, usuario y clave de `DB_*` en `backend/.env`, con la base `<DB_NAME>_test`. Para usar otra, indícala completa en `TEST_DATABASE_URL` (por ejemplo, en PowerShell: `$env:TEST_DATABASE_URL="mysql://root:clave@localhost:3306/otra_test"; npm test`).

Tardan alrededor de medio minuto. Si alguna falla, el mensaje dice qué caso y qué se esperaba.

## Seguridad

- Contraseñas con bcrypt (12 rondas) y política mínima de 10 caracteres con letras y números.
- Sesión en cookie `httpOnly`, `SameSite=strict` y `secure` en producción. Expira en 12 horas.
- Bloqueo de la cuenta por 15 minutos tras 5 intentos fallidos y límite de peticiones en el login.
- Cabecera obligatoria contra CSRF en peticiones que modifican datos.
- Helmet (CSP, HSTS, etc.), redirección a HTTPS en producción, CORS restringido.
- Validación de todos los datos de entrada con Zod; Prisma evita inyección SQL.
- Imágenes validadas por su firma real (JPG, PNG, WEBP), máximo 5 MB. HTML de páginas saneado.
- Los costos y ganancias se eliminan de las respuestas para el rol Operador.
- Bitácora (`audit_logs`) de cada cambio con usuario, IP y fecha.
- Los precios de los pedidos siempre se calculan en el servidor.

## Modelo de datos

Ver `backend/prisma/schema.prisma`. Tablas principales: `products` → `product_variants` (presentaciones) → `inventory_lots` (lotes con costo y vencimiento) → `stock_movements` (libro inmutable de entradas y salidas). Los pedidos guardan una copia del nombre, SKU y precio vendido, y `order_item_lots` registra de qué lote salió cada unidad y su costo real.

## Producción (Heroku + Cloud SQL + Cloud Storage)

Variables de entorno en Heroku: `NODE_ENV=production`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS` y `DB_SSL` (Cloud SQL, MySQL 8), `JWT_SECRET` y las de imágenes de abajo. El `Procfile` aplica las migraciones en cada despliegue (`release`) y arranca el servidor.

### Desplegar en Heroku

Al recibir el código, Heroku instala las tres carpetas, compila API, panel y tienda (`heroku-postbuild` en el `package.json` de la raíz), aplica las migraciones (`release`) y arranca con `npm start`. No hace falta subir `dist/` ni `node_modules/`.

1. **Base de datos (Cloud SQL).** En la instancia: Conexiones → Redes → *IP pública* activada y, en *Redes autorizadas*, agrega `0.0.0.0/0` (Heroku no tiene IP fija). Por eso, en Seguridad, exige **solo conexiones SSL** y usa una contraseña larga. Crea la base `sindyskincare` (utf8mb4) y un usuario propio para la app (no `root`).
   Variables: `DB_HOST` = IP pública de la instancia, `DB_PORT=3306`, `DB_NAME=sindyskincare`, `DB_USER` y `DB_PASS` = el usuario de la app, y `DB_SSL=true`. Con `DB_SSL=true` la conexión va cifrada sin validar el certificado de Google, que no es de una autoridad pública. La clave puede llevar cualquier símbolo: se codifica sola.
2. **Crear la app** (con la [CLI de Heroku](https://devcenter.heroku.com/articles/heroku-cli) instalada):
   ```bash
   heroku login
   heroku create nombre-de-la-app
   heroku buildpacks:set heroku/nodejs
   ```
3. **Variables** (Settings → Config Vars, o por consola):
   ```bash
   heroku config:set NODE_ENV=production JWT_SECRET=<cadena-larga> STORAGE_DRIVER=gcs GCS_BUCKET=<bucket> GCS_CREDENTIALS=<llave-en-base64>
   heroku config:set DB_HOST=<ip-publica> DB_PORT=3306 DB_NAME=sindyskincare DB_USER=<usuario> DB_PASS="<clave>" DB_SSL=true
   heroku config:set SEED_ON_DEPLOY=true SEED_ADMIN_EMAIL=tu@correo.com SEED_ADMIN_PASSWORD=<clave-segura>
   ```
   `CORS_ORIGINS` no hace falta: panel, tienda y API comparten dominio. `PORT` lo pone Heroku.
4. **Subir el código:** `git push heroku main`. En la fase *release* (ver `heroku releases:output`) verás que aplicó las migraciones y qué datos iniciales creó.
5. **Entrar:** `https://nombre-de-la-app.herokuapp.com/admin` con `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD`, y cambia la contraseña desde el panel.
6. **Revisar:** `heroku logs --tail` y `https://nombre-de-la-app.herokuapp.com/api/health` (debe responder `{"ok":true}`).

### Datos iniciales en cada despliegue

La fase `release` del `Procfile` corre las migraciones y luego `node backend/dist/scripts/seed.js --on-deploy`, que **solo hace algo si `SEED_ON_DEPLOY=true`**. Para desactivarlo: `heroku config:set SEED_ON_DEPLOY=false`.

Solo crea lo que falta y nunca modifica lo que ya existe:

| Qué | Cuándo lo crea |
|---|---|
| Administrador (`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`) | Si no hay **ningún** usuario Administrador. Si ya hay uno, no toca su correo ni su contraseña. |
| Categorías, marcas, menú, secciones de portada y páginas | Si la tabla está vacía. Lo que borres o renombres en el panel no vuelve a aparecer. |

Si hace falta crear el administrador y `SEED_ADMIN_PASSWORD` falta, es la clave de ejemplo o no cumple la política (10 caracteres, letras y números), la fase *release* falla con un mensaje claro y Heroku mantiene la versión anterior. Una vez creado el administrador puedes borrar `SEED_ADMIN_PASSWORD` de las variables (`heroku config:unset SEED_ADMIN_PASSWORD`).

Para correrlo a mano: `heroku run npm --prefix backend run seed:prod` (en tu computadora: `npm --prefix backend run seed`).

Dominio propio: `heroku domains:add www.tudominio.com` y crea en tu DNS el CNAME que te indique; Heroku emite el certificado HTTPS solo (requiere dyno de pago, *Basic* o superior).

### Imágenes en Google Cloud Storage

1. **Bucket.** En la consola de GCP, Cloud Storage → Crear bucket (por ejemplo `sindyskincare-imagenes`, región `us-central1`). Deja activado el acceso uniforme a nivel de bucket.
2. **Lectura pública.** En el bucket, pestaña Permisos → Otorgar acceso → principal `allUsers`, rol *Visualizador de objetos de Storage* (Storage Object Viewer). Así la tienda puede mostrar las fotos.
3. **Cuenta de servicio.** IAM → Cuentas de servicio → Crear (por ejemplo `tienda-imagenes`). En el bucket, otórgale el rol *Administrador de objetos de Storage* (Storage Object Admin). Luego, en la cuenta de servicio → Claves → Agregar clave → JSON. Se descarga un archivo: guárdalo en un lugar seguro y nunca lo subas a GitHub (si lo dejas en `backend/credenciales/`, git lo ignora).
4. **Variables de entorno:**

   | Variable | Obligatoria | Valor |
   |---|---|---|
   | `STORAGE_DRIVER` | sí | `gcs` (en tu computadora puede quedar `local`) |
   | `GCS_BUCKET` | sí | nombre del bucket, sin `gs://` |
   | `GCS_CREDENTIALS` | en producción | contenido del archivo JSON de la llave, o ese contenido en base64 |
   | `GOOGLE_APPLICATION_CREDENTIALS` | no | ruta al archivo JSON (alternativa a `GCS_CREDENTIALS` en tu computadora) |
   | `GCS_PROJECT_ID` | no | id del proyecto; si falta, se toma de la llave |
   | `GCS_PREFIX` | no | carpeta dentro del bucket, por ejemplo `produccion` o `pruebas` |
   | `GCS_PUBLIC_URL` | no | dominio propio o CDN para las fotos; por defecto `https://storage.googleapis.com/<bucket>` |

   En Heroku, la forma más sencilla de cargar la llave es en base64: en PowerShell, `[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\ruta\llave.json"))`, y pega el resultado en `GCS_CREDENTIALS` (Settings → Config Vars).
5. **Probar.** Con las variables puestas, ejecuta `npm --prefix backend run storage:check` (en Heroku: `heroku run node backend/dist/scripts/check-storage.js`). Sube una imagen de prueba, verifica que se vea desde internet y la borra; si algo falla, explica qué permiso o dato revisar.

Si falta un dato o la llave está mal pegada, el servidor no arranca y dice qué variable revisar (sin mostrar su contenido). Las fotos que ya estaban guardadas en local (`/uploads/...`) no se copian solas a GCP: vuelve a subirlas desde el panel.
