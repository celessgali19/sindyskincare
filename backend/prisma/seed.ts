// Datos iniciales: administrador, categorías y marcas base, menú, secciones y páginas.
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { normalizeName, slugify } from '../src/lib/normalize';

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@sindyskincare.com').toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'CambiaEstaClave123!';
  await prisma.user.upsert({ where: { email }, update: {}, create: { email, name: 'Administrador', role: 'ADMIN', passwordHash: await bcrypt.hash(password, 12) } });

  const cats: [string, 'PRODUCT_TYPE' | 'SKIN_NEED' | 'KITS'][] = [
    ['Limpiadores', 'PRODUCT_TYPE'], ['Tónicos', 'PRODUCT_TYPE'], ['Sérums', 'PRODUCT_TYPE'], ['Hidratantes', 'PRODUCT_TYPE'], ['Protector solar', 'PRODUCT_TYPE'], ['Contorno de ojos', 'PRODUCT_TYPE'], ['Mascarillas', 'PRODUCT_TYPE'], ['Exfoliantes', 'PRODUCT_TYPE'],
    ['Acné', 'SKIN_NEED'], ['Manchas', 'SKIN_NEED'], ['Piel grasa', 'SKIN_NEED'], ['Piel seca', 'SKIN_NEED'], ['Piel sensible', 'SKIN_NEED'], ['Antiedad', 'SKIN_NEED'],
    ['Kits', 'KITS'],
  ];
  for (const [i, [name, kind]] of cats.entries()) {
    await prisma.category.upsert({ where: { normalizedName: normalizeName(name) }, update: {}, create: { name, kind, normalizedName: normalizeName(name), slug: slugify(name), sortOrder: i } });
  }
  const brands: [string, 'WESTERN' | 'KOREAN'][] = [['CeraVe', 'WESTERN'], ['La Roche-Posay', 'WESTERN'], ['The Ordinary', 'WESTERN'], ['COSRX', 'KOREAN'], ['Beauty of Joseon', 'KOREAN'], ['Anua', 'KOREAN']];
  for (const [name, origin] of brands) {
    await prisma.brand.upsert({ where: { normalizedName: normalizeName(name) }, update: {}, create: { name, origin, normalizedName: normalizeName(name), slug: slugify(name) } });
  }
  if (!(await prisma.menuItem.count())) {
    await prisma.menuItem.createMany({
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
  }
  if (!(await prisma.homeSection.count())) {
    await prisma.homeSection.createMany({
      data: [
        { title: 'Banners principales', type: 'HERO_BANNERS', sortOrder: 0 },
        { title: 'Compra por categoría', type: 'CATEGORY_GRID', sortOrder: 1 },
        { title: 'Marcas destacadas', type: 'BRAND_LOGOS', sortOrder: 2 },
        { title: 'Favoritos', type: 'PRODUCT_CAROUSEL', sortOrder: 3 },
        { title: 'Ofertas', type: 'OFFERS', sortOrder: 4 },
      ],
    });
  }
  // Textos de ejemplo: se editan en Sitio web > Páginas.
  const pages = [
    ['como-comprar', '¿Cómo comprar?', '<p>1. Agrega tus productos al carrito.</p><p>2. Llena tus datos y elige envío a domicilio o recoger en tienda.</p><p>3. Confirma tu pedido: se abrirá WhatsApp con el detalle.</p><p>4. Haz tu transferencia a una de nuestras cuentas y envíanos el comprobante por el mismo chat.</p><p>5. Confirmamos tu pago y preparamos tu pedido.</p>'],
    ['envios', 'Envíos', '<p>Enviamos a todo el país. El costo y el monto para envío gratis se muestran en el carrito.</p><p>Preparamos tu pedido de 1 a 3 días hábiles después de confirmar el pago.</p>'],
    ['devoluciones', 'Devoluciones', '<p>Si tu producto llegó dañado o equivocado, escríbenos por WhatsApp dentro de los 5 días siguientes a la entrega.</p>'],
    ['privacidad', 'Privacidad', '<p>Usamos tus datos solo para procesar y entregar tu pedido. No los compartimos con terceros.</p>'],
    ['contacto', 'Contacto', '<p>Escríbenos por WhatsApp o en nuestras redes sociales. Horario de atención: lunes a sábado.</p>'],
  ];
  for (const [slug, title, content] of pages) await prisma.page.upsert({ where: { slug }, update: {}, create: { slug, title, content } });
  console.log(`Listo. Administrador: ${email}`);
}

main().finally(() => prisma.$disconnect());
