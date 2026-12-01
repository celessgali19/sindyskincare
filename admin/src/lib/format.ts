import dayjs from 'dayjs';
import 'dayjs/locale/es';
dayjs.locale('es');

export const q = (v: number | string | null | undefined) =>
  v == null || v === '' ? '—' : `Q${Number(v).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const date = (v?: string | Date | null) => (v ? dayjs(v).format('DD/MM/YYYY') : '—');
// Las fechas de vencimiento son fechas puras (UTC): se muestran sin desfase de zona horaria.
export const dateOnly = (v?: string | null) => (v ? dayjs(v.slice(0, 10)).format('DD/MM/YYYY') : '—');
export const dateTime = (v?: string | null) => (v ? dayjs(v).format('DD/MM/YYYY HH:mm') : '—');
export const toISODate = (d: Date | string | null | undefined) => (d ? dayjs(d).format('YYYY-MM-DD') : null);

export const ORDER_STATUS: Record<string, { label: string; color: string }> = {
  PENDING_PAYMENT: { label: 'Pendiente de pago', color: 'gray' },
  PAYMENT_REPORTED: { label: 'Pago reportado', color: 'yellow' },
  PAID: { label: 'Pagado', color: 'blue' },
  DISPATCHED: { label: 'Despachado', color: 'violet' },
  DELIVERED: { label: 'Entregado', color: 'green' },
  CANCELLED: { label: 'Cancelado', color: 'red' },
};
export const MOVEMENT: Record<string, { label: string; color: string }> = {
  PURCHASE: { label: 'Entrada', color: 'green' },
  SHRINKAGE: { label: 'Merma', color: 'red' },
  CUSTOMER_RETURN: { label: 'Devolución', color: 'teal' },
  COUNT_ADJUSTMENT: { label: 'Conteo físico', color: 'orange' },
  DISPATCH: { label: 'Despacho', color: 'violet' },
};

/** Fecha final elegida sin hora (00:00): la vigencia llega hasta el final de ese día (23:59). */
export const endOfDay = (d: Date | null) => {
  if (!d) return null;
  if (d.getHours() !== 0 || d.getMinutes() !== 0) return d;
  const e = new Date(d);
  e.setHours(23, 59, 0, 0);
  return e;
};
