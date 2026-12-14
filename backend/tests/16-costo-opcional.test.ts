// Costo opcional: productos y lotes pueden entrar con cantidad pero sin costo (Excel y panel).
// Los reportes no cuentan esas unidades como Q0: las informan como "sin costo" y dejan la ganancia pendiente.
// Al registrar el costo del lote después, las ventas y mermas hechas sin costo lo toman.
import { beforeAll, describe, expect, it } from 'vitest';
import { commitImport, createOperator, createProduct, day, download, ENTRY_HEADERS, login, manualOrder, previewImport, prisma, PRODUCT_HEADERS, readXlsx, receive, resetDb, xlsx, type Panel } from './helpers';

let admin: Panel;

beforeAll(async () => {
  await resetDb();
  admin = await login();
});

const salesRow = async (sku: string) => (await admin.get('/api/admin/reports/sales')).body.rows.find((x: { sku: string }) => x.sku === sku);
const dispatch = async (items: { variantId: number; quantity: number }[]) => {
  const o = await manualOrder(admin, items);
  expect(o.status).toBe(201);
  await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
  expect((await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {})).status).toBe(200);
  return o.body.id as number;
};

describe('Excel sin costo', () => {
  it('productos: una fila con cantidad y sin costo pasa con aviso y crea el lote sin costo', async () => {
    const buf = await xlsx(PRODUCT_HEADERS, [
      ['SC-1', 'Sin Costo Uno', '30 ml', 'CeraVe', 'Limpiadores', 120, '', 7, 'SC-L1', '2028-01-31', '', 'Sí'],
      ['SC-2', 'Con Costo Dos', '30 ml', 'CeraVe', 'Limpiadores', 100, 55, 3, '', '', '', ''],
    ]);
    const p = await previewImport(admin, 'products', buf);
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ total: 2, ok: 2, withErrors: 0 });
    expect(p.body.rows[0].warnings).toEqual([expect.stringMatching(/^Sin costo/)]);
    expect(p.body.rows[0].data.cost).toBeNull();
    expect(p.body.rows[1].warnings).toEqual([]);
    expect((await commitImport(admin, p.body.batchId)).body.applied).toBe(2);
    const lot = await prisma.inventoryLot.findFirstOrThrow({ where: { variant: { sku: 'SC-1' } } });
    expect(lot).toMatchObject({ lotCode: 'SC-L1', quantityOnHand: 7, unitCost: null });
    const mv = await prisma.stockMovement.findFirstOrThrow({ where: { lotId: lot.id } });
    expect(mv).toMatchObject({ type: 'PURCHASE', quantity: 7, unitCost: null });
  });

  it('entradas: el costo vacío también es solo un aviso', async () => {
    const buf = await xlsx(ENTRY_HEADERS, [['SC-2', 4, '', 'SC-E1', '', '', '']]);
    const p = await previewImport(admin, 'stock', buf);
    expect(p.body).toMatchObject({ ok: 1, withErrors: 0 });
    expect(p.body.rows[0].warnings).toHaveLength(1);
    expect((await commitImport(admin, p.body.batchId)).body.applied).toBe(1);
    expect((await prisma.inventoryLot.findFirstOrThrow({ where: { lotCode: 'SC-E1' } })).unitCost).toBeNull();
  });

  it('un costo escrito mal sigue siendo error (no se confunde con vacío)', async () => {
    const buf = await xlsx(PRODUCT_HEADERS, [['SC-3', 'Costo Malo', '1', '', '', 10, 'abc', 2, '', '', '', '']]);
    const p = await previewImport(admin, 'products', buf);
    expect(p.body.rows[0].errors).toContain('Costo inválido');
  });

  it('las plantillas ya no marcan el costo como obligatorio', async () => {
    for (const kind of ['products', 'stock']) {
      const { ws } = await readXlsx((await download(admin, `/api/admin/imports/templates/${kind}`)).body);
      const cell = ws.getRow(1).getCell(kind === 'products' ? 7 : 3);
      expect(String(cell.value)).toMatch(/Costo/);
      expect(JSON.stringify(cell.note)).toMatch(/Opcional/);
    }
  });
});

describe('Panel sin costo', () => {
  it('registrar entrada sin costo (vacío o null) crea el lote sin costo, nunca Q0', async () => {
    const v = (await createProduct(admin, { name: 'Entrada Sin Costo', variants: [{ presentation: '1', price: 80, sku: 'SC-P' }] })).variants[0].id;
    const a = await admin.post('/api/admin/inventory/entries', { variantId: v, quantity: 2, unitCost: null, lotCode: 'N1' });
    const b = await admin.post('/api/admin/inventory/entries', { variantId: v, quantity: 2, unitCost: '', lotCode: 'N2' });
    const c = await admin.post('/api/admin/inventory/entries', { variantId: v, quantity: 2, lotCode: 'N3' });
    for (const r of [a, b, c]) {
      expect(r.status).toBe(201);
      expect(r.body.unitCost).toBeNull();
    }
    expect((await admin.post('/api/admin/inventory/entries', { variantId: v, quantity: 1, unitCost: -1 })).status).toBe(400);
  });

  it('el filtro "sin costo" de lotes lista solo los pendientes', async () => {
    const r = await admin.get('/api/admin/inventory/lots?withoutCost=true&pageSize=100');
    expect(r.body.items.length).toBeGreaterThan(0);
    expect(r.body.items.every((l: { unitCost: unknown }) => l.unitCost === null)).toBe(true);
    expect(r.body.items.map((l: { lotCode: string }) => l.lotCode)).toEqual(expect.arrayContaining(['SC-L1', 'SC-E1', 'N1']));
  });

  it('el operador puede registrar entradas sin costo pero no puede poner costos', async () => {
    const operator = await createOperator(admin);
    const lot = await prisma.inventoryLot.findFirstOrThrow({ where: { lotCode: 'N1' } });
    expect((await operator.patch(`/api/admin/inventory/lots/${lot.id}`, { unitCost: 10 })).status).toBe(403);
    // Sí puede seguir corrigiendo el vencimiento.
    expect((await operator.patch(`/api/admin/inventory/lots/${lot.id}`, { expiresAt: day(100) })).status).toBe(200);
    expect((await prisma.inventoryLot.findUniqueOrThrow({ where: { id: lot.id } })).unitCost).toBeNull();
  });
});

describe('Reportes con lotes sin costo', () => {
  let v: number;
  let lotId: number;

  beforeAll(async () => {
    v = (await createProduct(admin, { name: 'Venta Sin Costo', variants: [{ presentation: '1', price: 100, sku: 'SC-V' }] })).variants[0].id;
    lotId = (await admin.post('/api/admin/inventory/entries', { variantId: v, quantity: 10, lotCode: 'SV', expiresAt: day(30) })).body.id;
  });

  it('ventas: las unidades sin costo no cuentan como Q0 y la ganancia queda pendiente', async () => {
    await dispatch([{ variantId: v, quantity: 3 }]);
    expect(await salesRow('SC-V')).toMatchObject({ units: 3, revenue: 300, cost: 0, profit: null, margin: null, unitsWithoutCost: 3 });
    const s = (await admin.get('/api/admin/reports/sales')).body.summary;
    expect(s.unitsWithoutCost).toBe(3);
    expect(s.grossProfit).toBeNull();
    // La gráfica por día tampoco inventa ganancia.
    const days = (await admin.get('/api/admin/reports/sales-by-day')).body;
    expect(days.some((d: { profit: number | null }) => d.profit === null)).toBe(true);
    // En Excel la ganancia va vacía y se ve cuántas unidades faltan.
    const { rows } = await readXlsx((await download(admin, '/api/admin/reports/sales?format=xlsx')).body);
    const x = rows.find((r) => r[0] === 'SC-V')!;
    expect(x[6] ?? null).toBeNull();
    expect(x[8]).toBe(3);
  });

  it('por vencer, valor de inventario y mermas marcan las unidades sin costo', async () => {
    await admin.post('/api/admin/inventory/adjustments', { lotId, type: 'SHRINKAGE', quantity: 1, reason: 'Golpeado' });
    const exp = (await admin.get('/api/admin/reports/expiring')).body;
    expect(exp.rows.find((r: { lot: string }) => r.lot === 'SV')).toMatchObject({ units: 6, costAtRisk: null });
    expect(exp.unitsWithoutCost).toBeGreaterThanOrEqual(6);
    const val = (await admin.get('/api/admin/reports/inventory-value')).body;
    expect(val.rows.find((r: { sku: string }) => r.sku === 'SC-V')).toMatchObject({ units: 6, costValue: null, unitsWithoutCost: 6 });
    // Producto con un lote con costo y otro sin costo: el valor a costo es solo el de las unidades conocidas.
    const mixed = val.rows.find((r: { sku: string }) => r.sku === 'SC-2');
    expect(mixed).toMatchObject({ units: 7, costValue: 165, unitsWithoutCost: 4 });
    expect(val.totals.unitsWithoutCost).toBeGreaterThanOrEqual(10);
    const sh = (await admin.get('/api/admin/reports/shrinkage')).body;
    expect(sh.rows.find((r: { sku: string }) => r.sku === 'SC-V')).toMatchObject({ units: 1, cost: null });
    expect(sh.unitsWithoutCost).toBe(1);
  });

  it('al registrar el costo del lote, las ventas y mermas anteriores lo toman', async () => {
    const r = await admin.patch(`/api/admin/inventory/lots/${lotId}`, { unitCost: 40, reason: 'Llegó la factura' });
    expect(r.status).toBe(200);
    expect(Number(r.body.unitCost)).toBe(40);
    expect(await salesRow('SC-V')).toMatchObject({ units: 3, revenue: 300, cost: 120, profit: 180, margin: 60, unitsWithoutCost: 0 });
    const sh = (await admin.get('/api/admin/reports/shrinkage')).body;
    expect(sh.rows.find((r: { sku: string }) => r.sku === 'SC-V')).toMatchObject({ cost: 40 });
    const val = (await admin.get('/api/admin/reports/inventory-value')).body;
    expect(val.rows.find((r: { sku: string }) => r.sku === 'SC-V')).toMatchObject({ costValue: 240, unitsWithoutCost: 0 });
    const log = await prisma.auditLog.findFirst({ where: { action: 'lot-cost', entityId: String(lotId) } });
    expect(log).toBeTruthy();
  });

  it('devolución de un lote sin costo: no infla la ganancia y se corrige al registrar el costo', async () => {
    const w = (await createProduct(admin, { name: 'Devuelto Sin Costo', variants: [{ presentation: '1', price: 50, sku: 'SC-R' }] })).variants[0].id;
    const lot = (await admin.post('/api/admin/inventory/entries', { variantId: w, quantity: 5, lotCode: 'SR' })).body.id;
    const orderId = await dispatch([{ variantId: w, quantity: 2 }]);
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId } });
    expect((await admin.post(`/api/admin/orders/${orderId}/returns`, { items: [{ orderItemId: item.id, quantity: 1 }], restock: true, reason: 'Cambio' })).status).toBe(201);
    expect(await salesRow('SC-R')).toMatchObject({ units: 1, revenue: 50, profit: null, unitsWithoutCost: 1 });
    expect((await prisma.orderReturn.findFirstOrThrow({ where: { orderItemId: item.id } })).cost).toBeNull();
    await admin.patch(`/api/admin/inventory/lots/${lot}`, { unitCost: 20 });
    expect(Number((await prisma.orderReturn.findFirstOrThrow({ where: { orderItemId: item.id } })).cost)).toBe(20);
    // Vendió 2 (costo 40), regresó 1 al inventario (costo 20): costo neto 20, ganancia 30.
    expect(await salesRow('SC-R')).toMatchObject({ units: 1, revenue: 50, cost: 20, profit: 30, unitsWithoutCost: 0 });
  });

  it('el operador sigue sin ver costos (tampoco "sin costo")', async () => {
    const operator = await createOperator(admin);
    const lots = await operator.get('/api/admin/inventory/lots?pageSize=100');
    expect(JSON.stringify(lots.body)).not.toMatch(/unitCost/);
    // El filtro "sin costo" no le sirve para deducir costos: se ignora.
    const filtered = await operator.get('/api/admin/inventory/lots?withoutCost=true&pageSize=100');
    expect(filtered.body.total).toBe(lots.body.total);
  });
});
