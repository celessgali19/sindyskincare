// Carga masiva desde Excel: plantillas, lectura, validación por fila y aplicación.
import ExcelJS from 'exceljs';
import readXlsxFile from 'read-excel-file/node';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { looseKey, normalizeName, normalizeSku, slugify } from '../lib/normalize';
import { receiveLot, stockSummary } from './inventory';
import { buildSku, uniqueSku } from '../lib/sku';

export type ImportKind = 'PRODUCTS' | 'STOCK_ENTRIES';

export class AlreadyProcessed extends Error {
  constructor() {
    super('Esta carga ya fue procesada');
  }
}

export const COLUMNS: Record<ImportKind, { key: string; header: string; required?: boolean; width: number; note?: string }[]> = {
  PRODUCTS: [
    { key: 'sku', header: 'SKU', width: 18, note: 'Único por presentación. Si ya existe se actualiza. Vacío = se genera (ej. CER-LIMP-20OZ).' },
    { key: 'name', header: 'Nombre', required: true, width: 34, note: 'Mismo nombre y marca con distinta presentación = un producto con variantes.' },
    { key: 'presentation', header: 'Presentación', required: true, width: 14, note: 'Ej. 20 oz, 40 oz, 236 ml' },
    { key: 'brand', header: 'Marca', width: 18, note: 'Debe existir en el panel. No importan mayúsculas ni tildes.' },
    { key: 'categories', header: 'Categoría', width: 24, note: 'Debe existir en el panel. Varias separadas por coma.' },
    { key: 'price', header: 'Precio (Q)', required: true, width: 12 },
    { key: 'cost', header: 'Costo (Q)', width: 12, note: 'Interno, no se muestra en la tienda. Opcional: si no lo sabes déjalo vacío y regístralo después en Inventario > Lotes.' },
    { key: 'quantity', header: 'Cantidad', width: 10, note: 'Si es mayor a 0 entra como lote nuevo.' },
    { key: 'lot', header: 'Lote', width: 12, note: 'Opcional, vacío = automático.' },
    { key: 'expiresAt', header: 'Vencimiento', width: 14, note: 'AAAA-MM-DD o DD/MM/AAAA' },
    { key: 'description', header: 'Descripción', width: 40 },
    { key: 'keyIngredients', header: 'Ingredientes clave', width: 32, note: 'Opcional. Se muestra en la pestaña Ingredientes clave.' },
    { key: 'skinTypes', header: 'Tipo de piel', width: 24, note: 'Opcional. Debe existir como necesidad de piel en el panel (ver hoja Listas). Varios separados por coma.' },
    { key: 'howToUse', header: 'Modo de uso', width: 32, note: 'Opcional. Se muestra en la pestaña Modo de uso.' },
    { key: 'precautions', header: 'Precauciones', width: 32, note: 'Opcional. Se muestra en la pestaña Precauciones.' },
    { key: 'visible', header: 'Visible en tienda', width: 10, note: 'Sí / No (por defecto Sí)' },
  ],
  STOCK_ENTRIES: [
    { key: 'sku', header: 'SKU', required: true, width: 18, note: 'Debe existir. Esta plantilla no crea productos.' },
    { key: 'quantity', header: 'Cantidad', required: true, width: 10 },
    { key: 'cost', header: 'Costo unitario (Q)', width: 16, note: 'Opcional: si no lo sabes déjalo vacío y regístralo después en Inventario > Lotes.' },
    { key: 'lot', header: 'Lote', width: 12, note: 'Opcional, vacío = automático.' },
    { key: 'expiresAt', header: 'Vencimiento', width: 14, note: 'AAAA-MM-DD o DD/MM/AAAA' },
    { key: 'supplier', header: 'Proveedor', width: 22, note: 'Si no existe se crea.' },
    { key: 'notes', header: 'Nota', width: 30 },
  ],
};

const EXAMPLES: Record<ImportKind, unknown[][]> = {
  PRODUCTS: [
    ['CRV-LIMP-236', 'Limpiador Hidratante CeraVe', '236 ml', 'CeraVe', 'Limpiadores', 165, 110, 12, 'L2401', '2027-08-31', 'Limpiador suave para piel normal a seca', 'Ceramidas, ácido hialurónico', 'Piel seca, Piel sensible', 'Aplicar sobre la piel húmeda, masajear y enjuagar.', 'Evitar contacto con los ojos.', 'Sí'],
    ['CRV-LIMP-473', 'Limpiador Hidratante CeraVe', '473 ml', 'CeraVe', 'Limpiadores', 265, 180, 6, 'L2401', '2027-08-31', 'Limpiador suave para piel normal a seca', 'Ceramidas, ácido hialurónico', 'Piel seca, Piel sensible', 'Aplicar sobre la piel húmeda, masajear y enjuagar.', 'Evitar contacto con los ojos.', 'Sí'],
  ],
  STOCK_ENTRIES: [['CRV-LIMP-236', 24, 105, 'L2511', '2028-02-28', 'Distribuidora XYZ', 'Compra noviembre']],
};

export async function buildTemplate(kind: ImportKind): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(kind === 'PRODUCTS' ? 'Productos' : 'Entradas');
  const cols = COLUMNS[kind];
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  ws.getRow(1).eachCell((cell, i) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cols[i - 1].required ? 'FF6B3A7D' : 'FF9A7AA8' } };
    if (cols[i - 1].note) cell.note = cols[i - 1].note!;
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  EXAMPLES[kind].forEach((row) => ws.addRow(row));

  if (kind === 'PRODUCTS') {
    // Hoja con las marcas y categorías existentes + listas desplegables.
    const [brands, cats] = await Promise.all([prisma.brand.findMany({ orderBy: { name: 'asc' } }), prisma.category.findMany({ orderBy: { name: 'asc' } })]);
    const lists = wb.addWorksheet('Listas');
    const skins = cats.filter((c) => c.kind === 'SKIN_NEED');
    lists.columns = [{ header: 'Marcas', width: 24 }, { header: 'Categorías', width: 28 }, { header: 'Tipos de piel', width: 28 }];
    const n = Math.max(brands.length, cats.length, skins.length);
    for (let i = 0; i < n; i++) lists.addRow([brands[i]?.name ?? null, cats[i]?.name ?? null, skins[i]?.name ?? null]);
    const colOf = (key: string) => ws.getColumn(key).letter;
    for (let row = 2; row <= 1000; row++) {
      if (brands.length) ws.getCell(`${colOf('brand')}${row}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`Listas!$A$2:$A$${brands.length + 1}`] };
      if (cats.length) ws.getCell(`${colOf('categories')}${row}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`Listas!$B$2:$B$${cats.length + 1}`] };
      ws.getCell(`${colOf('visible')}${row}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Sí,No"'] };
    }
  }
  const help = wb.addWorksheet('Instrucciones');
  help.getColumn(1).width = 110;
  const lines =
    kind === 'PRODUCTS'
      ? ['Crea o actualiza productos y carga su primer inventario.', 'Una fila por presentación (SKU). Las columnas moradas oscuras son obligatorias.', 'Marca y Categoría deben existir ya en el panel (ver hoja Listas).', 'Si el SKU ya existe se actualizan nombre, precio y textos, y la cantidad entra como lote nuevo.', 'Ingredientes clave, Modo de uso y Precauciones son opcionales; vacío = no cambia lo que ya tenga el producto.', 'Tipo de piel se asigna como categoría de necesidad de piel (debe existir, ver hoja Listas). Varios separados por coma.', 'El costo es opcional: si no lo sabes déjalo vacío. El lote entra "sin costo" y lo completas después en Inventario > Lotes; mientras tanto los reportes de ganancia lo marcan como pendiente.', 'Borra las filas de ejemplo antes de subir. Verás una vista previa con errores antes de confirmar.']
      : ['Suma inventario a productos que ya existen. No cambia precios ni textos.', 'Cada fila crea un lote nuevo con su costo y vencimiento. El costo es opcional: vacío = se registra después en Inventario > Lotes.', 'Borra la fila de ejemplo antes de subir.'];
  lines.forEach((l) => help.addRow([l]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ── Exportación ──
// Mismas columnas que la plantilla de productos: el archivo se puede editar y volver a subir para cambiar
// precios y textos en bloque. No lleva Cantidad, Costo, Lote ni Vencimiento: al subirlo de nuevo
// crearían un lote y duplicarían las existencias. Existencias y Disponible son solo informativas
// (la carga ignora columnas que no conoce).
const EXPORT_SKIP = new Set(['cost', 'quantity', 'lot', 'expiresAt']);

export async function buildProductsExport(where: Prisma.ProductWhereInput): Promise<Buffer> {
  const products = await prisma.product.findMany({
    where,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    include: { brand: { select: { name: true } }, categories: { select: { category: { select: { name: true, kind: true } } } }, variants: { orderBy: { sortOrder: 'asc' } } },
  });
  const stock = await stockSummary(products.flatMap((p) => p.variants.map((v) => v.id)));
  const cols = [
    ...COLUMNS.PRODUCTS.filter((c) => !EXPORT_SKIP.has(c.key)),
    { key: 'onHand', header: 'Existencias', width: 12, note: 'Solo informativa: no se usa al volver a subir el archivo.' },
    { key: 'available', header: 'Disponible', width: 12, note: 'Existencias vendibles menos lo apartado en pedidos. Solo informativa.' },
  ];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Productos');
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  ws.getRow(1).eachCell((cell, i) => {
    const c = cols[i - 1] as { required?: boolean; note?: string };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.required ? 'FF6B3A7D' : 'FF9A7AA8' } };
    if (c.note) cell.note = c.note;
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  for (const p of products) {
    const catsOf = (skin: boolean) => p.categories.filter((c) => (c.category.kind === 'SKIN_NEED') === skin).map((c) => c.category.name).join(', ');
    for (const v of p.variants) {
      const st = stock.get(v.id)!;
      ws.addRow({
        sku: v.sku, name: p.name, presentation: v.presentation, brand: p.brand?.name ?? '', categories: catsOf(false), price: Number(v.price),
        description: p.description ?? '', keyIngredients: p.keyIngredients ?? '', skinTypes: catsOf(true), howToUse: p.howToUse ?? '', precautions: p.precautions ?? '',
        visible: p.visible ? 'Sí' : 'No', onHand: st.onHand, available: st.available,
      });
    }
  }
  ws.getColumn('price').numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ── Lectura ──
// Se usa read-excel-file para leer: tolera archivos con comentarios/notas creados por Excel u otras apps.
const cellText = (v: unknown): string => {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
};

function parseDate(s: string): Date | null | 'invalid' {
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [d, mo, y] = [+m[1], +m[2], +m[3]];
  else return 'invalid';
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCMonth() === mo - 1 && y >= 2000 && y <= 2100 ? dt : 'invalid';
}

/**
 * "Q1,250.50" → 1250.5. Con un solo separador y 1 o 2 decimales, la coma se toma como punto decimal ("165,50" → 165.5).
 * Formato europeo con punto de miles y coma decimal ("1.250,50") → 1250.5.
 */
const num = (s: string) => {
  if (s === '') return null;
  const t = s.replace(/[Q\s]/gi, '');
  if (/^\d+,\d{1,2}$/.test(t)) return Number(t.replace(',', '.'));
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  return Number(t.replace(/,/g, ''));
};

// Límites de la base de datos: se revisan en la vista previa para que la confirmación nunca falle por esto.
const MAX_MONEY = 9_999_999.99;
const MAX_QTY = 100_000;
const LIMITS = { sku: 64, name: 200, presentation: 80, lot: 64, supplier: 150, notes: 500, longText: 10000 };
const twoDecimals = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
/** Revisa un monto (precio o costo): número, no negativo, máximo 2 decimales y dentro del límite. */
function moneyError(label: string, n: number | null): string | null {
  if (n == null) return null;
  if (!Number.isFinite(n) || n < 0) return `${label} inválido`;
  if (!twoDecimals(n)) return `${label}: máximo 2 decimales`;
  if (n > MAX_MONEY) return `${label} demasiado alto (máximo Q9,999,999.99)`;
  return null;
}
/** Aviso (no error): el lote entra sin costo y se completa después. */
export const NO_COST = 'Sin costo: el lote entra sin costo; regístralo después en Inventario > Lotes';
const tooLong = (label: string, v: string, max: number) => (v.length > max ? `${label} demasiado largo (máximo ${max} caracteres)` : null);

export interface RowResult {
  row: number;
  ok: boolean;
  errors: string[];
  /** Avisos que no impiden cargar la fila (por ejemplo, lote sin costo). */
  warnings: string[];
  action?: string;
  data: Record<string, unknown>;
}

export async function readSheet(buf: Buffer, kind: ImportKind) {
  let sheets: unknown[][][];
  try {
    const out = (await readXlsxFile(buf)) as unknown;
    // Según la versión, devuelve las filas de la primera hoja o una lista de hojas.
    sheets = Array.isArray(out) && out.length && !Array.isArray(out[0]) ? (out as { data: unknown[][] }[]).map((x) => x.data) : [out as unknown[][]];
  } catch {
    throw new Error('No se pudo leer el archivo. Usa formato .xlsx');
  }
  const cols = COLUMNS[kind];
  const headersOf = (t: unknown[][]) => {
    const m = new Map<string, number>();
    (t?.[0] ?? []).forEach((c, i) => m.set(normalizeName(cellText(c)), i));
    return m;
  };
  const missingIn = (m: Map<string, number>) => cols.filter((c) => c.required && !m.has(normalizeName(c.header)));
  // Usa la primera hoja que tenga los encabezados (por si la primera es "Instrucciones" u otra).
  const table = sheets.find((t) => t?.length && !missingIn(headersOf(t)).length) ?? sheets.find((t) => t?.length);
  if (!table?.length) throw new Error('El archivo está vacío');
  const headerMap = headersOf(table);
  const missing = missingIn(headerMap);
  if (missing.length) throw new Error(`Faltan columnas: ${missing.map((m) => m.header).join(', ')}. Descarga la plantilla desde el panel.`);
  const rows: { row: number; v: Record<string, string> }[] = [];
  table.slice(1).forEach((r, i) => {
    const v: Record<string, string> = {};
    for (const c of cols) {
      const idx = headerMap.get(normalizeName(c.header));
      v[c.key] = idx != null ? cellText(r[idx]) : '';
    }
    if (Object.values(v).some((x) => x !== '')) rows.push({ row: i + 2, v });
  });
  if (rows.length > 5000) throw new Error('Máximo 5,000 filas por archivo');
  return rows;
}

// ── Validación ──
export async function validateProducts(rows: { row: number; v: Record<string, string> }[]): Promise<RowResult[]> {
  const [brands, cats, variants] = await Promise.all([
    prisma.brand.findMany(),
    prisma.category.findMany(),
    prisma.productVariant.findMany({ where: { sku: { in: rows.map((r) => normalizeSku(r.v.sku)) } }, select: { sku: true, productId: true, lots: { select: { lotCode: true } }, _count: { select: { kitComponents: true } }, product: { select: { isKit: true } } } }),
  ]);
  // Presentaciones existentes por producto (nombre + marca) para no duplicarlas cuando la fila no trae SKU.
  const existingPres = new Map<string, string>();
  for (const pv of await prisma.productVariant.findMany({ where: { product: { name: { in: [...new Set(rows.map((r) => r.v.name).filter(Boolean))] } } }, select: { sku: true, presentation: true, product: { select: { name: true, brandId: true } } } })) {
    existingPres.set(`${normalizeName(pv.product.name)}|${pv.product.brandId ?? ''}|${normalizeName(pv.presentation)}`, pv.sku);
  }
  const presInFile = new Set<string>();
  // Busca por nombre normalizado y, si no hay, ignorando también espacios y signos
  // ("La Roche Posay" encuentra "La Roche-Posay"; "Loreal", "L'Oréal").
  const lookup = <T extends { normalizedName: string; name: string }>(rows: T[]) => {
    const exact = new Map(rows.map((r) => [r.normalizedName, r]));
    const loose = new Map(rows.map((r) => [looseKey(r.name), r]));
    return { get: (name: string) => exact.get(normalizeName(name)) ?? (looseKey(name) ? loose.get(looseKey(name)) : undefined), has: (name: string) => exact.has(normalizeName(name)) || (!!looseKey(name) && loose.has(looseKey(name))) };
  };
  const brandBy = lookup(brands);
  const catBy = lookup(cats);
  const skinBy = lookup(cats.filter((c) => c.kind === 'SKIN_NEED'));
  const existing = new Map(variants.map((v) => [v.sku, v]));
  const seen = new Set<string>(rows.map((r) => normalizeSku(r.v.sku)).filter(Boolean));
  const inFile = new Set<string>();
  const skuExists = async (s: string) => !!(await prisma.productVariant.findUnique({ where: { sku: s } }));
  const brandIdFor = (name: string) => (name ? brandBy.get(name)?.id : undefined);

  const out: RowResult[] = [];
  for (const { row, v } of rows) {
    const errors: string[] = [];
    let sku = normalizeSku(v.sku);
    let generated = false;
    if (!sku && v.name) {
      sku = await uniqueSku(buildSku(v.brand, v.name, v.presentation), skuExists, seen);
      seen.add(sku);
      generated = true;
    }
    if (!sku) errors.push('SKU vacío');
    if (inFile.has(sku)) errors.push('SKU repetido en el archivo');
    inFile.add(sku);
    if (!v.name) errors.push('Nombre vacío');
    if (!v.presentation) errors.push('Presentación vacía');
    for (const e of [tooLong('SKU', sku, LIMITS.sku), tooLong('Nombre', v.name, LIMITS.name), tooLong('Presentación', v.presentation, LIMITS.presentation), tooLong('Lote', v.lot, LIMITS.lot), tooLong('Descripción', v.description, LIMITS.longText), tooLong('Ingredientes clave', v.keyIngredients, LIMITS.longText), tooLong('Modo de uso', v.howToUse, LIMITS.longText), tooLong('Precauciones', v.precautions, LIMITS.longText)]) if (e) errors.push(e);
    const price = num(v.price);
    if (price == null) errors.push('Precio inválido');
    else if (moneyError('Precio', price)) errors.push(moneyError('Precio', price)!);
    else if (price === 0) errors.push('El precio debe ser mayor a Q0');
    const cost = num(v.cost);
    if (moneyError('Costo', cost)) errors.push(moneyError('Costo', cost)!);
    const quantity = num(v.quantity) ?? 0;
    if (!Number.isInteger(quantity) || quantity < 0) errors.push('Cantidad debe ser un número entero');
    else if (quantity > MAX_QTY) errors.push(`Cantidad demasiado alta (máximo ${MAX_QTY.toLocaleString('en-US')})`);
    const warnings: string[] = [];
    if (quantity > 0 && cost == null) warnings.push(NO_COST);
    const expiresAt = parseDate(v.expiresAt);
    if (expiresAt === 'invalid') errors.push('Vencimiento inválido (usa AAAA-MM-DD)');
    let brandId: number | null = null;
    if (v.brand) {
      const b = brandBy.get(v.brand);
      if (!b) errors.push(`La marca "${v.brand}" no existe en el panel`);
      else brandId = b.id;
    }
    const categoryIds: number[] = [];
    // Varias categorías van separadas por coma, salvo que el nombre completo sea una categoría ("Cuerpo, manos y pies").
    const catNames = catBy.has(v.categories) ? [v.categories] : v.categories.split(',').map((s) => s.trim()).filter(Boolean);
    for (const name of catNames) {
      const c = catBy.get(name);
      if (!c) errors.push(`La categoría "${name}" no existe en el panel`);
      else categoryIds.push(c.id);
    }
    // Tipo de piel: categorías de necesidad de piel ("Piel grasa", "Acné").
    const skinNames = skinBy.has(v.skinTypes) ? [v.skinTypes] : v.skinTypes.split(',').map((s) => s.trim()).filter(Boolean);
    for (const name of skinNames) {
      const c = skinBy.get(name);
      if (!c) errors.push(`El tipo de piel "${name}" no existe en el panel (créalo como categoría de necesidad de piel)`);
      else if (!categoryIds.includes(c.id)) categoryIds.push(c.id);
    }
    const ex0 = existing.get(sku);
    if (v.lot && quantity > 0 && ex0?.lots.some((l) => l.lotCode.toLowerCase() === v.lot.toLowerCase())) errors.push(`El lote ${v.lot} ya existe para este SKU`);
    if (quantity > 0 && ex0 && (ex0._count.kitComponents > 0 || ex0.product.isKit)) errors.push('Es un kit: su stock sale de sus componentes, carga la cantidad a cada producto que lo forma');
    // Misma presentación del mismo producto: dos veces en el archivo, o ya existe con otro SKU.
    if (v.name && v.presentation && !ex0) {
      const pkey = `${normalizeName(v.name)}|${brandIdFor(v.brand) ?? ''}|${normalizeName(v.presentation)}`;
      if (presInFile.has(pkey)) errors.push('Presentación repetida en el archivo para este producto');
      else if (existingPres.has(pkey)) errors.push(`Esa presentación ya existe con el SKU ${existingPres.get(pkey)}: escribe ese SKU para actualizarla`);
      presInFile.add(pkey);
    }
    // Vacío = no cambia la visibilidad de un producto existente (uno nuevo queda visible).
    const visibleTxt = normalizeName(v.visible);
    const visible = visibleTxt === '' ? undefined : ['si', 's', 'yes', '1', 'true'].includes(visibleTxt);
    const ex = existing.get(sku);
    out.push({
      row,
      ok: errors.length === 0,
      errors,
      warnings,
      action: (ex ? (quantity > 0 ? 'Actualizar y sumar lote' : 'Actualizar') : quantity > 0 ? 'Crear con inventario' : 'Crear') + (generated ? ' (SKU generado)' : ''),
      data: { sku, name: v.name, presentation: v.presentation, brandId, brand: v.brand, categoryIds, categories: v.categories, price, cost, quantity, lot: v.lot || null, expiresAt: expiresAt instanceof Date ? expiresAt.toISOString().slice(0, 10) : null, description: v.description || null, keyIngredients: v.keyIngredients || null, skinTypes: v.skinTypes || null, howToUse: v.howToUse || null, precautions: v.precautions || null, visible },
    });
  }
  return out;
}

export async function validateEntries(rows: { row: number; v: Record<string, string> }[]): Promise<RowResult[]> {
  const variants = await prisma.productVariant.findMany({ where: { sku: { in: rows.map((r) => normalizeSku(r.v.sku)) } }, include: { product: { select: { name: true, isKit: true } }, lots: { select: { lotCode: true } }, _count: { select: { kitComponents: true } } } });
  const bySku = new Map(variants.map((v) => [v.sku, v]));
  const lotsInFile = new Set<string>();
  return rows.map(({ row, v }) => {
    const errors: string[] = [];
    const sku = normalizeSku(v.sku);
    const variant = bySku.get(sku);
    if (!variant) errors.push(`El SKU "${v.sku}" no existe`);
    else if (variant._count.kitComponents > 0 || variant.product.isKit) errors.push('Es un kit: su stock sale de sus componentes, carga la entrada a cada producto que lo forma');
    const quantity = num(v.quantity);
    if (quantity == null || !Number.isInteger(quantity) || quantity <= 0) errors.push('Cantidad debe ser un entero mayor a 0');
    else if (quantity > MAX_QTY) errors.push(`Cantidad demasiado alta (máximo ${MAX_QTY.toLocaleString('en-US')})`);
    const cost = num(v.cost);
    const warnings = cost == null ? [NO_COST] : [];
    if (moneyError('Costo', cost)) errors.push(moneyError('Costo', cost)!);
    for (const e of [tooLong('Lote', v.lot, LIMITS.lot), tooLong('Proveedor', v.supplier, LIMITS.supplier), tooLong('Nota', v.notes, LIMITS.notes)]) if (e) errors.push(e);
    const expiresAt = parseDate(v.expiresAt);
    if (expiresAt === 'invalid') errors.push('Vencimiento inválido (usa AAAA-MM-DD)');
    if (v.lot && variant) {
      const key = `${sku}|${v.lot.toLowerCase()}`;
      // La base compara los lotes sin distinguir mayúsculas: "l2401" y "L2401" son el mismo.
      if (variant.lots.some((l) => l.lotCode.toLowerCase() === v.lot.toLowerCase())) errors.push(`El lote ${v.lot} ya existe para este SKU`);
      if (lotsInFile.has(key)) errors.push('Lote repetido en el archivo');
      lotsInFile.add(key);
    }
    return {
      row,
      ok: errors.length === 0,
      errors,
      warnings,
      action: 'Sumar lote',
      data: { sku, variantId: variant?.id, product: variant ? `${variant.product.name} ${variant.presentation}` : null, quantity, cost, lot: v.lot || null, expiresAt: expiresAt instanceof Date ? expiresAt.toISOString().slice(0, 10) : null, supplier: v.supplier || null, notes: v.notes || null },
    };
  });
}

// ── Aplicación (una sola transacción: o entra todo o nada) ──
export async function applyImport(kind: ImportKind, rows: RowResult[], userId: number, batchId: number) {
  const valid = rows.filter((r) => r.ok);
  await prisma.$transaction(
    async (tx) => {
      // Marca la carga como procesada dentro de la misma transacción: si se confirma dos veces a la vez
      // (doble clic, dos pestañas), la segunda espera a la primera y ya no la encuentra pendiente.
      const claimed = await tx.importBatch.updateMany({ where: { id: batchId, status: 'PREVIEW' }, data: { status: 'COMPLETED', payload: Prisma.DbNull } });
      if (!claimed.count) throw new AlreadyProcessed();
      if (kind === 'STOCK_ENTRIES') {
        const supplierIds = new Map<string, number>();
        for (const { data: d } of valid) {
          let supplierId: number | null = null;
          if (d.supplier) {
            const name = String(d.supplier).trim();
            const key = normalizeName(name);
            if (!supplierIds.has(key)) {
              const all = await tx.supplier.findMany();
              const hit = all.find((s) => normalizeName(s.name) === key) ?? (await tx.supplier.create({ data: { name } }));
              supplierIds.set(key, hit.id);
            }
            supplierId = supplierIds.get(key)!;
          }
          await receiveLot(tx, { variantId: d.variantId as number, quantity: d.quantity as number, unitCost: (d.cost as number | null) ?? null, lotCode: d.lot as string | null, expiresAt: d.expiresAt ? new Date(d.expiresAt as string) : null, supplierId, notes: (d.notes as string) ?? null, userId, importBatchId: batchId });
        }
        return;
      }
      // PRODUCTS: agrupa por nombre + marca para formar productos con varias presentaciones.
      for (const { data: d } of valid) {
        const sku = d.sku as string;
        let variant = await tx.productVariant.findUnique({ where: { sku } });
        if (variant) {
          await tx.productVariant.update({ where: { id: variant.id }, data: { price: d.price as number, presentation: d.presentation as string } });
          await tx.product.update({ where: { id: variant.productId }, data: { name: d.name as string, brandId: (d.brandId as number) ?? undefined, ...(d.description ? { description: d.description as string } : {}), ...(d.keyIngredients ? { keyIngredients: d.keyIngredients as string } : {}), ...(d.howToUse ? { howToUse: d.howToUse as string } : {}), ...(d.precautions ? { precautions: d.precautions as string } : {}), ...(d.visible !== undefined ? { visible: d.visible as boolean } : {}) } });
        } else {
          const sibling = await tx.product.findFirst({ where: { name: d.name as string, brandId: (d.brandId as number) ?? null } });
          let productId = sibling?.id;
          if (!productId) {
            const base = slugify(`${d.name}`);
            let slug = base;
            for (let i = 2; await tx.product.findUnique({ where: { slug } }); i++) slug = `${base}-${i}`;
            productId = (await tx.product.create({ data: { name: d.name as string, slug, brandId: d.brandId as number | null, description: d.description as string | null, keyIngredients: (d.keyIngredients as string | null) ?? null, howToUse: (d.howToUse as string | null) ?? null, precautions: (d.precautions as string | null) ?? null, visible: (d.visible as boolean | undefined) ?? true } })).id;
          }
          variant = await tx.productVariant.create({ data: { productId, sku, presentation: d.presentation as string, price: d.price as number } });
        }
        const catIds = d.categoryIds as number[];
        if (catIds.length) await tx.productCategory.createMany({ data: catIds.map((categoryId) => ({ productId: variant!.productId, categoryId })), skipDuplicates: true });
        if ((d.quantity as number) > 0) {
          await receiveLot(tx, { variantId: variant.id, quantity: d.quantity as number, unitCost: (d.cost as number | null) ?? null, lotCode: d.lot as string | null, expiresAt: d.expiresAt ? new Date(d.expiresAt as string) : null, userId, importBatchId: batchId, notes: 'Carga masiva' });
        }
      }
    },
    { timeout: 120_000 },
  );
  return valid.length;
}
