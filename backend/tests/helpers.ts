// Utilidades compartidas por las pruebas: app, sesiones y datos de ejemplo.
import { execSync } from 'node:child_process';
import path from 'node:path';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import ExcelJS from 'exceljs';
import { testEnv } from './test-db';

export { prisma };
export const app = createApp();

/** Vacía la base de pruebas y vuelve a cargar los datos iniciales (seed). */
export async function resetDb() {
  // Todas las tablas del esquema (menos el historial de migraciones), así una tabla nueva no se queda con datos.
  const rows = await prisma.$queryRawUnsafe<{ t: string }[]>("SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND TABLE_NAME <> '_prisma_migrations'");
  const TABLES = rows.map((r) => r.t);
  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of TABLES) await prisma.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``);
  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  execSync('npx tsx src/scripts/seed.ts', { cwd: path.resolve(__dirname, '..'), env: { ...process.env, ...testEnv() }, stdio: 'pipe' });
}

export const ADMIN = { email: testEnv().SEED_ADMIN_EMAIL, password: testEnv().SEED_ADMIN_PASSWORD };

/** Cliente del panel con sesión iniciada (guarda la cookie). Agrega la cabecera anti-CSRF. */
export async function login(email = ADMIN.email, password = ADMIN.password) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').set('X-Requested-With', 'XMLHttpRequest').send({ email, password });
  if (res.status !== 200) throw new Error(`Login falló (${res.status}): ${JSON.stringify(res.body)}`);
  return panel(agent);
}

export type Panel = ReturnType<typeof panel>;
function panel(agent: TestAgent) {
  const x = (r: request.Test) => r.set('X-Requested-With', 'XMLHttpRequest');
  return {
    agent,
    get: (url: string) => agent.get(url),
    post: (url: string, body?: object) => x(agent.post(url)).send(body ?? {}),
    patch: (url: string, body?: object) => x(agent.patch(url)).send(body ?? {}),
    put: (url: string, body?: object) => x(agent.put(url)).send(body ?? {}),
    del: (url: string) => x(agent.delete(url)),
  };
}

/** Visitante de la tienda (sin sesión). */
export const store = {
  get: (url: string) => request(app).get(`/api/public${url}`),
  post: (url: string, body: object) => request(app).post(`/api/public${url}`).set('X-Requested-With', 'XMLHttpRequest').send(body),
};

export async function createOperator(admin: Panel, email = `operador${Date.now()}@pruebas.test`) {
  const password = 'Operador12345';
  const res = await admin.post('/api/admin/users', { email, name: 'Operador Prueba', role: 'OPERATOR', password });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return login(email, password);
}

export async function idOf(kind: 'brand' | 'category', name: string) {
  const row = kind === 'brand' ? await prisma.brand.findFirst({ where: { name } }) : await prisma.category.findFirst({ where: { name } });
  if (!row) throw new Error(`${kind} ${name} no existe`);
  return row.id;
}

interface NewProduct {
  name: string;
  brand?: string;
  categories?: string[];
  variants: { presentation: string; price: number; sku?: string; lowStockThreshold?: number }[];
  isKit?: boolean;
  visible?: boolean;
}

/** Crea un producto por la API del panel y devuelve el producto con sus variantes. */
export async function createProduct(admin: Panel, p: NewProduct) {
  const res = await admin.post('/api/admin/products', {
    name: p.name,
    brandId: p.brand ? await idOf('brand', p.brand) : null,
    categoryIds: await Promise.all((p.categories ?? []).map((c) => idOf('category', c))),
    isKit: p.isKit ?? false,
    visible: p.visible ?? true,
    variants: p.variants,
  });
  if (res.status !== 201) throw new Error(`No se creó el producto: ${JSON.stringify(res.body)}`);
  return res.body as { id: number; slug: string; variants: { id: number; sku: string; presentation: string }[] };
}

/** Entrada de inventario (crea un lote). */
export async function receive(admin: Panel, variantId: number, quantity: number, opts: { unitCost?: number; lotCode?: string; expiresAt?: string | null } = {}) {
  const res = await admin.post('/api/admin/inventory/entries', { variantId, quantity, unitCost: opts.unitCost ?? 50, lotCode: opts.lotCode, expiresAt: opts.expiresAt });
  if (res.status !== 201) throw new Error(`Entrada falló: ${JSON.stringify(res.body)}`);
  return res.body as { id: number; lotCode: string };
}

export const customer = {
  customerName: 'Cliente de Prueba',
  customerPhone: '5555-1234',
  customerEmail: 'cliente@pruebas.test',
  shippingDept: 'Guatemala',
  shippingCity: 'Mixco',
  shippingAddress: '5a avenida 10-20 zona 1',
};

/** Pedido desde la tienda pública. */
export const storeOrder = (items: { variantId: number; quantity: number }[], extra: object = {}) =>
  store.post('/orders', { ...customer, delivery: 'shipping', items, ...extra });

/** Pedido manual desde el panel. */
export const manualOrder = (admin: Panel, items: { variantId: number; quantity: number }[], extra: object = {}) =>
  admin.post('/api/admin/orders', { ...customer, items, ...extra });

export async function available(variantId: number) {
  const { availableByVariant } = await import('../src/services/catalog');
  return (await availableByVariant([variantId])).get(variantId) ?? 0;
}

export async function onHand(variantId: number) {
  const r = await prisma.inventoryLot.aggregate({ where: { variantId }, _sum: { quantityOnHand: true } });
  return r._sum.quantityOnHand ?? 0;
}

/** Fecha AAAA-MM-DD sumando días a hoy (UTC). */
export const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

// ── Excel ──
export const PRODUCT_HEADERS = ['SKU', 'Nombre', 'Presentación', 'Marca', 'Categoría', 'Precio (Q)', 'Costo (Q)', 'Cantidad', 'Lote', 'Vencimiento', 'Descripción', 'Visible en tienda'];
export const ENTRY_HEADERS = ['SKU', 'Cantidad', 'Costo unitario (Q)', 'Lote', 'Vencimiento', 'Proveedor', 'Nota'];

/** Crea un .xlsx en memoria con una hoja: encabezados + filas. */
export async function xlsx(headers: string[], rows: unknown[][], sheet = 'Hoja') {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  ws.addRow(headers);
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export const previewImport = (p: Panel, kind: 'products' | 'stock', buf: Buffer, name = 'carga.xlsx') =>
  p.agent.post(`/api/admin/imports/${kind}/preview`).set('X-Requested-With', 'XMLHttpRequest').attach('file', buf, name);
export const commitImport = (p: Panel, id: number, includePartial = false) => p.post(`/api/admin/imports/${id}/commit`, { includePartial });
/** Descarga un archivo binario del panel (plantillas, reportes en Excel). */
export const download = (p: Panel, url: string) =>
  p.agent.get(url).buffer(true).parse((res, cb) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
/** Lee la primera hoja de un .xlsx como matriz de valores. */
export async function readXlsx(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  const rows: unknown[][] = [];
  ws.eachRow((r) => rows.push((r.values as unknown[]).slice(1)));
  return { wb, ws, rows };
}
