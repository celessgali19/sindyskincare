// Rutas públicas que consume la tienda (no exigen sesión).
// Solo devuelven datos visibles: nada de costos, lotes, proveedores ni usuarios.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ah, HttpError, notFound } from '../lib/http';
import { readSessionUser } from '../middleware/auth';
import { body, query } from '../middleware/validate';
import { getMaintenance, getSettings, isMaintenanceActive } from '../lib/settings';
import { listProducts, productDetail, productInclude, sellableVariant, toCards, visibleProduct } from '../services/catalog';
import { createOrder, evaluateCoupon, phoneEmail } from '../services/orders';
import { stockSummary } from '../services/inventory';
import { effectivePrice } from '../lib/pricing';

const r = Router();
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const num = (d: Prisma.Decimal) => Number(d.toFixed(2));
const isLive = (b: { startsAt: Date | null; endsAt: Date | null }, now = new Date()) => (!b.startsAt || b.startsAt <= now) && (!b.endsAt || b.endsAt >= now);

// Datos de catálogo: caché corta en el navegador y en el CDN.
r.use((req, res, next) => {
  if (req.method === 'GET' && req.path !== '/maintenance') res.set('Cache-Control', 'public, max-age=60');
  next();
});

/**
 * Estado del modo mantenimiento. La tienda lo consulta al cargar:
 * - active=false: funciona normal.
 * - active=true y preview=false: muestra la página de mantenimiento con estos datos.
 * - active=true y preview=true: es un usuario del panel; ve la tienda normal con un aviso.
 */
r.get('/maintenance', ah(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const m = await getMaintenance();
  if (!isMaintenanceActive(m)) return res.json({ active: false });
  const preview = m.allowStaffPreview && !!(await readSessionUser(req));
  let contact: unknown = null;
  if (m.showContact) {
    const s = await getSettings();
    const social = await prisma.socialLink.findMany({ where: { visible: true }, orderBy: { sortOrder: 'asc' }, select: { network: true, url: true } });
    contact = { whatsapp: s.whatsapp.visible && s.whatsapp.number ? { number: s.whatsapp.number, message: s.whatsapp.message } : null, social };
  }
  res.json({ active: true, preview, title: m.title, message: m.message, imageUrl: m.imageUrl, returnAt: m.returnAt, contact });
}));

/** Todo lo que la tienda necesita en cada página: encabezado, pie, menús, categorías y marcas. */
r.get('/store', ah(async (_req, res) => {
  const now = new Date();
  const [s, menu, social, pages, categories, brands, coupons] = await Promise.all([
    getSettings(),
    prisma.menuItem.findMany({ where: { visible: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.socialLink.findMany({ where: { visible: true }, orderBy: { sortOrder: 'asc' }, select: { network: true, url: true } }),
    prisma.page.findMany({ where: { visible: true }, orderBy: { title: 'asc' }, select: { slug: true, title: true } }),
    prisma.category.findMany({ where: { visible: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, name: true, slug: true, kind: true, parentId: true, imageUrl: true, featured: true, description: true } }),
    prisma.brand.findMany({ where: { visible: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, name: true, slug: true, origin: true, logoUrl: true, featured: true } }),
    prisma.coupon.findMany({
      where: { active: true, showOnSite: true, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gte: now } }] }] },
      select: { code: true, description: true, type: true, value: true, minSubtotal: true, endsAt: true, maxUses: true, usesCount: true },
    }),
  ]);
  const tree = (loc: 'HEADER' | 'FOOTER') =>
    menu.filter((m) => m.location === loc && !m.parentId).map((m) => ({
      label: m.label, url: m.url, isButton: m.isButton,
      children: menu.filter((c) => c.parentId === m.id).map((c) => ({ label: c.label, url: c.url })),
    }));
  res.json({
    storeName: s.storeName,
    announcementBar: s.announcementBar,
    whatsapp: s.whatsapp.visible && s.whatsapp.number ? { number: s.whatsapp.number, message: s.whatsapp.message } : null,
    bankAccounts: s.bankAccounts,
    shipping: { cost: s.shippingCost, freeFrom: s.freeShippingFrom },
    pickup: s.pickup.enabled && s.pickup.address ? { address: s.pickup.address, hours: s.pickup.hours, mapUrl: s.pickup.mapUrl } : null,
    productsPerPage: s.productsPerPage,
    menu: { header: tree('HEADER'), footer: tree('FOOTER') },
    social,
    pages,
    categories,
    brands,
    coupons: coupons
      .filter((c) => c.maxUses == null || c.usesCount < c.maxUses)
      .map((c) => ({ code: c.code, description: c.description, type: c.type, value: num(c.value), minSubtotal: c.minSubtotal ? num(c.minSubtotal) : null, endsAt: c.endsAt })),
  });
}));

/** Portada: banners vigentes y secciones en el orden del panel. */
r.get('/home', ah(async (_req, res) => {
  const now = new Date();
  const [banners, sections] = await Promise.all([
    prisma.banner.findMany({ where: { visible: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.homeSection.findMany({ where: { visible: true }, orderBy: { sortOrder: 'asc' }, include: { items: { orderBy: { sortOrder: 'asc' } } } }),
  ]);
  const out = [];
  for (const sec of sections) {
    const base = { id: sec.id, title: sec.title, type: sec.type };
    const ids = (k: 'productId' | 'categoryId' | 'brandId') => sec.items.map((i) => i[k]).filter((x): x is number => x != null);
    const keepOrder = <T extends { id: number }>(rows: T[], order: number[]) => order.map((id) => rows.find((r) => r.id === id)).filter((x): x is T => !!x);
    switch (sec.type) {
      case 'HERO_BANNERS':
        out.push({ ...base, banners: banners.filter((b) => isLive(b, now)).map((b) => ({ id: b.id, title: b.title, imageUrl: b.imageUrl, mobileImageUrl: b.mobileImageUrl, linkUrl: b.linkUrl })) });
        break;
      case 'CATEGORY_GRID': {
        const chosen = ids('categoryId');
        const sel = { id: true, name: true, slug: true, imageUrl: true, kind: true } as const;
        let rows = await prisma.category.findMany({ where: { visible: true, ...(chosen.length ? { id: { in: chosen } } : { featured: true }) }, orderBy: { sortOrder: 'asc' }, select: sel });
        // Sin elegidas ni destacadas: todas las categorías principales (tipo de producto y necesidad).
        if (!chosen.length && !rows.length) rows = await prisma.category.findMany({ where: { visible: true, parentId: null, kind: { not: 'KITS' } }, orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }], select: sel });
        out.push({ ...base, categories: chosen.length ? keepOrder(rows, chosen) : rows });
        break;
      }
      case 'BRAND_LOGOS': {
        const chosen = ids('brandId');
        const sel = { id: true, name: true, slug: true, logoUrl: true } as const;
        let rows = await prisma.brand.findMany({ where: { visible: true, ...(chosen.length ? { id: { in: chosen } } : { featured: true }) }, orderBy: { sortOrder: 'asc' }, select: sel });
        // Sin elegidas ni destacadas: todas las marcas visibles.
        if (!chosen.length && !rows.length) rows = await prisma.brand.findMany({ where: { visible: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: sel });
        out.push({ ...base, brands: chosen.length ? keepOrder(rows, chosen) : rows });
        break;
      }
      case 'PRODUCT_CAROUSEL': {
        const chosen = ids('productId');
        const rows = await prisma.product.findMany({ where: { AND: [visibleProduct, chosen.length ? { id: { in: chosen } } : { featured: true }] }, include: productInclude, orderBy: { createdAt: 'desc' }, take: 16 });
        out.push({ ...base, products: await toCards(chosen.length ? keepOrder(rows, chosen) : rows) });
        break;
      }
      case 'OFFERS': {
        const rows = await prisma.product.findMany({
          where: { AND: [visibleProduct, { variants: { some: { ...sellableVariant, offers: { some: { active: true, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gte: now } }] }] } } } } }] },
          include: productInclude, orderBy: { updatedAt: 'desc' }, take: 16,
        });
        out.push({ ...base, products: (await toCards(rows)).filter((c) => c.onSale) });
        break;
      }
      case 'CUSTOM_HTML':
        // El contenido se sanea al guardarlo en el panel.
        out.push({ ...base, html: sec.content ?? '' });
        break;
    }
  }
  res.json({ sections: out });
}));

const csv = z.string().trim().max(500).optional().transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 30) : undefined));
const flag = z.enum(['1', 'true', '0', 'false']).optional().transform((v) => v === '1' || v === 'true');
const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(140).optional(),
  categories: csv,
  brands: csv,
  kits: flag,
  onSale: flag,
  isNew: flag,
  inStock: flag,
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(['recent', 'price_asc', 'price_desc', 'name', 'featured']).default('featured'),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).optional(), // por defecto: Ajustes > productos por página
});

r.get('/products', ah(async (req, res) => res.json(await listProducts(query(req, listSchema)))));

/** Sugerencias del buscador del encabezado. */
r.get('/search', ah(async (req, res) => {
  const { q } = query(req, z.object({ q: z.string().trim().min(2).max(100) }));
  const data = await listProducts({ q, sort: 'featured', page: 1, pageSize: 6 });
  res.json(data.items.map((c) => ({ slug: c.slug, name: c.name, brand: c.brand?.name ?? null, image: c.image, minPrice: c.minPrice })));
}));

r.get('/products/:slug', ah(async (req, res) => {
  const p = await productDetail(String(req.params.slug).slice(0, 220));
  if (!p) throw notFound('Producto');
  res.json(p);
}));

r.get('/pages/:slug', ah(async (req, res) => {
  const p = await prisma.page.findFirst({ where: { slug: String(req.params.slug).slice(0, 120), visible: true }, select: { slug: true, title: true, content: true, updatedAt: true } });
  if (!p) throw notFound('Página');
  res.json(p);
}));

// ── Carrito y pedidos ──

const items = z.array(z.object({ variantId: z.number().int().positive(), quantity: z.number().int().min(1).max(99) })).min(1, 'El carrito está vacío').max(50);

/**
 * Recalcula el carrito con precios, ofertas, stock y envío del servidor.
 * La tienda lo usa para mostrar totales y validar el cupón antes de enviar.
 */
r.post('/cart/quote', ah(async (req, res) => {
  const d = body(req, z.object({ items, couponCode: z.string().trim().max(40).optional().nullable(), pickup: z.boolean().optional() }));
  const ids = [...new Set(d.items.map((i) => i.variantId))];
  const [variants, comps, s] = await Promise.all([
    prisma.productVariant.findMany({
      where: { id: { in: ids }, ...sellableVariant, product: visibleProduct },
      include: { offers: true, product: { select: { name: true, slug: true, brand: { select: { name: true } }, images: { orderBy: { sortOrder: 'asc' }, take: 1, select: { url: true } } } } },
    }),
    prisma.kitComponent.findMany({ where: { kitVariantId: { in: ids } } }),
    getSettings(),
  ]);
  // Unidades libres de cada variante "física" (un kit usa las de sus componentes).
  // Se van restando línea por línea: la misma presentación repetida, o un kit y su
  // componente suelto, no pueden ofrecer más de lo que hay.
  const physical = [...new Set([...ids.filter((id) => !comps.some((c) => c.kitVariantId === id)), ...comps.map((c) => c.componentVariantId)])];
  const stock = await stockSummary(physical);
  const free = new Map(physical.map((id) => [id, stock.get(id)?.available ?? 0]));
  const needsOf = (id: number) => {
    const mine = comps.filter((c) => c.kitVariantId === id);
    return mine.length ? mine.map((c) => ({ id: c.componentVariantId, per: c.quantity })) : [{ id, per: 1 }];
  };
  let subtotal = D(0);
  const lines = d.items.map((it) => {
    const v = variants.find((x) => x.id === it.variantId);
    if (!v) return { variantId: it.variantId, available: false, problem: 'Este producto ya no está disponible' };
    const needs = needsOf(v.id);
    const max = Math.min(...needs.map((n) => Math.floor((free.get(n.id) ?? 0) / n.per)));
    const p = effectivePrice(v.price, v.offers);
    const qty = Math.min(it.quantity, max);
    for (const n of needs) free.set(n.id, (free.get(n.id) ?? 0) - n.per * qty);
    const lineTotal = p.finalPrice.mul(qty);
    subtotal = subtotal.add(lineTotal);
    return {
      variantId: v.id, available: max > 0, quantity: qty, requested: it.quantity, maxQty: max,
      problem: max === 0 ? 'Agotado' : qty < it.quantity ? `Solo quedan ${max} unidades` : null,
      productName: v.product.name, slug: v.product.slug, brand: v.product.brand?.name ?? null, presentation: v.presentation,
      image: v.product.images[0]?.url ?? null,
      price: num(p.price), unitPrice: num(p.finalPrice), onSale: p.onSale, lineTotal: num(lineTotal),
    };
  });
  let discount = D(0);
  let coupon: { code: string; description: string | null } | null = null;
  let couponError: string | null = null;
  if (d.couponCode) {
    try {
      const c = await evaluateCoupon(d.couponCode, subtotal);
      discount = c.discount;
      coupon = { code: c.coupon.code, description: c.coupon.description };
    } catch (e) {
      couponError = e instanceof HttpError ? e.message : 'Cupón no válido';
    }
  }
  const afterDiscount = subtotal.sub(discount);
  const pickup = !!d.pickup && s.pickup.enabled;
  const shipping = subtotal.isZero() || pickup || afterDiscount.gte(s.freeShippingFrom) ? D(0) : D(s.shippingCost);
  res.json({
    lines,
    subtotal: num(subtotal),
    discount: num(discount),
    coupon,
    couponError,
    shipping: num(shipping),
    freeShippingFrom: s.freeShippingFrom,
    missingForFreeShipping: Math.max(0, num(D(s.freeShippingFrom).sub(afterDiscount))),
    total: num(afterDiscount.add(shipping)),
  });
}));

// Evita que alguien llene el panel de pedidos falsos.
const orderLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiados pedidos seguidos. Intenta de nuevo en unos minutos o escríbenos por WhatsApp.' } });

const text = (min: number, max: number, msg: string) => z.string().trim().max(max).refine((v) => v.length >= min, msg);
const orderSchema = z
  .object({
    delivery: z.enum(['shipping', 'pickup']).default('shipping'),
    customerName: text(3, 150, 'Escribe tu nombre completo'),
    customerPhone: z.string().trim().regex(/^\+?[\d\s-]{8,20}$/, 'Teléfono inválido'),
    customerEmail: z.string().trim().email('Correo inválido').max(191).optional().or(z.literal('')).transform((v) => v || undefined),
    shippingDept: z.string().trim().max(120).optional().default(''),
    shippingCity: z.string().trim().max(120).optional().default(''),
    shippingAddress: z.string().trim().max(500).optional().default(''),
    notes: z.string().trim().max(1000).optional().nullable(),
    couponCode: z.string().trim().max(40).optional().nullable(),
    items,
    // Campo trampa: los bots lo llenan, las personas no lo ven.
    website: z.string().max(0).optional(),
  })
  .superRefine((o, ctx) => {
    if (o.delivery === 'pickup') return;
    if (o.shippingDept.length < 2) ctx.addIssue({ code: 'custom', path: ['shippingDept'], message: 'Elige el departamento' });
    if (o.shippingCity.length < 2) ctx.addIssue({ code: 'custom', path: ['shippingCity'], message: 'Escribe el municipio' });
    if (o.shippingAddress.length < 5) ctx.addIssue({ code: 'custom', path: ['shippingAddress'], message: 'Escribe la dirección' });
  });

/** Registra el pedido en el panel (Pendiente de pago) y devuelve el número para el mensaje de WhatsApp. */
r.post('/orders', orderLimiter, ah(async (req, res) => {
  const m = await getMaintenance();
  if (isMaintenanceActive(m) && !(m.allowStaffPreview && (await readSessionUser(req)))) throw new HttpError(503, 'La tienda está en mantenimiento');
  const d = body(req, orderSchema);
  const s = await getSettings();
  const pickup = d.delivery === 'pickup';
  if (pickup && !s.pickup.enabled) throw new HttpError(400, 'Recoger en tienda no está disponible por ahora');
  const order = await createOrder({
    customerName: d.customerName,
    customerPhone: d.customerPhone,
    // Sin correo, el cliente se identifica por su teléfono.
    customerEmail: d.customerEmail ?? phoneEmail(d.customerPhone),
    shippingDept: pickup ? 'Recoge en tienda' : d.shippingDept,
    shippingCity: pickup ? 'Recoge en tienda' : d.shippingCity,
    shippingAddress: pickup ? (s.pickup.address ? `RECOGE EN TIENDA: ${s.pickup.address}` : 'RECOGE EN TIENDA').slice(0, 500) : d.shippingAddress,
    notes: d.notes || null,
    couponCode: d.couponCode || null,
    pickup,
    items: d.items,
  });
  res.status(201).json({
    number: order.number,
    subtotal: num(order.subtotal),
    discount: num(order.discountTotal),
    shipping: num(order.shippingTotal),
    total: num(order.total),
    couponCode: order.couponCode,
    items: order.items.map((i) => ({ productName: i.productName, presentation: i.presentation, quantity: i.quantity, unitPrice: num(i.unitPrice), lineTotal: num(i.lineTotal) })),
    whatsapp: s.whatsapp.number || null,
    bankAccounts: s.bankAccounts,
  });
}));

export default r;
