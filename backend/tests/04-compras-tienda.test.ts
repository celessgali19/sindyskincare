// Compra en la tienda: carrito, envío o recoger en tienda, validaciones y stock apartado.
import { beforeAll, describe, expect, it } from 'vitest';
import { available, createProduct, customer, login, prisma, receive, resetDb, store, storeOrder, type Panel } from './helpers';

let admin: Panel;
let v1: number; // Q100, 10 unidades
let v2: number; // Q600, 3 unidades

beforeAll(async () => {
  await resetDb();
  admin = await login();
  await admin.patch('/api/admin/site/settings', {
    shippingCost: 35, freeShippingFrom: 1000,
    pickup: { enabled: true, address: 'Zona 10, Ciudad de Guatemala', hours: 'L-V 9 a 18', mapUrl: '' },
    whatsapp: { visible: true, number: '50255551234', message: 'Hola' },
    bankAccounts: [{ bank: 'Banco Industrial', accountName: 'Sindy', accountNumber: '123', accountType: 'Monetaria' }],
  });
  const a = await createProduct(admin, { name: 'Agua Micelar', variants: [{ presentation: '400 ml', price: 100 }] });
  const b = await createProduct(admin, { name: 'Sérum Vitamina C', variants: [{ presentation: '30 ml', price: 600 }] });
  v1 = a.variants[0].id;
  v2 = b.variants[0].id;
  await receive(admin, v1, 10, { unitCost: 40 });
  await receive(admin, v2, 3, { unitCost: 300 });
});

describe('Carrito (cotización)', () => {
  it('calcula subtotal, envío y cuánto falta para envío gratis', async () => {
    const q = await store.post('/cart/quote', { items: [{ variantId: v1, quantity: 2 }] });
    expect(q.body).toMatchObject({ subtotal: 200, shipping: 35, total: 235, missingForFreeShipping: 800 });
  });

  it('envío gratis desde el monto configurado', async () => {
    const q = await store.post('/cart/quote', { items: [{ variantId: v2, quantity: 2 }] });
    expect(q.body).toMatchObject({ subtotal: 1200, shipping: 0, total: 1200 });
  });

  it('recoger en tienda no cobra envío', async () => {
    const q = await store.post('/cart/quote', { items: [{ variantId: v1, quantity: 1 }], pickup: true });
    expect(q.body.shipping).toBe(0);
  });

  it('limita la cantidad al stock disponible y lo avisa', async () => {
    const q = await store.post('/cart/quote', { items: [{ variantId: v2, quantity: 5 }] });
    expect(q.body.lines[0]).toMatchObject({ quantity: 3, maxQty: 3, problem: 'Solo quedan 3 unidades' });
  });

  it('si la misma presentación viene dos veces, no ofrece más de lo que hay', async () => {
    const q = await store.post('/cart/quote', { items: [{ variantId: v2, quantity: 3 }, { variantId: v2, quantity: 3 }] });
    const qty = q.body.lines.reduce((s: number, l: { quantity: number }) => s + l.quantity, 0);
    expect(qty).toBeLessThanOrEqual(3);
  });

  it('un cupón inválido no rompe el carrito', async () => {
    const q = await store.post('/cart/quote', { items: [{ variantId: v1, quantity: 1 }], couponCode: 'NOEXISTE' });
    expect(q.status).toBe(200);
    expect(q.body.couponError).toBe('Cupón no válido');
  });
});

describe('Pedido desde la tienda', () => {
  it('registra el pedido como Pendiente de pago con número SSC y datos para WhatsApp', async () => {
    const r = await storeOrder([{ variantId: v1, quantity: 2 }]);
    expect(r.status).toBe(201);
    expect(r.body.number).toMatch(/^SSC-\d{6}$/);
    expect(r.body).toMatchObject({ subtotal: 200, shipping: 35, total: 235, whatsapp: '50255551234' });
    expect(r.body.bankAccounts).toHaveLength(1);
    const o = await prisma.order.findUniqueOrThrow({ where: { number: r.body.number } });
    expect(o.status).toBe('PENDING_PAYMENT');
  });

  it('el pedido aparta el stock: baja lo disponible pero no lo que hay en bodega', async () => {
    expect(await available(v1)).toBe(8);
    const lot = await prisma.inventoryLot.findFirstOrThrow({ where: { variantId: v1 } });
    expect(lot.quantityOnHand).toBe(10);
  });

  it('recoger en tienda guarda la dirección de la tienda y no pide dirección del cliente', async () => {
    const r = await store.post('/orders', { customerName: 'Luisa Pérez', customerPhone: '+502 5555 0000', delivery: 'pickup', items: [{ variantId: v1, quantity: 1 }] });
    expect(r.status).toBe(201);
    expect(r.body.shipping).toBe(0);
    const o = await prisma.order.findUniqueOrThrow({ where: { number: r.body.number } });
    expect(o.shippingAddress).toContain('Zona 10');
    expect(o.customerEmail).toBe('55550000@sin-correo.sindyskincare');
  });

  it('valida datos obligatorios con mensajes en español', async () => {
    const r = await store.post('/orders', { customerName: 'A', customerPhone: 'abc', delivery: 'shipping', items: [{ variantId: v1, quantity: 1 }] });
    expect(r.status).toBe(400);
    expect(r.body.details).toMatchObject({ customerName: ['Escribe tu nombre completo'], customerPhone: ['Teléfono inválido'], shippingDept: ['Elige el departamento'] });
  });

  it('no deja comprar más de lo disponible', async () => {
    const r = await storeOrder([{ variantId: v2, quantity: 4 }]);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Solo hay 3/);
  });

  it('no deja comprar de más repitiendo la misma presentación en el pedido', async () => {
    const r = await storeOrder([{ variantId: v2, quantity: 2 }, { variantId: v2, quantity: 2 }]);
    expect(r.status).toBe(400);
  });

  it('no vende productos ocultos', async () => {
    const p = await createProduct(admin, { name: 'Oculto', visible: false, variants: [{ presentation: '1', price: 10 }] });
    await receive(admin, p.variants[0].id, 5);
    expect((await storeOrder([{ variantId: p.variants[0].id, quantity: 1 }])).status).toBe(400);
  });

  it('el campo trampa bloquea bots', async () => {
    expect((await storeOrder([{ variantId: v1, quantity: 1 }], { website: 'spam' })).status).toBe(400);
  });

  it('ignora precios enviados por el cliente', async () => {
    const r = await storeOrder([{ variantId: v1, quantity: 1, price: 1 } as never], { total: 1 });
    expect(r.body.subtotal).toBe(100);
  });

  it('si "recoger en tienda" está apagado, el pedido con recogida se rechaza', async () => {
    await admin.patch('/api/admin/site/settings', { pickup: { enabled: false, address: 'Zona 10', hours: '', mapUrl: '' } });
    const r = await store.post('/orders', { ...customer, delivery: 'pickup', items: [{ variantId: v1, quantity: 1 }] });
    expect(r.status).toBe(400);
    await admin.patch('/api/admin/site/settings', { pickup: { enabled: true, address: 'Zona 10, Ciudad de Guatemala', hours: '', mapUrl: '' } });
  });

  it('dos clientes comprando las últimas unidades a la vez no sobrevenden', async () => {
    const p = await createProduct(admin, { name: 'Última Unidad', variants: [{ presentation: '1', price: 10 }] });
    await receive(admin, p.variants[0].id, 1);
    const rs = await Promise.all([1, 2].map(() => storeOrder([{ variantId: p.variants[0].id, quantity: 1 }])));
    expect(rs.filter((r) => r.status === 201).length).toBe(1);
  });
});
