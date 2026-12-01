import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useStore, useTitle } from '../lib/hooks';
import { waLink } from '../lib/whatsapp';
import type { Maintenance as M } from '../lib/types';
import { Empty, Logo } from '../components/Layout';
import { IconSocial, IconWhatsApp } from '../components/Icons';
import { BankList } from './Checkout';

/** Páginas informativas editables desde el panel (Sitio web > Páginas). */
export function InfoPage() {
  const { slug } = useParams();
  const { data, isLoading, error } = useQuery({ queryKey: ['page', slug], queryFn: () => api.get<{ title: string; content: string }>(`/pages/${slug}`) });
  useTitle(data?.title);
  if (isLoading) return <div className="container section"><div className="skeleton" style={{ height: 32, width: 280 }} /></div>;
  if (error || !data) return <NotFound />;
  return (
    <div className="container">
      <nav className="breadcrumbs"><Link to="/">Inicio</Link><span>/</span><span>{data.title}</span></nav>
      <header className="page-head"><h1>{data.title}</h1></header>
      {/* El HTML se sanea en el servidor al guardarlo. */}
      <article className="prose rich--html" dangerouslySetInnerHTML={{ __html: data.content }} />
    </div>
  );
}

/** "Validar compra": el comprobante se envía por WhatsApp. */
export function ValidatePayment() {
  useTitle('Validar compra');
  const { data: s } = useStore();
  return (
    <div className="container">
      <nav className="breadcrumbs"><Link to="/">Inicio</Link><span>/</span><span>Validar compra</span></nav>
      <header className="page-head"><h1>Validar compra</h1><p>¿Ya hiciste tu transferencia? Envíanos la foto del comprobante con tu número de pedido por WhatsApp y lo confirmamos.</p></header>
      <div className="stack" style={{ maxWidth: 520, gap: 18, paddingBottom: 60 }}>
        {s?.whatsapp && <a className="btn btn--wa" href={waLink(s.whatsapp.number, 'Hola, quiero validar el pago de mi pedido SSC-')} target="_blank" rel="noopener noreferrer"><IconWhatsApp size={20} />Enviar comprobante por WhatsApp</a>}
        <h3>Cuentas para transferencia</h3>
        <BankList accounts={s?.bankAccounts ?? []} />
      </div>
    </div>
  );
}

export function NotFound() {
  useTitle('Página no encontrada');
  return (
    <div className="container">
      <Empty title="No encontramos esta página">
        <p>Puede que el enlace haya cambiado.</p>
        <div className="row"><Link to="/" className="btn btn--ghost">Ir al inicio</Link><Link to="/tienda" className="btn">Ver productos</Link></div>
      </Empty>
    </div>
  );
}

/** Página de mantenimiento: la tienda la muestra cuando está activada en el panel. */
export function Maintenance({ m }: { m: M }) {
  useTitle(m.title);
  const returnAt = m.returnAt ? new Date(m.returnAt) : null;
  return (
    <div className="maint">
      <div className="maint__box">
        <Logo />
        {m.imageUrl && <img src={m.imageUrl} alt="" />}
        <h1>{m.title}</h1>
        <p className="muted" style={{ whiteSpace: 'pre-line' }}>{m.message}</p>
        {returnAt && returnAt > new Date() && <p className="small">Volvemos el {returnAt.toLocaleDateString('es-GT', { weekday: 'long', day: 'numeric', month: 'long' })} a las {returnAt.toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' })}.</p>}
        {m.contact?.whatsapp && <a className="btn btn--wa" href={waLink(m.contact.whatsapp.number, m.contact.whatsapp.message)} target="_blank" rel="noopener noreferrer"><IconWhatsApp size={20} />Escríbenos por WhatsApp</a>}
        {!!m.contact?.social.length && <div className="social">{m.contact.social.map((x) => <a key={x.network} href={x.url} target="_blank" rel="noopener noreferrer" aria-label={x.network}><IconSocial network={x.network} /></a>)}</div>}
      </div>
    </div>
  );
}
