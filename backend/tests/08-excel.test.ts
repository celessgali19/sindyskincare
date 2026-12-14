// Carga masiva desde Excel: plantillas, vista previa con errores y confirmación.
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createOperator, createProduct, login, onHand, prisma, resetDb, type Panel } from './helpers';

let admin: Panel;

beforeAll(async () => {
  await resetDb();
  admin = await login();
});

const PRODUCT_HEADERS = ['SKU', 'Nombre', 'Presentación', 'Marca', 'Categoría', 'Precio (Q)', 'Costo (Q)', 'Cantidad', 'Lote', 'Vencimiento', 'Descripción', 'Visible en tienda'];
const ENTRY_HEADERS = ['SKU', 'Cantidad', 'Costo unitario (Q)', 'Lote', 'Vencimiento', 'Proveedor', 'Nota'];

async function xlsx(headers: string[], rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Hoja');
  ws.addRow(headers);
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const preview = (p: Panel, kind: 'products' | 'stock', buf: Buffer, name = 'carga.xlsx') =>
  p.agent.post(`/api/admin/imports/${kind}/preview`).set('X-Requested-With', 'XMLHttpRequest').attach('file', buf, name);
const commit = (p: Panel, id: number, includePartial = false) => p.post(`/api/admin/imports/${id}/commit`, { includePartial });

describe('Plantillas', () => {
  it('se descargan desde el panel con listas de marcas y categorías', async () => {
    const r = await admin.agent.get('/api/admin/imports/templates/products').buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(r.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Productos', 'Listas', 'Instrucciones']);
    expect(wb.getWorksheet('Listas')!.getColumn(1).values).toContain('CeraVe');
  });

  it('la plantilla de docs/ (con ejemplos) se puede subir tal cual y la vista previa la entiende', async () => {
    const buf = fs.readFileSync(path.resolve(__dirname, '../../docs/plantilla-productos.xlsx'));
    const r = await preview(admin, 'products', buf, 'plantilla-productos.xlsx');
    expect(r.status).toBe(200);
    expect(r.body.total).toBeGreaterThan(0);
  });
});

describe('Carga de productos', () => {
  it('crea productos con varias presentaciones, categorías e inventario inicial', async () => {
    const buf = await xlsx(PRODUCT_HEADERS, [
      ['', 'Gel Limpiador Espumoso', '236 ml', 'cerave', 'limpiadores, PIEL GRASA', 150, 95, 12, 'L1', '2027-08-31', 'Para piel grasa', 'Sí'],
      ['', 'Gel Limpiador Espumoso', '473 ml', 'CeraVe', 'Limpiadores', 'Q250.00', 160, 6, 'L1', '31/08/2027', '', ''],
      ['ANUA-TON-250', 'Tónico Heartleaf', '250 ml', 'Anua', 'Tónicos', 210, '', 0, '', '', '', 'No'],
    ]);
    const p = await preview(admin, 'products', buf);
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ total: 3, ok: 3, withErrors: 0 });
    expect(p.body.rows[0].action).toBe('Crear con inventario (SKU generado)');
    // La vista previa no cambia nada.
    expect(await prisma.product.count({ where: { name: 'Gel Limpiador Espumoso' } })).toBe(0);

    const c = await commit(admin, p.body.batchId);
    expect(c.status).toBe(200);
    expect(c.body.applied).toBe(3);
    const gel = await prisma.product.findFirstOrThrow({ where: { name: 'Gel Limpiador Espumoso' }, include: { variants: true, categories: true } });
    expect(gel.variants.map((v) => v.sku).sort()).toEqual(['CER-GEL-236ML', 'CER-GEL-473ML']);
    expect(gel.categories).toHaveLength(2);
    expect(await onHand(gel.variants[0].id)).toBeGreaterThan(0);
    const anua = await prisma.productVariant.findUniqueOrThrow({ where: { sku: 'ANUA-TON-250' }, include: { product: true } });
    expect(anua.product.visible).toBe(false);
    const lot = await prisma.inventoryLot.findFirstOrThrow({ where: { variant: { sku: 'CER-GEL-473ML' } } });
    expect(lot.expiresAt!.toISOString().slice(0, 10)).toBe('2027-08-31');
  });

  it('un SKU existente actualiza precio y suma un lote nuevo', async () => {
    const buf = await xlsx(PRODUCT_HEADERS, [['CER-GEL-236ML', 'Gel Limpiador Espumoso', '236 ml', 'CeraVe', '', 155, 96, 4, 'L2', '2028-01-31', '', '']]);
    const p = await preview(admin, 'products', buf);
    expect(p.body.rows[0].action).toBe('Actualizar y sumar lote');
    await commit(admin, p.body.batchId);
    const v = await prisma.productVariant.findUniqueOrThrow({ where: { sku: 'CER-GEL-236ML' } });
    expect(Number(v.price)).toBe(155);
    expect(await onHand(v.id)).toBe(16);
  });

  it('detecta en la vista previa un lote que ya existe para ese SKU', async () => {
    const buf = await xlsx(PRODUCT_HEADERS, [['CER-GEL-236ML', 'Gel Limpiador Espumoso', '236 ml', 'CeraVe', '', 155, 96, 4, 'L2', '', '', '']]);
    const p = await preview(admin, 'products', buf);
    expect(p.body.withErrors).toBe(1);
  });

  it('marca errores por fila: marca o categoría inexistente, precio inválido, fecha inválida (sin costo es solo aviso)', async () => {
    const buf = await xlsx(PRODUCT_HEADERS, [
      ['', 'Producto Malo 1', '1', 'Marca Fantasma', '', 10, '', '', '', '', '', ''],
      ['', 'Producto Malo 2', '1', '', 'Categoría Fantasma', 'diez', '', '', '', '', '', ''],
      ['', 'Producto Malo 3', '1', '', '', 10, '', 5, '', '31-12-2027', '', ''],
      ['', 'Producto Bueno', '1', '', '', 10, '', '', '', '', '', ''],
      ['', 'Producto Gratis', '1', '', '', 0, '', '', '', '', '', ''],
    ]);
    const p = await preview(admin, 'products', buf);
    expect(p.body).toMatchObject({ total: 5, ok: 1, withErrors: 4 });
    expect(p.body.rows[4].errors).toContain('El precio debe ser mayor a Q0');
    expect(p.body.rows[0].errors).toContain('La marca "Marca Fantasma" no existe en el panel');
    expect(p.body.rows[1].errors).toEqual(expect.arrayContaining(['La categoría "Categoría Fantasma" no existe en el panel', 'Precio inválido']));
    expect(p.body.rows[2].errors).toEqual(['Vencimiento inválido (usa AAAA-MM-DD)']);
    expect(p.body.rows[2].warnings).toEqual([expect.stringMatching(/^Sin costo/)]);
    // Sin confirmar la carga parcial no aplica nada; con confirmación aplica solo las válidas.
    expect((await commit(admin, p.body.batchId)).status).toBe(400);
    expect((await commit(admin, p.body.batchId, true)).body.applied).toBe(1);
    expect(await prisma.product.count({ where: { name: { startsWith: 'Producto Malo' } } })).toBe(0);
  });

  it('carga ingredientes clave, tipo de piel, modo de uso y precauciones', async () => {
    const headers = [...PRODUCT_HEADERS, 'Ingredientes clave', 'Tipo de piel', 'Modo de uso', 'Precauciones'];
    const buf = await xlsx(headers, [
      ['TXT-1', 'Sérum Niacinamida', '30 ml', '', 'Limpiadores', 120, '', '', '', '', '', '', 'Niacinamida 10%, zinc', 'piel grasa, Acne', 'Aplicar 2 gotas de noche.', 'Usar protector solar.'],
      ['TXT-2', 'Sérum Fantasma', '30 ml', '', '', 120, '', '', '', '', '', '', '', 'Piel Marciana', '', ''],
    ]);
    const p = await preview(admin, 'products', buf);
    expect(p.body).toMatchObject({ total: 2, ok: 1, withErrors: 1 });
    expect(p.body.rows[1].errors[0]).toMatch(/^El tipo de piel "Piel Marciana" no existe/);
    await commit(admin, p.body.batchId, true);
    const prod = await prisma.product.findFirstOrThrow({ where: { name: 'Sérum Niacinamida' }, include: { categories: { include: { category: true } } } });
    expect(prod).toMatchObject({ keyIngredients: 'Niacinamida 10%, zinc', howToUse: 'Aplicar 2 gotas de noche.', precautions: 'Usar protector solar.' });
    expect(prod.categories.map((c) => c.category.name).sort()).toEqual(['Acné', 'Limpiadores', 'Piel grasa']);

    // Al actualizar, una celda vacía no borra el texto que ya tenía el producto.
    const upd = await xlsx(headers, [['TXT-1', 'Sérum Niacinamida', '30 ml', '', '', 125, '', '', '', '', '', '', '', '', 'Aplicar 3 gotas.', '']]);
    await commit(admin, (await preview(admin, 'products', upd)).body.batchId);
    expect(await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).toMatchObject({ keyIngredients: 'Niacinamida 10%, zinc', howToUse: 'Aplicar 3 gotas.', precautions: 'Usar protector solar.' });
  });

  it('SKU repetido en el archivo es un error', async () => {
    const buf = await xlsx(PRODUCT_HEADERS, [['REP-1', 'A', '1', '', '', 1, '', '', '', '', '', ''], ['rep-1', 'B', '1', '', '', 1, '', '', '', '', '', '']]);
    const p = await preview(admin, 'products', buf);
    expect(p.body.rows[1].errors).toContain('SKU repetido en el archivo');
  });

  it('una carga no se confirma dos veces', async () => {
    const buf = await xlsx(PRODUCT_HEADERS, [['UNA-VEZ', 'Una Vez', '1', '', '', 1, 1, 1, '', '', '', '']]);
    const p = await preview(admin, 'products', buf);
    expect((await commit(admin, p.body.batchId)).status).toBe(200);
    expect((await commit(admin, p.body.batchId)).status).toBe(400);
  });

  it('rechaza archivos sin las columnas obligatorias o que no son .xlsx', async () => {
    const buf = await xlsx(['Nombre', 'Precio'], [['X', 1]]);
    const r = await preview(admin, 'products', buf);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Faltan columnas: Presentación/);
    expect((await preview(admin, 'products', Buffer.from('a,b'), 'datos.csv')).status).toBe(400);
  });

  it('un precio con coma decimal (165,50) no se convierte en 16550', async () => {
    const buf = await xlsx(PRODUCT_HEADERS, [['COMA-1', 'Precio Coma', '1', '', '', '165,50', '', '', '', '', '', '']]);
    const p = await preview(admin, 'products', buf);
    const price = p.body.rows[0].data.price;
    expect(price === 165.5 || p.body.rows[0].ok === false).toBe(true);
  });
});

describe('Carga de entradas de inventario', () => {
  it('suma lotes, crea proveedores sin duplicar y valida SKU', async () => {
    await createProduct(admin, { name: 'Entrada Excel', variants: [{ presentation: '1', price: 10, sku: 'ENT-1' }] });
    const buf = await xlsx(ENTRY_HEADERS, [
      ['ent-1', 10, 5, 'E1', '2027-01-31', 'Distribuidora Uno', 'Compra'],
      ['ENT-1', 5, 6, 'E2', '', 'DISTRIBUIDORA UNO', ''],
      ['NO-EXISTE', 5, 6, '', '', '', ''],
      ['ENT-1', 0, 6, '', '', '', ''],
    ]);
    const p = await preview(admin, 'stock', buf);
    expect(p.body).toMatchObject({ total: 4, ok: 2, withErrors: 2 });
    await commit(admin, p.body.batchId, true);
    const v = await prisma.productVariant.findUniqueOrThrow({ where: { sku: 'ENT-1' } });
    expect(await onHand(v.id)).toBe(15);
    expect(await prisma.supplier.count({ where: { name: { contains: 'Distribuidora Uno' } } })).toBe(1);
  });

  it('lote ya existente (aunque cambien mayúsculas) se detecta en la vista previa', async () => {
    const buf = await xlsx(ENTRY_HEADERS, [['ENT-1', 1, 1, 'e1', '', '', '']]);
    const p = await preview(admin, 'stock', buf);
    expect(p.body.withErrors).toBe(1);
  });

  it('el operador puede cargar entradas pero no ve costos en la vista previa', async () => {
    const op = await createOperator(admin);
    const buf = await xlsx(ENTRY_HEADERS, [['ENT-1', 1, 1, 'OP1', '', '', '']]);
    const p = await preview(op, 'stock', buf);
    expect(p.status).toBe(200);
    expect(JSON.stringify(p.body)).not.toMatch(/"cost"/);
    expect((await commit(op, p.body.batchId)).status).toBe(200);
    // Otro usuario no puede confirmar la carga ajena.
    const p2 = await preview(op, 'stock', await xlsx(ENTRY_HEADERS, [['ENT-1', 1, 1, 'OP2', '', '', '']]));
    expect((await commit(admin, p2.body.batchId)).status).toBe(404);
  });
});
