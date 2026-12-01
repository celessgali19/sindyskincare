import { Prisma, type Offer } from '@prisma/client';

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

export const isOfferActive = (o: Pick<Offer, 'active' | 'startsAt' | 'endsAt'>, now = new Date()) =>
  o.active && (!o.startsAt || o.startsAt <= now) && (!o.endsAt || o.endsAt >= now);

/** Precio final de una variante con la mejor oferta vigente. */
export function effectivePrice(price: Prisma.Decimal, offers: Offer[], now = new Date()) {
  let best = D(price);
  let applied: Offer | null = null;
  for (const o of offers) {
    if (!isOfferActive(o, now)) continue;
    const p =
      o.type === 'FIXED_PRICE'
        ? D(o.value)
        : D(price).mul(D(100).sub(o.value)).div(100).toDecimalPlaces(2);
    if (p.lt(best) && p.gte(0)) {
      best = p;
      applied = o;
    }
  }
  return { price: D(price), finalPrice: best, onSale: applied !== null, offer: applied };
}
