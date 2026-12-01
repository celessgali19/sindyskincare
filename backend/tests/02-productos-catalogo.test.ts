// Alta de productos en distintos escenarios y cómo se ven en la tienda.
import { beforeAll, describe, expect, it } from 'vitest';
import { createProduct, idOf, login, prisma, receive, resetDb, store, type Panel } from './helpers';

let admin: Panel;

beforeAll(async () => {
  await resetDb();
  admin = await login();
});

describe('Categorías y marcas', () => {
  it('no se puede guardar un producto con precio Q0', async () => {
    const r = await admin.post('/api/admin/products', { name: 'Gratis', variants: [{ presentation: '1', price: 0 }] });
    expect(r.status).toBe(400);
    const ok = await createProduct(admin, { name: 'Con Precio', variants: [{ presentation: '1', price: 10 }] });
    expect((await admin.patch(`/api/admin/products/variants/${ok.variants[0].id}`, { price: 0 })).status).toBe(400);
    expect((await admin.post(`/api/admin/products/${ok.id}/variants`, { presentation: '2', price: 0 })).status).toBe(400);
  });

  it('no permite duplicados por mayúsculas o tildes', async () => {
    const a = await admin.post('/api/admin/categories', { name: 'Ojeras' });
    expect(a.status).toBe(201);
    for (const name of ['OJERAS', 'ojeras ', 'Ójeras']) {
      const r = await admin.post('/api/admin/categories', { name });
      expect(r.status).toBe(409);
    }
    expect((await admin.post('/api/admin/brands', { name: 'cerave' })).status).toBe(409);
  });

  it('una categoría no puede ser su propia categoría padre', async () => {
    const c = await admin.post('/api/admin/categories', { name: 'Circular' });
    const r = await admin.patch(`/api/admin/categories/${c.body.id}`, { parentId: c.body.id });
    expect(r.status).toBe(400);
  });

  it('una categoría oculta no aparece en la tienda', async () => {
    const c = await admin.post('/api/admin/categories', { name: 'Oculta', visible: false });
    const s = await store.get('/store');
    expect(s.body.categories.map((x: { id: number }) => x.id)).not.toContain(c.body.id);
  });
});

describe('Productos', () => {
  it('crea un producto con varias presentaciones y SKU sugerido', async () => {
    const p = await createProduct(admin, {
      name: 'Limpiador Hidratante', brand: 'CeraVe', categories: ['Limpiadores', 'Piel seca'],
      variants: [{ presentation: '236 ml', price: 165 }, { presentation: '473 ml', price: 265 }],
    });
    expect(p.variants.map((v) => v.sku)).toEqual(['CER-LIMP-236ML', 'CER-LIMP-473ML']);
    expect(p.slug).toBe('limpiador-hidratante');
  });

  it('si el SKU sugerido ya existe agrega un sufijo', async () => {
    const p = await createProduct(admin, { name: 'Limpiador Espumoso', brand: 'CeraVe', variants: [{ presentation: '236 ml', price: 170 }] });
    expect(p.variants[0].sku).toBe('CER-LIMP-236ML-2');
  });

  it('acepta un SKU propio (o código de barras) y lo guarda en mayúsculas', async () => {
    const p = await createProduct(admin, { name: 'Sérum Niacinamida', brand: 'The Ordinary', variants: [{ presentation: '30 ml', price: 120, sku: 'to-nia-30' }] });
    expect(p.variants[0].sku).toBe('TO-NIA-30');
  });

  it('rechaza SKU repetido entre presentaciones o ya usado', async () => {
    const dup = await admin.post('/api/admin/products', { name: 'Dup', variants: [{ presentation: 'a', price: 1, sku: 'DUP1' }, { presentation: 'b', price: 1, sku: 'dup1' }] });
    expect(dup.status).toBe(400);
    const used = await admin.post('/api/admin/products', { name: 'Dup2', variants: [{ presentation: 'a', price: 1, sku: 'TO-NIA-30' }] });
    expect(used.status).toBe(409);
  });

  it('nombres repetidos generan slugs distintos', async () => {
    const a = await createProduct(admin, { name: 'Tónico Calmante', variants: [{ presentation: '100 ml', price: 90 }] });
    const b = await createProduct(admin, { name: 'Tónico Calmante', variants: [{ presentation: '200 ml', price: 150 }] });
    expect(a.slug).toBe('tonico-calmante');
    expect(b.slug).toBe('tonico-calmante-2');
  });

  it('rechaza precios negativos, con más de 2 decimales o sin presentaciones', async () => {
    expect((await admin.post('/api/admin/products', { name: 'Malo', variants: [{ presentation: 'x', price: -1 }] })).status).toBe(400);
    expect((await admin.post('/api/admin/products', { name: 'Malo', variants: [{ presentation: 'x', price: 10.555 }] })).status).toBe(400);
    expect((await admin.post('/api/admin/products', { name: 'Malo', variants: [] })).status).toBe(400);
  });

  it('una categoría inexistente responde con un error claro', async () => {
    const r = await admin.post('/api/admin/products', { name: 'Con categoría rara', categoryIds: [99999], variants: [{ presentation: 'x', price: 10 }] });
    expect(r.status).toBe(400);
  });

  it('agregar, editar y ocultar presentaciones', async () => {
    const p = await createProduct(admin, { name: 'Protector Solar Fluido', brand: 'La Roche-Posay', categories: ['Protector solar'], variants: [{ presentation: '50 ml', price: 220 }] });
    const v2 = await admin.post(`/api/admin/products/${p.id}/variants`, { presentation: '100 ml', price: 380 });
    expect(v2.status).toBe(201);
    expect(v2.body.sku).toBe('LAR-PROT-100ML');
    expect((await admin.patch(`/api/admin/products/variants/${v2.body.id}`, { price: 360 })).body.price).toBe('360');
    // Sin historial se elimina; la última presentación no se puede borrar.
    expect((await admin.del(`/api/admin/products/variants/${v2.body.id}`)).status).toBe(204);
    expect((await admin.del(`/api/admin/products/variants/${p.variants[0].id}`)).status).toBe(400);
  });

  it('un producto con inventario no se borra: se oculta', async () => {
    const p = await createProduct(admin, { name: 'Con Historial', variants: [{ presentation: '1', price: 10 }] });
    await receive(admin, p.variants[0].id, 2);
    const r = await admin.del(`/api/admin/products/${p.id}`);
    expect(r.body.hidden).toBe(true);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).visible).toBe(false);
  });

  it('un producto sin historial se elimina', async () => {
    const p = await createProduct(admin, { name: 'Sin Historial', variants: [{ presentation: '1', price: 10 }] });
    expect((await admin.del(`/api/admin/products/${p.id}`)).status).toBe(204);
  });

  it('busca en el panel por nombre, SKU o código de barras', async () => {
    await createProduct(admin, { name: 'Contorno de Ojos Cafeína', variants: [{ presentation: '30 ml', price: 75, sku: '7501234567890' }] });
    expect((await admin.get('/api/admin/products?q=Cafeína')).body.total).toBe(1);
    expect((await admin.get('/api/admin/products?q=7501234567890')).body.total).toBe(1);
  });
});

describe('Tienda: catálogo', () => {
  it('muestra productos visibles con stock y oculta los no visibles', async () => {
    const vis = await createProduct(admin, { name: 'Mascarilla Arcilla', categories: ['Mascarillas'], variants: [{ presentation: '100 g', price: 140 }] });
    const hid = await createProduct(admin, { name: 'Mascarilla Oculta', categories: ['Mascarillas'], visible: false, variants: [{ presentation: '100 g', price: 140 }] });
    await receive(admin, vis.variants[0].id, 10);
    const list = await store.get('/products?category=mascarillas');
    const slugs = list.body.items.map((x: { slug: string }) => x.slug);
    expect(slugs).toContain(vis.slug);
    expect(slugs).not.toContain(hid.slug);
    expect((await store.get(`/products/${hid.slug}`)).status).toBe(404);
  });

  it('sin stock se muestra "Agotado" y al final del listado', async () => {
    const p = await createProduct(admin, { name: 'Mascarilla Sin Stock', categories: ['Mascarillas'], variants: [{ presentation: '100 g', price: 10 }] });
    const d = await store.get(`/products/${p.slug}`);
    expect(d.body.inStock).toBe(false);
    expect(d.body.variants[0].maxQty).toBe(0);
    const list = await store.get('/products?category=mascarillas&sort=price_asc');
    expect(list.body.items.at(-1).slug).toBe(p.slug);
  });

  it('marca "Últimas unidades" con el stock mínimo general', async () => {
    const p = await createProduct(admin, { name: 'Pocas Unidades', variants: [{ presentation: '1', price: 10 }] });
    await receive(admin, p.variants[0].id, 2);
    const d = await store.get(`/products/${p.slug}`);
    expect(d.body.variants[0].lowStock).toBe(true);
  });

  it('nunca expone costos, lotes ni SKU', async () => {
    const list = await store.get('/products');
    const txt = JSON.stringify(list.body);
    expect(txt).not.toMatch(/unitCost|lotCode|"sku"/);
  });

  it('filtra por marca, precio y ordena por precio', async () => {
    const r = await store.get('/products?brands=cerave&sort=price_desc');
    expect(r.status).toBe(200);
    const prices = r.body.items.map((x: { minPrice: number }) => x.minPrice);
    expect([...prices].sort((a, b) => b - a)).toEqual(prices);
    const cheap = await store.get('/products?maxPrice=100');
    for (const c of cheap.body.items) expect(c.minPrice).toBeLessThanOrEqual(100);
  });

  it('el buscador encuentra por nombre e ingrediente sin importar mayúsculas', async () => {
    const p = await createProduct(admin, { name: 'Gel Centella', variants: [{ presentation: '50 ml', price: 99 }] });
    await admin.patch(`/api/admin/products/${p.id}`, { keyIngredients: 'Centella asiática, pantenol' });
    expect((await store.get('/search?q=centella')).body.length).toBeGreaterThan(0);
    expect((await store.get('/search?q=PANTENOL')).body.length).toBeGreaterThan(0);
  });

  it('una marca oculta esconde sus productos', async () => {
    const b = await admin.post('/api/admin/brands', { name: 'Marca Temporal' });
    const p = await createProduct(admin, { name: 'Producto Marca Temporal', brand: 'Marca Temporal', variants: [{ presentation: '1', price: 10 }] });
    await admin.patch(`/api/admin/brands/${b.body.id}`, { visible: false });
    expect((await store.get(`/products/${p.slug}`)).status).toBe(404);
  });

  it('cambiar el nombre de un producto conserva o redirige su enlace', async () => {
    const p = await createProduct(admin, { name: 'Nombre Original', variants: [{ presentation: '1', price: 10 }] });
    await admin.patch(`/api/admin/products/${p.id}`, { name: 'Nombre Corregido' });
    // Un cliente que guardó o compartió el enlace viejo no debería llegar a "no encontrado".
    expect((await store.get(`/products/${p.slug}`)).status).toBe(200);
  });

  it('categoría padre incluye los productos de sus subcategorías', async () => {
    const parent = await idOf('category', 'Hidratantes');
    const child = await admin.post('/api/admin/categories', { name: 'Geles hidratantes', parentId: parent });
    const p = await createProduct(admin, { name: 'Gel Hidratante Agua', variants: [{ presentation: '50 ml', price: 50 }] });
    await admin.patch(`/api/admin/products/${p.id}`, { categoryIds: [child.body.id] });
    const list = await store.get('/products?category=hidratantes');
    expect(list.body.items.map((x: { slug: string }) => x.slug)).toContain(p.slug);
  });
});
