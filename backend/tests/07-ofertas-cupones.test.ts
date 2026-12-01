// Ofertas por presentación y cupones en el carrito y en los pedidos.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createProduct, day, login, manualOrder, prisma, receive, resetDb, store, storeOrder, type Panel } from './helpers';

let admin: Panel;
let v: number;
let slug: string;

beforeAll(async () => {
  await resetDb();
  admin = await login();
  const p = await createProduct(admin, { name: 'Bloqueador Oferta', variants: [{ presentation: '50 ml', price: 200 }] });
  v = p.variants[0].id;
  slug = p.slug;
  await receive(admin, v, 100);
});

// Cada prueba deja la presentación sin ofertas, aunque falle a mitad de camino.
afterEach(async () => {
  await prisma.offer.deleteMany();
});

const offer = (body: object) => admin.post('/api/admin/offers', { variantId: v, ...body });
const coupon = (body: object) => admin.post('/api/admin/coupons', body);

describe('Ofertas', () => {
  it('porcentaje: precio final y % de descuento en la tienda', async () => {
    const o = await offer({ type: 'PERCENT', value: 25 });
    expect(o.status).toBe(201);
    const d = await store.get(`/products/${slug}`);
    expect(d.body.variants[0]).toMatchObject({ price: 200, finalPrice: 150, onSale: true, discountPercent: 25 });
    await admin.del(`/api/admin/offers/${o.body.id}`);
  });

  it('precio fijo: debe ser menor al normal', async () => {
    expect((await offer({ type: 'FIXED_PRICE', value: 250 })).status).toBe(400);
    const o = await offer({ type: 'FIXED_PRICE', value: 180 });
    expect((await store.get(`/products/${slug}`)).body.variants[0].finalPrice).toBe(180);
    await admin.del(`/api/admin/offers/${o.body.id}`);
  });

  it('si hay dos ofertas vigentes aplica la mejor para el cliente', async () => {
    const a = await offer({ type: 'PERCENT', value: 10 });
    const b = await offer({ type: 'FIXED_PRICE', value: 150 });
    expect((await store.get(`/products/${slug}`)).body.variants[0].finalPrice).toBe(150);
    await admin.del(`/api/admin/offers/${a.body.id}`);
    await admin.del(`/api/admin/offers/${b.body.id}`);
  });

  it('respeta fechas: futura no aplica, vencida no aplica', async () => {
    const f = await offer({ type: 'PERCENT', value: 50, startsAt: day(5) });
    const p = await offer({ type: 'PERCENT', value: 50, startsAt: day(-10), endsAt: day(-2) });
    expect((await store.get(`/products/${slug}`)).body.variants[0].onSale).toBe(false);
    await admin.del(`/api/admin/offers/${f.body.id}`);
    await admin.del(`/api/admin/offers/${p.body.id}`);
  });

  it('una oferta que termina en unas horas sigue vigente', async () => {
    const o = await offer({ type: 'PERCENT', value: 20, endsAt: new Date(Date.now() + 2 * 3600_000).toISOString() });
    expect((await store.get(`/products/${slug}`)).body.variants[0].onSale).toBe(true);
    await admin.del(`/api/admin/offers/${o.body.id}`);
  });

  it('una fecha final sin hora (o a las 00:00) vale hasta las 23:59 de ese día', async () => {
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(new Date());
    const o = await offer({ type: 'PERCENT', value: 10, endsAt: hoy });
    expect(o.status).toBe(201);
    expect(new Date(o.body.endsAt).toISOString()).toBe(new Date(`${hoy}T23:59:59.999-06:00`).toISOString());
    expect((await store.get(`/products/${slug}`)).body.variants[0].onSale).toBe(true);
    // Medianoche de Guatemala enviada como fecha y hora (lo que manda el selector sin tocar la hora).
    const p = await admin.patch(`/api/admin/offers/${o.body.id}`, { endsAt: new Date(`${hoy}T00:00:00-06:00`).toISOString() });
    expect(new Date(p.body.endsAt).toISOString()).toBe(new Date(`${hoy}T23:59:59.999-06:00`).toISOString());
    // Con una hora concreta se respeta tal cual.
    const exact = new Date(Date.now() + 3 * 3600_000).toISOString();
    expect(new Date((await admin.patch(`/api/admin/offers/${o.body.id}`, { endsAt: exact })).body.endsAt).toISOString()).toBe(exact);
    const c = await coupon({ code: 'HASTAHOY', type: 'PERCENT', value: 10, endsAt: hoy });
    expect(new Date(c.body.endsAt).toISOString()).toBe(new Date(`${hoy}T23:59:59.999-06:00`).toISOString());
  });

  it('el pedido cobra el precio de oferta y el panel no permite porcentajes inválidos al editar', async () => {
    const o = await offer({ type: 'PERCENT', value: 50 });
    const r = await storeOrder([{ variantId: v, quantity: 1 }]);
    expect(r.body.subtotal).toBe(100);
    expect((await admin.patch(`/api/admin/offers/${o.body.id}`, { value: 100 })).status).toBe(400);
    expect((await admin.patch(`/api/admin/offers/${o.body.id}`, { value: 150 })).status).toBe(400);
    await admin.del(`/api/admin/offers/${o.body.id}`);
  });

  it('desactivar la oferta la quita de la tienda', async () => {
    const o = await offer({ type: 'PERCENT', value: 30 });
    await admin.patch(`/api/admin/offers/${o.body.id}`, { active: false });
    expect((await store.get(`/products/${slug}`)).body.variants[0].onSale).toBe(false);
    await admin.del(`/api/admin/offers/${o.body.id}`);
  });
});

describe('Cupones', () => {
  it('el código se guarda en mayúsculas y se acepta escrito en minúsculas', async () => {
    expect((await coupon({ code: 'bienvenida10', type: 'PERCENT', value: 10 })).body.code).toBe('BIENVENIDA10');
    const q = await store.post('/cart/quote', { items: [{ variantId: v, quantity: 2 }], couponCode: ' bienvenida10 ' });
    expect(q.body).toMatchObject({ subtotal: 400, discount: 40, coupon: { code: 'BIENVENIDA10' } });
  });

  it('monto fijo nunca deja el total negativo', async () => {
    await coupon({ code: 'MENOS500', type: 'FIXED_AMOUNT', value: 500 });
    const q = await store.post('/cart/quote', { items: [{ variantId: v, quantity: 1 }], couponCode: 'MENOS500' });
    expect(q.body.discount).toBe(200);
    expect(q.body.total).toBeGreaterThanOrEqual(0);
  });

  it('compra mínima, fechas y estado inactivo', async () => {
    await coupon({ code: 'MIN1000', type: 'PERCENT', value: 10, minSubtotal: 1000 });
    expect((await store.post('/cart/quote', { items: [{ variantId: v, quantity: 1 }], couponCode: 'MIN1000' })).body.couponError).toMatch(/desde Q1000/);
    await coupon({ code: 'FUTURO', type: 'PERCENT', value: 10, startsAt: day(3) });
    expect((await store.post('/cart/quote', { items: [{ variantId: v, quantity: 1 }], couponCode: 'FUTURO' })).body.couponError).toMatch(/aún no/);
    await coupon({ code: 'VENCIDO', type: 'PERCENT', value: 10, endsAt: day(-3) });
    expect((await store.post('/cart/quote', { items: [{ variantId: v, quantity: 1 }], couponCode: 'VENCIDO' })).body.couponError).toMatch(/venció/);
    await coupon({ code: 'APAGADO', type: 'PERCENT', value: 10, active: false });
    expect((await store.post('/cart/quote', { items: [{ variantId: v, quantity: 1 }], couponCode: 'APAGADO' })).body.couponError).toBe('Cupón no válido');
  });

  it('un cupón que vence en unas horas sigue sirviendo', async () => {
    await coupon({ code: 'HOYULTIMO', type: 'PERCENT', value: 10, endsAt: new Date(Date.now() + 2 * 3600_000).toISOString() });
    expect((await store.post('/cart/quote', { items: [{ variantId: v, quantity: 1 }], couponCode: 'HOYULTIMO' })).body.couponError).toBeNull();
  });

  it('límite de usos total: se consume al crear el pedido y se libera al cancelar', async () => {
    await coupon({ code: 'UNICO', type: 'PERCENT', value: 10, maxUses: 1 });
    const a = await manualOrder(admin, [{ variantId: v, quantity: 1 }], { couponCode: 'UNICO' });
    expect(a.status).toBe(201);
    expect(Number(a.body.discountTotal)).toBe(20);
    expect((await manualOrder(admin, [{ variantId: v, quantity: 1 }], { couponCode: 'UNICO' })).status).toBe(400);
    await admin.post(`/api/admin/orders/${a.body.id}/cancel`, { reason: 'Libera cupón' });
    expect((await manualOrder(admin, [{ variantId: v, quantity: 1 }], { couponCode: 'UNICO' })).status).toBe(201);
  });

  it('límite por cliente (por correo)', async () => {
    await coupon({ code: 'UNOXCLIENTE', type: 'FIXED_AMOUNT', value: 15, maxUsesPerCustomer: 1 });
    expect((await storeOrder([{ variantId: v, quantity: 1 }], { couponCode: 'UNOXCLIENTE', customerEmail: 'una@pruebas.test' })).status).toBe(201);
    expect((await storeOrder([{ variantId: v, quantity: 1 }], { couponCode: 'UNOXCLIENTE', customerEmail: 'UNA@pruebas.test' })).status).toBe(400);
    expect((await storeOrder([{ variantId: v, quantity: 1 }], { couponCode: 'UNOXCLIENTE', customerEmail: 'otra@pruebas.test' })).status).toBe(201);
  });

  it('el envío gratis se calcula después del descuento', async () => {
    await admin.patch('/api/admin/site/settings', { freeShippingFrom: 1000, shippingCost: 35 });
    await coupon({ code: 'DIEZ', type: 'PERCENT', value: 10 });
    const q = await store.post('/cart/quote', { items: [{ variantId: v, quantity: 5 }], couponCode: 'DIEZ' }); // 1000 - 100
    expect(q.body).toMatchObject({ subtotal: 1000, discount: 100, shipping: 35, total: 935 });
  });

  it('un cupón "vigente" se muestra en la tienda solo si está activo y con usos', async () => {
    await coupon({ code: 'VISIBLE', type: 'PERCENT', value: 5, showOnSite: true });
    await coupon({ code: 'AGOTADO', type: 'PERCENT', value: 5, showOnSite: true, maxUses: 1 });
    await manualOrder(admin, [{ variantId: v, quantity: 1 }], { couponCode: 'AGOTADO' });
    const codes = (await store.get('/store')).body.coupons.map((c: { code: string }) => c.code);
    expect(codes).toContain('VISIBLE');
    expect(codes).not.toContain('AGOTADO');
  });

  it('al editar no se permite un porcentaje de 100% o más', async () => {
    const c = await coupon({ code: 'EDITAR', type: 'PERCENT', value: 10 });
    expect((await admin.patch(`/api/admin/coupons/${c.body.id}`, { value: 150 })).status).toBe(400);
  });

  it('un cupón usado no se borra: se desactiva', async () => {
    const used = await prisma.coupon.findUniqueOrThrow({ where: { code: 'DIEZ' } });
    await manualOrder(admin, [{ variantId: v, quantity: 1 }], { couponCode: 'DIEZ' });
    expect((await admin.del(`/api/admin/coupons/${used.id}`)).body.hidden).toBe(true);
  });

  it('códigos con espacios o símbolos se rechazan', async () => {
    expect((await coupon({ code: 'CON ESPACIO', type: 'PERCENT', value: 5 })).status).toBe(400);
    expect((await coupon({ code: 'DUPLICADO', type: 'PERCENT', value: 5 })).status).toBe(201);
    expect((await coupon({ code: 'duplicado', type: 'PERCENT', value: 5 })).status).toBe(409);
  });
});
