import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { useCart } from '../lib/cart';
import { money } from '../lib/format';
import { useStore, useTitle } from '../lib/hooks';
import type { ProductDetail } from '../lib/types';
import { waLink } from '../lib/whatsapp';
import { VariantPrice } from '../components/Price';
import { ProductCard } from '../components/ProductCard';
import { Empty } from '../components/Layout';
import { IconBank, IconChevronDown, IconImage, IconStore, IconTruck, IconWhatsApp } from '../components/Icons';

function Gallery({ p, variantId }: { p: ProductDetail; variantId: number | null }) {
  const [i, setI] = useState(0);
  // Al cambiar de presentación, muestra su foto si tiene una propia.
  useEffect(() => {
    const idx = p.images.findIndex((im) => im.variantId === variantId);
    if (idx >= 0) setI(idx);
  }, [variantId, p.images]);
  if (!p.images.length) {
    return <div className="gallery gallery--single"><div className="gallery__main"><span className="card__ph"><IconImage size={48} /></span></div></div>;
  }
  const cur = p.images[Math.min(i, p.images.length - 1)];
  return (
    <div className={`gallery ${p.images.length === 1 ? 'gallery--single' : ''}`}>
      {p.images.length > 1 && (
        <div className="gallery__thumbs">
          {p.images.map((im, j) => (
            <button key={im.url} className={j === i ? 'on' : ''} onClick={() => setI(j)} aria-label={`Imagen ${j + 1}`}><img src={im.url} alt="" /></button>
          ))}
        </div>
      )}
      <div className="gallery__main"><img src={cur.url} alt={cur.alt} /></div>
    </div>
  );
}

function Section({ title, text, open, children }: { title: string; text?: string | null; open?: boolean; children?: React.ReactNode }) {
  if (!text && !children) return null;
  return (
    <details open={open}>
      <summary>{title}<IconChevronDown size={18} /></summary>
      <div className="rich">{children ?? text}</div>
    </details>
  );
}

export default function Product() {
  const { slug } = useParams();
  const { data: s } = useStore();
  const { add, items } = useCart();
  const { data: p, isLoading, error } = useQuery({ queryKey: ['product', slug], queryFn: () => api.get<ProductDetail>(`/products/${slug}`) });
  const [vid, setVid] = useState<number | null>(null);
  const [qty, setQty] = useState(1);
  useTitle(p?.name);

  useEffect(() => {
    if (p) setVid((p.variants.find((v) => v.inStock) ?? p.variants[0])?.id ?? null);
    setQty(1);
  }, [p]);
  const v = useMemo(() => p?.variants.find((x) => x.id === vid) ?? null, [p, vid]);
  const inCart = items.find((i) => i.variantId === vid)?.quantity ?? 0;
  const max = v ? Math.max(0, v.maxQty - inCart) : 0;
  useEffect(() => { setQty((q) => Math.max(1, Math.min(q, max || 1))); }, [max]);

  if (isLoading) {
    return (
      <div className="container pdp">
        <div className="gallery gallery--single"><div className="gallery__main skeleton" /></div>
        <div className="stack"><div className="skeleton" style={{ height: 14, width: 120 }} /><div className="skeleton" style={{ height: 34, width: '80%' }} /><div className="skeleton" style={{ height: 26, width: 140 }} /><div className="skeleton" style={{ height: 90 }} /></div>
      </div>
    );
  }
  if (error || !p) {
    return (
      <div className="container">
        <Empty title={error instanceof ApiError && error.status === 404 ? 'Este producto ya no está disponible' : 'No pudimos cargar el producto'}>
          <Link to="/tienda" className="btn">Ver otros productos</Link>
        </Empty>
      </div>
    );
  }
  const kit = p.kitContents.find((k) => k.variantId === vid);
  const mainCat = p.categories.find((c) => c.kind === 'PRODUCT_TYPE') ?? p.categories[0];
  const addToCart = () => v && add({ variantId: v.id, quantity: qty, slug: p.slug, name: p.name, presentation: v.presentation, image: p.images.find((i) => i.variantId === v.id)?.url ?? p.image?.url ?? null, price: v.finalPrice }, v.maxQty);
  const ask = s?.whatsapp ? waLink(s.whatsapp.number, `Hola, tengo una consulta sobre ${p.name}${v ? ` (${v.presentation})` : ''}`) : null;

  return (
    <div className="container">
      <nav className="breadcrumbs" aria-label="Ruta">
        <Link to="/">Inicio</Link><span>/</span>
        {mainCat ? <><Link to={`/categoria/${mainCat.slug}`}>{mainCat.name}</Link><span>/</span></> : <><Link to="/tienda">Tienda</Link><span>/</span></>}
        <span>{p.name}</span>
      </nav>
      <div className="pdp">
        <Gallery p={p} variantId={vid} />
        <div className="pdp__info">
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {p.onSale && <span className="tag tag--sale">Oferta</span>}
            {p.isNew && <span className="tag">Nuevo</span>}
            {p.isKit && <span className="tag tag--dark">Kit</span>}
          </div>
          <div>
            {p.brand && <Link to={`/marca/${p.brand.slug}`} className="pdp__brand">{p.brand.name}</Link>}
            <h1 className="pdp__title">{p.name}</h1>
          </div>
          {v && <VariantPrice v={v} className="pdp__price" />}
          {p.shortDescription && <p className="pdp__short">{p.shortDescription}</p>}

          {p.variants.length > 1 && (
            <div>
              <div className="opt-label">Presentación: <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>{v?.presentation}</span></div>
              <div className="opts" role="radiogroup" aria-label="Presentación">
                {p.variants.map((x) => (
                  <button key={x.id} role="radio" aria-checked={x.id === vid} className={`opt ${x.id === vid ? 'on' : ''} ${x.inStock ? '' : 'out'}`} onClick={() => setVid(x.id)} title={x.inStock ? money(x.finalPrice) : 'Agotado'}>
                    {x.presentation}
                  </button>
                ))}
              </div>
            </div>
          )}

          {v && (
            <div className="stock-note">
              {!v.inStock ? (<><span className="dot dot--out" />Agotado. Escríbenos y te avisamos cuando vuelva.</>) :
                v.lowStock ? (<><span className="dot dot--low" />¡Últimas unidades!</>) :
                (<><span className="dot" />Disponible</>)}
            </div>
          )}

          {v?.inStock ? (
            <>
              <div className="buy-row">
                <div className="qty" aria-label="Cantidad">
                  <button onClick={() => setQty(qty - 1)} disabled={qty <= 1} aria-label="Menos">−</button>
                  <input value={qty} inputMode="numeric" aria-label="Cantidad" onChange={(e) => setQty(Math.max(1, Math.min(max || 1, Number(e.target.value.replace(/\D/g, '')) || 1)))} />
                  <button onClick={() => setQty(qty + 1)} disabled={qty >= max} aria-label="Más">+</button>
                </div>
                <button className="btn" onClick={addToCart} disabled={max <= 0}>{max <= 0 ? 'Ya tienes todas las unidades' : `Agregar · ${money(v.finalPrice * qty)}`}</button>
              </div>
              {inCart > 0 && <div className="small muted">Tienes {inCart} en tu <Link to="/carrito" className="link">carrito</Link>.</div>}
            </>
          ) : (
            ask && <a className="btn btn--wa" href={ask} target="_blank" rel="noopener noreferrer"><IconWhatsApp size={20} />Consultar disponibilidad</a>
          )}

          <div className="perks">
            {s && <div><IconTruck size={20} />Envío {money(s.shipping.cost)} · gratis desde {money(s.shipping.freeFrom)}</div>}
            {s?.pickup && <div><IconStore size={20} />También puedes recoger en tienda sin costo</div>}
            <div><IconBank size={20} />Pago por transferencia bancaria</div>
            {ask && v?.inStock && <div><IconWhatsApp size={20} /><a className="link" href={ask} target="_blank" rel="noopener noreferrer">¿Dudas? Pregúntanos por WhatsApp</a></div>}
          </div>

          <div className="tabs">
            {kit && (
              <Section title="Contenido del kit" open>
                <ul className="kit-list">
                  {kit.items.map((k, i) => <li key={i}><b>{k.quantity}×</b>{k.slug ? <Link className="link" to={`/producto/${k.slug}`}>{k.name}</Link> : k.name}<span className="muted">({k.presentation})</span></li>)}
                </ul>
              </Section>
            )}
            <Section title="Descripción" text={p.description} open={!kit} />
            <Section title="Ingredientes clave" text={p.keyIngredients} />
            <Section title="Modo de uso" text={p.howToUse} />
            <Section title="Precauciones" text={p.precautions} />
            {p.categories.length > 0 && (
              <Section title="Ideal para">
                <div className="chips">{p.categories.map((c) => <Link key={c.id} className="chip" to={`/categoria/${c.slug}`}>{c.name}</Link>)}</div>
              </Section>
            )}
          </div>
        </div>
      </div>

      {p.related.length > 0 && (
        <section className="section" style={{ borderTop: '1px solid var(--line)' }}>
          <div className="section-head"><h2>También te puede gustar</h2></div>
          <div className="grid">{p.related.slice(0, 4).map((r) => <ProductCard key={r.id} p={r} />)}</div>
        </section>
      )}
    </div>
  );
}
