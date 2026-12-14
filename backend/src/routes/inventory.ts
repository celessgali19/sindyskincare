import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ah, badRequest, HttpError, idParam } from '../lib/http';
import { body, money, optDate, optMoney, pagination, query } from '../middleware/validate';
import { audit } from '../lib/audit';
import { hideCosts } from '../lib/visibility';
import { adjustLot, receiveLot, setLotCost, stockSummary, todayUTC } from '../services/inventory';
import { getSettings } from '../lib/settings';

const r = Router();
const variantSel = { select: { id: true, sku: true, presentation: true, product: { select: { id: true, name: true } } } } as const;

r.get('/lots', ah(async (req, res) => {
  const q = query(req, pagination.extend({ variantId: z.coerce.number().int().optional(), productId: z.coerce.number().int().optional(), withStock: z.enum(['true', 'false']).optional(), withoutCost: z.enum(['true', 'false']).optional() }));
  const where: Prisma.InventoryLotWhereInput = {
    ...(q.variantId ? { variantId: q.variantId } : {}),
    ...(q.productId ? { variant: { productId: q.productId } } : {}),
    ...(q.withStock === 'true' ? { quantityOnHand: { gt: 0 } } : {}),
    // Lotes que entraron sin costo (para completarlos). Solo admin: el operador no ve costos.
    ...(q.withoutCost === 'true' && req.user!.role === 'ADMIN' ? { unitCost: null } : {}),
    ...(q.q ? { OR: [{ lotCode: { contains: q.q } }, { variant: { sku: { contains: q.q } } }, { variant: { product: { name: { contains: q.q } } } }] } : {}),
  };
  const [total, items] = await Promise.all([
    prisma.inventoryLot.count({ where }),
    prisma.inventoryLot.findMany({ where, include: { variant: variantSel, supplier: { select: { id: true, name: true } } }, orderBy: [{ expiresAt: 'asc' }, { id: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
  ]);
  res.json(hideCosts(req, { total, page: q.page, pageSize: q.pageSize, items }));
}));

// Corrige la fecha de vencimiento de un lote ya registrado (null = sin vencimiento)
// y/o registra su costo (solo administradores: el operador no ve costos).
r.patch('/lots/:id', ah(async (req, res) => {
  const id = idParam(req);
  const d = body(req, z.object({ expiresAt: optDate, unitCost: z.preprocess((v) => (v === '' || v === null ? undefined : v), money.optional()), reason: z.string().trim().max(500).nullish() }));
  if (d.expiresAt === undefined && d.unitCost === undefined) throw badRequest('Indica la fecha de vencimiento o el costo');
  if (d.unitCost !== undefined && req.user!.role !== 'ADMIN') throw new HttpError(403, 'Solo un administrador puede registrar costos');
  const before = await prisma.inventoryLot.findUnique({ where: { id }, select: { expiresAt: true, lotCode: true, unitCost: true } });
  if (!before) throw new HttpError(404, 'Lote no encontrado');
  if (d.unitCost !== undefined) {
    const r2 = await setLotCost(id, d.unitCost);
    await audit(req, 'lot-cost', 'lot', id, { lotCode: before.lotCode, from: before.unitCost == null ? null : Number(before.unitCost), to: d.unitCost, filled: { despachos: r2.allocations, movimientos: r2.movements, devoluciones: r2.returns }, reason: d.reason ?? null });
  }
  if (d.expiresAt !== undefined) {
    await prisma.inventoryLot.update({ where: { id }, data: { expiresAt: d.expiresAt } });
    const iso = (v: Date | null) => (v ? v.toISOString().slice(0, 10) : null);
    await audit(req, 'lot-expiry', 'lot', id, { lotCode: before.lotCode, from: iso(before.expiresAt), to: iso(d.expiresAt), reason: d.reason ?? null });
  }
  const lot = await prisma.inventoryLot.findUniqueOrThrow({ where: { id }, include: { variant: variantSel, supplier: { select: { id: true, name: true } } } });
  res.json(hideCosts(req, lot));
}));

// Entrada de inventario (compra): crea un lote.
r.post('/entries', ah(async (req, res) => {
  const d = body(req, z.object({
    variantId: z.coerce.number().int().positive(),
    quantity: z.coerce.number().int().min(1).max(100000),
    unitCost: optMoney, // opcional: vacío = costo pendiente, se registra después en Lotes
    lotCode: z.string().trim().max(64).nullish(),
    expiresAt: optDate,
    supplierId: z.coerce.number().int().positive().nullish(),
    notes: z.string().max(500).nullish(),
  }));
  const lot = await prisma.$transaction((tx) => receiveLot(tx, { ...d, userId: req.user!.id }));
  await audit(req, 'stock-entry', 'lot', lot.id, d);
  res.status(201).json(hideCosts(req, lot));
}));

// Ajuste manual: merma, devolución o corrección por conteo.
r.post('/adjustments', ah(async (req, res) => {
  const d = body(req, z.object({
    lotId: z.coerce.number().int().positive(),
    type: z.enum(['SHRINKAGE', 'CUSTOMER_RETURN', 'COUNT_ADJUSTMENT']),
    quantity: z.coerce.number().int().min(-100000).max(100000),
    reason: z.string().trim().min(3, 'Indica el motivo').max(500),
  }));
  const mv = await prisma.$transaction((tx) => adjustLot(tx, { ...d, userId: req.user!.id }));
  await audit(req, 'stock-adjust', 'lot', d.lotId, d);
  res.status(201).json(hideCosts(req, mv));
}));

r.get('/movements', ah(async (req, res) => {
  const q = query(req, pagination.extend({
    variantId: z.coerce.number().int().optional(),
    type: z.enum(['PURCHASE', 'SHRINKAGE', 'CUSTOMER_RETURN', 'COUNT_ADJUSTMENT', 'DISPATCH']).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  }));
  const where: Prisma.StockMovementWhereInput = {
    ...(q.variantId ? { variantId: q.variantId } : {}),
    ...(q.type ? { type: q.type } : {}),
    ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
    ...(q.q ? { OR: [{ variant: { sku: { contains: q.q } } }, { variant: { product: { name: { contains: q.q } } } }] } : {}),
  };
  const [total, items] = await Promise.all([
    prisma.stockMovement.count({ where }),
    prisma.stockMovement.findMany({ where, include: { variant: variantSel, lot: { select: { lotCode: true } }, user: { select: { name: true } }, order: { select: { number: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
  ]);
  res.json(hideCosts(req, { total, page: q.page, pageSize: q.pageSize, items }));
}));

// Alertas para el tablero: por vencer, vencidos con existencia y stock bajo.
r.get('/alerts', ah(async (req, res) => {
  const s = await getSettings();
  const today = todayUTC();
  const limit = new Date(today.getTime() + s.expiryAlertDays * 86400000);
  const [expiring, expired, variants] = await Promise.all([
    prisma.inventoryLot.findMany({ where: { quantityOnHand: { gt: 0 }, expiresAt: { gte: today, lte: limit } }, include: { variant: variantSel }, orderBy: { expiresAt: 'asc' } }),
    prisma.inventoryLot.findMany({ where: { quantityOnHand: { gt: 0 }, expiresAt: { lt: today } }, include: { variant: variantSel }, orderBy: { expiresAt: 'asc' } }),
    prisma.productVariant.findMany({ where: { visible: true, product: { visible: true }, kitComponents: { none: {} } }, select: { id: true, sku: true, presentation: true, lowStockThreshold: true, product: { select: { id: true, name: true } } } }),
  ]);
  const stock = await stockSummary(variants.map((v) => v.id));
  const lowStock = variants
    .map((v) => ({ ...v, stock: stock.get(v.id)!.sellable, threshold: v.lowStockThreshold ?? s.lowStockDefault }))
    .filter((v) => v.stock <= v.threshold)
    .sort((a, b) => a.stock - b.stock);
  const days = (d: Date | null) => (d ? Math.round((d.getTime() - today.getTime()) / 86400000) : null);
  res.json(hideCosts(req, {
    expiryAlertDays: s.expiryAlertDays,
    expiring: expiring.map((l) => ({ ...l, daysLeft: days(l.expiresAt) })),
    expired: expired.map((l) => ({ ...l, daysLeft: days(l.expiresAt) })),
    lowStock,
  }));
}));

// Proveedores
r.get('/suppliers', ah(async (_req, res) => res.json(await prisma.supplier.findMany({ orderBy: { name: 'asc' } }))));
r.post('/suppliers', ah(async (req, res) => {
  const d = body(req, z.object({ name: z.string().trim().min(2).max(150), phone: z.string().max(40).nullish(), email: z.string().email().nullish().or(z.literal('')).transform((v) => v || null), notes: z.string().max(2000).nullish() }));
  const s = await prisma.supplier.create({ data: d });
  await audit(req, 'create', 'supplier', s.id, d);
  res.status(201).json(s);
}));

export default r;
