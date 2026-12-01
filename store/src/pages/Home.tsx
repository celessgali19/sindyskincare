import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { money } from '../lib/format';
import { useStore, useTitle } from '../lib/hooks';
import type { Card, Section } from '../lib/types';
import { CardSkeleton, ProductCard } from '../components/ProductCard';
import { IconBank, IconChat, IconChevronLeft, IconChevronRight, IconShield, IconTruck } from '../components/Icons';

function Hero({ banners }: { banners: Extract<Section, { type: 'HERO_BANNERS' }>['banners'] }) {
  const [i, setI] = useState(0);
  const n = banners.length;
  useEffect(() => {
    if (n < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % n), 6000);
    return () => clearInterval(t);
  }, [n]);
  if (!n) return <HeroFallback />;
  const b = banners[i];
  const img = (
    <picture>
      {b.mobileImageUrl && <source media="(max-width: 640px)" srcSet={b.mobileImageUrl} />}
      <img src={b.imageUrl} alt={b.title} />
    </picture>
  );
  return (
    <section className="hero" aria-roledescription="carrusel">
      {b.linkUrl ? (/^https?:/.test(b.linkUrl) ? <a className="hero__slide" href={b.linkUrl}>{img}</a> : <Link className="hero__slide" to={b.linkUrl}>{img}</Link>) : <div className="hero__slide">{img}</div>}
      {n > 1 && (
        <>
          <button className="hero__arrow hero__arrow--l" onClick={() => setI((i - 1 + n) % n)} aria-label="Anterior"><IconChevronLeft /></button>
          <button className="hero__arrow hero__arrow--r" onClick={() => setI((i + 1) % n)} aria-label="Siguiente"><IconChevronRight /></button>
          <div className="hero__dots">{banners.map((x, j) => <button key={x.id} className={j === i ? 'on' : ''} onClick={() => setI(j)} aria-label={`Banner ${j + 1}`} />)}</div>
        </>
      )}
    </section>
  );
}

/** Portada sin banners cargados: mensaje de marca. */
function HeroFallback() {
  return (
    <section className="hero-fallback">
      <div className="container hero-fallback__inner">
        <div>
          <span className="eyebrow">Skincare para todos</span>
          <h1>Cuida tu piel hoy,<br />luce mejor mañana.</h1>
          <p className="muted" style={{ maxWidth: 440 }}>Limpiadores, sérums, hidratantes y protector solar de marcas originales. Encuentra la rutina para tu tipo de piel.</p>
          <div className="row" style={{ marginTop: 22, flexWrap: 'wrap' }}>
            <Link to="/tienda" className="btn">Ver productos</Link>
            <Link to="/necesidades" className="btn btn--ghost">Comprar por necesidad</Link>
          </div>
        </div>
        <div className="hero-fallback__art"><img src="/marca/logo-color.png" alt="Sindy SkinCare" /></div>
      </div>
    </section>
  );
}

function ValueProps() {
  const { data: s } = useStore();
  return (
    <div className="container">
      <div className="value-props">
        <div><IconTruck size={26} /><div><strong>Envíos a todo el país</strong><span>{s ? `Gratis desde ${money(s.shipping.freeFrom)}` : 'A toda Guatemala'}</span></div></div>
        <div><IconShield size={26} /><div><strong>Productos originales</strong><span>Marcas reconocidas</span></div></div>
        <div><IconBank size={26} /><div><strong>Pago por transferencia</strong><span>Rápido y seguro</span></div></div>
        <div><IconChat size={26} /><div><strong>Asesoría por WhatsApp</strong><span>Te ayudamos a elegir</span></div></div>
      </div>
    </div>
  );
}

function Carousel({ products }: { products: Card[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (d: number) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <div className="carousel-wrap">
      <div className="carousel" ref={ref}>{products.map((p) => <ProductCard key={p.id} p={p} />)}</div>
      {products.length > 4 && (
        <div className="carousel-nav" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
          <button className="icon-btn" style={{ border: '1px solid var(--line)' }} onClick={() => scroll(-1)} aria-label="Anterior"><IconChevronLeft size={18} /></button>
          <button className="icon-btn" style={{ border: '1px solid var(--line)' }} onClick={() => scroll(1)} aria-label="Siguiente"><IconChevronRight size={18} /></button>
        </div>
      )}
    </div>
  );
}

function SectionView({ s }: { s: Section }) {
  switch (s.type) {
    case 'HERO_BANNERS':
      return <Hero banners={s.banners} />;
    case 'CATEGORY_GRID':
      if (!s.categories.length) return null;
      return (
        <section className="section container">
          <div className="section-head"><h2>{s.title}</h2><Link to="/categorias">Ver todas</Link></div>
          <div className="cat-grid">
            {s.categories.map((c) => (
              <Link key={c.id} to={`/categoria/${c.slug}`} className="cat-tile">
                <span className="cat-tile__img">{c.imageUrl ? <img src={c.imageUrl} alt="" loading="lazy" /> : <span className="cat-tile__initial">{c.name.charAt(0)}</span>}</span>
                {c.name}
              </Link>
            ))}
          </div>
        </section>
      );
    case 'BRAND_LOGOS':
      if (!s.brands.length) return null;
      return (
        <section className="section container">
          <div className="section-head"><h2>{s.title}</h2><Link to="/marcas">Todas las marcas</Link></div>
          <div className="brand-strip">
            {s.brands.map((b) => <Link key={b.id} to={`/marca/${b.slug}`} className="brand-tile">{b.logoUrl ? <img src={b.logoUrl} alt={b.name} loading="lazy" /> : b.name}</Link>)}
          </div>
        </section>
      );
    case 'PRODUCT_CAROUSEL':
    case 'OFFERS':
      if (!s.products.length) return null;
      return (
        <section className="section container">
          <div className="section-head"><h2>{s.title}</h2><Link to={s.type === 'OFFERS' ? '/ofertas' : '/tienda'}>Ver todo</Link></div>
          <Carousel products={s.products} />
        </section>
      );
    case 'CUSTOM_HTML':
      // Contenido saneado en el servidor al guardarlo desde el panel.
      return <section className="section container rich--html prose" dangerouslySetInnerHTML={{ __html: s.html }} />;
  }
}

function CouponStrip() {
  const { data: s } = useStore();
  const c = s?.coupons[0];
  if (!c) return null;
  return (
    <div className="container" style={{ marginTop: 28 }}>
      <div className="coupon-banner">
        <span>{c.description || `${c.type === 'PERCENT' ? `${c.value}%` : money(c.value)} de descuento`}</span>
        <span>Usa el cupón <span className="coupon-code">{c.code}</span></span>
        {c.minSubtotal ? <span className="muted small">En compras desde {money(c.minSubtotal)}</span> : null}
      </div>
    </div>
  );
}

export default function Home() {
  useTitle(null);
  const { data, isLoading } = useQuery({ queryKey: ['home'], queryFn: () => api.get<{ sections: Section[] }>('/home') });
  const hasHero = data?.sections.some((s) => s.type === 'HERO_BANNERS' && s.banners.length);
  const sections = data?.sections ?? [];
  const heroIdx = sections.findIndex((s) => s.type === 'HERO_BANNERS');
  return (
    <>
      {!hasHero && !isLoading && <HeroFallback />}
      {sections.slice(0, heroIdx + 1).map((s) => (s.type === 'HERO_BANNERS' && !s.banners.length ? null : <SectionView key={s.id} s={s} />))}
      <ValueProps />
      <CouponStrip />
      {isLoading && <div className="section container"><div className="grid">{Array.from({ length: 4 }, (_, i) => <CardSkeleton key={i} />)}</div></div>}
      {sections.slice(heroIdx + 1).map((s) => (s.type === 'HERO_BANNERS' ? null : <SectionView key={s.id} s={s} />))}
    </>
  );
}
