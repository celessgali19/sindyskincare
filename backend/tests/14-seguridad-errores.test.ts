// Seguridad y manejo de errores: datos mal formados, intentos de abuso y lo que ve cada rol.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { app, createOperator, createProduct, login, manualOrder, prisma, receive, resetDb, store, type Panel } from './helpers';

let admin: Panel;
let op: Panel;
let v: number;
let productId: number;

beforeAll(async () => {
  await resetDb();
  admin = await login();
  op = await createOperator(admin);
  const p = await createProduct(admin, { name: 'Seguro', variants: [{ presentation: '1', price: 100 }] });
  productId = p.id;
  v = p.variants[0].id;
  await receive(admin, v, 10, { unitCost: 45 });
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');

describe('Peticiones mal formadas no provocan "Error interno"', () => {
  it('JSON roto responde 400 con mensaje en español', async () => {
    const r = await request(app).post('/api/public/cart/quote').set('Content-Type', 'application/json').set('X-Requested-With', 'XMLHttpRequest').send('{"items": [');
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/[áéíóú]|datos|formato/i);
  });

  it('un cuerpo de más de 1 MB responde 413, no 500', async () => {
    const r = await request(app).post('/api/public/cart/quote').set('Content-Type', 'application/json').set('X-Requested-With', 'XMLHttpRequest').send(JSON.stringify({ items: [], notes: 'x'.repeat(1_200_000) }));
    expect(r.status).toBe(413);
  });

  it('identificadores raros (texto, negativos, gigantes) responden 400 o 404', async () => {
    for (const id of ['abc', '-1', '0', '1.5', '99999999999999', '1e3']) {
      const r = await admin.get(`/api/admin/orders/${id}`);
      expect([400, 404]).toContain(r.status);
    }
  });

  it('textos con comillas y SQL se tratan como texto', async () => {
    expect((await store.get(`/products?q=${encodeURIComponent("' OR 1=1 --")}`)).body.total).toBe(0);
    const r = await request(app).post('/api/auth/login').set('X-Requested-With', 'XMLHttpRequest').send({ email: "admin@pruebas.test' --", password: 'x' });
    expect([400, 401]).toContain(r.status);
    const arr = await request(app).post('/api/auth/login').set('X-Requested-With', 'XMLHttpRequest').send({ email: ['a'], password: { $ne: 1 } });
    expect(arr.status).toBe(400);
  });

  it('notas o nombres larguísimos en un pedido se rechazan con mensaje', async () => {
    const r = await manualOrder(admin, [{ variantId: v, quantity: 1 }], { notes: 'x'.repeat(5000) });
    expect(r.status).toBe(400);
  });
});

describe('Imágenes', () => {
  const upload = (buf: Buffer, name: string) =>
    admin.agent.post(`/api/admin/products/${productId}/images`).set('X-Requested-With', 'XMLHttpRequest').attach('images', buf, name);

  it('un HTML o SVG con extensión de imagen se rechaza', async () => {
    expect((await upload(Buffer.from('<html><script>alert(1)</script></html>'), 'foto.png')).status).toBe(400);
    expect((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'logo.svg')).status).toBe(400);
  });

  it('una imagen de más de 5 MB se rechaza con un mensaje en español', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]);
    const r = await upload(big, 'enorme.png');
    expect([400, 413]).toContain(r.status);
    expect(r.body.error).toMatch(/5 MB|grande|pesad/i);
  });

  it('no se suben más imágenes de las permitidas por producto', async () => {
    for (let i = 0; i < 3; i++) await upload(PNG, `f${i}.png`);
    const r = await upload(PNG, 'cuarta.png');
    expect(r.status).toBe(400);
    expect(await prisma.productImage.count({ where: { productId } })).toBeLessThanOrEqual(3);
  });
});

describe('Lo que ve el operador', () => {
  it('no ve costos en movimientos, lotes, pedidos ni devoluciones', async () => {
    const o = await manualOrder(admin, [{ variantId: v, quantity: 1 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: o.body.id } });
    const ret = await op.post(`/api/admin/orders/${o.body.id}/returns`, { items: [{ orderItemId: item.id, quantity: 1 }], restock: true, reason: 'Prueba operador' });
    expect(ret.status).toBe(201);
    for (const body of [ret.body, (await op.get(`/api/admin/orders/${o.body.id}`)).body, (await op.get('/api/admin/inventory/movements')).body, (await op.get('/api/admin/inventory/lots')).body]) {
      expect(JSON.stringify(body)).not.toMatch(/"(unitCost|cost|costValue|profit)"/);
    }
  });

  it('no puede descargar la plantilla de productos pero sí la de entradas', async () => {
    expect((await op.get('/api/admin/imports/templates/stock')).status).toBe(200);
    expect((await op.get('/api/admin/imports/templates/products')).status).toBe(403);
  });

  it('sin sesión, ninguna ruta del panel ni descarga responde datos', async () => {
    for (const u of ['/api/admin/orders', '/api/admin/reports/sales?format=xlsx', '/api/admin/imports/templates/stock', '/api/admin/inventory/lots', '/api/admin/users']) {
      expect((await request(app).get(u)).status).toBe(401);
    }
  });
});

describe('Sesión', () => {
  it('la cookie de sesión es httpOnly y SameSite', async () => {
    const r = await request(app).post('/api/auth/login').set('X-Requested-With', 'XMLHttpRequest').send({ email: 'admin@pruebas.test', password: 'ClaveDePrueba123' });
    const cookie = String(r.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=(Lax|Strict)/i);
  });

  it('una cookie manipulada no da acceso', async () => {
    const r = await request(app).get('/api/admin/orders').set('Cookie', 'ssc_session=eyJhbGciOiJub25lIn0.eyJpZCI6MSwicm9sZSI6IkFETUlOIn0.');
    expect(r.status).toBe(401);
  });
});
