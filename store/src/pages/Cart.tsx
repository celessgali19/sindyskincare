import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useCart } from '../lib/cart';
import { money } from '../lib/format';
import { useStore, useTitle } from '../lib/hooks';
import type { Quote } from '../lib/types';
import { Empty } from '../components/Layout';
import { IconBag, IconTag } from '../components/Icons';

/** Totales calculados por el servidor (precios, ofertas, stock, cupón y envío). */
export function useQuote(pickup = false) {
  const { items, coupon } = useCart();
  const body = { items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })), couponCode: coupon, pickup };
  return useQuery({
    queryKey: ['quote', body],
    queryFn: () => api.post<Quote>('/cart/quote', body),
    enabled: items.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
}

export function CouponBox() {
  const { coupon, setCoupon } = useCart();
  const { data } = useQuote();
  const [code, setCode] = useState('');
  const [open, setOpen] = useState(false);
  if (coupon && !data?.couponError) {
    return (
      <div className="alert alert--ok row" style={{ justifyContent: 'space-between' }}>
        <span><IconTag size={16} style={{ verticalAlign: -3 }} /> Cupón <b>{coupon}</b> aplicado</span>
        <button className="remove" onClick={() => setCoupon(null)}>Quitar</button>
      </div>
    );
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      {!open && !coupon ? (
        <button className="remove" style={{ alignSelf: 'flex-start', color: 'var(--text)' }} onClick={() => setOpen(true)}>¿Tienes un cupón?</button>
      ) : (
        <form className="coupon-form" onSubmit={(e) => { e.preventDefault(); if (code.trim()) setCoupon(code.trim().toUpperCase()); }}>
          <input className="input" placeholder="Código de cupón" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} aria-label="Código de cupón" autoFocus />
          <button className="btn btn--ghost" type="submit">Aplicar</button>
        </form>
      )}
      {coupon && data?.couponError && (
        <div className="field__error">{data.couponError} <button className="remove" onClick={() => setCoupon(null)}>Quitar</button></div>
      )}
    </div>
  );
}

export function Totals({ q, pickup = false }: { q?: Quote; pickup?: boolean }) {
  if (!q) return <div className="skeleton" style={{ height: 120 }} />;
  const pct = q.freeShippingFrom > 0 ? Math.min(100, ((q.subtotal - q.discount) / q.freeShippingFrom) * 100) : 100;
  return (
    <>
      <div className="summary__row"><span>Subtotal</span><span>{money(q.subtotal)}</span></div>
      {q.discount > 0 && <div className="summary__row"><span>Descuento {q.coupon && `(${q.coupon.code})`}</span><span>−{money(q.discount)}</span></div>}
      <div className="summary__row"><span>Envío</span><span>{pickup ? 'Recoges en tienda' : q.shipping > 0 ? money(q.shipping) : 'Gratis'}</span></div>
      {!pickup && q.missingForFreeShipping > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <div className="small muted">Te faltan <b style={{ color: 'var(--text)' }}>{money(q.missingForFreeShipping)}</b> para el envío gratis</div>
          <div className="progress"><div style={{ width: `${pct}%` }} /></div>
        </div>
      )}
      <div className="summary__row summary__row--total"><span>Total</span><span>{money(q.total)}</span></div>
    </>
  );
}

export default function Cart() {
  useTitle('Carrito');
  const { items, setQty, remove } = useCart();
  const { data: s } = useStore();
  const { data: q, isFetching } = useQuote();
  const navigate = useNavigate();

  // Si el servidor recorta una cantidad por stock, ajusta el carrito.
  useEffect(() => {
    q?.lines.forEach((l) => { if (l.available && l.maxQty != null && l.requested! > l.maxQty) setQty(l.variantId, l.maxQty); });
  }, [q, setQty]);

  if (!items.length) {
    return (
      <div className="container">
        <Empty title="Tu carrito está vacío" icon={<IconBag size={44} />}>
          <p>Explora nuestros productos y arma tu rutina.</p>
          <Link to="/tienda" className="btn">Ir a la tienda</Link>
        </Empty>
      </div>
    );
  }
  const lineOf = (id: number) => q?.lines.find((l) => l.variantId === id);
  const blocked = q?.lines.some((l) => !l.available);

  return (
    <div className="container">
      <header className="page-head"><h1>Carrito</h1></header>
      <div className="cart">
        <div>
          {items.map((i) => {
            const l = lineOf(i.variantId);
            return (
              <div className="cart-line" key={i.variantId}>
                <Link to={`/producto/${i.slug}`}>{(l?.image ?? i.image) ? <img className="cart-line__img" src={l?.image ?? i.image!} alt="" /> : <div className="cart-line__img" />}</Link>
                <div className="stack" style={{ gap: 4 }}>
                  {l?.brand && <span className="card__brand">{l.brand}</span>}
                  <Link to={`/producto/${i.slug}`} className="cart-line__name">{l?.productName ?? i.name}</Link>
                  <span className="small muted">{l?.presentation ?? i.presentation}</span>
                  <span className="small">
                    {money(l?.unitPrice ?? i.price)}
                    {l?.onSale && <span className="price__old" style={{ marginLeft: 6 }}>{money(l.price!)}</span>}
                  </span>
                  {l?.problem && <span className="cart-line__problem">{l.problem}</span>}
                </div>
                <div className="cart-line__right">
                  {l && !l.available ? <span /> : (
                    <div className="qty qty--sm">
                      <button onClick={() => setQty(i.variantId, i.quantity - 1)} disabled={i.quantity <= 1} aria-label="Menos">−</button>
                      <input value={i.quantity} readOnly aria-label="Cantidad" />
                      <button onClick={() => setQty(i.variantId, i.quantity + 1)} disabled={l?.maxQty != null && i.quantity >= l.maxQty} aria-label="Más">+</button>
                    </div>
                  )}
                  <strong>{l?.lineTotal != null ? money(l.lineTotal) : money(i.price * i.quantity)}</strong>
                  <button className="remove" onClick={() => remove(i.variantId)}>Quitar</button>
                </div>
              </div>
            );
          })}
          <Link to="/tienda" className="link small" style={{ display: 'inline-block', marginTop: 18 }}>← Seguir comprando</Link>
        </div>
        <aside className="summary" aria-busy={isFetching}>
          <h3>Resumen</h3>
          <CouponBox />
          <Totals q={q} />
          {blocked && <div className="alert alert--error">Quita los productos agotados para continuar.</div>}
          <button className="btn btn--block" disabled={!q || blocked || isFetching} onClick={() => navigate('/finalizar')}>Continuar con la compra</button>
          <p className="small muted" style={{ margin: 0, textAlign: 'center' }}>Pago por transferencia · Finalizas por WhatsApp</p>
          {s?.pickup && <p className="small muted" style={{ margin: 0, textAlign: 'center' }}>Puedes elegir recoger en tienda en el siguiente paso.</p>}
        </aside>
      </div>
    </div>
  );
}
