// Excel, segunda ronda: archivos "de la vida real" (plantilla rellenada, celdas con formato de fecha,
// fórmulas, números con formato europeo, textos larguísimos, kits, confirmaciones simultáneas).
import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  commitImport, createProduct, download, ENTRY_HEADERS, login, onHand, previewImport, prisma, PRODUCT_HEADERS, receive, resetDb, store, xlsx, type Panel,
} from './helpers';

let admin: Panel;

beforeAll(async () => {
  await resetDb();
  admin = await login();
});

const row = (o: Partial<Record<'sku' | 'name' | 'presentation' | 'brand' | 'categories' | 'price' | 'cost' | 'quantity' | 'lot' | 'expiresAt' | 'description' | 'visible', unknown>>) =>
  [o.sku ?? '', o.name ?? '', o.presentation ?? '', o.brand ?? '', o.categories ?? '', o.price ?? '', o.cost ?? '', o.quantity ?? '', o.lot ?? '', o.expiresAt ?? '', o.description ?? '', o.visible ?? ''];

describe('Plantilla descargada y rellenada', () => {
  it('se rellena la plantilla del panel (con notas y listas), se borran los ejemplos y se importa', async () => {
    const t = await download(admin, '/api/admin/imports/templates/products');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(t.body);
    const ws = wb.getWorksheet('Productos')!;
    ws.spliceRows(2, 2); // borra las 2 filas de ejemplo
    ws.getRow(2).values = row({ name: 'Sérum Niacinamida', presentation: '30 ml', brand: 'The Ordinary', categories: 'Sérums', price: 120, cost: 60, quantity: 10, expiresAt: new Date(Date.UTC(2028, 0, 15)), visible: 'Sí' });
    ws.getRow(3).values = row({ name: 'Sérum Niacinamida', presentation: '60 ml', brand: 'the ordinary', categories: 'sérums', price: 200, visible: 'No' });
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const p = await previewImport(admin, 'products', buf, 'plantilla-productos.xlsx');
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ total: 2, ok: 2 });
    expect((await commitImport(admin, p.body.batchId)).status).toBe(200);
    const prod = await prisma.product.findFirstOrThrow({ where: { name: 'Sérum Niacinamida' }, include: { variants: true } });
    expect(prod.variants).toHaveLength(2);
    // La fecha venía como celda de fecha de Excel, no como texto.
    const lot = await prisma.inventoryLot.findFirstOrThrow({ where: { variantId: prod.variants.find((v) => v.presentation === '30 ml')!.id } });
    expect(lot.expiresAt!.toISOString().slice(0, 10)).toBe('2028-01-15');
  });

  it('la plantilla de entradas también se puede rellenar y subir', async () => {
    const v = await prisma.productVariant.findFirstOrThrow({ where: { presentation: '30 ml', product: { name: 'Sérum Niacinamida' } } });
    const t = await download(admin, '/api/admin/imports/templates/stock');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(t.body);
    const ws = wb.getWorksheet('Entradas')!;
    ws.getRow(2).values = [v.sku, 5, 58.5, 'NIA-02', '2029-03-31', 'Distribuidora Central', ''];
    const p = await previewImport(admin, 'stock', Buffer.from(await wb.xlsx.writeBuffer()));
    expect(p.body).toMatchObject({ total: 1, ok: 1 });
    expect((await commitImport(admin, p.body.batchId)).status).toBe(200);
    expect(await onHand(v.id)).toBe(15);
  });
});

describe('Celdas y formatos', () => {
  it('encabezados en otro orden, con mayúsculas, tildes o espacios de más', async () => {
    const headers = ['  precio (q) ', 'NOMBRE', 'presentacion', 'sku'];
    const p = await previewImport(admin, 'products', await xlsx(headers, [[99, 'Bálsamo Orden', '10 g', 'BAL-ORD-10']]));
    expect(p.status).toBe(200);
    expect(p.body.rows[0]).toMatchObject({ ok: true, data: { sku: 'BAL-ORD-10', price: 99 } });
  });

  it('fórmulas: usa el resultado calculado de la celda', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Hoja');
    ws.addRow(PRODUCT_HEADERS);
    ws.addRow(row({ sku: 'FORM-1', name: 'Producto Fórmula', presentation: '1', cost: 50, quantity: 2 }));
    ws.getCell('F2').value = { formula: 'G2*2', result: 100 };
    const p = await previewImport(admin, 'products', Buffer.from(await wb.xlsx.writeBuffer()));
    expect(p.body.rows[0]).toMatchObject({ ok: true, data: { price: 100 } });
  });

  it('número con formato europeo (1.250,50) no se convierte en Q1.25', async () => {
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [row({ sku: 'EU-1', name: 'Precio Europeo', presentation: '1', price: '1.250,50' })]));
    const r = p.body.rows[0];
    // Se acepta como 1250.50 o se marca como error; nunca como 1.25.
    if (r.ok) expect(r.data.price).toBe(1250.5);
    else expect(r.errors.join(' ')).toMatch(/precio/i);
  });

  it('precio con más de 2 decimales se marca en la vista previa (no se redondea en silencio)', async () => {
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [row({ sku: 'DEC-3', name: 'Tres Decimales', presentation: '1', price: 10.555 })]));
    expect(p.body.rows[0].ok).toBe(false);
  });

  it('precio, costo o cantidad gigantes se detectan en la vista previa, no al confirmar', async () => {
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [
      row({ sku: 'BIG-1', name: 'Precio Gigante', presentation: '1', price: 1e9 }),
      row({ sku: 'BIG-2', name: 'Cantidad Gigante', presentation: '1', price: 10, cost: 5, quantity: 3e9 }),
      row({ sku: 'BIG-3', name: 'Costo Gigante', presentation: '1', price: 10, cost: 1e9, quantity: 1 }),
    ]));
    expect(p.body.rows.map((r: { ok: boolean }) => r.ok)).toEqual([false, false, false]);
  });

  it('textos más largos de lo permitido se detectan en la vista previa', async () => {
    const long = (n: number) => 'x'.repeat(n);
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [
      row({ sku: long(70), name: 'SKU Largo', presentation: '1', price: 10 }),
      row({ sku: 'LONG-2', name: long(250), presentation: '1', price: 10 }),
      row({ sku: 'LONG-3', name: 'Presentación Larga', presentation: long(100), price: 10 }),
      row({ sku: 'LONG-4', name: 'Lote Largo', presentation: '1', price: 10, cost: 1, quantity: 1, lot: long(80) }),
    ]));
    expect(p.body.rows.map((r: { ok: boolean }) => r.ok)).toEqual([false, false, false, false]);
  });

  it('fechas imposibles o fuera de rango se rechazan', async () => {
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [
      row({ sku: 'D-1', name: 'Fecha 1', presentation: '1', price: 10, cost: 1, quantity: 1, expiresAt: '31/02/2028' }),
      row({ sku: 'D-2', name: 'Fecha 2', presentation: '1', price: 10, cost: 1, quantity: 1, expiresAt: '2028-13-01' }),
      row({ sku: 'D-3', name: 'Fecha 3', presentation: '1', price: 10, cost: 1, quantity: 1, expiresAt: 'mañana' }),
      row({ sku: 'D-4', name: 'Fecha 4', presentation: '1', price: 10, cost: 1, quantity: 1, expiresAt: '1/3/2028' }),
    ]));
    expect(p.body.rows.map((r: { ok: boolean }) => r.ok)).toEqual([false, false, false, true]);
    expect(p.body.rows[3].data.expiresAt).toBe('2028-03-01');
  });

  it('código de barras largo en el SKU no pierde dígitos', async () => {
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [row({ sku: '7501234567890', name: 'Con Barras', presentation: '1', price: 10 })]));
    expect(p.body.rows[0].data.sku).toBe('7501234567890');
  });

  it('filas vacías intermedias se ignoran y el número de fila del error es el real de Excel', async () => {
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [
      row({ sku: 'F-1', name: 'Fila Uno', presentation: '1', price: 10 }),
      row({}),
      row({}),
      row({ sku: 'F-2', name: 'Fila Mala', presentation: '1', price: 'abc' }),
    ]));
    expect(p.body.total).toBe(2);
    expect(p.body.rows[1].row).toBe(5);
  });
});

describe('Casos de negocio', () => {
  it('dos filas sin SKU con el mismo producto y presentación se marcan como repetidas', async () => {
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [
      row({ name: 'Crema Repetida', presentation: '50 ml', brand: 'CeraVe', price: 100 }),
      row({ name: 'Crema Repetida', presentation: '50 ml', brand: 'CeraVe', price: 100 }),
    ]));
    expect(p.body.rows[1].ok).toBe(false);
  });

  it('una categoría con coma en su nombre no se parte en dos', async () => {
    await admin.post('/api/admin/categories', { name: 'Cuerpo, manos y pies' });
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [
      row({ sku: 'CAT-COMA', name: 'Loción Corporal', presentation: '1', price: 10, categories: 'Cuerpo, manos y pies' }),
      row({ sku: 'CAT-DOS', name: 'Dos Categorías', presentation: '1', price: 10, categories: 'Sérums, Limpiadores' }),
    ]));
    expect(p.body.rows[0]).toMatchObject({ ok: true });
    expect(p.body.rows[0].data.categoryIds).toHaveLength(1);
    expect(p.body.rows[1].data.categoryIds).toHaveLength(2);
  });

  it('actualizar el precio por Excel no vuelve a publicar un producto oculto si la columna Visible está vacía', async () => {
    const prod = await createProduct(admin, { name: 'Oculto Por Ahora', visible: false, variants: [{ presentation: '1', price: 50, sku: 'OCULTO-1' }] });
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [row({ sku: 'OCULTO-1', name: 'Oculto Por Ahora', presentation: '1', price: 55 })]));
    await commitImport(admin, p.body.batchId);
    const after = await prisma.product.findUniqueOrThrow({ where: { id: prod.id }, include: { variants: true } });
    expect(Number(after.variants[0].price)).toBe(55);
    expect(after.visible).toBe(false);
  });

  it('cargar inventario a un kit se marca en la vista previa y no tumba el resto de la carga', async () => {
    const comp = await createProduct(admin, { name: 'Componente Excel', variants: [{ presentation: '1', price: 50, sku: 'COMP-X' }] });
    const kit = await createProduct(admin, { name: 'Kit Excel', isKit: true, variants: [{ presentation: 'Kit', price: 90, sku: 'KIT-X' }] });
    await admin.put(`/api/admin/products/variants/${kit.variants[0].id}/kit`, { components: [{ variantId: comp.variants[0].id, quantity: 1 }] });
    const p = await previewImport(admin, 'stock', await xlsx(ENTRY_HEADERS, [['KIT-X', 5, 40], ['COMP-X', 5, 30]]));
    expect(p.body.rows[0].ok).toBe(false);
    expect(p.body.rows[1].ok).toBe(true);
    expect((await commitImport(admin, p.body.batchId, true)).status).toBe(200);
    expect(await onHand(comp.variants[0].id)).toBe(5);
    const p2 = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, [row({ sku: 'KIT-X', name: 'Kit Excel', presentation: 'Kit', price: 90, cost: 10, quantity: 3 })]));
    expect(p2.body.rows[0].ok).toBe(false);
  });

  it('confirmar la misma carga dos veces a la vez no duplica el inventario', async () => {
    const v = (await createProduct(admin, { name: 'Doble Clic', variants: [{ presentation: '1', price: 50, sku: 'DOBLE-1' }] })).variants[0].id;
    const p = await previewImport(admin, 'stock', await xlsx(ENTRY_HEADERS, [['DOBLE-1', 10, 20]]));
    const rs = await Promise.all([commitImport(admin, p.body.batchId), commitImport(admin, p.body.batchId), commitImport(admin, p.body.batchId)]);
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await onHand(v)).toBe(10);
  });

  it('el mismo SKU en dos archivos de vista previa: el segundo no repite el lote del primero', async () => {
    await createProduct(admin, { name: 'Dos Vistas', variants: [{ presentation: '1', price: 50, sku: 'DOS-1' }] });
    const a = await previewImport(admin, 'stock', await xlsx(ENTRY_HEADERS, [['DOS-1', 1, 20, 'LOTE-A']]));
    const b = await previewImport(admin, 'stock', await xlsx(ENTRY_HEADERS, [['DOS-1', 1, 20, 'LOTE-A']]));
    expect((await commitImport(admin, a.body.batchId)).status).toBe(200);
    const r = await commitImport(admin, b.body.batchId);
    expect(r.status).toBe(400); // el lote ya existe: no entra y lo explica
    expect(r.body.error).toMatch(/LOTE-A/);
  });

  it('una carga de 1,500 filas se revisa y se aplica en tiempo razonable', async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => row({ sku: `MAS-${i}`, name: `Masivo ${i}`, presentation: '1', price: 10 + (i % 50), cost: 5, quantity: 3 }));
    const t0 = Date.now();
    const p = await previewImport(admin, 'products', await xlsx(PRODUCT_HEADERS, rows));
    expect(p.body).toMatchObject({ total: 1500, ok: 1500 });
    const c = await commitImport(admin, p.body.batchId);
    expect(c.status).toBe(200);
    expect(Date.now() - t0).toBeLessThan(60_000);
    expect(await prisma.inventoryLot.count({ where: { variant: { sku: { startsWith: 'MAS-' } } } })).toBe(1500);
    // Lo cargado aparece en la tienda.
    expect((await store.get('/products?q=Masivo 1499')).body.items[0].name).toBe('Masivo 1499');
  }, 120_000);

  it('más de 5,000 filas se rechaza con un mensaje claro', async () => {
    const rows = Array.from({ length: 5001 }, (_, i) => [`X-${i}`, 1, 1]);
    const p = await previewImport(admin, 'stock', await xlsx(ENTRY_HEADERS, rows));
    expect(p.status).toBe(400);
    expect(p.body.error).toMatch(/5,000/);
  }, 60_000);
});

describe('Archivos que no son lo esperado', () => {
  it('un CSV renombrado a .xlsx, un archivo vacío o solo encabezados dan mensajes claros', async () => {
    const csv = await previewImport(admin, 'stock', Buffer.from('SKU,Cantidad\nA,1\n'), 'datos.xlsx');
    expect(csv.status).toBe(400);
    const head = await previewImport(admin, 'stock', await xlsx(ENTRY_HEADERS, []));
    expect(head.status).toBe(400);
    expect(head.body.error).toMatch(/no tiene filas/);
    const empty = await previewImport(admin, 'stock', Buffer.alloc(0), 'vacio.xlsx');
    expect(empty.status).toBe(400);
  });

  it('la plantilla de entradas subida como productos (o al revés) explica qué columnas faltan', async () => {
    const r = await previewImport(admin, 'products', await xlsx(ENTRY_HEADERS, [['A', 1, 1]]));
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Faltan columnas: Nombre, Presentación, Precio/);
  });

  it('si la primera hoja es "Instrucciones", igual encuentra la hoja con los datos', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Instrucciones').addRow(['Lee esto primero']);
    const ws = wb.addWorksheet('Entradas');
    ws.addRow(ENTRY_HEADERS);
    ws.addRow(['DOBLE-1', 2, 20]);
    const r = await previewImport(admin, 'stock', Buffer.from(await wb.xlsx.writeBuffer()));
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(1);
  });

  it('archivo de más de 10 MB se rechaza sin tumbar el servidor', async () => {
    const r = await previewImport(admin, 'stock', Buffer.alloc(11 * 1024 * 1024, 1), 'grande.xlsx');
    expect([400, 413]).toContain(r.status);
    expect((await admin.get('/api/admin/dashboard')).status).toBe(200);
  });

  it('otro usuario no puede confirmar una carga ajena', async () => {
    await createProduct(admin, { name: 'Carga Ajena', variants: [{ presentation: '1', price: 50, sku: 'AJENA-1' }] });
    const p = await previewImport(admin, 'stock', await xlsx(ENTRY_HEADERS, [['AJENA-1', 1, 20]]));
    const email = `op${Date.now()}@pruebas.test`;
    await admin.post('/api/admin/users', { name: 'Operador', email, password: 'ClaveSegura123', role: 'OPERATOR' });
    const op = await login(email, 'ClaveSegura123');
    expect((await commitImport(op, p.body.batchId)).status).toBe(404);
  });
});
