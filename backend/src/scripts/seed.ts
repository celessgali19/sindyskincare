// Datos iniciales: administrador, categorías y marcas base, menú, secciones de portada y páginas.
//
// Se puede correr las veces que sea: solo crea lo que falta y nunca modifica ni repone lo que ya existe.
//  - Administrador: se crea solo si no hay ningún usuario con rol Administrador.
//  - Categorías, marcas, menú, secciones y páginas: se cargan solo si su tabla está vacía,
//    así lo que se borre o renombre en el panel no vuelve a aparecer en el siguiente despliegue.
//  - Con --catalogo agrega las marcas y categorías de la lista que falten aunque la tabla ya tenga datos.
//    Compara sin mayúsculas, tildes, espacios ni signos ("La Roche Posay" = "La Roche-Posay"), así no duplica
//    y no cambia las que ya existen.
//
// Uso:
//   npm --prefix backend run seed                     (en tu computadora, con tsx)
//   node backend/dist/scripts/seed.js                 (compilado, por ejemplo en Heroku)
//   npm --prefix backend run seed -- --catalogo       (agrega marcas y categorías de la lista que falten)
//   node backend/dist/scripts/seed.js --on-deploy     (fase release del Procfile: solo corre si SEED_ON_DEPLOY=true)
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { looseKey, normalizeName, slugify } from '../lib/normalize';
import { passwordSchema } from '../lib/password';
import { applyDatabaseUrl, missingDbMessage } from '../config/database';

if (!applyDatabaseUrl()) {
  console.error(`✖ ${missingDbMessage()}`);
  process.exit(1);
}
const prisma = new PrismaClient();
const isProd = process.env.NODE_ENV === 'production';
const DEFAULT_EMAIL = 'admin@sindyskincare.com';
const DEV_PASSWORD = 'CambiaEstaClave123!';

const isTrue = (v: string | undefined) => ['1', 'true', 'si', 'sí', 'yes'].includes((v ?? '').trim().toLowerCase());

/** Falla con un mensaje claro (sin mostrar valores secretos). */
class SeedError extends Error {}

async function seedAdmin() {
  const existing = await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { email: true } });
  if (existing) {
    console.log(`· Administrador: ya existe (${existing.email}), no se modifica.`);
    return;
  }
  const email = (process.env.SEED_ADMIN_EMAIL?.trim() || DEFAULT_EMAIL).toLowerCase();
  let password = process.env.SEED_ADMIN_PASSWORD ?? '';
  if (!password) {
    if (isProd) throw new SeedError('No hay ningún administrador y falta SEED_ADMIN_PASSWORD para crearlo. Agrégala en las variables de entorno (Config Vars).');
    password = DEV_PASSWORD;
  }
  const check = passwordSchema.safeParse(password);
  if (!check.success) throw new SeedError(`SEED_ADMIN_PASSWORD no cumple la política: ${check.error.issues.map((i) => i.message).join(', ')}.`);
  if (isProd && password === DEV_PASSWORD) throw new SeedError('SEED_ADMIN_PASSWORD es la clave de ejemplo de .env.example: usa una propia en producción.');
  const conflict = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (conflict) throw new SeedError(`Ya existe un usuario (no administrador) con el correo ${email}. Usa otro en SEED_ADMIN_EMAIL o cámbiale el rol desde el panel.`);
  await prisma.user.create({ data: { email, name: 'Administrador', role: 'ADMIN', passwordHash: await bcrypt.hash(password, 12) } });
  console.log(`✔ Administrador creado: ${email}. Cambia la contraseña al entrar al panel.`);
}

const CATEGORIES: [string, 'PRODUCT_TYPE' | 'SKIN_NEED' | 'KITS'][] = [
  ['Limpiadores', 'PRODUCT_TYPE'], ['Tónicos', 'PRODUCT_TYPE'], ['Sérums', 'PRODUCT_TYPE'], ['Hidratantes', 'PRODUCT_TYPE'], ['Protector solar', 'PRODUCT_TYPE'], ['Contorno de ojos', 'PRODUCT_TYPE'], ['Mascarillas', 'PRODUCT_TYPE'], ['Exfoliantes', 'PRODUCT_TYPE'], ['Cuidado capilar', 'PRODUCT_TYPE'],
  ['Acné', 'SKIN_NEED'], ['Manchas', 'SKIN_NEED'], ['Piel grasa', 'SKIN_NEED'], ['Piel seca', 'SKIN_NEED'], ['Piel sensible', 'SKIN_NEED'], ['Antiedad', 'SKIN_NEED'], ['Bebés', 'SKIN_NEED'],
  ['Kits', 'KITS'],
];

// Marcas que vende SindySkinCare (inventario de diciembre 2026).
const BRANDS: [string, 'WESTERN' | 'KOREAN' | 'OTHER'][] = [
  ['CeraVe', 'WESTERN'], ['La Roche-Posay', 'WESTERN'], ['The Ordinary', 'WESTERN'], ['Eucerin', 'WESTERN'], ['Isdin', 'WESTERN'], ['Vichy', 'WESTERN'],
  ['Bioderma', 'WESTERN'], ['Garnier', 'WESTERN'], ['Neutrogena', 'WESTERN'], ["L'Oréal", 'WESTERN'], ["Paula's Choice", 'WESTERN'], ['Sesderma', 'WESTERN'], ['Nivea', 'WESTERN'],
  ['Dermix', 'OTHER'], ['PROSA', 'OTHER'],
  ['COSRX', 'KOREAN'], ['Beauty of Joseon', 'KOREAN'], ['Anua', 'KOREAN'], ['SKIN1004', 'KOREAN'], ['Medicube', 'KOREAN'], ['Mixsoon', 'KOREAN'], ['Dr. Althea', 'KOREAN'], ['Tocobo', 'KOREAN'],
];

/** Lo de la lista que no existe todavía (comparando sin mayúsculas, tildes, espacios ni signos). */
const missing = <T extends [string, ...unknown[]]>(list: T[], existing: string[]) => {
  const have = new Set(existing.map(looseKey));
  return list.filter(([name]) => !have.has(looseKey(name)));
};

async function seedCategories(addMissing: boolean) {
  const existing = await prisma.category.findMany({ select: { name: true, sortOrder: true } });
  if (existing.length && !addMissing) return console.log('· Categorías: ya hay datos, no se tocan.');
  const add = missing(CATEGORIES, existing.map((c) => c.name));
  if (!add.length) return console.log('· Categorías: no falta ninguna.');
  const start = existing.length ? Math.max(...existing.map((c) => c.sortOrder)) + 1 : 0;
  await prisma.category.createMany({ data: add.map(([name, kind], i) => ({ name, kind, normalizedName: normalizeName(name), slug: slugify(name), sortOrder: start + i })), skipDuplicates: true });
  console.log(`✔ Categorías: ${add.length} ${add.length === 1 ? 'creada' : 'creadas'} (${add.map(([n]) => n).join(', ')}).`);
}

async function seedBrands(addMissing: boolean) {
  const existing = await prisma.brand.findMany({ select: { name: true } });
  if (existing.length && !addMissing) return console.log('· Marcas: ya hay datos, no se tocan.');
  const add = missing(BRANDS, existing.map((b) => b.name));
  if (!add.length) return console.log('· Marcas: no falta ninguna.');
  await prisma.brand.createMany({ data: add.map(([name, origin]) => ({ name, origin, normalizedName: normalizeName(name), slug: slugify(name) })), skipDuplicates: true });
  console.log(`✔ Marcas: ${add.length} ${add.length === 1 ? 'creada' : 'creadas'} (${add.map(([n]) => n).join(', ')}).`);
}

async function seedMenu() {
  if (await prisma.menuItem.count()) return console.log('· Menú: ya hay datos, no se toca.');
  const { count } = await prisma.menuItem.createMany({
    data: [
      { location: 'HEADER', label: 'Productos', url: '/tienda', sortOrder: 0 },
      { location: 'HEADER', label: 'Necesidad de piel', url: '/necesidades', sortOrder: 1 },
      { location: 'HEADER', label: 'Marcas', url: '/marcas', sortOrder: 2 },
      { location: 'HEADER', label: 'Kits', url: '/kits', sortOrder: 3 },
      { location: 'HEADER', label: 'Ofertas', url: '/ofertas', sortOrder: 4, isButton: true },
      { location: 'FOOTER', label: '¿Cómo comprar?', url: '/pagina/como-comprar', sortOrder: 0 },
      { location: 'FOOTER', label: 'Envíos', url: '/pagina/envios', sortOrder: 1 },
      { location: 'FOOTER', label: 'Devoluciones', url: '/pagina/devoluciones', sortOrder: 2 },
      { location: 'FOOTER', label: 'Privacidad', url: '/pagina/privacidad', sortOrder: 3 },
      { location: 'FOOTER', label: 'Contacto', url: '/pagina/contacto', sortOrder: 4 },
      { location: 'FOOTER', label: 'Validar compra', url: '/validar-compra', sortOrder: 5 },
    ],
  });
  console.log(`✔ Menú: ${count} enlaces creados.`);
}

async function seedHomeSections() {
  if (await prisma.homeSection.count()) return console.log('· Secciones de portada: ya hay datos, no se tocan.');
  const { count } = await prisma.homeSection.createMany({
    data: [
      { title: 'Banners principales', type: 'HERO_BANNERS', sortOrder: 0 },
      { title: 'Compra por categoría', type: 'CATEGORY_GRID', sortOrder: 1 },
      { title: 'Marcas destacadas', type: 'BRAND_LOGOS', sortOrder: 2 },
      { title: 'Favoritos', type: 'PRODUCT_CAROUSEL', sortOrder: 3 },
      { title: 'Ofertas', type: 'OFFERS', sortOrder: 4 },
    ],
  });
  console.log(`✔ Secciones de portada: ${count} creadas.`);
}

async function seedPages() {
  if (await prisma.page.count()) return console.log('· Páginas: ya hay datos, no se tocan.');
  // Textos de ejemplo: se editan en Sitio web > Páginas.
  const pages = [
    ['como-comprar', '¿Cómo comprar?', '<p>1. Agrega tus productos al carrito.</p><p>2. Llena tus datos y elige envío a domicilio o recoger en tienda.</p><p>3. Confirma tu pedido: se abrirá WhatsApp con el detalle.</p><p>4. Haz tu transferencia a una de nuestras cuentas y envíanos el comprobante por el mismo chat.</p><p>5. Confirmamos tu pago y preparamos tu pedido.</p>'],
    ['envios', 'Envíos', '<p>Enviamos a todo el país. El costo y el monto para envío gratis se muestran en el carrito.</p><p>Preparamos tu pedido de 1 a 3 días hábiles después de confirmar el pago.</p>'],
    ['devoluciones', 'Devoluciones', '<p>Si tu producto llegó dañado o equivocado, escríbenos por WhatsApp dentro de los 5 días siguientes a la entrega.</p>'],
    ['privacidad', 'Privacidad', '<p>Usamos tus datos solo para procesar y entregar tu pedido. No los compartimos con terceros.</p>'],
    ['contacto', 'Contacto', '<p>Escríbenos por WhatsApp o en nuestras redes sociales. Horario de atención: lunes a sábado.</p>'],
  ];
  await prisma.page.createMany({ data: pages.map(([slug, title, content]) => ({ slug, title, content })) });
  console.log(`✔ Páginas: ${pages.length} creadas.`);
}

async function main() {
  if (process.argv.includes('--on-deploy') && !isTrue(process.env.SEED_ON_DEPLOY)) {
    console.log('Datos iniciales: omitidos (SEED_ON_DEPLOY no está en true).');
    return;
  }
  console.log('Datos iniciales: revisando qué falta…');
  await seedAdmin();
  const addMissing = process.argv.includes('--catalogo');
  await seedCategories(addMissing);
  await seedBrands(addMissing);
  await seedMenu();
  await seedHomeSections();
  await seedPages();
  console.log('Datos iniciales: listo.');
}

main()
  .catch((err) => {
    console.error(err instanceof SeedError ? `✖ ${err.message}` : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
