import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { useCart } from '../lib/cart';
import { money } from '../lib/format';
import { DEPARTAMENTOS } from '../lib/guatemala';
import { useStore, useTitle } from '../lib/hooks';
import type { BankAccount, OrderResult } from '../lib/types';
import { orderMessage, waLink, type OrderContact } from '../lib/whatsapp';
import { CouponBox, Totals, useQuote } from './Cart';
import { IconCheck, IconCopy, IconStore, IconTruck, IconWhatsApp } from '../components/Icons';

const SAVED = 'ssc_checkout_v1'; // datos del cliente para la próxima compra
const LAST = 'ssc_last_order_v1';

function loadSaved(): OrderContact {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED) ?? 'null');
    if (v) return { ...v, notes: '' };
  } catch { /* sin almacenamiento */ }
  return { customerName: '', customerPhone: '', customerEmail: '', delivery: 'shipping', shippingDept: 'Guatemala', shippingCity: '', shippingAddress: '', notes: '' };
}

export function BankList({ accounts }: { accounts: BankAccount[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (n: string) => {
    try { await navigator.clipboard.writeText(n); setCopied(n); setTimeout(() => setCopied(null), 1800); } catch { /* sin portapapeles */ }
  };
  if (!accounts.length) return <p className="small muted">Te enviaremos los datos de la cuenta por WhatsApp.</p>;
  return (
    <div className="stack" style={{ gap: 8 }}>
      {accounts.map((b) => (
        <div className="bank" key={b.bank + b.accountNumber}>
          <span className="small muted">{b.bank} · {b.accountType}</span>
          <span className="bank__num">
            {b.accountNumber}
            <button type="button" className="copy" onClick={() => copy(b.accountNumber)}>{copied === b.accountNumber ? <><IconCheck size={12} /> Copiado</> : <><IconCopy size={12} /> Copiar</>}</button>
          </span>
          <span className="small">A nombre de {b.accountName}</span>
        </div>
      ))}
    </div>
  );
}

type Errors = Partial<Record<keyof OrderContact | 'form', string>>;

function Field({ label, error, children, full }: { label: string; error?: string; children: React.ReactNode; full?: boolean }) {
  return (
    <div className={`field ${full ? 'full' : ''}`}>
      <label>{label}</label>
      {children}
      {error && <span className="field__error">{error}</span>}
    </div>
  );
}

export default function Checkout() {
  useTitle('Finalizar compra');
  const { items, coupon, clear } = useCart();
  const { data: s } = useStore();
  const [f, setF] = useState<OrderContact>(loadSaved);
  const [errors, setErrors] = useState<Errors>({});
  const [trap, setTrap] = useState('');
  const pickup = f.delivery === 'pickup' && !!s?.pickup;
  const { data: q } = useQuote(pickup);
  const navigate = useNavigate();
  const qc = useQueryClient();

  useEffect(() => { if (s && !s.pickup && f.delivery === 'pickup') setF((x) => ({ ...x, delivery: 'shipping' })); }, [s, f.delivery]);

  const set = (k: keyof OrderContact, v: string) => { setF((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };

  const submit = useMutation({
    mutationFn: () => api.post<OrderResult>('/orders', {
      ...f,
      delivery: pickup ? 'pickup' : 'shipping',
      couponCode: coupon,
      items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      website: trap,
    }),
    onSuccess: (o) => {
      try {
        const { notes: _n, ...keep } = f;
        void _n;
        localStorage.setItem(SAVED, JSON.stringify(keep));
        sessionStorage.setItem(LAST, JSON.stringify({ order: o, contact: { ...f, delivery: pickup ? 'pickup' : 'shipping' }, pickupAddress: s?.pickup?.address }));
      } catch { /* sin almacenamiento */ }
      clear();
      qc.invalidateQueries({ queryKey: ['products'] });
      navigate(`/pedido/${o.number}`, { replace: true });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.details) {
        setErrors(Object.fromEntries(Object.entries(e.details).map(([k, v]) => [k, v[0]])));
      } else {
        setErrors({ form: e instanceof Error ? e.message : 'No pudimos registrar tu pedido' });
      }
    },
  });

  const validate = () => {
    const e: Errors = {};
    if (f.customerName.trim().length < 3) e.customerName = 'Escribe tu nombre completo';
    if (f.customerPhone.replace(/\D/g, '').length < 8) e.customerPhone = 'Escribe un teléfono de 8 dígitos';
    if (f.customerEmail && !/^\S+@\S+\.\S+$/.test(f.customerEmail)) e.customerEmail = 'Correo inválido';
    if (!pickup) {
      if (!f.shippingDept) e.shippingDept = 'Elige el departamento';
      if ((f.shippingCity ?? '').trim().length < 2) e.shippingCity = 'Escribe el municipio';
      if ((f.shippingAddress ?? '').trim().length < 5) e.shippingAddress = 'Escribe la dirección completa';
    }
    setErrors(e);
    return !Object.keys(e).length;
  };

  if (!items.length && !submit.isPending && !submit.isSuccess) return <Navigate to="/carrito" replace />;
  const blocked = q?.lines.some((l) => !l.available || l.problem);

  return (
    <div className="container">
      <div className="steps" style={{ marginTop: 20 }}><Link to="/carrito">Carrito</Link><span>›</span><b>Datos y pago</b><span>›</span><span>Enviar por WhatsApp</span></div>
      <header className="page-head" style={{ paddingTop: 0 }}><h1>Finalizar compra</h1></header>
      <form className="cart" noValidate onSubmit={(e) => { e.preventDefault(); if (validate()) submit.mutate(); }}>
        <div className="stack" style={{ gap: 20 }}>
          <section className="panel">
            <h3>Tus datos</h3>
            <div className="form-grid">
              <Field label="Nombre completo" error={errors.customerName} full>
                <input className="input" autoComplete="name" value={f.customerName} onChange={(e) => set('customerName', e.target.value)} aria-invalid={!!errors.customerName} />
              </Field>
              <Field label="Teléfono (WhatsApp)" error={errors.customerPhone}>
                <input className="input" type="tel" autoComplete="tel" inputMode="tel" placeholder="5555 5555" value={f.customerPhone} onChange={(e) => set('customerPhone', e.target.value)} aria-invalid={!!errors.customerPhone} />
              </Field>
              <Field label="Correo (opcional)" error={errors.customerEmail}>
                <input className="input" type="email" autoComplete="email" value={f.customerEmail} onChange={(e) => set('customerEmail', e.target.value)} aria-invalid={!!errors.customerEmail} />
              </Field>
            </div>
            {/* Campo trampa para bots: oculto a las personas. */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} style={{ position: 'absolute', left: -9999, width: 1, height: 1 }} aria-hidden />
          </section>

          <section className="panel">
            <h3>Entrega</h3>
            {s?.pickup && (
              <div className="stack" style={{ gap: 8, marginBottom: 16 }}>
                <label className={`pay-option`} style={{ borderColor: !pickup ? 'var(--text)' : 'var(--line)' }}>
                  <input type="radio" name="delivery" checked={!pickup} onChange={() => set('delivery', 'shipping')} />
                  <span style={{ flex: 1 }}><b><IconTruck size={17} style={{ verticalAlign: -3 }} /> Envío a domicilio</b><br /><span className="small muted">{money(s.shipping.cost)} · gratis desde {money(s.shipping.freeFrom)}</span></span>
                </label>
                <label className="pay-option" style={{ borderColor: pickup ? 'var(--text)' : 'var(--line)' }}>
                  <input type="radio" name="delivery" checked={pickup} onChange={() => set('delivery', 'pickup')} />
                  <span style={{ flex: 1 }}><b><IconStore size={17} style={{ verticalAlign: -3 }} /> Recoger en tienda</b> <span className="small muted">· sin costo</span><br />
                    <span className="small muted">{s.pickup.address}{s.pickup.hours && ` · ${s.pickup.hours}`}</span>
                    {s.pickup.mapUrl && <><br /><a className="link small" href={s.pickup.mapUrl} target="_blank" rel="noopener noreferrer">Ver en el mapa</a></>}
                  </span>
                </label>
              </div>
            )}
            {!pickup && (
              <div className="form-grid">
                <Field label="Departamento" error={errors.shippingDept}>
                  <select className="input select" value={f.shippingDept} onChange={(e) => set('shippingDept', e.target.value)} aria-invalid={!!errors.shippingDept}>
                    {DEPARTAMENTOS.map((d) => <option key={d}>{d}</option>)}
                  </select>
                </Field>
                <Field label="Municipio" error={errors.shippingCity}>
                  <input className="input" autoComplete="address-level2" value={f.shippingCity} onChange={(e) => set('shippingCity', e.target.value)} aria-invalid={!!errors.shippingCity} />
                </Field>
                <Field label="Dirección completa" error={errors.shippingAddress} full>
                  <input className="input" autoComplete="street-address" placeholder="Calle, número, zona, colonia o referencia" value={f.shippingAddress} onChange={(e) => set('shippingAddress', e.target.value)} aria-invalid={!!errors.shippingAddress} />
                </Field>
              </div>
            )}
            <div className="field" style={{ marginTop: 14 }}>
              <label>Notas para tu pedido (opcional)</label>
              <textarea className="input" maxLength={1000} value={f.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Horario de entrega, referencias, etc." />
            </div>
          </section>

          <section className="panel">
            <h3>Pago</h3>
            <label className="pay-option" style={{ marginBottom: 14 }}>
              <input type="radio" checked readOnly />
              <span><b>Transferencia o depósito bancario</b><br /><span className="small muted">Transfiere el total a una de estas cuentas y envía tu comprobante por WhatsApp en el siguiente paso.</span></span>
            </label>
            <BankList accounts={s?.bankAccounts ?? []} />
          </section>
        </div>

        <aside className="summary">
          <h3>Tu pedido</h3>
          <div className="mini-lines">
            {items.map((i) => {
              const l = q?.lines.find((x) => x.variantId === i.variantId);
              return (
                <div className="mini-line" key={i.variantId}>
                  <span style={{ position: 'relative' }}>{i.image ? <img src={i.image} alt="" /> : <span className="ph" style={{ display: 'block' }} />}<span className="mini-line__qty">{i.quantity}</span></span>
                  <span><span style={{ display: 'block', fontWeight: 500 }}>{i.name}</span><span className="muted">{i.presentation}</span>{l?.problem && <span className="cart-line__problem" style={{ display: 'block' }}>{l.problem}</span>}</span>
                  <span>{money(l?.lineTotal ?? i.price * i.quantity)}</span>
                </div>
              );
            })}
          </div>
          <CouponBox />
          <Totals q={q} pickup={pickup} />
          {errors.form && <div className="alert alert--error">{errors.form}</div>}
          {blocked && <div className="alert alert--error">Hay cambios de disponibilidad. <Link to="/carrito" className="link">Revisa tu carrito</Link>.</div>}
          <button className="btn btn--wa btn--block" type="submit" disabled={submit.isPending || !q || blocked}>
            <IconWhatsApp size={20} />{submit.isPending ? 'Registrando pedido…' : 'Confirmar y enviar por WhatsApp'}
          </button>
          <p className="small muted" style={{ margin: 0, textAlign: 'center' }}>Registramos tu pedido y abrimos WhatsApp con el detalle para que lo envíes junto con tu comprobante.</p>
        </aside>
      </form>
    </div>
  );
}

/** Pedido registrado: botón para enviar el detalle por WhatsApp. */
export function OrderDone() {
  const { number } = useParams();
  const { data: s } = useStore();
  useTitle(`Pedido ${number}`);
  const [opened, setOpened] = useState(false);
  let saved: { order: OrderResult; contact: OrderContact; pickupAddress?: string } | null = null;
  try {
    const v = JSON.parse(sessionStorage.getItem(LAST) ?? 'null');
    if (v?.order?.number === number) saved = v;
  } catch { /* sin almacenamiento */ }
  const waNumber = saved?.order.whatsapp ?? s?.whatsapp?.number;
  const link = waNumber ? waLink(waNumber, saved ? orderMessage(saved.order, saved.contact, saved.pickupAddress) : `Hola, quiero finalizar mi pedido ${number}`) : null;

  return (
    <div className="container">
      <div className="done">
        <div className="done__check"><IconCheck size={30} /></div>
        <span className="eyebrow">Paso final</span>
        <h1>¡Tu pedido está registrado!</h1>
        <div>Número de pedido: <span className="order-num">{number}</span></div>
        <p className="muted">Para finalizar, envíanos el detalle por WhatsApp junto con la foto de tu comprobante de transferencia. Lo confirmamos y preparamos tu envío.</p>
        {link ? (
          <a className="btn btn--wa" style={{ height: 54, padding: '0 28px', fontSize: '1rem' }} href={link} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}>
            <IconWhatsApp size={22} />{opened ? 'Abrir WhatsApp de nuevo' : 'Enviar pedido por WhatsApp'}
          </a>
        ) : (
          <div className="alert">Escríbenos con tu número de pedido para finalizar.</div>
        )}
        {saved && (
          <div className="panel" style={{ width: '100%', textAlign: 'left', marginTop: 10 }}>
            <h3>Resumen</h3>
            <div className="stack" style={{ gap: 6 }}>
              {saved.order.items.map((i, k) => <div className="summary__row" key={k}><span>{i.quantity} × {i.productName} <span className="muted">({i.presentation})</span></span><span>{money(i.lineTotal)}</span></div>)}
              {saved.order.discount > 0 && <div className="summary__row"><span>Descuento</span><span>−{money(saved.order.discount)}</span></div>}
              <div className="summary__row"><span>Envío</span><span>{saved.contact.delivery === 'pickup' ? 'Recoges en tienda' : saved.order.shipping > 0 ? money(saved.order.shipping) : 'Gratis'}</span></div>
              <div className="summary__row summary__row--total"><span>Total a transferir</span><span>{money(saved.order.total)}</span></div>
            </div>
            <div style={{ marginTop: 16 }}><BankList accounts={saved.order.bankAccounts} /></div>
          </div>
        )}
        <Link to="/tienda" className="link small">Volver a la tienda</Link>
      </div>
    </div>
  );
}
