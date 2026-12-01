import { money } from './format';
import type { OrderResult } from './types';

/** Enlace de WhatsApp (wa.me) con mensaje. Agrega 502 si el número es local de 8 dígitos. */
export function waLink(number: string, text?: string) {
  let n = number.replace(/\D/g, '');
  if (n.length === 8) n = `502${n}`;
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export interface OrderContact {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  delivery: 'shipping' | 'pickup';
  shippingDept?: string;
  shippingCity?: string;
  shippingAddress?: string;
  notes?: string;
}

/** Mensaje con el detalle del pedido para finalizar por WhatsApp. */
export function orderMessage(o: OrderResult, c: OrderContact, pickupAddress?: string) {
  const lines = [
    `¡Hola! Quiero finalizar mi pedido *${o.number}* 🛍️`,
    '',
    ...o.items.map((i) => `• ${i.quantity} x ${i.productName} (${i.presentation}) — ${money(i.lineTotal)}`),
    '',
    `Subtotal: ${money(o.subtotal)}`,
    ...(o.discount > 0 ? [`Descuento${o.couponCode ? ` (${o.couponCode})` : ''}: -${money(o.discount)}`] : []),
    `Envío: ${o.shipping > 0 ? money(o.shipping) : c.delivery === 'pickup' ? 'Recoge en tienda' : 'Gratis'}`,
    `*Total: ${money(o.total)}*`,
    '',
    'Pago: transferencia bancaria',
    '',
    `Nombre: ${c.customerName}`,
    `Teléfono: ${c.customerPhone}`,
    ...(c.customerEmail ? [`Correo: ${c.customerEmail}`] : []),
    c.delivery === 'pickup'
      ? `Entrega: recoger en tienda${pickupAddress ? ` (${pickupAddress})` : ''}`
      : `Entrega: ${c.shippingAddress}, ${c.shippingCity}, ${c.shippingDept}`,
    ...(c.notes ? [`Notas: ${c.notes}`] : []),
    '',
    'Adjunto mi comprobante de transferencia.',
  ];
  return lines.join('\n');
}
