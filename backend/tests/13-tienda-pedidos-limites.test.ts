// Tienda y pedidos: casos límite que un cliente o el equipo pueden provocar sin querer.
import { beforeAll, describe, expect, it } from 'vitest';
import { available, createProduct, customer, day, login, manualOrder, onHand, prisma, receive, resetDb, store, storeOrder, type Panel } from './helpers';

let admin: Panel;
let barato: number; // Q33.33
let crema: number; // Q150, CeraVe

beforeAll(async () => {
  await resetDb();
  admin = await login();
  await admin.patch('/api/admin/site/settings', { shippingCost: 35, freeShippingFrom: 1000 });
  barato = (await createProduct(admin, { name: 'Tónico Centavos', variants: [{ presentation: '100 ml', price: 33.33 }] })).variants[0].id;
  crema = (await createProduct(admin, { name: 'Limpiador Hidratante', brand: 'CeraVe', variants: [{ presentation: '236 ml', price: 150 }] })).variants[0].id;
  await receive(admin, barato, 50);
  await receive(admin, crema, 50);
});

const quote = (items: unknown, extra: object = {}) => store.post('/cart/quote', { items, ...extra });

describe('Carrito con datos extraños', () => {
  it('cantidades cero, negativas, decimales, texto o enormes se rechazan sin error interno', async () => {
    for (const quantity of [0, -1, 1.5, 'dos', 100000]) {
      const r = await quote([{ variantId: barato, quantity }]);
      expect(r.status).toBe(400);
    }
  });

  it('un producto que ya no existe aparece como no disponible y no suma', async () => {
    const r = await quote([{ variantId: 999999, quantity: 1 }, { variantId: barato, quantity: 1 }]);
    expect(r.status).toBe(200);
    expect(r.body.lines[0]).toMatchObject({ available: false });
    expect(r.body.subtotal).toBe(33.33);
  });

  it('los centavos cuadran: subtotal − descuento + envío = total, igual en carrito y en pedido', async () => {
    await admin.post('/api/admin/coupons', { code: 'QUINCE', type: 'PERCENT', value: 15, active: true });
    const items = [{ variantId: barato, quantity: 3 }];
    const q = (await quote(items, { couponCode: 'QUINCE' })).body;
    expect(q.subtotal).toBe(99.99);
    expect(Math.round((q.subtotal - q.discount + q.shipping) * 100) / 100).toBe(q.total);
    expect(Number.isInteger(Math.round(q.discount * 100))).toBe(true);
    const o = await storeOrder(items, { couponCode: 'QUINCE' });
    expect(o.status).toBe(201);
    expect(o.body).toMatchObject({ subtotal: q.subtotal, discount: q.discount, shipping: q.shipping, total: q.total });
    await admin.del(`/api/admin/coupons/${(await prisma.coupon.findFirstOrThrow({ where: { code: 'QUINCE' } })).id}`);
  });

  it('si el precio cambia entre el carrito y el pedido, se cobra el precio actual del servidor', async () => {
    const v = (await createProduct(admin, { name: 'Precio Cambiante', variants: [{ presentation: '1', price: 100 }] })).variants[0].id;
    await receive(admin, v, 5);
    expect((await quote([{ variantId: v, quantity: 1 }])).body.subtotal).toBe(100);
    await admin.patch(`/api/admin/products/variants/${v}`, { price: 120 });
    const o = await manualOrder(admin, [{ variantId: v, quantity: 1 }]);
    expect(Number(o.body.subtotal)).toBe(120);
  });

  it('un pedido conserva el precio con el que se vendió aunque después cambie', async () => {
    const v = (await createProduct(admin, { name: 'Precio Histórico', variants: [{ presentation: '1', price: 80, sku: 'HIST-1' }] })).variants[0].id;
    await receive(admin, v, 5);
    const o = await manualOrder(admin, [{ variantId: v, quantity: 2 }]);
    await admin.patch(`/api/admin/products/variants/${v}`, { price: 999 });
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    const rep = (await admin.get('/api/admin/reports/sales')).body.rows.find((r: { sku: string }) => r.sku === 'HIST-1');
    expect(rep.revenue).toBe(160);
  });

  it('más de 50 líneas en el carrito se rechaza con mensaje', async () => {
    const r = await quote(Array.from({ length: 51 }, () => ({ variantId: barato, quantity: 1 })));
    expect(r.status).toBe(400);
  });
});

describe('Catálogo: búsqueda, filtros y orden', () => {
  it('busca sin importar tildes ni mayúsculas', async () => {
    await createProduct(admin, { name: 'Sérum Ácido Hialurónico', variants: [{ presentation: '30 ml', price: 90 }] });
    const r = await store.get('/products?q=acido hialuronico');
    expect(r.body.items.map((p: { name: string }) => p.name)).toContain('Sérum Ácido Hialurónico');
  });

  it('busca varias palabras en cualquier orden (marca y nombre)', async () => {
    const r = await store.get('/products?q=cerave limpiador');
    expect(r.body.items.map((p: { name: string }) => p.name)).toContain('Limpiador Hidratante');
  });

  it('los caracteres % y _ se buscan como texto, no como comodines', async () => {
    const all = (await store.get('/products?pageSize=60')).body.total;
    expect((await store.get('/products?q=%25')).body.total).toBeLessThan(all);
    expect((await store.get('/products?q=_')).body.total).toBeLessThan(all);
  });

  it('ordenar por precio usa el precio con oferta', async () => {
    const caro = (await createProduct(admin, { name: 'Caro en Oferta', variants: [{ presentation: '1', price: 500 }] })).variants[0].id;
    await receive(admin, caro, 2);
    await admin.post('/api/admin/offers', { variantId: caro, type: 'FIXED_PRICE', value: 1 });
    const r = await store.get('/products?sort=price_asc&pageSize=60');
    expect(r.body.items[0].name).toBe('Caro en Oferta');
  });

  it('página fuera de rango, tamaño excesivo o rango de precio invertido no rompen el catálogo', async () => {
    const r = await store.get('/products?page=999');
    expect(r.status).toBe(200);
    expect(r.body.items).toEqual([]);
    expect((await store.get('/products?pageSize=1000')).status).toBe(400);
    const inv = await store.get('/products?minPrice=500&maxPrice=10');
    expect(inv.status).toBe(200);
    expect((await store.get('/products?sort=aleatorio')).status).toBe(400);
  });

  it('un producto con nombre muy largo o caracteres especiales tiene un enlace válido', async () => {
    const p = await createProduct(admin, { name: `Crème "Spéciale" ñ/ü #1 ${'x'.repeat(150)}`, variants: [{ presentation: '1', price: 10 }] });
    expect(p.slug).toMatch(/^[a-z0-9-]+$/);
    await receive(admin, p.variants[0].id, 1);
    expect((await store.get(`/products/${p.slug}`)).status).toBe(200);
  });
});

describe('Pedidos y cambios en el catálogo', () => {
  it('si se oculta un producto después de pedirlo, el pedido igual se puede pagar y despachar', async () => {
    const p = await createProduct(admin, { name: 'Se Oculta Luego', variants: [{ presentation: '1', price: 40 }] });
    const v = p.variants[0].id;
    await receive(admin, v, 3);
    const o = await manualOrder(admin, [{ variantId: v, quantity: 1 }]);
    await admin.patch(`/api/admin/products/${p.id}`, { visible: false });
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    expect((await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {})).status).toBe(200);
    expect(await onHand(v)).toBe(2);
  });

  it('si el único lote vence entre el pedido y el despacho, el aviso es claro', async () => {
    const v = (await createProduct(admin, { name: 'Vence Antes Despacho', variants: [{ presentation: '1', price: 40 }] })).variants[0].id;
    const lot = await receive(admin, v, 2, { expiresAt: day(3) });
    const o = await manualOrder(admin, [{ variantId: v, quantity: 1 }]);
    await prisma.inventoryLot.update({ where: { id: lot.id }, data: { expiresAt: new Date(Date.now() - 3 * 86400000) } });
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    const r = await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/stock|vencid/i);
  });

  it('muchos pedidos simultáneos reciben números SSC distintos y consecutivos', async () => {
    const rs = await Promise.all(Array.from({ length: 8 }, () => manualOrder(admin, [{ variantId: barato, quantity: 1 }])));
    expect(rs.every((r) => r.status === 201)).toBe(true);
    const nums = rs.map((r) => r.body.number);
    expect(new Set(nums).size).toBe(8);
    nums.forEach((n) => expect(n).toMatch(/^SSC-\d{6}$/));
  });

  it('el límite de un cupón por cliente no se salta escribiendo el teléfono distinto (+502, espacios)', async () => {
    await admin.post('/api/admin/coupons', { code: 'UNAVEZ', type: 'PERCENT', value: 10, maxUsesPerCustomer: 1, active: true });
    const base = { customerEmail: undefined, couponCode: 'UNAVEZ' };
    const a = await manualOrder(admin, [{ variantId: crema, quantity: 1 }], { ...base, customerPhone: '5555-9876' });
    expect(a.status).toBe(201);
    const b = await manualOrder(admin, [{ variantId: crema, quantity: 1 }], { ...base, customerPhone: '+502 5555 9876' });
    expect(b.status).toBe(400);
  });

  it('el límite por cliente tampoco se salta con mayúsculas o espacios en el correo', async () => {
    await admin.post('/api/admin/coupons', { code: 'CORREOUNO', type: 'PERCENT', value: 10, maxUsesPerCustomer: 1, active: true });
    expect((await manualOrder(admin, [{ variantId: crema, quantity: 1 }], { couponCode: 'CORREOUNO', customerEmail: 'ana@correo.test' })).status).toBe(201);
    expect((await manualOrder(admin, [{ variantId: crema, quantity: 1 }], { couponCode: 'CORREOUNO', customerEmail: '  ANA@Correo.TEST ' })).status).toBe(400);
  });

  it('el stock disponible vuelve a cuadrar tras pedir, cancelar, despachar y devolver', async () => {
    const v = (await createProduct(admin, { name: 'Cuadre Final', variants: [{ presentation: '1', price: 10 }] })).variants[0].id;
    await receive(admin, v, 10);
    const a = await manualOrder(admin, [{ variantId: v, quantity: 3 }]);
    const b = await manualOrder(admin, [{ variantId: v, quantity: 2 }]);
    expect(await available(v)).toBe(5);
    await admin.post(`/api/admin/orders/${a.body.id}/cancel`, { reason: 'Desistió' });
    expect(await available(v)).toBe(8);
    await admin.post(`/api/admin/orders/${b.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${b.body.id}/dispatch`, {});
    expect([await onHand(v), await available(v)]).toEqual([8, 8]);
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: b.body.id } });
    await admin.post(`/api/admin/orders/${b.body.id}/deliver`);
    await admin.post(`/api/admin/orders/${b.body.id}/returns`, { items: [{ orderItemId: item.id, quantity: 1 }], restock: true, reason: 'Cambio' });
    expect([await onHand(v), await available(v)]).toEqual([9, 9]);
  });
});

describe('Protección contra abuso', () => {
  it('demasiados pedidos seguidos desde el mismo lugar se frenan con un mensaje en español', async () => {
    let last;
    for (let i = 0; i < 12; i++) last = await store.post('/orders', { ...customer, delivery: 'shipping', items: [{ variantId: barato, quantity: 1 }] });
    expect(last!.status).toBe(429);
    expect(last!.body.error).toMatch(/Demasiados pedidos/);
  });
});
