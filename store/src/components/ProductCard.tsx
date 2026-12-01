import { Link } from 'react-router-dom';
import { useCart } from '../lib/cart';
import type { Card } from '../lib/types';
import { CardPrice } from './Price';
import { IconImage } from './Icons';

export function ProductCard({ p }: { p: Card }) {
  const { add } = useCart();
  const single = p.variants.length === 1 ? p.variants[0] : null;
  const href = `/producto/${p.slug}`;
  const pct = Math.max(0, ...p.variants.map((v) => v.discountPercent));
  return (
    <article className="card">
      <div className="card__top">
      <Link to={href} className="card__media" aria-label={p.name}>
        <div className="card__tags">
          {!p.inStock && <span className="tag tag--out">Agotado</span>}
          {p.inStock && p.onSale && <span className="tag tag--sale">{pct ? `-${pct}%` : 'Oferta'}</span>}
          {p.isNew && <span className="tag">Nuevo</span>}
          {p.isKit && <span className="tag tag--dark">Kit</span>}
        </div>
        {p.image ? (
          <>
            <img src={p.image.url} alt={p.image.alt} loading="lazy" />
            {p.hoverImage && <img className="alt" src={p.hoverImage.url} alt="" loading="lazy" />}
          </>
        ) : (
          <span className="card__ph"><IconImage size={32} /></span>
        )}
      </Link>
      {p.inStock && (
        <div className="card__quick">
          {single ? (
            <button
              className="btn btn--sm"
              onClick={() => add({ variantId: single.id, quantity: 1, slug: p.slug, name: p.name, presentation: single.presentation, image: p.image?.url ?? null, price: single.finalPrice }, single.maxQty)}
            >
              Agregar al carrito
            </button>
          ) : (
            <Link className="btn btn--sm" to={href}>Elegir presentación</Link>
          )}
        </div>
      )}
      </div>
      <div>
        {p.brand && <div className="card__brand">{p.brand.name}</div>}
        <Link to={href} className="card__name">{p.name}</Link>
        {p.variants.length > 1 && <div className="card__meta">{p.variants.length} presentaciones</div>}
      </div>
      <CardPrice p={p} />
    </article>
  );
}

export function CardSkeleton() {
  return (
    <div className="card" aria-hidden>
      <div className="card__media skeleton" />
      <div className="skeleton" style={{ height: 12, width: '40%' }} />
      <div className="skeleton" style={{ height: 14, width: '85%' }} />
      <div className="skeleton" style={{ height: 14, width: '30%' }} />
    </div>
  );
}

export function ProductGrid({ items, loading, cols }: { items?: Card[]; loading?: boolean; cols?: 3 | 4 }) {
  return (
    <div className={`grid ${cols === 3 ? 'grid--3' : ''}`}>
      {loading ? Array.from({ length: 8 }, (_, i) => <CardSkeleton key={i} />) : items?.map((p) => <ProductCard key={p.id} p={p} />)}
    </div>
  );
}
