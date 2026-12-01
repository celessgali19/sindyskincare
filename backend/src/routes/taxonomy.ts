// Marcas y categorías: CRUD propio. El nombre normalizado evita duplicados
// como "Manchas", "MANCHAS" o "MancHAS".
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ah, badRequest, idParam } from '../lib/http';
import { body } from '../middleware/validate';
import { adminOnly } from '../middleware/auth';
import { normalizeName, slugify } from '../lib/normalize';
import { audit } from '../lib/audit';

const common = {
  name: z.string().trim().min(1).max(120),
  featured: z.boolean().optional(),
  visible: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
};

const brandSchema = z.object({ ...common, origin: z.enum(['WESTERN', 'KOREAN', 'OTHER']).optional(), logoUrl: z.string().url().max(500).nullish() });
const categorySchema = z.object({
  ...common,
  kind: z.enum(['PRODUCT_TYPE', 'SKIN_NEED', 'KITS']).optional(),
  description: z.string().max(5000).nullish(),
  imageUrl: z.string().url().max(500).nullish(),
  parentId: z.coerce.number().int().positive().nullish(),
});

export const brands = Router();
brands.get('/', ah(async (_req, res) => res.json(await prisma.brand.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { _count: { select: { products: true } } } }))));
brands.post('/', adminOnly, ah(async (req, res) => {
  const d = body(req, brandSchema);
  const b = await prisma.brand.create({ data: { ...d, normalizedName: normalizeName(d.name), slug: slugify(d.name) } });
  await audit(req, 'create', 'brand', b.id, d);
  res.status(201).json(b);
}));
brands.patch('/:id', adminOnly, ah(async (req, res) => {
  const id = idParam(req);
  const d = body(req, brandSchema.partial());
  const b = await prisma.brand.update({ where: { id }, data: { ...d, ...(d.name ? { normalizedName: normalizeName(d.name), slug: slugify(d.name) } : {}) } });
  await audit(req, 'update', 'brand', id, d);
  res.json(b);
}));
brands.delete('/:id', adminOnly, ah(async (req, res) => {
  const id = idParam(req);
  await prisma.brand.delete({ where: { id } });
  await audit(req, 'delete', 'brand', id);
  res.status(204).end();
}));

export const categories = Router();
categories.get('/', ah(async (_req, res) => res.json(await prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { _count: { select: { products: true } } } }))));
categories.post('/', adminOnly, ah(async (req, res) => {
  const d = body(req, categorySchema);
  const c = await prisma.category.create({ data: { ...d, normalizedName: normalizeName(d.name), slug: slugify(d.name) } });
  await audit(req, 'create', 'category', c.id, d);
  res.status(201).json(c);
}));
categories.patch('/:id', adminOnly, ah(async (req, res) => {
  const id = idParam(req);
  const d = body(req, categorySchema.partial());
  // Evita ciclos: una categoría no puede quedar dentro de sí misma ni de una de sus subcategorías.
  for (let p = d.parentId ?? null, hops = 0; p != null && hops < 50; hops++) {
    if (p === id) throw badRequest('Una categoría no puede estar dentro de sí misma ni de sus subcategorías');
    p = (await prisma.category.findUnique({ where: { id: p }, select: { parentId: true } }))?.parentId ?? null;
  }
  const c = await prisma.category.update({ where: { id }, data: { ...d, ...(d.name ? { normalizedName: normalizeName(d.name), slug: slugify(d.name) } : {}) } });
  await audit(req, 'update', 'category', id, d);
  res.json(c);
}));
categories.delete('/:id', adminOnly, ah(async (req, res) => {
  const id = idParam(req);
  await prisma.category.delete({ where: { id } });
  await audit(req, 'delete', 'category', id);
  res.status(204).end();
}));
