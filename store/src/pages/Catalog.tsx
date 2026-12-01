import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { plural } from '../lib/format';
import { useStore, useTitle } from '../lib/hooks';
import type { Category, ProductList, Store } from '../lib/types';
import { ProductGrid } from '../components/ProductCard';
import { Empty } from '../components/Layout';
import { IconFilter, IconSearch, IconX } from '../components/Icons';

export type CatalogMode = 'all' | 'category' | 'brand' | 'offers' | 'kits' | 'search' | 'new';

const SORTS = [
  ['featured', 'Destacados'],
  ['recent', 'Más nuevos'],
  ['price_asc', 'Precio: menor a mayor'],
  ['price_desc', 'Precio: mayor a menor'],
  ['name', 'Nombre (A-Z)'],
] as const;

const list = (v: string | null) => (v ? v.split(',').filter(Boolean) : []);

function useHeading(mode: CatalogMode, slug: string | undefined, s: Store | undefined, q: string) {
  const cat = mode === 'category' ? s?.categories.find((c) => c.slug === slug) : undefined;
  const brand = mode === 'brand' ? s?.brands.find((b) => b.slug === slug) : undefined;
  const title =
    mode === 'category' ? cat?.name :
    mode === 'brand' ? brand?.name :
    mode === 'offers' ? 'Ofertas' :
    mode === 'kits' ? 'Kits' :
    mode === 'new' ? 'Novedades' :
    mode === 'search' ? (q ? `Resultados para “${q}”` : 'Buscar') : 'Todos los productos';
  return { title, cat, brand, description: cat?.description ?? null };
}

function Filters({ s, mode, slug, params, set, onClose, open, priceRange }: {
  s: Store; mode: CatalogMode; slug?: string; params: URLSearchParams; set: (k: string, v: string | null) => void; onClose: () => void; open: boolean; priceRange?: { min: number; max: number };
}) {
  const cats = list(params.get('categorias'));
  const brands = list(params.get('marcas'));
  const toggle = (key: 'categorias' | 'marcas', cur: string[], v: string) => set(key, (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]).join(',') || null);
  const [min, setMin] = useState(params.get('min') ?? '');
  const [max, setMax] = useState(params.get('max') ?? '');
  useEffect(() => { setMin(params.get('min') ?? ''); setMax(params.get('max') ?? ''); }, [params]);

  const group = (title: string, items: Category[]) =>
    items.length > 0 && (
      <details open>
        <summary>{title}</summary>
        {items.map((c) => (
          <label className="check" key={c.id}>
            <input type="checkbox" checked={cats.includes(c.slug)} onChange={() => toggle('categorias', cats, c.slug)} />
            {c.name}
          </label>
        ))}
      </details>
    );
  const top = (k: Category['kind']) => s.categories.filter((c) => c.kind === k && c.slug !== slug && !c.parentId);
  return (
    <aside className={`filters ${open ? 'open' : ''}`} aria-label="Filtros">
      {open && (
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
          <h3>Filtros</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar filtros"><IconX /></button>
        </div>
      )}
      {group('Tipo de producto', top('PRODUCT_TYPE'))}
      {group('Necesidad de piel', top('SKIN_NEED'))}
      {mode !== 'brand' && s.brands.length > 0 && (
        <details open={brands.length > 0 || s.brands.length <= 8}>
          <summary>Marca</summary>
          {s.brands.map((b) => (
            <label className="check" key={b.id}>
              <input type="checkbox" checked={brands.includes(b.slug)} onChange={() => toggle('marcas', brands, b.slug)} />
              {b.name}
            </label>
          ))}
        </details>
      )}
      <details open>
        <summary>Precio (Q)</summary>
        <form className="price-inputs" onSubmit={(e) => { e.preventDefault(); set('min', min || null); set('max', max || null); }}>
          <input inputMode="numeric" placeholder={priceRange ? String(priceRange.min) : 'Mín'} value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ''))} aria-label="Precio mínimo" />
          <span>–</span>
          <input inputMode="numeric" placeholder={priceRange ? String(priceRange.max) : 'Máx'} value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ''))} aria-label="Precio máximo" />
          <button className="btn btn--ghost btn--sm" type="submit">Ir</button>
        </form>
      </details>
      <details open>
        <summary>Disponibilidad</summary>
        <label className="check"><input type="checkbox" checked={params.get('disponibles') === '1'} onChange={(e) => set('disponibles', e.target.checked ? '1' : null)} />Solo disponibles</label>
        {mode !== 'offers' && <label className="check"><input type="checkbox" checked={params.get('ofertas') === '1'} onChange={(e) => set('ofertas', e.target.checked ? '1' : null)} />En oferta</label>}
      </details>
      {open && <button className="btn btn--block" onClick={onClose} style={{ marginTop: 'auto' }}>Ver resultados</button>}
    </aside>
  );
}

export default function Catalog({ mode }: { mode: CatalogMode }) {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const { data: s } = useStore();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('pagina')) || 1);
  const sort = params.get('orden') ?? (mode === 'new' ? 'recent' : 'featured');
  const heading = useHeading(mode, slug, s, q);
  useTitle(heading.title);

  const set = (k: string, v: string | null) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (v == null || v === '') n.delete(k); else n.set(k, v);
      if (k !== 'pagina') n.delete('pagina');
      return n;
    }, { replace: k !== 'pagina' });

  const query = {
    q: mode === 'search' ? q : undefined,
    category: mode === 'category' ? slug : undefined,
    categories: list(params.get('categorias')),
    brands: mode === 'brand' && slug ? [slug] : list(params.get('marcas')),
    kits: mode === 'kits',
    onSale: mode === 'offers' || params.get('ofertas') === '1',
    isNew: mode === 'new',
    inStock: params.get('disponibles') === '1',
    minPrice: params.get('min') ?? undefined,
    maxPrice: params.get('max') ?? undefined,
    sort,
    page,
  };
  const enabled = mode !== 'search' || q.length > 0;
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['products', query],
    queryFn: () => api.get<ProductList>(`/products${qs(query)}`),
    placeholderData: keepPreviousData,
    enabled,
  });
  useEffect(() => { window.scrollTo({ top: 0 }); }, [page]);

  const pages = data ? Math.ceil(data.total / data.pageSize) : 0;
  const chips: { label: string; clear: () => void }[] = [];
  if (s) {
    for (const c of list(params.get('categorias'))) chips.push({ label: s.categories.find((x) => x.slug === c)?.name ?? c, clear: () => set('categorias', list(params.get('categorias')).filter((x) => x !== c).join(',') || null) });
    for (const b of list(params.get('marcas'))) chips.push({ label: s.brands.find((x) => x.slug === b)?.name ?? b, clear: () => set('marcas', list(params.get('marcas')).filter((x) => x !== b).join(',') || null) });
  }
  if (params.get('min') || params.get('max')) chips.push({ label: `Q${params.get('min') || 0} – Q${params.get('max') || '∞'}`, clear: () => { set('min', null); set('max', null); } });
  if (params.get('disponibles')) chips.push({ label: 'Solo disponibles', clear: () => set('disponibles', null) });
  if (params.get('ofertas')) chips.push({ label: 'En oferta', clear: () => set('ofertas', null) });

  const subcats = heading.cat ? s?.categories.filter((c) => c.parentId === heading.cat!.id) ?? [] : [];
  const notFound = s && ((mode === 'category' && !heading.cat) || (mode === 'brand' && !heading.brand));

  if (notFound) {
    return <div className="container"><Empty title="No encontramos esta sección"><Link to="/tienda" className="btn">Ver todos los productos</Link></Empty></div>;
  }

  return (
    <div className="container">
      <nav className="breadcrumbs" aria-label="Ruta"><Link to="/">Inicio</Link><span>/</span>{mode === 'all' ? <span>Tienda</span> : <><Link to="/tienda">Tienda</Link><span>/</span><span>{heading.title}</span></>}</nav>
      <header className="page-head">
        <h1>{heading.title ?? ' '}</h1>
        {heading.description && <p>{heading.description}</p>}
        {mode === 'search' && (
          <form className="search" style={{ display: 'block', margin: '16px 0 0', maxWidth: 520 }} onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('q'); setParams({ q: String(v ?? '') }); }}>
            <IconSearch size={17} />
            <input name="q" type="search" defaultValue={q} placeholder="¿Qué estás buscando?" key={q} />
          </form>
        )}
        {subcats.length > 0 && (
          <div className="chips" style={{ marginTop: 16 }}>
            {subcats.map((c) => <Link key={c.id} to={`/categoria/${c.slug}`} className="chip">{c.name}</Link>)}
          </div>
        )}
      </header>
      <div className="catalog">
        {s && <Filters s={s} mode={mode} slug={slug} params={params} set={set} open={filtersOpen} onClose={() => setFiltersOpen(false)} priceRange={data?.priceRange} />}
        <section aria-busy={isFetching}>
          <div className="toolbar">
            <span className="muted small">{data ? plural(data.total, 'producto', 'productos') : ' '}</span>
            <div className="row">
              <button className="btn btn--ghost btn--sm filters-btn" onClick={() => setFiltersOpen(true)}><IconFilter size={16} />Filtros</button>
              <label className="sr-only" htmlFor="orden">Ordenar por</label>
              <select id="orden" className="select" value={sort} onChange={(e) => set('orden', e.target.value)}>
                {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
          </div>
          {chips.length > 0 && (
            <div className="active-filters">
              {chips.map((c) => <button key={c.label} onClick={c.clear}>{c.label}<IconX size={12} /></button>)}
              <button onClick={() => setParams(q ? { q } : {})}>Limpiar todo</button>
            </div>
          )}
          {!enabled ? (
            <Empty title="Escribe qué producto buscas" icon={<IconSearch size={40} />} />
          ) : isLoading ? (
            <ProductGrid loading cols={3} />
          ) : data && data.items.length ? (
            <div style={{ opacity: isFetching ? 0.6 : 1, transition: 'opacity .15s' }}><ProductGrid items={data.items} cols={3} /></div>
          ) : (
            <Empty title="No hay productos con estos filtros" icon={<IconSearch size={40} />}>
              <p>Prueba quitando algún filtro o escríbenos por WhatsApp y te ayudamos a encontrarlo.</p>
              {chips.length > 0 ? <button className="btn btn--ghost" onClick={() => setParams(q ? { q } : {})}>Quitar filtros</button> : <Link to="/tienda" className="btn btn--ghost">Ver todos los productos</Link>}
            </Empty>
          )}
          {pages > 1 && (
            <nav className="pagination" aria-label="Páginas">
              <button disabled={page <= 1} onClick={() => set('pagina', String(page - 1))} aria-label="Anterior">‹</button>
              {Array.from({ length: pages }, (_, i) => i + 1)
                .filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1)
                .map((n, i, arr) => (
                  <span key={n} style={{ display: 'contents' }}>
                    {i > 0 && n - arr[i - 1] > 1 && <span style={{ alignSelf: 'center' }}>…</span>}
                    <button className={n === page ? 'on' : ''} onClick={() => set('pagina', String(n))} aria-current={n === page ? 'page' : undefined}>{n}</button>
                  </span>
                ))}
              <button disabled={page >= pages} onClick={() => set('pagina', String(page + 1))} aria-label="Siguiente">›</button>
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}
