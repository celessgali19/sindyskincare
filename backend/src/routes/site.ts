// Módulos visibles de la tienda: banners, secciones de portada, menú y botones,
// páginas informativas, redes sociales y parámetros generales.
import { Router } from 'express';
import multer from 'multer';
import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ah, badRequest, idParam } from '../lib/http';
import { body, optDate, optEndDate } from '../middleware/validate';
import { adminOnly } from '../middleware/auth';
import { audit } from '../lib/audit';
import { DEFAULT_SETTINGS, getMaintenance, getSettings, isMaintenanceActive, setSettings } from '../lib/settings';
import { saveImage } from '../services/storage';

const r = Router();
r.use(adminOnly);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

const clean = (html: string) =>
  sanitizeHtml(html, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(['img', 'h1', 'h2']),
    allowedAttributes: { a: ['href', 'target', 'rel'], img: ['src', 'alt'] },
    allowedSchemes: ['https', 'mailto', 'tel'],
  });
// Enlaces internos (/tienda) o https: bloquea javascript: y similares.
const link = z.string().trim().max(500).refine((u) => u.startsWith('/') || /^https:\/\//i.test(u) || /^(mailto|tel):/i.test(u), 'Usa una ruta interna (/...) o un enlace https');
const order = z.coerce.number().int().min(0).max(9999).optional();

/** Reordenar: recibe los ids en el orden nuevo. */
const reorder = (model: 'banner' | 'homeSection' | 'menuItem' | 'socialLink') =>
  ah(async (req, res) => {
    const { ids } = body(req, z.object({ ids: z.array(z.number().int().positive()).max(200) }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const delegate = (prisma as any)[model];
    await prisma.$transaction(ids.map((id, i) => delegate.update({ where: { id }, data: { sortOrder: i } })));
    await audit(req, 'reorder', model, undefined, ids);
    res.json({ ok: true });
  });

// ── Imagen suelta (banners, logos, categorías) ──
r.post('/upload', upload.single('image'), ah(async (req, res) => {
  if (!req.file) throw badRequest('Adjunta una imagen');
  try {
    res.status(201).json(await saveImage(req.file.buffer, 'site'));
  } catch (e) {
    throw badRequest((e as Error).message);
  }
}));

// ── Banners ──
const bannerSchema = z.object({ title: z.string().trim().min(1).max(150), imageUrl: z.string().max(500), mobileImageUrl: z.string().max(500).nullish(), linkUrl: link.nullish(), startsAt: optDate, endsAt: optEndDate, visible: z.boolean().optional(), sortOrder: order });
r.get('/banners', ah(async (_req, res) => res.json(await prisma.banner.findMany({ orderBy: { sortOrder: 'asc' } }))));
r.post('/banners', ah(async (req, res) => { const d = body(req, bannerSchema); const b = await prisma.banner.create({ data: d }); await audit(req, 'create', 'banner', b.id, d); res.status(201).json(b); }));
r.patch('/banners/:id', ah(async (req, res) => { const d = body(req, bannerSchema.partial()); const b = await prisma.banner.update({ where: { id: idParam(req) }, data: d }); await audit(req, 'update', 'banner', b.id, d); res.json(b); }));
r.delete('/banners/:id', ah(async (req, res) => { await prisma.banner.delete({ where: { id: idParam(req) } }); await audit(req, 'delete', 'banner', req.params.id); res.status(204).end(); }));
r.put('/banners/order', reorder('banner'));

// ── Secciones de portada ──
const sectionSchema = z.object({
  title: z.string().trim().min(1).max(150),
  type: z.enum(['HERO_BANNERS', 'CATEGORY_GRID', 'BRAND_LOGOS', 'PRODUCT_CAROUSEL', 'OFFERS', 'CUSTOM_HTML']),
  visible: z.boolean().optional(),
  sortOrder: order,
  content: z.string().max(50000).nullish().transform((v) => (v ? clean(v) : v)),
  items: z.array(z.object({ productId: z.number().int().positive().optional(), categoryId: z.number().int().positive().optional(), brandId: z.number().int().positive().optional() })).max(60).optional(),
});
const sectionInclude = { items: { orderBy: { sortOrder: 'asc' as const } } };
r.get('/sections', ah(async (_req, res) => res.json(await prisma.homeSection.findMany({ orderBy: { sortOrder: 'asc' }, include: sectionInclude }))));
r.post('/sections', ah(async (req, res) => {
  const { items, ...d } = body(req, sectionSchema);
  const s = await prisma.homeSection.create({ data: { ...d, items: { create: (items ?? []).map((it, i) => ({ ...it, sortOrder: i })) } }, include: sectionInclude });
  await audit(req, 'create', 'section', s.id, d);
  res.status(201).json(s);
}));
r.patch('/sections/:id', ah(async (req, res) => {
  const id = idParam(req);
  const { items, ...d } = body(req, sectionSchema.partial());
  const s = await prisma.$transaction(async (tx) => {
    if (items) {
      await tx.homeSectionItem.deleteMany({ where: { sectionId: id } });
      await tx.homeSectionItem.createMany({ data: items.map((it, i) => ({ ...it, sectionId: id, sortOrder: i })) });
    }
    return tx.homeSection.update({ where: { id }, data: d, include: sectionInclude });
  });
  await audit(req, 'update', 'section', id, d);
  res.json(s);
}));
r.delete('/sections/:id', ah(async (req, res) => { await prisma.homeSection.delete({ where: { id: idParam(req) } }); await audit(req, 'delete', 'section', req.params.id); res.status(204).end(); }));
r.put('/sections/order', reorder('homeSection'));

// ── Menú y botones ──
const menuSchema = z.object({ location: z.enum(['HEADER', 'FOOTER']), label: z.string().trim().min(1).max(80), url: link, parentId: z.number().int().positive().nullish(), isButton: z.boolean().optional(), visible: z.boolean().optional(), sortOrder: order });
r.get('/menu', ah(async (_req, res) => res.json(await prisma.menuItem.findMany({ orderBy: [{ location: 'asc' }, { sortOrder: 'asc' }] }))));
r.post('/menu', ah(async (req, res) => { const d = body(req, menuSchema); const m = await prisma.menuItem.create({ data: d }); await audit(req, 'create', 'menu', m.id, d); res.status(201).json(m); }));
r.patch('/menu/:id', ah(async (req, res) => { const d = body(req, menuSchema.partial()); const m = await prisma.menuItem.update({ where: { id: idParam(req) }, data: d }); await audit(req, 'update', 'menu', m.id, d); res.json(m); }));
r.delete('/menu/:id', ah(async (req, res) => { await prisma.menuItem.delete({ where: { id: idParam(req) } }); await audit(req, 'delete', 'menu', req.params.id); res.status(204).end(); }));
r.put('/menu/order', reorder('menuItem'));

// ── Páginas informativas (políticas, cómo comprar...) ──
const pageSchema = z.object({ slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/, 'Solo minúsculas, números y guiones'), title: z.string().trim().min(2).max(150), content: z.string().max(100000).transform(clean), visible: z.boolean().optional() });
r.get('/pages', ah(async (_req, res) => res.json(await prisma.page.findMany({ orderBy: { title: 'asc' } }))));
r.post('/pages', ah(async (req, res) => { const d = body(req, pageSchema); const p = await prisma.page.create({ data: d }); await audit(req, 'create', 'page', p.id); res.status(201).json(p); }));
r.patch('/pages/:id', ah(async (req, res) => { const d = body(req, pageSchema.partial()); const p = await prisma.page.update({ where: { id: idParam(req) }, data: d }); await audit(req, 'update', 'page', p.id); res.json(p); }));
r.delete('/pages/:id', ah(async (req, res) => { await prisma.page.delete({ where: { id: idParam(req) } }); await audit(req, 'delete', 'page', req.params.id); res.status(204).end(); }));

// ── Redes sociales ──
const socialSchema = z.object({ network: z.string().trim().toLowerCase().min(2).max(40), url: z.string().url().max(500).refine((u) => u.startsWith('https://'), 'Usa https'), visible: z.boolean().optional(), sortOrder: order });
r.get('/social', ah(async (_req, res) => res.json(await prisma.socialLink.findMany({ orderBy: { sortOrder: 'asc' } }))));
r.post('/social', ah(async (req, res) => { const d = body(req, socialSchema); const s = await prisma.socialLink.create({ data: d }); await audit(req, 'create', 'social', s.id, d); res.status(201).json(s); }));
r.patch('/social/:id', ah(async (req, res) => { const d = body(req, socialSchema.partial()); const s = await prisma.socialLink.update({ where: { id: idParam(req) }, data: d }); await audit(req, 'update', 'social', s.id, d); res.json(s); }));
r.delete('/social/:id', ah(async (req, res) => { await prisma.socialLink.delete({ where: { id: idParam(req) } }); res.status(204).end(); }));

// ── Configuración general ──
const settingsSchema = z.object({
  expiryAlertDays: z.coerce.number().int().min(1).max(730),
  lowStockDefault: z.coerce.number().int().min(0).max(10000),
  hideExpiredLots: z.boolean(),
  maxImagesPerProduct: z.coerce.number().int().min(1).max(10),
  freeShippingFrom: z.coerce.number().min(0),
  shippingCost: z.coerce.number().min(0),
  pickup: z.object({ enabled: z.boolean(), address: z.string().trim().max(300), hours: z.string().trim().max(200), mapUrl: z.string().trim().max(500).refine((u) => !u || /^https:\/\//i.test(u), 'Usa un enlace https') }),
  productsPerPage: z.coerce.number().int().min(4).max(60),
  announcementBar: z.object({ visible: z.boolean(), text: z.string().max(200) }),
  whatsapp: z.object({ visible: z.boolean(), number: z.string().regex(/^\+?\d{0,15}$/, 'Solo números'), message: z.string().max(300) }),
  bankAccounts: z.array(z.object({ bank: z.string().max(80), accountName: z.string().max(120), accountNumber: z.string().max(40), accountType: z.string().max(40) })).max(10),
  storeName: z.string().min(1).max(80),
}).partial();
r.get('/settings', ah(async (_req, res) => res.json({ values: await getSettings(), defaults: DEFAULT_SETTINGS })));
r.patch('/settings', ah(async (req, res) => {
  const d = body(req, settingsSchema);
  await setSettings(d);
  await audit(req, 'update', 'settings', undefined, d);
  res.json(await getSettings());
}));

// ── Página de mantenimiento ──
const imageUrl = z.string().trim().max(500).refine((u) => u.startsWith('/') || /^https:\/\//i.test(u), 'Imagen inválida');
const maintenanceSchema = z
  .object({
    enabled: z.boolean(),
    title: z.string().trim().min(1, 'Escribe un título').max(120),
    message: z.string().trim().max(1000), // texto plano: la tienda no lo interpreta como HTML
    imageUrl: imageUrl.nullish().or(z.literal('')).transform((v) => v || null),
    returnAt: optDate.transform((v) => (v ? v.toISOString() : null)),
    autoDisable: z.boolean(),
    showContact: z.boolean(),
    allowStaffPreview: z.boolean(),
  })
  .refine((m) => !m.autoDisable || m.returnAt, { message: 'Indica la fecha de regreso para apagarlo automáticamente', path: ['returnAt'] });
r.get('/maintenance', ah(async (_req, res) => {
  const m = await getMaintenance();
  res.json({ ...m, active: isMaintenanceActive(m) });
}));
r.put('/maintenance', ah(async (req, res) => {
  const d = body(req, maintenanceSchema);
  await setSettings({ maintenance: d });
  await audit(req, d.enabled ? 'enable' : 'disable', 'maintenance', undefined, d);
  res.json({ ...d, active: isMaintenanceActive(d) });
}));

export default r;
