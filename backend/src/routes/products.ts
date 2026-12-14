import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ah, badRequest, HttpError, idParam, notFound } from '../lib/http';
import { body, money, pagination, query } from '../middleware/validate';
import { adminOnly } from '../middleware/auth';
import { normalizeSku, slugify } from '../lib/normalize';
import { buildSku, uniqueSku } from '../lib/sku';
import { audit } from '../lib/audit';
import { effectivePrice } from '../lib/pricing';
import { getSettings } from '../lib/settings';
import { stockSummary } from '../services/inventory';
import { buildProductsExport } from '../services/excel';
import { deleteImage, saveImage, sniffImage } from '../services/storage';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 3 } });

const variantSchema = z.object({
  // Vacío = se genera a partir de marca, producto y presentación.
  sku: z.string().trim().max(64).optional().transform((v) => (v ? normalizeSku(v) : undefined)),
  barcode: z.string().trim().max(64).nullish().transform((v) => v || null),
  presentation: z.string().trim().min(1).max(80),
  // Sin productos gratis: el precio de venta debe ser mayor a Q0.
  price: money.refine((n) => n > 0, 'El precio debe ser mayor a Q0'),
  lowStockThreshold: z.coerce.number().int().min(0).max(100000).nullish(),
  visible: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).optional(),
});

const productSchema = z.object({
  name: z.string().trim().min(2).max(200),
  brandId: z.coerce.number().int().positive().nullish(),
  categoryIds: z.array(z.coerce.number().int().positive()).max(20).default([]),
  shortDescription: z.string().max(500).nullish(),
  description: z.string().max(20000).nullish(),
  howToUse: z.string().max(10000).nullish(),
  keyIngredients: z.string().max(10000).nullish(),
  precautions: z.string().max(10000).nullish(),
  isKit: z.boolean().optional(),
  isNew: z.boolean().optional(),
  featured: z.boolean().optional(),
  visible: z.boolean().optional(),
});

async function uniqueSlug(name: string, excludeId?: number) {
  const base = slugify(name);
  for (let i = 0; ; i++) {
    const slug = i ? `${base}-${i + 1}` : base;
    const hit = await prisma.product.findUnique({ where: { slug } });
    if (!hit || hit.id === excludeId) return slug;
  }
}

const skuExists = async (sku: string) => !!(await prisma.productVariant.findUnique({ where: { sku } }));
async function fillSku(brandId: number | null | undefined, name: string, presentation: string, taken: Set<string>) {
  const brand = brandId ? await prisma.brand.findUnique({ where: { id: brandId } }) : null;
  const sku = await uniqueSku(buildSku(brand?.name, name, presentation), skuExists, taken);
  taken.add(sku);
  return sku;
}

const include = {
  brand: { select: { id: true, name: true } },
  categories: { select: { category: { select: { id: true, name: true } } } },
  images: { orderBy: { sortOrder: 'asc' } },
  variants: { orderBy: { sortOrder: 'asc' }, include: { offers: true, kitComponents: { include: { component: { select: { id: true, sku: true, presentation: true, product: { select: { name: true } } } } } } } },
} satisfies Prisma.ProductInclude;

type FullProduct = Prisma.ProductGetPayload<{ include: typeof include }>;

async function present(products: FullProduct[]) {
  const s = await getSettings();
  const stock = await stockSummary(products.flatMap((p) => p.variants.map((v) => v.id)));
  return products.map((p) => ({
    ...p,
    categories: p.categories.map((c) => c.category),
    variants: p.variants.map((v) => {
      const st = stock.get(v.id)!;
      const pr = effectivePrice(v.price, v.offers);
      const threshold = v.lowStockThreshold ?? s.lowStockDefault;
      return { ...v, stock: st, finalPrice: pr.finalPrice, onSale: pr.onSale, lowStock: st.sellable <= threshold, lowStockThresholdEffective: threshold };
    }),
  }));
}

const listFilters = pagination.extend({ brandId: z.coerce.number().int().optional(), categoryId: z.coerce.number().int().optional(), visible: z.enum(['true', 'false']).optional() });
const listWhere = (q: z.infer<typeof listFilters>): Prisma.ProductWhereInput => ({
  ...(q.q ? { OR: [{ name: { contains: q.q } }, { variants: { some: { sku: { contains: q.q } } } }, { variants: { some: { barcode: q.q } } }] } : {}),
  ...(q.brandId ? { brandId: q.brandId } : {}),
  ...(q.categoryId ? { categories: { some: { categoryId: q.categoryId } } } : {}),
  ...(q.visible ? { visible: q.visible === 'true' } : {}),
});

// Descarga en Excel de los productos (con los mismos filtros que la lista), una fila por presentación.
r.get('/export', adminOnly, ah(async (req, res) => {
  const buf = await buildProductsExport(listWhere(query(req, listFilters)));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="productos-${new Date().toISOString().slice(0, 10)}.xlsx"`);
  res.send(buf);
}));

r.get('/', ah(async (req, res) => {
  const q = query(req, listFilters);
  const where = listWhere(q);
  const [total, rows] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({ where, include, orderBy: { updatedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
  ]);
  res.json({ total, page: q.page, pageSize: q.pageSize, items: await present(rows) });
}));

// Sugerencia de SKU para el formulario (editable).
r.get('/sku-suggestion', ah(async (req, res) => {
  const q = query(req, z.object({ brandId: z.coerce.number().int().optional(), name: z.string().trim().min(1).max(200), presentation: z.string().trim().max(80).default('') }));
  res.json({ sku: await fillSku(q.brandId, q.name, q.presentation, new Set()) });
}));

r.get('/:id', ah(async (req, res) => {
  const p = await prisma.product.findUnique({ where: { id: idParam(req) }, include });
  if (!p) throw notFound('Producto');
  res.json((await present([p]))[0]);
}));

r.post('/', adminOnly, ah(async (req, res) => {
  const d = body(req, productSchema.extend({ variants: z.array(variantSchema).min(1, 'Agrega al menos una presentación').max(20) }));
  const { categoryIds, variants, ...data } = d;
  const taken = new Set<string>();
  for (const v of variants) {
    if (v.sku) {
      if (taken.has(v.sku)) throw badRequest(`El SKU ${v.sku} está repetido`);
      taken.add(v.sku);
    }
  }
  for (const v of variants) v.sku ??= await fillSku(d.brandId, d.name, v.presentation, taken);
  const p = await prisma.product.create({
    data: {
      ...data,
      slug: await uniqueSlug(d.name),
      categories: { create: categoryIds.map((categoryId) => ({ categoryId })) },
      variants: { create: variants.map((v, i) => ({ ...v, sku: v.sku!, sortOrder: v.sortOrder ?? i })) },
    },
    include,
  });
  await audit(req, 'create', 'product', p.id, d);
  res.status(201).json((await present([p]))[0]);
}));

r.patch('/:id', adminOnly, ah(async (req, res) => {
  const id = idParam(req);
  const d = body(req, productSchema.partial().extend({ categoryIds: z.array(z.coerce.number().int().positive()).max(20).optional() }));
  const { categoryIds, ...data } = d;
  const p = await prisma.$transaction(async (tx) => {
    if (categoryIds) {
      await tx.productCategory.deleteMany({ where: { productId: id } });
      await tx.productCategory.createMany({ data: categoryIds.map((categoryId) => ({ productId: id, categoryId })) });
    }
    // El enlace (slug) se conserva al renombrar: los enlaces compartidos o guardados siguen funcionando.
    return tx.product.update({ where: { id }, data, include });
  });
  await audit(req, 'update', 'product', id, d);
  res.json((await present([p]))[0]);
}));

// Si ya tiene movimientos o ventas no se borra: se oculta, para conservar el historial.
r.delete('/:id', adminOnly, ah(async (req, res) => {
  const id = idParam(req);
  const used = await prisma.stockMovement.count({ where: { variant: { productId: id } } });
  const ordered = await prisma.orderItem.count({ where: { variant: { productId: id } } });
  if (used || ordered) {
    await prisma.product.update({ where: { id }, data: { visible: false } });
    await audit(req, 'hide', 'product', id);
    return res.json({ hidden: true, message: 'El producto tiene historial; se ocultó en lugar de eliminarse' });
  }
  const images = await prisma.productImage.findMany({ where: { productId: id } });
  await prisma.product.delete({ where: { id } });
  await Promise.all(images.map((i) => deleteImage(i.storageKey)));
  await audit(req, 'delete', 'product', id);
  res.status(204).end();
}));

// ── Presentaciones (variantes) ──
r.post('/:id/variants', adminOnly, ah(async (req, res) => {
  const productId = idParam(req);
  const d = body(req, variantSchema);
  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product) throw notFound('Producto');
  const sku = d.sku ?? (await fillSku(product.brandId, product.name, d.presentation, new Set()));
  const v = await prisma.productVariant.create({ data: { ...d, sku, productId } });
  await audit(req, 'create', 'variant', v.id, d);
  res.status(201).json(v);
}));

r.patch('/variants/:vid', adminOnly, ah(async (req, res) => {
  const id = idParam(req, 'vid');
  const d = body(req, variantSchema.partial());
  const v = await prisma.productVariant.update({ where: { id }, data: d });
  await audit(req, 'update', 'variant', id, d);
  res.json(v);
}));

r.delete('/variants/:vid', adminOnly, ah(async (req, res) => {
  const id = idParam(req, 'vid');
  const v = await prisma.productVariant.findUnique({ where: { id }, include: { _count: { select: { lots: true, orderItems: true } }, product: { include: { _count: { select: { variants: true } } } } } });
  if (!v) throw notFound('Presentación');
  if (v._count.lots || v._count.orderItems) {
    await prisma.productVariant.update({ where: { id }, data: { visible: false } });
    return res.json({ hidden: true, message: 'La presentación tiene historial; se ocultó' });
  }
  if (v.product._count.variants <= 1) throw badRequest('El producto debe tener al menos una presentación');
  await prisma.productVariant.delete({ where: { id } });
  await audit(req, 'delete', 'variant', id);
  res.status(204).end();
}));

// Componentes de un kit: reemplaza la lista completa.
r.put('/variants/:vid/kit', adminOnly, ah(async (req, res) => {
  const id = idParam(req, 'vid');
  const { components } = body(req, z.object({ components: z.array(z.object({ variantId: z.coerce.number().int().positive(), quantity: z.coerce.number().int().min(1).max(100) })).max(30) }));
  if (components.some((c) => c.variantId === id)) throw badRequest('Un kit no puede contenerse a sí mismo');
  const nested = await prisma.kitComponent.count({ where: { kitVariantId: { in: components.map((c) => c.variantId) } } });
  if (nested) throw badRequest('Un componente no puede ser otro kit');
  if (components.length && (await prisma.kitComponent.count({ where: { componentVariantId: id } }))) {
    throw badRequest('Esta presentación ya forma parte de otro kit: no puede ser un kit');
  }
  const found = await prisma.productVariant.count({ where: { id: { in: components.map((c) => c.variantId) } } });
  if (found !== new Set(components.map((c) => c.variantId)).size) throw badRequest('Alguno de los productos del kit no existe');
  await prisma.$transaction([
    prisma.kitComponent.deleteMany({ where: { kitVariantId: id } }),
    prisma.kitComponent.createMany({ data: components.map((c) => ({ kitVariantId: id, componentVariantId: c.variantId, quantity: c.quantity })) }),
  ]);
  await audit(req, 'update-kit', 'variant', id, components);
  res.json({ ok: true });
}));

// ── Imágenes ──
r.post('/:id/images', adminOnly, upload.array('images', 3), ah(async (req, res) => {
  const productId = idParam(req);
  const files = (req.files as Express.Multer.File[]) ?? [];
  if (!files.length) throw badRequest('Adjunta al menos una imagen');
  // Se revisan todas antes de subir nada: si una no es imagen válida, no se sube ninguna.
  if (files.some((f) => !sniffImage(f.buffer))) throw badRequest('Formato de imagen no permitido (usa JPG, PNG o WEBP)');
  const { maxImagesPerProduct } = await getSettings();
  const saved: { key: string }[] = [];
  try {
    const created = await prisma.$transaction(
      async (tx) => {
        // Bloquea el producto: dos subidas a la vez no pueden pasar juntas el límite de imágenes.
        const locked = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM products WHERE id = ${productId} FOR UPDATE`;
        if (!locked.length) throw notFound('Producto');
        const count = await tx.productImage.count({ where: { productId } });
        if (count + files.length > maxImagesPerProduct) throw badRequest(`Máximo ${maxImagesPerProduct} imágenes por producto`);
        const rows = [];
        for (const [i, f] of files.entries()) {
          const s = await saveImage(f.buffer, `products/${productId}`);
          saved.push(s);
          rows.push(await tx.productImage.create({ data: { productId, url: s.url, storageKey: s.key, sortOrder: count + i } }));
        }
        return rows;
      },
      { timeout: 60_000 },
    );
    await audit(req, 'upload-images', 'product', productId, created.map((c) => c.id));
    res.status(201).json(created);
  } catch (e) {
    // Si algo falló a mitad de camino, no deja archivos sueltos en el almacenamiento.
    await Promise.all(saved.map((s) => deleteImage(s.key)));
    if (e instanceof HttpError) throw e;
    throw badRequest((e as Error).message);
  }
}));

r.put('/:id/images/order', adminOnly, ah(async (req, res) => {
  const productId = idParam(req);
  const { ids } = body(req, z.object({ ids: z.array(z.number().int().positive()).max(20) }));
  await prisma.$transaction(ids.map((id, i) => prisma.productImage.updateMany({ where: { id, productId }, data: { sortOrder: i } })));
  res.json({ ok: true });
}));

r.patch('/images/:iid', adminOnly, ah(async (req, res) => {
  const d = body(req, z.object({ alt: z.string().max(200).nullish() }));
  res.json(await prisma.productImage.update({ where: { id: idParam(req, 'iid') }, data: d }));
}));

r.delete('/images/:iid', adminOnly, ah(async (req, res) => {
  const img = await prisma.productImage.delete({ where: { id: idParam(req, 'iid') } });
  await deleteImage(img.storageKey);
  await audit(req, 'delete-image', 'product', img.productId, img.id);
  res.status(204).end();
}));

export default r;
