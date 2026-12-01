import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useCart } from '../lib/cart';
import { money } from '../lib/format';
import { useStore } from '../lib/hooks';
import type { Category, MenuLink, Store } from '../lib/types';
import { waLink } from '../lib/whatsapp';
import { IconArrowUp, IconBag, IconChevronDown, IconMenu, IconSearch, IconSocial, IconWhatsApp, IconX, IconImage } from './Icons';

export function Logo({ className = '' }: { className?: string }) {
  return (
    <Link to="/" className={`logo ${className}`} aria-label="SindySkinCare, ir al inicio">
      <img src="/marca/logo-color.png" alt="Sindy SkinCare" width={80} height={66} />
    </Link>
  );
}

/** Menús desplegables automáticos según el enlace: categorías por tipo, por necesidad y marcas. */
function autoChildren(url: string, s: Store): { title?: string; links: MenuLink[] }[] | null {
  const cat = (kind: Category['kind']) => s.categories.filter((c) => c.kind === kind && !c.parentId).map((c) => ({ label: c.name, url: `/categoria/${c.slug}` }));
  if (url === '/tienda' || url === '/productos') return [{ title: 'Por tipo de producto', links: cat('PRODUCT_TYPE') }].filter((c) => c.links.length);
  if (url === '/categorias') return [{ title: 'Por tipo de producto', links: cat('PRODUCT_TYPE') }, { title: 'Por necesidad de piel', links: cat('SKIN_NEED') }].filter((c) => c.links.length);
  if (url === '/necesidades') return [{ links: cat('SKIN_NEED') }];
  if (url === '/marcas') {
    const b = (o: string) => s.brands.filter((x) => x.origin === o).map((x) => ({ label: x.name, url: `/marca/${x.slug}` }));
    const cols = [{ title: 'Marcas occidentales', links: b('WESTERN') }, { title: 'Marcas coreanas', links: b('KOREAN') }, { title: 'Otras marcas', links: b('OTHER') }].filter((c) => c.links.length);
    return cols.length ? [...cols.slice(0, 3)] : null;
  }
  return null;
}

function menuColumns(item: MenuLink, s: Store) {
  if (item.children?.length) return [{ links: item.children }];
  return autoChildren(item.url, s);
}

const isExternal = (u: string) => /^https?:/i.test(u);
function SmartLink({ to, children, className, onClick }: { to: string; children: ReactNode; className?: string; onClick?: () => void }) {
  if (isExternal(to) || /^(mailto|tel):/.test(to)) return <a href={to} className={className} target={isExternal(to) ? '_blank' : undefined} rel="noopener noreferrer" onClick={onClick}>{children}</a>;
  return <Link to={to} className={className} onClick={onClick}>{children}</Link>;
}

function DesktopNav({ s }: { s: Store }) {
  return (
    <nav className="nav" aria-label="Principal">
      {s.menu.header.map((m) => {
        const cols = menuColumns(m, s);
        return (
          <div className="nav__item" key={m.label}>
            {isExternal(m.url) ? (
              <a className={`nav__link ${m.isButton ? 'nav__link--btn' : ''}`} href={m.url} target="_blank" rel="noopener noreferrer">{m.label}</a>
            ) : (
              <NavLink to={m.url} className={({ isActive }) => `nav__link ${m.isButton ? 'nav__link--btn' : ''} ${isActive ? 'active' : ''}`}>
                {m.label}
                {cols && <IconChevronDown size={14} />}
              </NavLink>
            )}
            {cols && (
              <div className="mega">
                {cols.map((c, i) => (
                  <div className="mega__col" key={i}>
                    {c.title && <div className="mega__title">{c.title}</div>}
                    {c.links.slice(0, 14).map((l) => <SmartLink key={l.url + l.label} to={l.url}>{l.label}</SmartLink>)}
                    {c.links.length > 14 && <Link to={m.url} className="link">Ver todas</Link>}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function MobileMenu({ s, onClose }: { s: Store; onClose: () => void }) {
  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside className="drawer" aria-label="Menú">
        <div className="drawer__head">
          <Logo />
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar menú"><IconX /></button>
        </div>
        <nav>
          {s.menu.header.map((m) => {
            const cols = menuColumns(m, s);
            if (!cols) return <SmartLink key={m.label} to={m.url} onClick={onClose}>{m.label}</SmartLink>;
            return (
              <details key={m.label}>
                <summary>{m.label}<IconChevronDown size={16} /></summary>
                {!isExternal(m.url) && <Link to={m.url} onClick={onClose}><b>Ver todo</b></Link>}
                {cols.flatMap((c) => c.links).map((l) => <SmartLink key={l.url + l.label} to={l.url} onClick={onClose}>{l.label}</SmartLink>)}
              </details>
            );
          })}
        </nav>
      </aside>
    </>
  );
}

function SearchBox({ open, onDone }: { open: boolean; onDone: () => void }) {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [focus, setFocus] = useState(false);
  const [active, setActive] = useState(-1);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 220);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  const { data } = useQuery({
    queryKey: ['search', debounced],
    queryFn: () => api.get<{ slug: string; name: string; brand: string | null; image: { url: string } | null; minPrice: number }[]>(`/search?q=${encodeURIComponent(debounced)}`),
    enabled: debounced.length >= 2,
    staleTime: 60_000,
  });
  const go = (path: string) => {
    setFocus(false);
    setQ('');
    onDone();
    navigate(path);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (active >= 0 && data?.[active]) return go(`/producto/${data[active].slug}`);
    if (q.trim()) go(`/buscar?q=${encodeURIComponent(q.trim())}`);
  };
  const show = focus && debounced.length >= 2 && data;
  return (
    <form className={`search ${open ? 'open' : ''}`} role="search" onSubmit={submit}>
      <IconSearch size={17} />
      <input
        ref={inputRef}
        type="search"
        placeholder="Buscar productos, marcas o ingredientes"
        aria-label="Buscar"
        value={q}
        onChange={(e) => { setQ(e.target.value); setActive(-1); }}
        onFocus={() => setFocus(true)}
        onBlur={() => setTimeout(() => setFocus(false), 150)}
        onKeyDown={(e) => {
          if (!data?.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(data.length - 1, a + 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)); }
          if (e.key === 'Escape') { setFocus(false); onDone(); }
        }}
      />
      {show && (
        <div className="search__results">
          {data.length === 0 && <div className="small muted" style={{ padding: 10 }}>Sin resultados para “{debounced}”</div>}
          {data.map((r, i) => (
            <a key={r.slug} href={`/producto/${r.slug}`} className={`search__item ${i === active ? 'active' : ''}`} onMouseDown={(e) => { e.preventDefault(); go(`/producto/${r.slug}`); }}>
              {r.image ? <img src={r.image.url} alt="" /> : <span className="ph" />}
              <span style={{ flex: 1, minWidth: 0 }}>
                {r.brand && <span className="card__brand" style={{ display: 'block' }}>{r.brand}</span>}
                <span className="small">{r.name}</span>
              </span>
              <span className="small" style={{ fontWeight: 600 }}>{money(r.minPrice)}</span>
            </a>
          ))}
          {data.length > 0 && <a className="search__all" href="#" onMouseDown={(e) => { e.preventDefault(); go(`/buscar?q=${encodeURIComponent(debounced)}`); }}>Ver todos los resultados</a>}
        </div>
      )}
    </form>
  );
}

function AddedToast() {
  const { lastAdded, dismissAdded, count } = useCart();
  const navigate = useNavigate();
  useEffect(() => {
    if (!lastAdded) return;
    const t = setTimeout(dismissAdded, 4500);
    return () => clearTimeout(t);
  }, [lastAdded, dismissAdded]);
  if (!lastAdded) return null;
  const { item } = lastAdded;
  return (
    <div className="toast" role="status">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong className="small">Agregado al carrito</strong>
        <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={dismissAdded} aria-label="Cerrar"><IconX size={16} /></button>
      </div>
      <div className="toast__row">
        {item.image ? <img src={item.image} alt="" /> : <span className="ph" />}
        <div>
          <div style={{ fontWeight: 500 }}>{item.name}</div>
          <div className="muted small">{item.presentation} · {money(item.price)}</div>
        </div>
      </div>
      <div className="toast__actions">
        <button className="btn btn--ghost btn--sm" onClick={dismissAdded}>Seguir comprando</button>
        <button className="btn btn--sm" onClick={() => { dismissAdded(); navigate('/carrito'); }}>Ver carrito ({count})</button>
      </div>
    </div>
  );
}

function Footer({ s }: { s: Store }) {
  const top = s.categories.filter((c) => c.kind === 'PRODUCT_TYPE' && !c.parentId).slice(0, 6);
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer__grid">
          <div className="stack">
            <Logo />
            <p className="muted small" style={{ maxWidth: 300 }}>Cuidado de la piel para todos. Productos originales con envío a toda Guatemala.</p>
            {s.social.length > 0 && (
              <div className="social">
                {s.social.map((x) => <a key={x.network} href={x.url} target="_blank" rel="noopener noreferrer" aria-label={x.network}><IconSocial network={x.network} /></a>)}
              </div>
            )}
          </div>
          <div>
            <h4>Tienda</h4>
            <ul>
              {top.map((c) => <li key={c.id}><Link to={`/categoria/${c.slug}`}>{c.name}</Link></li>)}
              <li><Link to="/ofertas">Ofertas</Link></li>
            </ul>
          </div>
          <div>
            <h4>Ayuda</h4>
            <ul>
              {s.menu.footer.map((m) => <li key={m.label}><SmartLink to={m.url}>{m.label}</SmartLink></li>)}
              {s.pages.filter((p) => !s.menu.footer.some((m) => m.url === `/pagina/${p.slug}`)).map((p) => <li key={p.slug}><Link to={`/pagina/${p.slug}`}>{p.title}</Link></li>)}
            </ul>
          </div>
          <div>
            <h4>Contacto</h4>
            <ul>
              {s.whatsapp && <li><a href={waLink(s.whatsapp.number, s.whatsapp.message)} target="_blank" rel="noopener noreferrer">WhatsApp: {s.whatsapp.number.replace(/^502/, '')}</a></li>}
              {s.pickup && <li className="muted">{s.pickup.address}{s.pickup.hours && <><br />{s.pickup.hours}</>}</li>}
              <li className="muted">Pago por transferencia bancaria</li>
            </ul>
          </div>
        </div>
        <div className="footer__bottom">
          <span>© {new Date().getFullYear()} {s.storeName}. Todos los derechos reservados.</span>
          <span>Precios en quetzales (GTQ)</span>
        </div>
      </div>
    </footer>
  );
}

function ToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 900);
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  if (!show) return null;
  return <button className="to-top" onClick={() => window.scrollTo({ top: 0 })} aria-label="Volver arriba"><IconArrowUp size={18} /></button>;
}

export default function Layout({ preview }: { preview?: boolean }) {
  const { data: s } = useStore();
  const { count } = useCart();
  const [menu, setMenu] = useState(false);
  const [search, setSearch] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
    setMenu(false);
    setSearch(false);
  }, [pathname]);

  return (
    <>
      {preview && <div className="preview-bar">La tienda está en modo mantenimiento. Solo tú la ves porque tienes sesión en el panel.</div>}
      {s?.announcementBar.visible && s.announcementBar.text && <div className="announce">{s.announcementBar.text}</div>}
      <header className="header">
        <div className="container header__bar">
          <button className="icon-btn only-mobile" onClick={() => setMenu(true)} aria-label="Abrir menú"><IconMenu /></button>
          <Logo />
          {s && <DesktopNav s={s} />}
          <SearchBox open={search} onDone={() => setSearch(false)} />
          <div className="header__actions">
            <button className="icon-btn only-mobile" onClick={() => setSearch((v) => !v)} aria-label="Buscar"><IconSearch /></button>
            <Link to="/carrito" className="icon-btn" aria-label={`Carrito, ${count} productos`}>
              <IconBag size={22} />
              {count > 0 && <span className="badge">{count > 99 ? '99+' : count}</span>}
            </Link>
          </div>
        </div>
      </header>
      {menu && s && <MobileMenu s={s} onClose={() => setMenu(false)} />}
      <main><Outlet /></main>
      {s && <Footer s={s} />}
      {s?.whatsapp && (
        <a className="wa-float" href={waLink(s.whatsapp.number, s.whatsapp.message)} target="_blank" rel="noopener noreferrer" aria-label="Escríbenos por WhatsApp"><IconWhatsApp /></a>
      )}
      <ToTop />
      <AddedToast />
    </>
  );
}

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="empty">
      {icon ?? <IconImage size={40} />}
      <h3>{title}</h3>
      {children}
    </div>
  );
}
