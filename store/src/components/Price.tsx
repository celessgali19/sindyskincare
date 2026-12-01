import { money } from '../lib/format';
import type { Card, Variant } from '../lib/types';

/** Precio de una tarjeta: "Desde" cuando hay varias presentaciones con precios distintos. */
export function CardPrice({ p }: { p: Card }) {
  const sale = p.variants.find((v) => v.onSale);
  if (p.minPrice !== p.maxPrice) {
    return <div className="price"><span className="price__from">Desde</span>{money(p.minPrice)}</div>;
  }
  return (
    <div className="price">
      {money(p.minPrice)}
      {sale && <span className="price__old">{money(sale.price)}</span>}
    </div>
  );
}

export function VariantPrice({ v, className = '' }: { v: Variant; className?: string }) {
  return (
    <div className={`price ${className}`}>
      {money(v.finalPrice)}
      {v.onSale && <span className="price__old">{money(v.price)}</span>}
      {v.onSale && v.discountPercent > 0 && <span className="tag tag--sale">-{v.discountPercent}%</span>}
    </div>
  );
}
