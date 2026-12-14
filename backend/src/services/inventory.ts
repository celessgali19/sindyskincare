// Reglas de inventario. Todo cambio de stock pasa por aquí, dentro de una
// transacción, y deja un StockMovement como registro inmutable.
import { Prisma, type MovementType } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { badRequest, HttpError } from '../lib/http';
import { getSettings } from '../lib/settings';

type Tx = Prisma.TransactionClient;

// Zona horaria del negocio: "hoy" se calcula con el calendario de Guatemala,
// para que un lote que vence hoy siga vendible hasta la medianoche local.
export const BUSINESS_TZ = 'America/Guatemala';

/** Fecha de hoy en Guatemala, expresada como medianoche UTC (igual que las columnas @db.Date). */
export const todayUTC = () => {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return new Date(`${ymd}T00:00:00.000Z`);
};

// Guatemala no tiene horario de verano: siempre UTC-6.
const GT_OFFSET = '-06:00';
/** Inicio del día AAAA-MM-DD en hora de Guatemala (como instante UTC). */
export const gtDayStart = (ymd: string) => new Date(`${ymd}T00:00:00.000${GT_OFFSET}`);
/** Fin del día AAAA-MM-DD en hora de Guatemala (como instante UTC). */
export const gtDayEnd = (ymd: string) => new Date(`${ymd}T23:59:59.999${GT_OFFSET}`);
/** Día AAAA-MM-DD en Guatemala de un instante. */
export const gtDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** Lotes que cuentan como vendibles (excluye vencidos si así está configurado). */
export async function sellableLotFilter(): Promise<Prisma.InventoryLotWhereInput> {
  const s = await getSettings();
  return s.hideExpiredLots ? { OR: [{ expiresAt: null }, { expiresAt: { gte: todayUTC() } }] } : {};
}

type Db = Tx | typeof prisma;

/**
 * Unidades apartadas por pedidos que aún no se despachan. Un kit pedido aparta
 * las unidades de cada uno de sus componentes (es lo que se descuenta al despachar).
 */
async function committedByVariant(variantIds: number[], tx: Db = prisma) {
  const pending = { order: { status: { in: ['PENDING_PAYMENT', 'PAYMENT_REPORTED', 'PAID'] } } } satisfies Prisma.OrderItemWhereInput;
  const [own, kits] = await Promise.all([
    tx.orderItem.groupBy({ by: ['variantId'], where: { variantId: { in: variantIds }, ...pending }, _sum: { quantity: true } }),
    // Pedidos de kits que contienen alguna de estas variantes.
    tx.orderItem.findMany({
      where: { ...pending, variant: { kitComponents: { some: { componentVariantId: { in: variantIds } } } } },
      select: { quantity: true, variant: { select: { kitComponents: { where: { componentVariantId: { in: variantIds } }, select: { componentVariantId: true, quantity: true } } } } },
    }),
  ]);
  const out = new Map(own.map((r) => [r.variantId, r._sum.quantity ?? 0]));
  for (const it of kits) {
    for (const k of it.variant.kitComponents) out.set(k.componentVariantId, (out.get(k.componentVariantId) ?? 0) + k.quantity * it.quantity);
  }
  return out;
}

/** Stock por variante: en bodega, vendible (sin vencidos), comprometido y disponible. */
export async function stockSummary(variantIds: number[], tx: Db = prisma) {
  if (!variantIds.length) return new Map<number, { onHand: number; sellable: number; committed: number; available: number }>();
  const sellable = await sellableLotFilter();
  const [all, sell, committed] = await Promise.all([
    tx.inventoryLot.groupBy({ by: ['variantId'], where: { variantId: { in: variantIds } }, _sum: { quantityOnHand: true } }),
    tx.inventoryLot.groupBy({ by: ['variantId'], where: { variantId: { in: variantIds }, ...sellable }, _sum: { quantityOnHand: true } }),
    committedByVariant(variantIds, tx),
  ]);
  const allM = new Map(all.map((r) => [r.variantId, r._sum.quantityOnHand ?? 0]));
  const sellM = new Map(sell.map((r) => [r.variantId, r._sum.quantityOnHand ?? 0]));
  const out = new Map<number, { onHand: number; sellable: number; committed: number; available: number }>();
  for (const id of variantIds) {
    const onHand = allM.get(id) ?? 0;
    const s = sellM.get(id) ?? 0;
    const c = committed.get(id) ?? 0;
    out.set(id, { onHand, sellable: s, committed: c, available: Math.max(0, s - c) });
  }
  return out;
}

export interface NewLotInput {
  variantId: number;
  quantity: number;
  /** null = costo aún desconocido: el lote entra igual y el costo se completa después (setLotCost). */
  unitCost: number | null;
  lotCode?: string | null;
  expiresAt?: Date | null;
  supplierId?: number | null;
  notes?: string | null;
  userId: number;
  importBatchId?: number;
}

/** Entrada por compra: crea un lote con su costo (opcional) y vencimiento. */
export async function receiveLot(tx: Tx, i: NewLotInput) {
  if (i.quantity <= 0) throw badRequest('La cantidad debe ser mayor a cero');
  const variant = await tx.productVariant.findUnique({ where: { id: i.variantId }, select: { _count: { select: { kitComponents: true } } } });
  if (!variant) throw new HttpError(404, 'Presentación no encontrada');
  // El stock de un kit sale de sus componentes: un lote propio nunca se usaría.
  if (variant._count.kitComponents) throw badRequest('Un kit no lleva inventario propio: registra la entrada de cada producto que lo forma');
  const lotCode = i.lotCode?.trim() || `AUTO-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const existing = await tx.inventoryLot.findUnique({ where: { variantId_lotCode: { variantId: i.variantId, lotCode } } });
  if (existing) throw badRequest(`El lote ${lotCode} ya existe para esta presentación`);
  const lot = await tx.inventoryLot.create({
    data: {
      variantId: i.variantId,
      lotCode,
      unitCost: i.unitCost ?? null,
      quantityReceived: i.quantity,
      quantityOnHand: i.quantity,
      expiresAt: i.expiresAt ?? null,
      supplierId: i.supplierId ?? null,
      notes: i.notes ?? null,
    },
  });
  await tx.stockMovement.create({
    data: { variantId: i.variantId, lotId: lot.id, type: 'PURCHASE', quantity: i.quantity, unitCost: i.unitCost ?? null, userId: i.userId, importBatchId: i.importBatchId, reason: i.notes ?? null },
  });
  return lot;
}

const SIGN: Record<Exclude<MovementType, 'PURCHASE' | 'DISPATCH'>, 1 | -1 | 0> = {
  SHRINKAGE: -1,
  CUSTOMER_RETURN: 1,
  COUNT_ADJUSTMENT: 0, // puede ser + o -
};

/** Ajuste manual sobre un lote existente (merma, devolución o conteo). */
export async function adjustLot(
  tx: Tx,
  i: { lotId: number; type: 'SHRINKAGE' | 'CUSTOMER_RETURN' | 'COUNT_ADJUSTMENT'; quantity: number; reason: string; userId: number },
) {
  if (!Number.isInteger(i.quantity) || i.quantity === 0) throw badRequest('La cantidad no puede ser cero');
  const sign = SIGN[i.type];
  const delta = sign === 0 ? i.quantity : sign * Math.abs(i.quantity);
  const lot = await tx.inventoryLot.findUnique({ where: { id: i.lotId } });
  if (!lot) throw new HttpError(404, 'Lote no encontrado');
  if (i.type === 'CUSTOMER_RETURN') {
    // Solo regresa al lote lo que salió de él en pedidos (menos lo ya devuelto).
    const mv = await tx.stockMovement.groupBy({ by: ['type'], where: { lotId: lot.id, type: { in: ['DISPATCH', 'CUSTOMER_RETURN'] } }, _sum: { quantity: true } });
    const out = -(mv.find((m) => m.type === 'DISPATCH')?._sum.quantity ?? 0);
    const back = mv.find((m) => m.type === 'CUSTOMER_RETURN')?._sum.quantity ?? 0;
    if (delta > out - back) throw badRequest(`Del lote ${lot.lotCode} se han despachado ${out} y devuelto ${back}: no se pueden devolver ${delta}`);
  }
  // Actualización condicional: evita dejar el lote en negativo aunque haya dos ajustes a la vez.
  const res = await tx.inventoryLot.updateMany({ where: { id: lot.id, quantityOnHand: { gte: -delta } }, data: { quantityOnHand: { increment: delta } } });
  if (res.count === 0) throw badRequest(`El lote ${lot.lotCode} solo tiene ${lot.quantityOnHand} unidades`);
  return tx.stockMovement.create({
    data: { variantId: lot.variantId, lotId: lot.id, type: i.type, quantity: delta, unitCost: lot.unitCost, reason: i.reason, userId: i.userId },
  });
}

/** Lotes con existencia ordenados por vencimiento (el que vence antes, primero). */
export async function fefoLots(tx: Tx, variantId: number) {
  const sellable = await sellableLotFilter();
  const lots = await tx.inventoryLot.findMany({ where: { variantId, quantityOnHand: { gt: 0 }, ...sellable }, orderBy: [{ receivedAt: 'asc' }] });
  return lots.sort((a, b) => (a.expiresAt?.getTime() ?? Infinity) - (b.expiresAt?.getTime() ?? Infinity));
}

export interface Allocation {
  orderItemId: number;
  lotId: number;
  quantity: number;
}

/**
 * Despacho manual: descuenta el stock de los lotes elegidos por el administrador.
 * Si no elige, se sugiere el que vence antes. Los kits descuentan sus componentes.
 */
export async function dispatchOrder(orderId: number, userId: number, chosen: Allocation[] = []) {
  return prisma.$transaction(async (tx) => {
    // Cambio de estado atómico: si dos personas despachan a la vez, solo una pasa.
    const claimed = await tx.order.updateMany({ where: { id: orderId, status: 'PAID' }, data: { status: 'DISPATCHED', dispatchedAt: new Date() } });
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: { include: { variant: { include: { kitComponents: true } } } } },
    });
    if (!order) throw new HttpError(404, 'Pedido no encontrado');
    if (!claimed.count) throw badRequest(['DISPATCHED', 'DELIVERED'].includes(order.status) ? 'Este pedido ya fue despachado' : 'Solo se despachan pedidos con pago confirmado');

    for (const item of order.items) {
      // Necesidades por variante: la propia o la de cada componente del kit.
      const needs = item.variant.kitComponents.length
        ? item.variant.kitComponents.map((k) => ({ variantId: k.componentVariantId, qty: k.quantity * item.quantity }))
        : [{ variantId: item.variantId, qty: item.quantity }];

      for (const need of needs) {
        let remaining = need.qty;
        const picks: { lotId: number; quantity: number }[] = [];
        const taken = (lotId: number) => picks.filter((p) => p.lotId === lotId).reduce((s, p) => s + p.quantity, 0);
        for (const c of chosen.filter((a) => a.orderItemId === item.id)) {
          const lot = await tx.inventoryLot.findUnique({ where: { id: c.lotId } });
          if (lot?.variantId === need.variantId && remaining > 0) {
            // Lo que el lote elegido no alcance se completa con el que vence antes.
            const q = Math.min(c.quantity, remaining, lot.quantityOnHand - taken(lot.id));
            if (q > 0) {
              picks.push({ lotId: c.lotId, quantity: q });
              remaining -= q;
            }
          }
        }
        if (remaining > 0) {
          for (const lot of await fefoLots(tx, need.variantId)) {
            if (remaining <= 0) break;
            const q = Math.min(lot.quantityOnHand - taken(lot.id), remaining);
            if (q > 0) {
              picks.push({ lotId: lot.id, quantity: q });
              remaining -= q;
            }
          }
        }
        if (remaining > 0) throw badRequest(`No hay stock suficiente de ${item.sku} para despachar`);

        for (const p of picks) {
          const upd = await tx.inventoryLot.updateMany({ where: { id: p.lotId, quantityOnHand: { gte: p.quantity } }, data: { quantityOnHand: { decrement: p.quantity } } });
          if (upd.count === 0) throw badRequest(`El lote elegido para ${item.sku} ya no tiene existencia suficiente`);
          const lot = await tx.inventoryLot.findUniqueOrThrow({ where: { id: p.lotId } });
          await tx.orderItemLot.create({ data: { orderItemId: item.id, lotId: p.lotId, quantity: p.quantity, unitCost: lot.unitCost } });
          await tx.stockMovement.create({
            data: { variantId: need.variantId, lotId: p.lotId, type: 'DISPATCH', quantity: -p.quantity, unitCost: lot.unitCost, userId, orderId, reason: `Pedido ${order.number}` },
          });
        }
      }
    }
    return order;
  });
}

export interface ReturnLine {
  orderItemId: number;
  quantity: number;
}

/**
 * Devolución de cliente registrada desde el pedido. Resta la venta en los reportes y, si el
 * producto regresa en buen estado (restock), lo devuelve a los mismos lotes de donde salió.
 * Los kits regresan sus componentes.
 */
export async function returnOrderItems(orderId: number, userId: number, i: { items: ReturnLine[]; restock: boolean; reason: string }) {
  return prisma.$transaction(async (tx) => {
    // Bloquea el pedido para que dos devoluciones simultáneas no devuelvan de más.
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: { include: { lots: { include: { lot: { select: { variantId: true, lotCode: true } } } }, returns: { select: { quantity: true } }, variant: { include: { kitComponents: true } } } } },
    });
    if (!order) throw new HttpError(404, 'Pedido no encontrado');
    if (!['DISPATCHED', 'DELIVERED'].includes(order.status)) throw badRequest('Solo se registran devoluciones de pedidos despachados o entregados');
    const lines = i.items.filter((l) => l.quantity > 0);
    if (!lines.length) throw badRequest('Indica cuántas unidades devuelve');
    const created = [];
    for (const line of lines) {
      const item = order.items.find((it) => it.id === line.orderItemId);
      if (!item) throw badRequest('Ese producto no pertenece al pedido');
      const returned = (await tx.orderReturn.aggregate({ where: { orderItemId: item.id }, _sum: { quantity: true } }))._sum.quantity ?? 0;
      if (line.quantity > item.quantity - returned) {
        throw badRequest(`De ${item.productName} (${item.presentation}) se vendieron ${item.quantity} y ya se devolvieron ${returned}: no se pueden devolver ${line.quantity}`);
      }
      const needs = item.variant.kitComponents.length
        ? item.variant.kitComponents.map((k) => ({ variantId: k.componentVariantId, qty: k.quantity * line.quantity }))
        : [{ variantId: item.variantId, qty: line.quantity }];
      // null si alguna unidad salió de un lote sin costo: el reporte la muestra como "sin costo", no como Q0.
      let cost: number | null = 0;
      for (const need of needs) {
        let remaining = need.qty;
        // El último lote usado primero: así regresan antes las unidades más recientes.
        for (const l of [...item.lots].reverse().filter((x) => x.lot.variantId === need.variantId)) {
          if (remaining <= 0) break;
          const fresh = await tx.orderItemLot.findUniqueOrThrow({ where: { id: l.id } });
          const q = Math.min(fresh.quantity - fresh.returnedQty, remaining);
          if (q <= 0) continue;
          remaining -= q;
          cost = cost == null || l.unitCost == null ? null : cost + q * Number(l.unitCost);
          await tx.orderItemLot.update({ where: { id: l.id }, data: { returnedQty: { increment: q } } });
          if (i.restock) {
            await tx.inventoryLot.update({ where: { id: l.lotId }, data: { quantityOnHand: { increment: q } } });
            await tx.stockMovement.create({
              data: { variantId: need.variantId, lotId: l.lotId, type: 'CUSTOMER_RETURN', quantity: q, unitCost: l.unitCost, userId, orderId, reason: `Devolución pedido ${order.number}: ${i.reason}`.slice(0, 500) },
            });
          }
        }
        if (remaining > 0) throw badRequest(`No se encontraron los lotes despachados de ${item.sku}`);
      }
      created.push(
        await tx.orderReturn.create({
          data: { orderId, orderItemId: item.id, quantity: line.quantity, amount: Math.round(line.quantity * Number(item.unitPrice) * 100) / 100, cost: cost == null ? null : Math.round(cost * 100) / 100, restock: i.restock, reason: i.reason, userId },
        }),
      );
    }
    return created;
  });
}

/**
 * Registra o corrige el costo de un lote. Las salidas que se hicieron mientras el lote no tenía costo
 * (despachos, mermas, ajustes y devoluciones con costo vacío) toman este costo, para que los reportes
 * de ganancia ya las incluyan. Lo que ya tenía costo no se toca.
 */
export async function setLotCost(lotId: number, unitCost: number) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.inventoryLot.findUnique({ where: { id: lotId }, select: { unitCost: true, lotCode: true } });
    if (!before) throw new HttpError(404, 'Lote no encontrado');
    await tx.inventoryLot.update({ where: { id: lotId }, data: { unitCost } });
    const allocations = await tx.orderItemLot.updateMany({ where: { lotId, unitCost: null }, data: { unitCost } });
    const movements = await tx.stockMovement.updateMany({ where: { lotId, unitCost: null }, data: { unitCost } });
    // Devoluciones sin costo de artículos que salieron de este lote: se recalculan si ya todos sus lotes tienen costo.
    const returns = await tx.orderReturn.findMany({ where: { cost: null, orderItem: { lots: { some: { lotId } } } }, include: { orderItem: { include: { lots: true } } } });
    let fixedReturns = 0;
    for (const r of returns) {
      const lots = r.orderItem.lots;
      if (lots.some((l) => l.unitCost == null)) continue;
      // Costo promedio por unidad vendida del artículo (exacto cuando salió de un solo lote, que es lo usual).
      const perSoldUnit = lots.reduce((s, l) => s + l.quantity * Number(l.unitCost), 0) / r.orderItem.quantity;
      await tx.orderReturn.update({ where: { id: r.id }, data: { cost: Math.round(perSoldUnit * r.quantity * 100) / 100 } });
      fixedReturns++;
    }
    return { before, allocations: allocations.count, movements: movements.count, returns: fixedReturns };
  });
}
