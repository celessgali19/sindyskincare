// Reportes (ventas, ganancia, por vencer, valor de inventario, mermas) y módulos del sitio.
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, createProduct, day, login, manualOrder, prisma, receive, resetDb, store, storeOrder, type Panel } from './helpers';

let admin: Panel;

beforeAll(async () => {
  await resetDb();
  admin = await login();
});

describe('Reportes', () => {
  it('ventas y ganancia usan el costo real del lote y se reconocen al despachar', async () => {
    const v = (await createProduct(admin, { name: 'Reporte Ventas', variants: [{ presentation: '1', price: 100, sku: 'REP-V' }] })).variants[0].id;
    await receive(admin, v, 2, { unitCost: 30, expiresAt: day(50) });
    await receive(admin, v, 5, { unitCost: 40, expiresAt: day(300) });
    const o = await manualOrder(admin, [{ variantId: v, quantity: 3 }]);
    let r = await admin.get('/api/admin/reports/sales');
    expect(r.body.summary.orders).toBe(0); // aún no despachado
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    r = await admin.get('/api/admin/reports/sales');
    expect(r.body.rows[0]).toMatchObject({ sku: 'REP-V', units: 3, revenue: 300, cost: 100, profit: 200 });
    expect(r.body.summary).toMatchObject({ orders: 1, revenue: 300, cost: 100, grossProfit: 200 });
  });

  it('los días del reporte son días de Guatemala (una venta a las 11 p. m. cuenta ese día)', async () => {
    const o = await prisma.order.findFirstOrThrow({ where: { status: 'DISPATCHED' } });
    // 30/11 a las 23:30 en Guatemala = 1/12 05:30 UTC.
    await prisma.order.update({ where: { id: o.id }, data: { dispatchedAt: new Date('2026-11-30T23:30:00-06:00') } });
    expect((await admin.get('/api/admin/reports/sales?from=2026-11-30&to=2026-11-30')).body.summary.orders).toBe(1);
    expect((await admin.get('/api/admin/reports/sales?from=2026-12-01&to=2026-12-01')).body.summary.orders).toBe(0);
    const byDay = await admin.get('/api/admin/reports/sales-by-day?from=2026-11-30&to=2026-11-30');
    expect(byDay.body[0].day).toBe('2026-11-30');
    await prisma.order.update({ where: { id: o.id }, data: { dispatchedAt: new Date() } });
  });

  it('una devolución ligada al pedido resta la venta y la ganancia del reporte', async () => {
    const v = (await createProduct(admin, { name: 'Reporte Devolución', variants: [{ presentation: '1', price: 100, sku: 'REP-D' }] })).variants[0].id;
    await receive(admin, v, 5, { unitCost: 40 });
    const o = await manualOrder(admin, [{ variantId: v, quantity: 3 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: o.body.id } });
    const row = async () => (await admin.get('/api/admin/reports/sales')).body.rows.find((x: { sku: string }) => x.sku === 'REP-D');
    expect(await row()).toMatchObject({ units: 3, revenue: 300, cost: 120, profit: 180 });
    // 1 en buen estado (regresa al inventario): resta venta y costo.
    await admin.post(`/api/admin/orders/${o.body.id}/returns`, { items: [{ orderItemId: item.id, quantity: 1 }], restock: true, reason: 'Cambio de opinión' });
    expect(await row()).toMatchObject({ units: 2, revenue: 200, cost: 80, profit: 120 });
    // 1 dañada (no regresa): resta la venta pero el costo queda como pérdida.
    await admin.post(`/api/admin/orders/${o.body.id}/returns`, { items: [{ orderItemId: item.id, quantity: 1 }], restock: false, reason: 'Llegó roto' });
    expect(await row()).toMatchObject({ units: 1, revenue: 100, cost: 80, profit: 20 });
    // El tablero también resta las devoluciones de las ventas del mes.
    const month = (await admin.get('/api/admin/dashboard')).body.monthSales;
    const totals = await prisma.order.aggregate({ where: { status: { in: ['DISPATCHED', 'DELIVERED'] } }, _sum: { total: true } });
    expect(month).toBe(Number(totals._sum.total) - 200);
    const day = (await admin.get('/api/admin/reports/sales-by-day')).body;
    expect(day.reduce((s: number, d: { revenue: number }) => s + d.revenue, 0)).toBe(400); // 300 del primer pedido + 100
  });

  it('el tablero avisa si falta el WhatsApp o las cuentas bancarias de la tienda', async () => {
    await admin.patch('/api/admin/site/settings', { whatsapp: { visible: true, number: '', message: '' }, bankAccounts: [] });
    let w = (await admin.get('/api/admin/dashboard')).body.warnings.map((x: { code: string }) => x.code);
    expect(w).toEqual(expect.arrayContaining(['whatsapp', 'bank']));
    await admin.patch('/api/admin/site/settings', { whatsapp: { visible: true, number: '50255555555', message: 'Hola' }, bankAccounts: [{ bank: 'BI', accountName: 'Sindy', accountNumber: '123', accountType: 'Monetaria' }] });
    w = (await admin.get('/api/admin/dashboard')).body.warnings;
    expect(w).toEqual([]);
  });

  it('por vencer, valor de inventario y mermas', async () => {
    const v = (await createProduct(admin, { name: 'Reporte Inventario', variants: [{ presentation: '1', price: 50, sku: 'REP-I' }] })).variants[0].id;
    const lot = await receive(admin, v, 10, { unitCost: 20, lotCode: 'RI', expiresAt: day(20) });
    await admin.post('/api/admin/inventory/adjustments', { lotId: lot.id, type: 'SHRINKAGE', quantity: 2, reason: 'Envase roto' });
    const exp = await admin.get('/api/admin/reports/expiring');
    expect(exp.body.rows.find((x: { lot: string }) => x.lot === 'RI')).toMatchObject({ units: 8, costAtRisk: 160 });
    const val = await admin.get('/api/admin/reports/inventory-value');
    expect(val.body.rows.find((x: { sku: string }) => x.sku === 'REP-I')).toMatchObject({ units: 8, costValue: 160, retailValue: 400 });
    const sh = await admin.get('/api/admin/reports/shrinkage');
    expect(sh.body.rows[0]).toMatchObject({ sku: 'REP-I', units: 2, cost: 40, reason: 'Envase roto' });
  });

  it('exporta a Excel', async () => {
    for (const rep of ['sales', 'expiring', 'inventory-value', 'shrinkage']) {
      const r = await admin.get(`/api/admin/reports/${rep}?format=xlsx`);
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toMatch(/spreadsheetml/);
    }
  });
});

describe('Sitio web y ajustes', () => {
  it('los ajustes se reflejan en la tienda (envío, WhatsApp, cuentas, barra de anuncio)', async () => {
    await admin.patch('/api/admin/site/settings', {
      shippingCost: 40, freeShippingFrom: 800,
      whatsapp: { visible: true, number: '50212345678', message: 'Hola' },
      announcementBar: { visible: true, text: 'Envío gratis desde Q800' },
      bankAccounts: [{ bank: 'BAM', accountName: 'Sindy', accountNumber: '999', accountType: 'Ahorro' }],
    });
    const s = await store.get('/store');
    expect(s.body).toMatchObject({ shipping: { cost: 40, freeFrom: 800 }, whatsapp: { number: '50212345678' }, announcementBar: { text: 'Envío gratis desde Q800' } });
    expect(s.body.bankAccounts[0].bank).toBe('BAM');
  });

  it('rechaza ajustes inválidos', async () => {
    expect((await admin.patch('/api/admin/site/settings', { shippingCost: -5 })).status).toBe(400);
    expect((await admin.patch('/api/admin/site/settings', { whatsapp: { visible: true, number: 'abc', message: '' } })).status).toBe(400);
  });

  it('banners programados solo aparecen en sus fechas', async () => {
    await admin.post('/api/admin/site/banners', { title: 'Vigente', imageUrl: '/uploads/a.jpg' });
    await admin.post('/api/admin/site/banners', { title: 'Futuro', imageUrl: '/uploads/b.jpg', startsAt: day(5) });
    const home = await store.get('/home');
    const hero = home.body.sections.find((x: { type: string }) => x.type === 'HERO_BANNERS');
    expect(hero.banners.map((b: { title: string }) => b.title)).toEqual(['Vigente']);
  });

  it('bloquea enlaces peligrosos y limpia el HTML de las páginas', async () => {
    expect((await admin.post('/api/admin/site/menu', { location: 'HEADER', label: 'Malo', url: 'javascript:alert(1)' })).status).toBe(400);
    const p = await admin.post('/api/admin/site/pages', { slug: 'prueba', title: 'Prueba', content: '<p>Hola</p><script>alert(1)</script><a href="javascript:x">x</a>' });
    expect(p.body.content).not.toMatch(/script|javascript/);
    expect((await store.get('/pages/prueba')).body.title).toBe('Prueba');
  });

  it('los enlaces del menú inicial llevan a páginas que existen en la tienda', async () => {
    const s = await store.get('/store');
    const urls = [...s.body.menu.header, ...s.body.menu.footer].map((m: { url: string }) => m.url);
    const known = /^\/(tienda|productos|necesidades|marcas|kits|ofertas|novedades|categorias|validar-compra|pagina\/[a-z0-9-]+|categoria\/[a-z0-9-]+|marca\/[a-z0-9-]+)$/;
    for (const u of urls) expect(u).toMatch(known);
  });
});

describe('Modo mantenimiento', () => {
  const base = { enabled: false, title: 'En mantenimiento', message: 'Volvemos pronto', imageUrl: null, returnAt: null, autoDisable: false, showContact: true, allowStaffPreview: true };
  const setMaintenance = (m: object) => admin.put('/api/admin/site/maintenance', { ...base, ...m });

  it('apaga los pedidos de la tienda pero el panel sigue funcionando', async () => {
    const v = (await createProduct(admin, { name: 'Mantenimiento', variants: [{ presentation: '1', price: 10 }] })).variants[0].id;
    await receive(admin, v, 5);
    expect((await setMaintenance({ enabled: true })).status).toBe(200);
    const m = await request(app).get('/api/public/maintenance');
    expect(m.body).toMatchObject({ active: true, preview: false });
    expect((await storeOrder([{ variantId: v, quantity: 1 }])).status).toBe(503);
    // Un usuario del panel ve la tienda en vista previa.
    expect((await admin.get('/api/public/maintenance')).body.preview).toBe(true);
    expect((await manualOrder(admin, [{ variantId: v, quantity: 1 }])).status).toBe(201);
    await setMaintenance({ enabled: false });
    expect((await storeOrder([{ variantId: v, quantity: 1 }])).status).toBe(201);
  });

  it('con apagado automático, termina sola al llegar la fecha de regreso', async () => {
    await setMaintenance({ enabled: true, autoDisable: true, returnAt: new Date(Date.now() + 3600_000).toISOString() });
    expect((await request(app).get('/api/public/maintenance')).body.active).toBe(true);
    await setMaintenance({ enabled: true, autoDisable: true, returnAt: new Date(Date.now() - 60_000).toISOString() });
    expect((await request(app).get('/api/public/maintenance')).body.active).toBe(false);
    await setMaintenance({ enabled: false });
  });
});
