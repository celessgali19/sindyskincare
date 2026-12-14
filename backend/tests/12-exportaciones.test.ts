// Exportaciones a Excel: el archivo debe decir lo mismo que la pantalla del panel, con números como números
// y sin abrir la puerta a fórmulas maliciosas escritas en nombres de productos.
import { beforeAll, describe, expect, it } from 'vitest';
import { commitImport, createOperator, createProduct, day, download, login, manualOrder, previewImport, prisma, PRODUCT_HEADERS, readXlsx, receive, resetDb, xlsx, type Panel } from './helpers';

let admin: Panel;

beforeAll(async () => {
  await resetDb();
  admin = await login();
  // Datos: tres productos (uno con nombre "peligroso"), ventas despachadas, una merma y lotes por vencer.
  const a = (await createProduct(admin, { name: 'Exportable Uno', variants: [{ presentation: '30 ml', price: 120, sku: 'EXP-1' }] })).variants[0].id;
  const b = (await createProduct(admin, { name: '=HYPERLINK("http://malo.test","clic")', variants: [{ presentation: '50 ml', price: 80.5, sku: 'EXP-2' }] })).variants[0].id;
  const c = (await createProduct(admin, { name: 'Ñandú & "Comillas", Coma', variants: [{ presentation: '1', price: 33.33, sku: 'EXP-3' }] })).variants[0].id;
  await receive(admin, a, 10, { unitCost: 60, expiresAt: day(20), lotCode: 'A1' });
  await receive(admin, b, 10, { unitCost: 40.25, expiresAt: day(400) });
  await receive(admin, c, 9, { unitCost: 11.11 });
  for (const items of [[{ variantId: a, quantity: 2 }, { variantId: b, quantity: 1 }], [{ variantId: c, quantity: 3 }]]) {
    const o = await manualOrder(admin, items);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
  }
  const lot = await prisma.inventoryLot.findFirstOrThrow({ where: { lotCode: 'A1' } });
  await admin.post('/api/admin/inventory/adjustments', { lotId: lot.id, type: 'SHRINKAGE', quantity: 1, reason: 'Se rompió' });
});

const xl = async (url: string) => {
  const r = await download(admin, url);
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toContain('spreadsheetml');
  return readXlsx(r.body);
};

describe('Reportes exportados', () => {
  it('ventas: mismas filas y totales que en pantalla, con números como números', async () => {
    const json = (await admin.get('/api/admin/reports/sales')).body;
    const { rows } = await xl('/api/admin/reports/sales?format=xlsx');
    expect(rows[0]).toEqual(['SKU', 'Producto', 'Presentación', 'Unidades', 'Ventas (Q)', 'Costo (Q)', 'Ganancia (Q)', 'Margen %', 'Unidades sin costo']);
    expect(rows).toHaveLength(json.rows.length + 1);
    for (const [i, r] of json.rows.entries()) {
      expect(rows[i + 1]).toEqual([r.sku, r.product, r.presentation, r.units, r.revenue, r.cost, r.profit, r.margin, r.unitsWithoutCost]);
    }
    const sumXlsx = rows.slice(1).reduce((s, r) => s + (r[4] as number), 0);
    expect(Math.round(sumXlsx * 100) / 100).toBe(json.summary.revenue);
    expect(typeof rows[1][4]).toBe('number');
  });

  it('un nombre que empieza con "=" se exporta como texto, no como fórmula', async () => {
    const { ws } = await xl('/api/admin/reports/sales?format=xlsx');
    let found = false;
    ws.eachRow((row) => row.eachCell((cell) => {
      if (String(cell.value).includes('HYPERLINK')) {
        found = true;
        expect(cell.type).not.toBe(6); // 6 = fórmula en ExcelJS
        expect(typeof cell.value).toBe('string');
      }
    }));
    expect(found).toBe(true);
  });

  it('tildes, eñes, comillas y comas llegan intactas', async () => {
    const { rows } = await xl('/api/admin/reports/inventory-value?format=xlsx');
    expect(rows.map((r) => r[1])).toContain('Ñandú & "Comillas", Coma');
  });

  it('el filtro de fechas también se aplica al archivo (un periodo sin ventas da solo encabezados)', async () => {
    const { rows } = await xl('/api/admin/reports/sales?format=xlsx&from=2020-01-01&to=2020-01-31');
    expect(rows).toHaveLength(1);
  });

  it('valor de inventario, por vencer y mermas coinciden con la pantalla', async () => {
    const inv = (await admin.get('/api/admin/reports/inventory-value')).body;
    const invX = (await xl('/api/admin/reports/inventory-value?format=xlsx')).rows.slice(1);
    expect(invX.map((r) => r[4])).toEqual(inv.rows.map((r: { costValue: number }) => r.costValue));
    const exp = (await admin.get('/api/admin/reports/expiring')).body;
    const expX = (await xl('/api/admin/reports/expiring?format=xlsx')).rows.slice(1);
    expect(expX.map((r) => r[3])).toEqual(exp.rows.map((r: { lot: string }) => r.lot));
    expect(expX[0][3]).toBe('A1');
    const sh = (await admin.get('/api/admin/reports/shrinkage')).body;
    const shX = (await xl('/api/admin/reports/shrinkage?format=xlsx')).rows.slice(1);
    expect(shX).toHaveLength(sh.rows.length);
    expect(shX[0]).toEqual(expect.arrayContaining(['Se rompió', 1]));
  });

  it('un formato o fecha inválidos responden con error claro, no con un archivo roto', async () => {
    expect((await admin.get('/api/admin/reports/sales?format=pdf')).status).toBe(400);
    expect((await admin.get('/api/admin/reports/sales?from=31/12/2026')).status).toBe(400);
  });

  it('si "desde" es posterior a "hasta" se avisa (no se devuelve un reporte vacío sin explicación)', async () => {
    const r = await admin.get('/api/admin/reports/sales?from=2026-12-31&to=2026-01-01');
    expect(r.status).toBe(400);
  });

  it('el operador no puede descargar reportes (tienen costos y ganancias)', async () => {
    const op = await createOperator(admin);
    for (const u of ['/api/admin/reports/sales?format=xlsx', '/api/admin/reports/inventory-value?format=xlsx', '/api/admin/reports/shrinkage?format=xlsx']) {
      expect((await op.get(u)).status).toBe(403);
    }
  });
});

describe('Ida y vuelta: lo cargado por Excel aparece igual en los reportes', () => {
  it('importar productos con inventario y verlos en el valor de inventario exportado', async () => {
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [
      ['RT-1', 'Ida Vuelta', '15 ml', 'COSRX', 'Sérums', 'Q1,250.00', '700.5', 4, 'RT-L1', '2029-12-31', '', 'Sí'],
    ]));
    expect(p.body.ok).toBe(1);
    await commitImport(admin, p.body.batchId);
    const { rows } = await xl('/api/admin/reports/inventory-value?format=xlsx');
    const r = rows.find((x) => x[0] === 'RT-1')!;
    expect(r).toEqual(['RT-1', 'Ida Vuelta', '15 ml', 4, 2802, 5000, 0]);
  });

  it('la plantilla de productos lista las marcas y categorías actuales, incluso las recién creadas', async () => {
    await admin.post('/api/admin/brands', { name: 'Marca Nueva, S.A.', origin: 'KOREAN' });
    const t = await download(admin, '/api/admin/imports/templates/products');
    const { wb } = await readXlsx(t.body);
    expect(wb.getWorksheet('Listas')!.getColumn(1).values).toContain('Marca Nueva, S.A.');
    // Y esa marca con coma en el nombre se puede usar al importar.
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [['MN-1', 'Producto Marca Coma', '1', 'Marca Nueva, S.A.', '', 10, '', '', '', '', '', '']]));
    expect(p.body.rows[0]).toMatchObject({ ok: true });
  });
});

describe('Descarga de productos', () => {
  it('una fila por presentación, con existencias, respetando los filtros de la lista', async () => {
    const { rows } = await xl('/api/admin/products/export?q=EXP-');
    expect(rows[0]).toEqual(['SKU', 'Nombre', 'Presentación', 'Marca', 'Categoría', 'Precio (Q)', 'Descripción', 'Ingredientes clave', 'Tipo de piel', 'Modo de uso', 'Precauciones', 'Visible en tienda', 'Existencias', 'Disponible']);
    expect(rows.slice(1).map((r) => r[0]).sort()).toEqual(['EXP-1', 'EXP-2', 'EXP-3']);
    const uno = rows.find((r) => r[0] === 'EXP-1')!;
    expect(uno.slice(0, 3)).toEqual(['EXP-1', 'Exportable Uno', '30 ml']);
    expect(uno[5]).toBe(120);
    expect(uno[12]).toBe(7); // 10 recibidas - 2 vendidas - 1 merma
    // El nombre con "=" llega como texto.
    expect(rows.find((r) => r[0] === 'EXP-2')![1]).toBe('=HYPERLINK("http://malo.test","clic")');
  });

  it('el archivo descargado se puede volver a subir para editar en bloque sin duplicar existencias', async () => {
    const r = await download(admin, '/api/admin/products/export?q=EXP-1');
    const p = await previewImport(admin, 'products', r.body, 'productos.xlsx');
    expect(p.body).toMatchObject({ total: 1, ok: 1 });
    expect(p.body.rows[0].action).toBe('Actualizar');
    await commitImport(admin, p.body.batchId);
    const { rows } = await xl('/api/admin/products/export?q=EXP-1');
    expect(rows[1][12]).toBe(7);
  });

  it('el operador no puede descargarlo', async () => {
    const op = await createOperator(admin);
    expect((await op.get('/api/admin/products/export')).status).toBe(403);
  });
});
