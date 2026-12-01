// Inicio de sesión, bloqueo por intentos, CSRF y permisos de administrador y operador.
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { ADMIN, app, createOperator, createProduct, login, prisma, resetDb, receive, type Panel } from './helpers';

let admin: Panel;
let operator: Panel;

beforeAll(async () => {
  await resetDb();
  admin = await login();
  operator = await createOperator(admin, 'operador@pruebas.test');
});

describe('Inicio de sesión', () => {
  it('rechaza contraseña incorrecta sin revelar si el correo existe', async () => {
    const a = await request(app).post('/api/auth/login').set('X-Requested-With', 'XMLHttpRequest').send({ email: ADMIN.email, password: 'mala' });
    const b = await request(app).post('/api/auth/login').set('X-Requested-With', 'XMLHttpRequest').send({ email: 'noexiste@pruebas.test', password: 'mala' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error).toBe(b.body.error);
  });

  it('el correo no distingue mayúsculas', async () => {
    await expect(login(ADMIN.email.toUpperCase(), ADMIN.password)).resolves.toBeTruthy();
  });

  it('bloquea la cuenta 15 minutos tras 5 intentos fallidos', async () => {
    await admin.post('/api/admin/users', { email: 'bloqueo@pruebas.test', name: 'Bloqueo', role: 'OPERATOR', password: 'Bloqueo12345' });
    for (let i = 0; i < 5; i++) await request(app).post('/api/auth/login').set('X-Requested-With', 'XMLHttpRequest').send({ email: 'bloqueo@pruebas.test', password: 'incorrecta' });
    const res = await request(app).post('/api/auth/login').set('X-Requested-With', 'XMLHttpRequest').send({ email: 'bloqueo@pruebas.test', password: 'Bloqueo12345' });
    expect(res.status).toBe(423);
  });

  it('sin sesión no se puede entrar al panel', async () => {
    expect((await request(app).get('/api/admin/products')).status).toBe(401);
  });

  it('exige la cabecera anti-CSRF en peticiones que modifican datos', async () => {
    const res = await admin.agent.post('/api/admin/coupons').send({ code: 'SINCABECERA', type: 'PERCENT', value: 10 });
    expect(res.status).toBe(403);
  });

  it('cerrar sesión invalida la cookie del navegador', async () => {
    const s = await login();
    await s.post('/api/auth/logout');
    expect((await s.get('/api/auth/me')).status).toBe(401);
  });

  it('un usuario desactivado pierde el acceso de inmediato', async () => {
    const op = await createOperator(admin, 'desactivar@pruebas.test');
    const u = await prisma.user.findUniqueOrThrow({ where: { email: 'desactivar@pruebas.test' } });
    await admin.patch(`/api/admin/users/${u.id}`, { active: false });
    expect((await op.get('/api/admin/dashboard')).status).toBe(401);
  });

  it('el administrador no puede quitarse su propio rol', async () => {
    const me = await prisma.user.findUniqueOrThrow({ where: { email: ADMIN.email } });
    expect((await admin.patch(`/api/admin/users/${me.id}`, { role: 'OPERATOR' })).status).toBe(400);
  });

  it('valida la política de contraseñas al crear usuarios', async () => {
    const res = await admin.post('/api/admin/users', { email: 'debil@pruebas.test', name: 'Débil', role: 'OPERATOR', password: 'corta' });
    expect(res.status).toBe(400);
  });

  it('cambiar contraseña exige la actual', async () => {
    expect((await operator.post('/api/auth/change-password', { current: 'otra', next: 'NuevaClave12345' })).status).toBe(400);
  });
});

describe('Permisos del operador', () => {
  it('no puede crear ni editar productos, ofertas, cupones, sitio, reportes ni usuarios', async () => {
    const checks = await Promise.all([
      operator.post('/api/admin/products', { name: 'X', variants: [{ presentation: '1', price: 1 }] }),
      operator.post('/api/admin/offers', {}),
      operator.post('/api/admin/coupons', {}),
      operator.get('/api/admin/site/settings'),
      operator.get('/api/admin/reports/sales'),
      operator.get('/api/admin/users'),
      operator.post('/api/admin/categories', { name: 'Nueva' }),
    ]);
    for (const r of checks) expect(r.status).toBe(403);
  });

  it('no puede cargar productos por Excel', async () => {
    const res = await operator.agent.post('/api/admin/imports/products/preview').set('X-Requested-With', 'XMLHttpRequest').attach('file', Buffer.from('x'), 'p.xlsx');
    expect(res.status).toBe(403);
  });

  it('puede registrar inventario pero no ve costos', async () => {
    const p = await createProduct(admin, { name: 'Producto Permisos', variants: [{ presentation: '50 ml', price: 100 }] });
    const lot = await operator.post('/api/admin/inventory/entries', { variantId: p.variants[0].id, quantity: 5, unitCost: 40 });
    expect(lot.status).toBe(201);
    expect(lot.body).not.toHaveProperty('unitCost');
    const lots = await operator.get(`/api/admin/inventory/lots?variantId=${p.variants[0].id}`);
    expect(lots.status).toBe(200);
    expect(JSON.stringify(lots.body)).not.toMatch(/unitCost/);
    const admLots = await admin.get(`/api/admin/inventory/lots?variantId=${p.variants[0].id}`);
    expect(JSON.stringify(admLots.body)).toMatch(/unitCost/);
  });

  it('en el tablero no ve las ventas del mes', async () => {
    const d = await operator.get('/api/admin/dashboard');
    expect(d.status).toBe(200);
    expect(d.body).not.toHaveProperty('monthSales');
  });

  it('en el detalle del pedido no ve costos de los lotes', async () => {
    const p = await createProduct(admin, { name: 'Producto Pedido Operador', variants: [{ presentation: '30 ml', price: 80 }] });
    await receive(admin, p.variants[0].id, 3, { unitCost: 33 });
    const o = await operator.post('/api/admin/orders', {
      customerName: 'Ana', customerEmail: 'ana@pruebas.test', customerPhone: '55551234', shippingAddress: 'Zona 10 calle 1', shippingCity: 'Guatemala', shippingDept: 'Guatemala',
      items: [{ variantId: p.variants[0].id, quantity: 1 }],
    });
    expect(o.status).toBe(201);
    await operator.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    const detail = await operator.get(`/api/admin/orders/${o.body.id}`);
    expect(detail.body.lotOptions[detail.body.items[0].id].length).toBeGreaterThan(0);
    expect(JSON.stringify(detail.body)).not.toMatch(/unitCost/);
    expect((await operator.post(`/api/admin/orders/${o.body.id}/dispatch`, {})).status).toBe(200);
  });
});
