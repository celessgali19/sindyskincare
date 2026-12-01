// Entradas por lote, vencimientos, ajustes (merma, devolución, conteo) y alertas.
import { beforeAll, describe, expect, it } from 'vitest';
import { available, createProduct, day, login, onHand, prisma, receive, resetDb, store, type Panel } from './helpers';

let admin: Panel;

beforeAll(async () => {
  await resetDb();
  admin = await login();
});

describe('Entradas de inventario', () => {
  it('cada entrada crea un lote con costo, vencimiento y un movimiento', async () => {
    const p = await createProduct(admin, { name: 'Crema Lotes', variants: [{ presentation: '50 ml', price: 150 }] });
    const v = p.variants[0].id;
    const lot = await receive(admin, v, 10, { unitCost: 70, lotCode: 'L-A', expiresAt: day(300) });
    expect(lot.lotCode).toBe('L-A');
    await receive(admin, v, 5, { unitCost: 75 }); // lote automático
    expect(await onHand(v)).toBe(15);
    const mv = await admin.get(`/api/admin/inventory/movements?variantId=${v}`);
    expect(mv.body.total).toBe(2);
    expect(mv.body.items.every((m: { type: string }) => m.type === 'PURCHASE')).toBe(true);
  });

  it('no permite repetir el código de lote en la misma presentación', async () => {
    const p = await createProduct(admin, { name: 'Lote Repetido', variants: [{ presentation: '1', price: 10 }] });
    await receive(admin, p.variants[0].id, 1, { lotCode: 'X1' });
    const r = await admin.post('/api/admin/inventory/entries', { variantId: p.variants[0].id, quantity: 1, unitCost: 1, lotCode: 'X1' });
    expect(r.status).toBe(400);
  });

  it('rechaza cantidad cero, negativa o decimal', async () => {
    const p = await createProduct(admin, { name: 'Cantidades', variants: [{ presentation: '1', price: 10 }] });
    for (const quantity of [0, -3, 1.5]) {
      expect((await admin.post('/api/admin/inventory/entries', { variantId: p.variants[0].id, quantity, unitCost: 1 })).status).toBe(400);
    }
  });

  it('una entrada a una presentación inexistente responde 404/400, no error interno', async () => {
    const r = await admin.post('/api/admin/inventory/entries', { variantId: 999999, quantity: 1, unitCost: 1 });
    expect([400, 404]).toContain(r.status);
  });
});

describe('Vencimientos', () => {
  it('un lote vencido no se vende en la tienda (si está configurado) pero sí cuenta en bodega', async () => {
    const p = await createProduct(admin, { name: 'Producto Vencido', variants: [{ presentation: '1', price: 10 }] });
    const v = p.variants[0].id;
    await receive(admin, v, 4, { lotCode: 'VENCIDO', expiresAt: day(-5) });
    expect(await onHand(v)).toBe(4);
    expect(await available(v)).toBe(0);
    expect((await store.get(`/products/${p.slug}`)).body.inStock).toBe(false);
  });

  it('un lote que vence hoy sigue vendible', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(new Date());
    const p = await createProduct(admin, { name: 'Vence Hoy', variants: [{ presentation: '1', price: 10 }] });
    await receive(admin, p.variants[0].id, 2, { expiresAt: today });
    expect(await available(p.variants[0].id)).toBe(2);
  });

  it('se puede corregir el vencimiento de un lote y queda en la bitácora', async () => {
    const p = await createProduct(admin, { name: 'Corrige Vencimiento', variants: [{ presentation: '1', price: 10 }] });
    const lot = await receive(admin, p.variants[0].id, 3, { expiresAt: day(-1) });
    expect(await available(p.variants[0].id)).toBe(0);
    const r = await admin.patch(`/api/admin/inventory/lots/${lot.id}`, { expiresAt: day(200), reason: 'Error de digitación' });
    expect(r.status).toBe(200);
    expect(await available(p.variants[0].id)).toBe(3);
    expect(await prisma.auditLog.count({ where: { action: 'lot-expiry', entityId: String(lot.id) } })).toBe(1);
  });

  it('las alertas muestran lotes por vencer y vencidos según los días configurados', async () => {
    const p = await createProduct(admin, { name: 'Alerta Vencimiento', variants: [{ presentation: '1', price: 10 }] });
    await receive(admin, p.variants[0].id, 1, { lotCode: 'PRONTO', expiresAt: day(30) });
    await receive(admin, p.variants[0].id, 1, { lotCode: 'LEJOS', expiresAt: day(400) });
    const a = await admin.get('/api/admin/inventory/alerts');
    const codes = a.body.expiring.map((l: { lotCode: string }) => l.lotCode);
    expect(codes).toContain('PRONTO');
    expect(codes).not.toContain('LEJOS');
    expect(a.body.expired.map((l: { lotCode: string }) => l.lotCode)).toContain('VENCIDO');
    await admin.patch('/api/admin/site/settings', { expiryAlertDays: 10 });
    const b = await admin.get('/api/admin/inventory/alerts');
    expect(b.body.expiring.map((l: { lotCode: string }) => l.lotCode)).not.toContain('PRONTO');
    await admin.patch('/api/admin/site/settings', { expiryAlertDays: 60 });
  });

  it('si se desactiva "ocultar vencidos", los lotes vencidos vuelven a ser vendibles', async () => {
    const p = await createProduct(admin, { name: 'Vencido Vendible', variants: [{ presentation: '1', price: 10 }] });
    await receive(admin, p.variants[0].id, 2, { expiresAt: day(-3) });
    await admin.patch('/api/admin/site/settings', { hideExpiredLots: false });
    expect(await available(p.variants[0].id)).toBe(2);
    await admin.patch('/api/admin/site/settings', { hideExpiredLots: true });
    expect(await available(p.variants[0].id)).toBe(0);
  });
});

describe('Ajustes manuales', () => {
  it('merma descuenta y conteo físico corrige en ambos sentidos (las devoluciones se prueban con pedidos)', async () => {
    const p = await createProduct(admin, { name: 'Ajustes', variants: [{ presentation: '1', price: 10 }] });
    const v = p.variants[0].id;
    const lot = await receive(admin, v, 10);
    const adj = (type: string, quantity: number) => admin.post('/api/admin/inventory/adjustments', { lotId: lot.id, type, quantity, reason: 'Prueba de ajuste' });
    expect((await adj('SHRINKAGE', 2)).status).toBe(201);
    expect(await onHand(v)).toBe(8);
    expect((await adj('SHRINKAGE', -1)).status).toBe(201); // el signo se ignora: siempre descuenta
    expect(await onHand(v)).toBe(7);
    expect((await adj('CUSTOMER_RETURN', 1)).status).toBe(400); // nada ha salido de este lote en pedidos
    expect((await adj('COUNT_ADJUSTMENT', -3)).status).toBe(201);
    expect(await onHand(v)).toBe(4);
    expect((await adj('COUNT_ADJUSTMENT', 2)).status).toBe(201);
    expect(await onHand(v)).toBe(6);
  });

  it('no deja un lote en negativo y exige motivo', async () => {
    const p = await createProduct(admin, { name: 'Sin Negativos', variants: [{ presentation: '1', price: 10 }] });
    const lot = await receive(admin, p.variants[0].id, 2);
    expect((await admin.post('/api/admin/inventory/adjustments', { lotId: lot.id, type: 'SHRINKAGE', quantity: 5, reason: 'Se rompieron' })).status).toBe(400);
    expect((await admin.post('/api/admin/inventory/adjustments', { lotId: lot.id, type: 'SHRINKAGE', quantity: 1, reason: '' })).status).toBe(400);
    expect(await onHand(p.variants[0].id)).toBe(2);
  });

  it('dos mermas simultáneas no dejan el lote en negativo', async () => {
    const p = await createProduct(admin, { name: 'Concurrencia', variants: [{ presentation: '1', price: 10 }] });
    const lot = await receive(admin, p.variants[0].id, 3);
    const rs = await Promise.all([1, 2, 3].map(() => admin.post('/api/admin/inventory/adjustments', { lotId: lot.id, type: 'SHRINKAGE', quantity: 2, reason: 'Simultáneo' })));
    expect(rs.filter((r) => r.status === 201).length).toBe(1);
    expect(await onHand(p.variants[0].id)).toBe(1);
  });

  it('stock bajo aparece en alertas con el mínimo propio de la presentación', async () => {
    const p = await createProduct(admin, { name: 'Stock Bajo', variants: [{ presentation: '1', price: 10, lowStockThreshold: 10 }] });
    await receive(admin, p.variants[0].id, 8);
    const a = await admin.get('/api/admin/inventory/alerts');
    expect(a.body.lowStock.map((x: { sku: string }) => x.sku)).toContain(p.variants[0].sku);
  });

  it('proveedores: se crean y se asocian al lote', async () => {
    const s = await admin.post('/api/admin/inventory/suppliers', { name: 'Distribuidora Prueba', email: '' });
    expect(s.status).toBe(201);
    const p = await createProduct(admin, { name: 'Con Proveedor', variants: [{ presentation: '1', price: 10 }] });
    const r = await admin.post('/api/admin/inventory/entries', { variantId: p.variants[0].id, quantity: 1, unitCost: 1, supplierId: s.body.id });
    expect(r.body.supplierId).toBe(s.body.id);
  });
});
