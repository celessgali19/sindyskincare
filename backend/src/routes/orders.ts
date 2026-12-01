import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ah, badRequest, idParam, notFound } from '../lib/http';
import { body, pagination, query } from '../middleware/validate';
import { audit } from '../lib/audit';
import { hideCosts } from '../lib/visibility';
import { createOrder, phoneEmail } from '../services/orders';
import { getSettings } from '../lib/settings';
import { dispatchOrder, fefoLots, returnOrderItems } from '../services/inventory';

const r = Router();
const STATUSES = ['PENDING_PAYMENT', 'PAYMENT_REPORTED', 'PAID', 'DISPATCHED', 'DELIVERED', 'CANCELLED'] as const;

r.get('/', ah(async (req, res) => {
  const q = query(req, pagination.extend({ status: z.enum(STATUSES).optional() }));
  const where: Prisma.OrderWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.q ? { OR: [{ number: { contains: q.q } }, { customerName: { contains: q.q } }, { customerEmail: { contains: q.q } }, { customerPhone: { contains: q.q } }] } : {}),
  };
  const [total, items, counts] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { _count: { select: { items: true, payments: true } } } }),
    prisma.order.groupBy({ by: ['status'], _count: true }),
  ]);
  res.json({ total, page: q.page, pageSize: q.pageSize, items, counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) });
}));

r.get('/:id', ah(async (req, res) => {
  const order = await prisma.order.findUnique({
    where: { id: idParam(req) },
    include: {
      items: { include: { lots: { include: { lot: { select: { lotCode: true, expiresAt: true } } } }, variant: { include: { kitComponents: { include: { component: { select: { id: true, sku: true, presentation: true, product: { select: { name: true } } } } } } } } } },
      payments: { include: { reviewedBy: { select: { name: true } } }, orderBy: { createdAt: 'desc' } },
      returns: { include: { user: { select: { name: true } } }, orderBy: { createdAt: 'desc' } },
    },
  });
  if (!order) throw notFound('Pedido');
  // Lotes disponibles para elegir al despachar (ordenados: el que vence antes primero).
  const lotOptions: Record<number, unknown[]> = {};
  if (order.status === 'PAID') {
    await prisma.$transaction(async (tx) => {
      for (const it of order.items) {
        const targets = it.variant.kitComponents.length ? it.variant.kitComponents.map((k) => k.componentVariantId) : [it.variantId];
        lotOptions[it.id] = (await Promise.all(targets.map((t) => fefoLots(tx, t)))).flat();
      }
    });
  }
  res.json(hideCosts(req, { ...order, lotOptions }));
}));

// Pedido manual (por ejemplo, ventas por WhatsApp).
r.post('/', ah(async (req, res) => {
  const d = body(req, z.object({
    customerName: z.string().trim().min(2).max(150),
    // Opcional: muchas ventas por WhatsApp no tienen correo; se identifica al cliente por su teléfono.
    customerEmail: z.string().trim().email().max(191).optional().or(z.literal('')).transform((v) => v || undefined),
    customerPhone: z.string().trim().min(8).max(40),
    shippingAddress: z.string().trim().max(500).optional().default(''),
    shippingCity: z.string().trim().max(120).optional().default(''),
    shippingDept: z.string().trim().max(120).optional().default(''),
    notes: z.string().max(1000).nullish(),
    couponCode: z.string().trim().max(40).nullish(),
    pickup: z.boolean().optional(), // recoge en tienda: sin costo de envío
    items: z.array(z.object({ variantId: z.coerce.number().int().positive(), quantity: z.coerce.number().int().min(1).max(999) })).min(1).max(100),
  }).superRefine((o, ctx) => {
    if (o.pickup) return;
    if (o.shippingAddress.length < 5) ctx.addIssue({ code: 'custom', path: ['shippingAddress'], message: 'Escribe la dirección' });
    if (o.shippingCity.length < 2) ctx.addIssue({ code: 'custom', path: ['shippingCity'], message: 'Escribe el municipio' });
    if (o.shippingDept.length < 2) ctx.addIssue({ code: 'custom', path: ['shippingDept'], message: 'Escribe el departamento' });
  }));
  const { pickup: settingsPickup } = await getSettings();
  const order = await createOrder({
    ...d,
    customerEmail: d.customerEmail ?? phoneEmail(d.customerPhone),
    ...(d.pickup ? { shippingDept: 'Recoge en tienda', shippingCity: 'Recoge en tienda', shippingAddress: (settingsPickup.address ? `RECOGE EN TIENDA: ${settingsPickup.address}` : 'RECOGE EN TIENDA').slice(0, 500) } : {}),
  });
  await audit(req, 'create', 'order', order.id, { number: order.number });
  res.status(201).json(order);
}));

// Revisar un reporte de transferencia del cliente.
r.post('/:id/payments/:pid/review', ah(async (req, res) => {
  const id = idParam(req);
  const pid = idParam(req, 'pid');
  const d = body(req, z.object({ approve: z.boolean(), note: z.string().max(500).nullish() }));
  const p = await prisma.paymentReport.findFirst({ where: { id: pid, orderId: id } });
  if (!p) throw notFound('Reporte de pago');
  await prisma.$transaction([
    prisma.paymentReport.update({ where: { id: pid }, data: { status: d.approve ? 'APPROVED' : 'REJECTED', reviewedById: req.user!.id, reviewedAt: new Date(), reviewNote: d.note ?? null } }),
    prisma.order.updateMany({ where: { id, status: { in: ['PENDING_PAYMENT', 'PAYMENT_REPORTED'] } }, data: { status: d.approve ? 'PAID' : 'PENDING_PAYMENT' } }),
  ]);
  await audit(req, d.approve ? 'approve-payment' : 'reject-payment', 'order', id, { pid, note: d.note });
  res.json({ ok: true });
}));

// Confirmar pago sin reporte (el admin verificó la transferencia en el banco).
r.post('/:id/mark-paid', ah(async (req, res) => {
  const id = idParam(req);
  const upd = await prisma.order.updateMany({ where: { id, status: { in: ['PENDING_PAYMENT', 'PAYMENT_REPORTED'] } }, data: { status: 'PAID' } });
  if (!upd.count) throw badRequest('El pedido no está pendiente de pago');
  await audit(req, 'mark-paid', 'order', id);
  res.json({ ok: true });
}));

// Despacho: aquí se descuenta el stock, de los lotes que elija el admin.
r.post('/:id/dispatch', ah(async (req, res) => {
  const id = idParam(req);
  const { allocations } = body(req, z.object({ allocations: z.array(z.object({ orderItemId: z.number().int().positive(), lotId: z.number().int().positive(), quantity: z.number().int().min(1) })).default([]) }));
  const order = await dispatchOrder(id, req.user!.id, allocations);
  await audit(req, 'dispatch', 'order', id, allocations);
  res.json(order);
}));

r.post('/:id/deliver', ah(async (req, res) => {
  const id = idParam(req);
  const upd = await prisma.order.updateMany({ where: { id, status: 'DISPATCHED' }, data: { status: 'DELIVERED' } });
  if (!upd.count) throw badRequest('Solo se marcan como entregados los pedidos despachados');
  await audit(req, 'deliver', 'order', id);
  res.json({ ok: true });
}));

// Devolución del cliente después del despacho: resta la venta y, si aplica, regresa el stock.
r.post('/:id/returns', ah(async (req, res) => {
  const id = idParam(req);
  const d = body(req, z.object({
    items: z.array(z.object({ orderItemId: z.number().int().positive(), quantity: z.number().int().min(0).max(999) })).min(1).max(100),
    restock: z.boolean(),
    reason: z.string().trim().min(3, 'Escribe el motivo').max(400),
  }));
  const created = await returnOrderItems(id, req.user!.id, d);
  await audit(req, 'return', 'order', id, d);
  res.status(201).json(hideCosts(req, created.map((x) => ({ ...x }))));
}));

// Cancelar antes del despacho (después, registra una devolución en el pedido).
r.post('/:id/cancel', ah(async (req, res) => {
  const id = idParam(req);
  const { reason } = body(req, z.object({ reason: z.string().trim().min(3).max(500) }));
  await prisma.$transaction(async (tx) => {
    const o = await tx.order.findUnique({ where: { id } });
    if (!o) throw notFound('Pedido');
    if (!['PENDING_PAYMENT', 'PAYMENT_REPORTED', 'PAID'].includes(o.status)) throw badRequest('Un pedido despachado no se cancela; registra una devolución');
    await tx.order.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date(), notes: [o.notes, `Cancelado: ${reason}`].filter(Boolean).join('\n') } });
    if (o.couponId) await tx.coupon.update({ where: { id: o.couponId }, data: { usesCount: { decrement: 1 } } });
  });
  await audit(req, 'cancel', 'order', id, { reason });
  res.json({ ok: true });
}));

export default r;
