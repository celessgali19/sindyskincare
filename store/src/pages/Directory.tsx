import { Link } from 'react-router-dom';
import { useStore, useTitle } from '../lib/hooks';
import type { Category } from '../lib/types';

function Tiles({ items }: { items: Category[] }) {
  return (
    <div className="cat-grid">
      {items.map((c) => (
        <Link key={c.id} to={`/categoria/${c.slug}`} className="cat-tile">
          <span className="cat-tile__img">{c.imageUrl ? <img src={c.imageUrl} alt="" loading="lazy" /> : <span className="cat-tile__initial">{c.name.charAt(0)}</span>}</span>
          {c.name}
        </Link>
      ))}
    </div>
  );
}

/** /categorias (todas) y /necesidades (solo necesidades de piel). */
export function CategoriesPage({ onlyNeeds = false }: { onlyNeeds?: boolean }) {
  const { data: s } = useStore();
  const title = onlyNeeds ? 'Compra por necesidad de piel' : 'Categorías';
  useTitle(title);
  const top = (k: Category['kind']) => s?.categories.filter((c) => c.kind === k && !c.parentId) ?? [];
  return (
    <div className="container">
      <nav className="breadcrumbs"><Link to="/">Inicio</Link><span>/</span><span>{title}</span></nav>
      <header className="page-head"><h1>{title}</h1>{onlyNeeds && <p>Elige lo que quieres mejorar y te mostramos los productos indicados.</p>}</header>
      {!onlyNeeds && top('PRODUCT_TYPE').length > 0 && (<section className="section--tight"><h2 style={{ marginBottom: 18 }}>Por tipo de producto</h2><Tiles items={top('PRODUCT_TYPE')} /></section>)}
      {top('SKIN_NEED').length > 0 && (<section className="section--tight">{!onlyNeeds && <h2 style={{ marginBottom: 18 }}>Por necesidad de piel</h2>}<Tiles items={top('SKIN_NEED')} /></section>)}
      <div style={{ height: 40 }} />
    </div>
  );
}

export function BrandsPage() {
  const { data: s } = useStore();
  useTitle('Marcas');
  const groups = [['WESTERN', 'Marcas occidentales'], ['KOREAN', 'Marcas coreanas'], ['OTHER', 'Otras marcas']] as const;
  return (
    <div className="container">
      <nav className="breadcrumbs"><Link to="/">Inicio</Link><span>/</span><span>Marcas</span></nav>
      <header className="page-head"><h1>Marcas</h1></header>
      {groups.map(([k, label]) => {
        const items = s?.brands.filter((b) => b.origin === k) ?? [];
        if (!items.length) return null;
        return (
          <section key={k} className="section--tight">
            <h2 style={{ marginBottom: 18 }}>{label}</h2>
            <div className="brand-strip">
              {items.map((b) => <Link key={b.id} to={`/marca/${b.slug}`} className="brand-tile">{b.logoUrl ? <img src={b.logoUrl} alt={b.name} loading="lazy" /> : b.name}</Link>)}
            </div>
          </section>
        );
      })}
      <div style={{ height: 40 }} />
    </div>
  );
}
