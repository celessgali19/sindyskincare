import crypto from 'node:crypto';
import { Prisma, type Coupon } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { badRequest } from '../lib/http';
import { effectivePrice } from '../lib/pricing';
import { getSettings } from '../lib/settings';
import { stockSummary } from './inventory';
import { sellableVariant, visibleProduct } from './catalog';

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

/** Valida un cupón y devuelve el descuento aplicable al subtotal. */
export async function evaluateCoupon(code: string, subtotal: Prisma.Decimal, email?: string) {
  const coupon = await prisma.coupon.findUnique({ where: { code: code.trim().toUpperCase() } });
  const now = new Date();
  const fail = (m: string) => {
    throw badRequest(m);
  };
  if (!coupon || !coupon.active) fail('Cupón no válido');
  const c = coupon as Coupon;
  if (c.startsAt && c.startsAt > now) fail('El cupón aún no está vigente');
  if (c.endsAt && c.endsAt < now) fail('El cupón ya venció');
  if (c.maxUses != null && c.usesCount >= c.maxUses) fail('El cupón ya alcanzó su límite de usos');
  if (c.minSubtotal && subtotal.lt(c.minSubtotal)) fail(`El cupón aplica en compras desde Q${c.minSubtotal}`);
  if (email && c.maxUsesPerCustomer != null) {
    const used = await prisma.order.count({ where: { couponId: c.id, customerEmail: email.toLowerCase(), status: { not: 'CANCELLED' } } });
    if (used >= c.maxUsesPerCustomer) fail('Ya usaste este cupón');
  }
  const discount = c.type === 'PERCENT' ? subtotal.mul(c.value).div(100).toDecimalPlaces(2) : Prisma.Decimal.min(D(c.value), subtotal);
  return { coupon: c, discount };
}

export interface OrderInput {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: string;
  shippingCity: string;
  shippingDept: string;
  notes?: string | null;
  couponCode?: string | null;
  /** El cliente recoge en tienda: no se cobra envío. */
  pickup?: boolean;
  items: { variantId: number; quantity: number }[];
}

/**
 * Unidades que pide el carrito de cada variante "física": un kit pide sus componentes.
 * Sirve para no vender de más cuando la misma presentación viene en varias líneas,
 * o cuando se pide un kit y además uno de sus componentes suelto.
 */
/**
 * Correo interno para un cliente sin correo, a partir de su teléfono. Se quitan espacios, guiones y el
 * código de país 502, para que "+502 5555 9876" y "5555-9876" sean la misma persona (límite de cupón por cliente).
 */
export function phoneEmail(phone: string) {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('502')) digits = digits.slice(3);
  return `${digits}@sin-correo.sindyskincare`;
}

export async function demandByVariant(items: { variantId: number; quantity: number }[], tx: Prisma.TransactionClient | typeof prisma = prisma) {
  const comps = await tx.kitComponent.findMany({ where: { kitVariantId: { in: items.map((i) => i.variantId) } } });
  const demand = new Map<number, number>();
  for (const it of items) {
    const mine = comps.filter((c) => c.kitVariantId === it.variantId);
    if (mine.length) for (const c of mine) demand.set(c.componentVariantId, (demand.get(c.componentVariantId) ?? 0) + c.quantity * it.quantity);
    else demand.set(it.variantId, (demand.get(it.variantId) ?? 0) + it.quantity);
  }
  return { demand, comps };
}

/** Crea un pedido con precios calculados en el servidor (nunca se confía en precios del cliente). */
export async function createOrder(i: OrderInput) {
  // La misma presentación en varias líneas se une en una sola.
  const merged = new Map<number, number>();
  for (const it of i.items) merged.set(it.variantId, (merged.get(it.variantId) ?? 0) + it.quantity);
  const items = [...merged].map(([variantId, quantity]) => ({ variantId, quantity }));
  const ids = items.map((x) => x.variantId);
  const variants = await prisma.productVariant.findMany({ where: { id: { in: ids }, ...sellableVariant, product: visibleProduct }, include: { offers: true, product: true } });
  if (variants.length !== ids.length) throw badRequest('Hay productos que ya no están disponibles');
  const settings = await getSettings();
  let subtotal = D(0);
  const lines = items.map((it) => {
    const v = variants.find((x) => x.id === it.variantId)!;
    const { finalPrice } = effectivePrice(v.price, v.offers);
    const lineTotal = finalPrice.mul(it.quantity);
    subtotal = subtotal.add(lineTotal);
    return { variantId: v.id, productName: v.product.name, sku: v.sku, presentation: v.presentation, unitPrice: finalPrice, quantity: it.quantity, lineTotal };
  });
  let discount = D(0);
  let coupon: Coupon | null = null;
  if (i.couponCode) ({ coupon, discount } = await evaluateCoupon(i.couponCode, subtotal, i.customerEmail));
  const shipping = i.pickup || subtotal.sub(discount).gte(settings.freeShippingFrom) ? D(0) : D(settings.shippingCost);
  const total = subtotal.sub(discount).add(shipping);

  return prisma.$transaction(
    async (tx) => {
      // Bloquea las presentaciones involucradas (y los componentes de los kits) hasta terminar:
      // dos pedidos simultáneos por las últimas unidades se atienden uno detrás del otro.
      const { demand, comps } = await demandByVariant(items, tx);
      const lockIds = [...new Set([...ids, ...demand.keys()])].sort((a, b) => a - b);
      await tx.$queryRaw`SELECT id FROM product_variants WHERE id IN (${Prisma.join(lockIds)}) ORDER BY id FOR UPDATE`;
      const stock = await stockSummary([...demand.keys()], tx);
      for (const [variantId, qty] of demand) {
        const available = stock.get(variantId)?.available ?? 0;
        if (available >= qty) continue;
        // Mensaje con el nombre que ve el cliente (el kit o el producto suelto).
        const line = lines.find((l) => l.variantId === variantId) ?? lines.find((l) => comps.some((c) => c.kitVariantId === l.variantId && c.componentVariantId === variantId))!;
        const kit = comps.find((c) => c.kitVariantId === line.variantId && c.componentVariantId === variantId);
        const units = kit ? Math.floor(available / kit.quantity) : available;
        throw badRequest(`Solo hay ${units} unidades de ${line.productName} ${line.presentation}`);
      }
      if (coupon) {
        const upd = await tx.coupon.updateMany({ where: { id: coupon.id, ...(coupon.maxUses != null ? { usesCount: { lt: coupon.maxUses } } : {}) }, data: { usesCount: { increment: 1 } } });
        if (!upd.count) throw badRequest('El cupón ya alcanzó su límite de usos');
      }
      const email = i.customerEmail.toLowerCase();
      const customer = await tx.customer.upsert({ where: { email }, create: { email, name: i.customerName, phone: i.customerPhone }, update: {} });
      // Número legible derivado del id: único y sin carreras entre pedidos simultáneos.
      const created = await tx.order.create({
        data: {
          number: `T${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`,
          customerId: customer.id,
          customerName: i.customerName,
          customerEmail: email,
          customerPhone: i.customerPhone,
          shippingAddress: i.shippingAddress,
          shippingCity: i.shippingCity,
          shippingDept: i.shippingDept,
          notes: i.notes ?? null,
          subtotal,
          discountTotal: discount,
          shippingTotal: shipping,
          total,
          couponId: coupon?.id ?? null,
          couponCode: coupon?.code ?? null,
          items: { create: lines },
        },
      });
      return tx.order.update({ where: { id: created.id }, data: { number: `SSC-${String(created.id + 1000).padStart(6, '0')}` }, include: { items: true } });
    },
    // Lecturas confirmadas: después del bloqueo se ven los pedidos que otros acaban de registrar.
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}
