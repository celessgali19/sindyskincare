import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { ah } from '../lib/http';
import { getSettings } from '../lib/settings';
import { gtDayStart, stockSummary, todayUTC } from '../services/inventory';

const r = Router();

// Resumen al entrar al panel.
r.get('/', ah(async (req, res) => {
  const s = await getSettings();
  const today = todayUTC();
  const [products, pendingPayments, toDispatch, expiring, expired, variants] = await Promise.all([
    prisma.product.count({ where: { visible: true } }),
    // Los pedidos de la tienda llegan como Pendiente de pago: el comprobante llega por WhatsApp.
    prisma.order.count({ where: { status: { in: ['PENDING_PAYMENT', 'PAYMENT_REPORTED'] } } }),
    prisma.order.count({ where: { status: 'PAID' } }),
    prisma.inventoryLot.count({ where: { quantityOnHand: { gt: 0 }, expiresAt: { gte: today, lte: new Date(today.getTime() + s.expiryAlertDays * 86400000) } } }),
    prisma.inventoryLot.count({ where: { quantityOnHand: { gt: 0 }, expiresAt: { lt: today } } }),
    prisma.productVariant.findMany({ where: { visible: true, product: { visible: true }, kitComponents: { none: {} } }, select: { id: true, lowStockThreshold: true } }),
  ]);
  const stock = await stockSummary(variants.map((v) => v.id));
  const lowStock = variants.filter((v) => stock.get(v.id)!.sellable <= (v.lowStockThreshold ?? s.lowStockDefault)).length;
  // Inicio del mes en hora de Guatemala.
  const monthStart = gtDayStart(`${today.toISOString().slice(0, 7)}-01`);
  const monthWhere = { status: { in: ['DISPATCHED' as const, 'DELIVERED' as const] }, dispatchedAt: { gte: monthStart } };
  const month = req.user!.role === 'ADMIN'
    ? await prisma.order.aggregate({ where: monthWhere, _sum: { total: true }, _count: true })
    : null;
  // Las devoluciones registradas en el pedido restan la venta (con su parte proporcional del cupón).
  const monthReturns = month
    ? (await prisma.orderReturn.findMany({ where: { order: monthWhere }, include: { order: { select: { subtotal: true, discountTotal: true } } } }))
        .reduce((sum, x) => sum + Number(x.amount) * (Number(x.order.subtotal) > 0 ? 1 - Number(x.order.discountTotal) / Number(x.order.subtotal) : 1), 0)
    : 0;
  // Configuración que la tienda necesita para cerrar una venta.
  const warnings: { code: string; message: string; to: string }[] = [];
  if (!s.whatsapp.number) warnings.push({ code: 'whatsapp', message: 'La tienda no tiene número de WhatsApp: al terminar la compra el cliente no puede enviarte su pedido ni su comprobante. Agrégalo en Configuración.', to: '/configuracion' });
  if (!s.bankAccounts.some((b) => b.accountNumber.trim())) warnings.push({ code: 'bank', message: 'No hay cuentas bancarias configuradas: el cliente no sabe a dónde transferir. Agrégalas en Configuración.', to: '/configuracion' });
  res.json({
    warnings,
    products, pendingPayments, toDispatch, expiring, expired, lowStock, expiryAlertDays: s.expiryAlertDays,
    ...(month ? { monthSales: Math.round((Number(month._sum.total ?? 0) - monthReturns) * 100) / 100, monthOrders: month._count } : {}),
  });
}));

export default r;
