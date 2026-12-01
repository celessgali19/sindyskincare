import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ah, badRequest, idParam, notFound } from '../lib/http';
import { body, money, optDate, optEndDate } from '../middleware/validate';
import { adminOnly } from '../middleware/auth';
import { audit } from '../lib/audit';
import { isOfferActive } from '../lib/pricing';

// ── Ofertas por presentación: precio fijo o porcentaje, con fechas opcionales ──
export const offers = Router();
offers.use(adminOnly);

const offerSchema = z
  .object({
    variantId: z.coerce.number().int().positive(),
    type: z.enum(['FIXED_PRICE', 'PERCENT']),
    value: money,
    startsAt: optDate,
    endsAt: optEndDate,
    active: z.boolean().optional(),
  })
  .refine((o) => o.type !== 'PERCENT' || (o.value > 0 && o.value < 100), { message: 'El porcentaje debe estar entre 1 y 99', path: ['value'] })
  .refine((o) => !o.startsAt || !o.endsAt || o.startsAt < o.endsAt, { message: 'La fecha final debe ser posterior a la inicial', path: ['endsAt'] });

offers.get('/', ah(async (_req, res) => {
  const list = await prisma.offer.findMany({ include: { variant: { select: { id: true, sku: true, presentation: true, price: true, product: { select: { name: true } } } } }, orderBy: { createdAt: 'desc' } });
  res.json(list.map((o) => ({ ...o, current: isOfferActive(o) })));
}));
offers.post('/', ah(async (req, res) => {
  const d = body(req, offerSchema);
  const v = await prisma.productVariant.findUniqueOrThrow({ where: { id: d.variantId } });
  if (d.type === 'FIXED_PRICE' && d.value >= Number(v.price)) throw badRequest('El precio de oferta debe ser menor al precio normal');
  const o = await prisma.offer.create({ data: d });
  await audit(req, 'create', 'offer', o.id, d);
  res.status(201).json(o);
}));
offers.patch('/:id', ah(async (req, res) => {
  const id = idParam(req);
  const d = body(req, z.object({ type: z.enum(['FIXED_PRICE', 'PERCENT']).optional(), value: money.optional(), startsAt: optDate, endsAt: optEndDate, active: z.boolean().optional() }));
  // Se valida la oferta como quedaría: un 100% o un precio fijo mayor al normal no deben colarse al editar.
  const current = await prisma.offer.findUnique({ where: { id }, include: { variant: { select: { price: true } } } });
  if (!current) throw notFound('Oferta');
  const next = { type: d.type ?? current.type, value: d.value ?? Number(current.value), startsAt: d.startsAt !== undefined ? d.startsAt : current.startsAt, endsAt: d.endsAt !== undefined ? d.endsAt : current.endsAt };
  if (next.type === 'PERCENT' && (next.value <= 0 || next.value >= 100)) throw badRequest('El porcentaje debe estar entre 1 y 99');
  if (next.type === 'FIXED_PRICE' && next.value >= Number(current.variant.price)) throw badRequest('El precio de oferta debe ser menor al precio normal');
  if (next.startsAt && next.endsAt && next.startsAt >= next.endsAt) throw badRequest('La fecha final debe ser posterior a la inicial');
  const o = await prisma.offer.update({ where: { id }, data: d });
  await audit(req, 'update', 'offer', id, d);
  res.json(o);
}));
offers.delete('/:id', ah(async (req, res) => {
  const id = idParam(req);
  await prisma.offer.delete({ where: { id } });
  await audit(req, 'delete', 'offer', id);
  res.status(204).end();
}));

// ── Cupones ──
export const coupons = Router();
coupons.use(adminOnly);

const couponSchema = z.object({
  code: z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Solo letras, números, guion y guion bajo').transform((s) => s.toUpperCase()),
  description: z.string().max(255).nullish(),
  type: z.enum(['PERCENT', 'FIXED_AMOUNT']),
  value: money,
  minSubtotal: money.nullish(),
  maxUses: z.coerce.number().int().min(1).nullish(),
  maxUsesPerCustomer: z.coerce.number().int().min(1).nullish(),
  startsAt: optDate,
  endsAt: optEndDate,
  active: z.boolean().optional(),
  showOnSite: z.boolean().optional(),
});

coupons.get('/', ah(async (_req, res) => res.json(await prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } }))));
coupons.post('/', ah(async (req, res) => {
  const d = body(req, couponSchema);
  if (d.type === 'PERCENT' && (d.value <= 0 || d.value >= 100)) throw badRequest('El porcentaje debe estar entre 1 y 99');
  if (d.startsAt && d.endsAt && d.startsAt >= d.endsAt) throw badRequest('La fecha final debe ser posterior a la inicial');
  const c = await prisma.coupon.create({ data: d });
  await audit(req, 'create', 'coupon', c.id, d);
  res.status(201).json(c);
}));
coupons.patch('/:id', ah(async (req, res) => {
  const id = idParam(req);
  const d = body(req, couponSchema.partial());
  const current = await prisma.coupon.findUnique({ where: { id } });
  if (!current) throw notFound('Cupón');
  const next = { type: d.type ?? current.type, value: d.value ?? Number(current.value), startsAt: d.startsAt !== undefined ? d.startsAt : current.startsAt, endsAt: d.endsAt !== undefined ? d.endsAt : current.endsAt };
  if (next.type === 'PERCENT' && (next.value <= 0 || next.value >= 100)) throw badRequest('El porcentaje debe estar entre 1 y 99');
  if (next.startsAt && next.endsAt && next.startsAt >= next.endsAt) throw badRequest('La fecha final debe ser posterior a la inicial');
  const c = await prisma.coupon.update({ where: { id }, data: d });
  await audit(req, 'update', 'coupon', id, d);
  res.json(c);
}));
coupons.delete('/:id', ah(async (req, res) => {
  const id = idParam(req);
  const used = await prisma.order.count({ where: { couponId: id } });
  if (used) {
    await prisma.coupon.update({ where: { id }, data: { active: false } });
    return res.json({ hidden: true, message: 'El cupón ya se usó; se desactivó' });
  }
  await prisma.coupon.delete({ where: { id } });
  await audit(req, 'delete', 'coupon', id);
  res.status(204).end();
}));
