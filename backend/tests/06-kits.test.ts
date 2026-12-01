// Kits: su disponibilidad depende de los componentes y al despacharse descuentan cada componente.
import { beforeAll, describe, expect, it } from 'vitest';
import { available, createProduct, login, manualOrder, onHand, receive, resetDb, store, storeOrder, type Panel } from './helpers';

let admin: Panel;
let limp: number;
let crema: number;
let kit: number;
let kitSlug: string;

beforeAll(async () => {
  await resetDb();
  admin = await login();
  limp = (await createProduct(admin, { name: 'Limpiador Kit', variants: [{ presentation: '100 ml', price: 100 }] })).variants[0].id;
  crema = (await createProduct(admin, { name: 'Crema Kit', variants: [{ presentation: '50 ml', price: 150 }] })).variants[0].id;
  const k = await createProduct(admin, { name: 'Kit Rutina Básica', isKit: true, categories: ['Kits'], variants: [{ presentation: 'Kit', price: 220 }] });
  kit = k.variants[0].id;
  kitSlug = k.slug;
  expect((await admin.put(`/api/admin/products/variants/${kit}/kit`, { components: [{ variantId: limp, quantity: 1 }, { variantId: crema, quantity: 2 }] })).status).toBe(200);
  await receive(admin, limp, 5);
  await receive(admin, crema, 6);
});

describe('Kits', () => {
  it('su disponibilidad es la menor que permiten sus componentes', async () => {
    expect(await available(kit)).toBe(3); // 6 cremas / 2 por kit
    const d = await store.get(`/products/${kitSlug}`);
    expect(d.body.kitContents[0].items).toHaveLength(2);
    expect(d.body.variants[0].maxQty).toBe(3);
  });

  it('no puede contenerse a sí mismo ni contener otro kit', async () => {
    expect((await admin.put(`/api/admin/products/variants/${kit}/kit`, { components: [{ variantId: kit, quantity: 1 }] })).status).toBe(400);
    const k2 = await createProduct(admin, { name: 'Kit Doble', isKit: true, variants: [{ presentation: 'Kit', price: 500 }] });
    expect((await admin.put(`/api/admin/products/variants/${k2.variants[0].id}/kit`, { components: [{ variantId: kit, quantity: 1 }] })).status).toBe(400);
  });

  it('un producto que ya es componente no puede convertirse en kit', async () => {
    const other = (await createProduct(admin, { name: 'Tónico Kit', variants: [{ presentation: '1', price: 1 }] })).variants[0].id;
    // "Limpiador Kit" ya es componente del kit: convertirlo en kit crearía kits anidados.
    expect((await admin.put(`/api/admin/products/variants/${limp}/kit`, { components: [{ variantId: other, quantity: 1 }] })).status).toBe(400);
  });

  it('un pedido de kit aparta las unidades de sus componentes', async () => {
    const o = await manualOrder(admin, [{ variantId: kit, quantity: 2 }]);
    expect(o.status).toBe(201);
    // Quedan 2 cremas libres: la crema suelta solo debería poder venderse 2 veces.
    expect(await available(crema)).toBe(2);
    expect(await available(kit)).toBe(1);
    await admin.post(`/api/admin/orders/${o.body.id}/cancel`, { reason: 'Prueba' });
  });

  it('no se sobrevende un componente comprando el kit y el componente suelto', async () => {
    // 6 cremas: 3 kits usan las 6. Pedir 3 kits + 1 crema suelta debe fallar.
    const r = await storeOrder([{ variantId: kit, quantity: 3 }, { variantId: crema, quantity: 1 }]);
    expect(r.status).toBe(400);
  });

  it('al despachar descuenta cada componente según su cantidad', async () => {
    const o = await manualOrder(admin, [{ variantId: kit, quantity: 1 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    expect((await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {})).status).toBe(200);
    expect(await onHand(limp)).toBe(4);
    expect(await onHand(crema)).toBe(4);
  });

  it('un kit sin componentes no se puede vender', async () => {
    const k = await createProduct(admin, { name: 'Kit Vacío', isKit: true, variants: [{ presentation: 'Kit', price: 99 }] });
    expect(await available(k.variants[0].id)).toBe(0);
    expect((await storeOrder([{ variantId: k.variants[0].id, quantity: 1 }])).status).toBe(400);
  });

  it('un componente con historial no se puede eliminar del catálogo mientras esté en un kit', async () => {
    const r = await admin.del(`/api/admin/products/variants/${crema}`);
    // Tiene lotes: se oculta en lugar de borrarse.
    expect(r.body.hidden).toBe(true);
  });

  it('devolver un kit regresa sus componentes al inventario', async () => {
    await admin.patch(`/api/admin/products/variants/${crema}`, { visible: true }); // la prueba anterior la ocultó
    const o = await manualOrder(admin, [{ variantId: kit, quantity: 1 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    const [l0, c0] = [await onHand(limp), await onHand(crema)];
    const item = o.body.items?.[0]?.id ?? (await admin.get(`/api/admin/orders/${o.body.id}`)).body.items[0].id;
    const r = await admin.post(`/api/admin/orders/${o.body.id}/returns`, { items: [{ orderItemId: item, quantity: 1 }], restock: true, reason: 'No le gustó' });
    expect(r.status).toBe(201);
    expect(await onHand(limp)).toBe(l0 + 1);
    expect(await onHand(crema)).toBe(c0 + 2);
  });

  it('si se oculta un componente, el kit también deja de venderse', async () => {
    const cremaProduct = (await admin.get(`/api/admin/products?q=Crema Kit`)).body.items[0].id;
    const listed = async () => (await store.get('/products?q=Rutina')).body.items.some((p: { slug: string }) => p.slug === kitSlug);
    expect(await listed()).toBe(true);
    expect((await admin.patch(`/api/admin/products/${cremaProduct}`, { visible: false })).status).toBe(200);
    expect(await listed()).toBe(false);
    expect((await store.get(`/products/${kitSlug}`)).status).toBe(404);
    expect((await storeOrder([{ variantId: kit, quantity: 1 }])).status).toBe(400);
    // La presentación del componente oculta también oculta el kit.
    await admin.patch(`/api/admin/products/${cremaProduct}`, { visible: true });
    await admin.patch(`/api/admin/products/variants/${crema}`, { visible: false });
    expect(await listed()).toBe(false);
    await admin.patch(`/api/admin/products/variants/${crema}`, { visible: true });
    expect(await listed()).toBe(true);
  });
});
