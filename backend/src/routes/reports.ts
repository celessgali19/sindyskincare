// Reportes. La venta se reconoce al despachar (cuando sale el stock y se conoce el costo real del lote).
// Las devoluciones registradas en el pedido restan la venta en el mismo periodo del despacho. Si el
// producto regresó al inventario también se resta su costo; si no, el costo queda como pérdida.
// Costo opcional: un lote puede no tener costo todavía. Esas unidades NO se cuentan como Q0: el costo
// mostrado es el de las unidades con costo conocido, se informa cuántas faltan ("unitsWithoutCost") y la
// ganancia/margen queda en null (pendiente) mientras falte algún costo, para no inflarla.
import { Router, type Response } from 'express';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ah } from '../lib/http';
import { query } from '../middleware/validate';
import { adminOnly } from '../middleware/auth';
import { gtDay, gtDayEnd, gtDayStart, todayUTC } from '../services/inventory';
import { getSettings } from '../lib/settings';

const r = Router();
r.use(adminOnly);

// Fechas del filtro como días del calendario de Guatemala (AAAA-MM-DD).
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa AAAA-MM-DD').optional();
const range = z.object({
  from: ymd,
  to: ymd,
  format: z.enum(['json', 'xlsx']).default('json'),
});
/** Mismo filtro, pero avisando si "desde" es posterior a "hasta" (antes devolvía un reporte vacío). */
const checkedRange = range.refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'La fecha "desde" debe ser anterior o igual a "hasta"', path: ['to'] });
const round = (n: number) => Math.round(n * 100) / 100;
const roundOrNull = (n: number | null) => (n == null ? null : round(n));
/** Costo de unas asignaciones a lotes, o null si alguna no tiene costo. */
const lotsCost = (lots: { quantity: number; unitCost: unknown }[]) =>
  lots.some((l) => l.unitCost == null) ? null : lots.reduce((s, l) => s + l.quantity * Number(l.unitCost), 0);

async function sendXlsx(res: Response, name: string, columns: { header: string; key: string; width?: number }[], rows: Record<string, unknown>[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(name.slice(0, 30));
  ws.columns = columns.map((c) => ({ width: 16, ...c }));
  ws.getRow(1).font = { bold: true };
  rows.forEach((row) => ws.addRow(row));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
  res.send(Buffer.from(await wb.xlsx.writeBuffer()));
}

/** Periodo del reporte: días completos en hora de Guatemala (por defecto, los últimos 30 días). */
function period(from?: string, to?: string) {
  const end = to ? gtDayEnd(to) : new Date();
  const start = from ? gtDayStart(from) : new Date(end.getTime() - 30 * 86400000);
  return { start, end };
}

// Ventas y ganancia por producto.
r.get('/sales', ah(async (req, res) => {
  const q = query(req, checkedRange);
  const { start, end } = period(q.from, q.to);
  const orders = await prisma.order.findMany({
    where: { status: { in: ['DISPATCHED', 'DELIVERED'] }, dispatchedAt: { gte: start, lte: end } },
    include: { items: { include: { lots: true, returns: true } } },
  });
  const byVariant = new Map<string, { sku: string; product: string; presentation: string; units: number; revenue: number; cost: number; unitsWithoutCost: number }>();
  let revenue = 0, cost = 0, discounts = 0, shipping = 0, returned = 0, unitsWithoutCost = 0;
  for (const o of orders) {
    discounts += Number(o.discountTotal);
    shipping += Number(o.shippingTotal);
    const couponShare = Number(o.subtotal) > 0 ? Number(o.discountTotal) / Number(o.subtotal) : 0;
    for (const it of o.items) {
      // Si algún lote del artículo no tiene costo, sus unidades quedan "sin costo" (no suman Q0).
      const c = lotsCost(it.lots);
      const row = byVariant.get(it.sku) ?? { sku: it.sku, product: it.productName, presentation: it.presentation, units: 0, revenue: 0, cost: 0, unitsWithoutCost: 0 };
      row.units += it.quantity;
      row.revenue += Number(it.lineTotal);
      byVariant.set(it.sku, row);
      revenue += Number(it.lineTotal);
      let missing = c == null ? it.quantity : 0;
      if (c != null) {
        row.cost += c;
        cost += c;
      }
      for (const ret of it.returns) {
        row.units -= ret.quantity;
        row.revenue -= Number(ret.amount);
        revenue -= Number(ret.amount);
        discounts -= Number(ret.amount) * couponShare;
        returned += Number(ret.amount) * (1 - couponShare);
        if (c == null) {
          missing -= ret.quantity; // devueltas: ya no cuentan como vendidas sin costo
        } else if (ret.restock) {
          if (ret.cost == null) missing += ret.quantity; // no se sabe cuánto costo regresó
          else {
            row.cost -= Number(ret.cost);
            cost -= Number(ret.cost);
          }
        }
      }
      missing = Math.max(0, missing);
      row.unitsWithoutCost += missing;
      unitsWithoutCost += missing;
    }
  }
  const rows = [...byVariant.values()]
    .map((x) => {
      const complete = x.unitsWithoutCost === 0;
      return {
        sku: x.sku, product: x.product, presentation: x.presentation, units: x.units, revenue: round(x.revenue),
        cost: round(x.cost),
        profit: complete ? round(x.revenue - x.cost) : null,
        margin: complete ? (x.revenue ? round(((x.revenue - x.cost) / x.revenue) * 100) : 0) : null,
        unitsWithoutCost: x.unitsWithoutCost,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);
  if (q.format === 'xlsx') {
    return sendXlsx(res, 'ventas', [
      { header: 'SKU', key: 'sku' }, { header: 'Producto', key: 'product', width: 36 }, { header: 'Presentación', key: 'presentation' },
      { header: 'Unidades', key: 'units' }, { header: 'Ventas (Q)', key: 'revenue' }, { header: 'Costo (Q)', key: 'cost' }, { header: 'Ganancia (Q)', key: 'profit' }, { header: 'Margen %', key: 'margin' },
      { header: 'Unidades sin costo', key: 'unitsWithoutCost', width: 18 },
    ], rows);
  }
  res.json({
    from: start, to: end,
    summary: { orders: orders.length, units: rows.reduce((s, x) => s + x.units, 0), revenue: round(revenue), discounts: round(discounts), netRevenue: round(revenue - discounts), cost: round(cost), grossProfit: unitsWithoutCost ? null : round(revenue - discounts - cost), unitsWithoutCost, shipping: round(shipping), returned: round(returned) },
    rows,
  });
}));

// Ventas por día (para la gráfica del tablero).
r.get('/sales-by-day', ah(async (req, res) => {
  const q = query(req, checkedRange);
  const { start, end } = period(q.from, q.to);
  const orders = await prisma.order.findMany({ where: { status: { in: ['DISPATCHED', 'DELIVERED'] }, dispatchedAt: { gte: start, lte: end } }, include: { items: { include: { lots: true } }, returns: true } });
  const days = new Map<string, { day: string; revenue: number; profit: number | null; orders: number }>();
  for (const o of orders) {
    const day = gtDay(o.dispatchedAt!);
    const row = days.get(day) ?? { day, revenue: 0, profit: 0, orders: 0 };
    const couponShare = Number(o.subtotal) > 0 ? Number(o.discountTotal) / Number(o.subtotal) : 0;
    const rev = Number(o.subtotal) - Number(o.discountTotal) - o.returns.reduce((s, x) => s + Number(x.amount) * (1 - couponShare), 0);
    // Día con alguna venta sin costo: la ganancia queda pendiente (null) en vez de inflarse.
    const sold = lotsCost(o.items.flatMap((i) => i.lots));
    const back = o.returns.some((x) => x.restock && x.cost == null) ? null : o.returns.reduce((s, x) => s + (x.restock ? Number(x.cost) : 0), 0);
    row.revenue = round(row.revenue + rev);
    row.profit = row.profit == null || sold == null || back == null ? null : round(row.profit + rev - (sold - back));
    row.orders++;
    days.set(day, row);
  }
  res.json([...days.values()].sort((a, b) => a.day.localeCompare(b.day)));
}));

// Productos por vencer (incluye vencidos con existencia).
r.get('/expiring', ah(async (req, res) => {
  const q = query(req, range.extend({ days: z.coerce.number().int().min(1).max(730).optional() }));
  const days = q.days ?? (await getSettings()).expiryAlertDays;
  const today = todayUTC();
  const lots = await prisma.inventoryLot.findMany({
    where: { quantityOnHand: { gt: 0 }, expiresAt: { lte: new Date(today.getTime() + days * 86400000) } },
    include: { variant: { select: { sku: true, presentation: true, product: { select: { name: true } } } } },
    orderBy: { expiresAt: 'asc' },
  });
  const rows = lots.map((l) => ({
    sku: l.variant.sku, product: l.variant.product.name, presentation: l.variant.presentation, lot: l.lotCode,
    expiresAt: l.expiresAt!.toISOString().slice(0, 10), daysLeft: Math.round((l.expiresAt!.getTime() - today.getTime()) / 86400000),
    units: l.quantityOnHand, costAtRisk: l.unitCost == null ? null : round(l.quantityOnHand * Number(l.unitCost)),
  }));
  if (q.format === 'xlsx') {
    return sendXlsx(res, 'por-vencer', [
      { header: 'SKU', key: 'sku' }, { header: 'Producto', key: 'product', width: 36 }, { header: 'Presentación', key: 'presentation' }, { header: 'Lote', key: 'lot' },
      { header: 'Vence', key: 'expiresAt' }, { header: 'Días', key: 'daysLeft' }, { header: 'Unidades', key: 'units' }, { header: 'Costo en riesgo (Q)', key: 'costAtRisk', width: 20 },
    ], rows);
  }
  res.json({ days, rows, totalCostAtRisk: round(rows.reduce((s, x) => s + (x.costAtRisk ?? 0), 0)), unitsWithoutCost: rows.reduce((s, x) => s + (x.costAtRisk == null ? x.units : 0), 0) });
}));

// Valor del inventario a costo y a precio de venta.
r.get('/inventory-value', ah(async (req, res) => {
  const q = query(req, range);
  const variants = await prisma.productVariant.findMany({ include: { product: { select: { name: true } }, lots: { where: { quantityOnHand: { gt: 0 } } } } });
  const rows = variants
    .map((v) => {
      const units = v.lots.reduce((s, l) => s + l.quantityOnHand, 0);
      const known = v.lots.filter((l) => l.unitCost != null);
      const unitsWithoutCost = units - known.reduce((s, l) => s + l.quantityOnHand, 0);
      // Valor a costo de las unidades con costo conocido; null si ninguna lo tiene.
      const cost = known.length ? known.reduce((s, l) => s + l.quantityOnHand * Number(l.unitCost), 0) : null;
      return { sku: v.sku, product: v.product.name, presentation: v.presentation, units, costValue: roundOrNull(cost), unitsWithoutCost, retailValue: round(units * Number(v.price)) };
    })
    .filter((x) => x.units > 0)
    .sort((a, b) => (b.costValue ?? -1) - (a.costValue ?? -1));
  if (q.format === 'xlsx') {
    return sendXlsx(res, 'valor-inventario', [
      { header: 'SKU', key: 'sku' }, { header: 'Producto', key: 'product', width: 36 }, { header: 'Presentación', key: 'presentation' }, { header: 'Unidades', key: 'units' },
      { header: 'Valor a costo (Q)', key: 'costValue', width: 18 }, { header: 'Valor a precio de venta (Q)', key: 'retailValue', width: 24 },
      { header: 'Unidades sin costo', key: 'unitsWithoutCost', width: 18 },
    ], rows);
  }
  res.json({ rows, totals: { units: rows.reduce((s, x) => s + x.units, 0), costValue: round(rows.reduce((s, x) => s + (x.costValue ?? 0), 0)), unitsWithoutCost: rows.reduce((s, x) => s + x.unitsWithoutCost, 0), retailValue: round(rows.reduce((s, x) => s + x.retailValue, 0)) } });
}));

// Mermas del periodo.
r.get('/shrinkage', ah(async (req, res) => {
  const q = query(req, checkedRange);
  const { start, end } = period(q.from, q.to);
  const mv = await prisma.stockMovement.findMany({ where: { type: 'SHRINKAGE', createdAt: { gte: start, lte: end } }, include: { variant: { select: { sku: true, presentation: true, product: { select: { name: true } } } }, lot: { select: { lotCode: true } }, user: { select: { name: true } } }, orderBy: { createdAt: 'desc' } });
  const rows = mv.map((m) => ({ date: m.createdAt.toISOString().slice(0, 10), sku: m.variant.sku, product: m.variant.product.name, presentation: m.variant.presentation, lot: m.lot.lotCode, units: -m.quantity, cost: m.unitCost == null ? null : round(-m.quantity * Number(m.unitCost)), reason: m.reason, user: m.user.name }));
  if (q.format === 'xlsx') {
    return sendXlsx(res, 'mermas', [
      { header: 'Fecha', key: 'date' }, { header: 'SKU', key: 'sku' }, { header: 'Producto', key: 'product', width: 36 }, { header: 'Lote', key: 'lot' },
      { header: 'Unidades', key: 'units' }, { header: 'Costo (Q)', key: 'cost' }, { header: 'Motivo', key: 'reason', width: 30 }, { header: 'Usuario', key: 'user' },
    ], rows);
  }
  res.json({ rows, totalCost: round(rows.reduce((s, x) => s + (x.cost ?? 0), 0)), unitsWithoutCost: rows.reduce((s, x) => s + (x.cost == null ? x.units : 0), 0) });
}));

export default r;
