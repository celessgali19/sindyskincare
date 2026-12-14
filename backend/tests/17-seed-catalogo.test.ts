// Marcas y categorías del catálogo de SindySkinCare: el seed con --catalogo agrega las que falten sin duplicar,
// y el Excel reconoce una marca aunque cambie un guion, un apóstrofo o una tilde.
import { execSync } from 'node:child_process';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { login, previewImport, prisma, PRODUCT_HEADERS, resetDb, xlsx, type Panel } from './helpers';
import { testEnv } from './test-db';

let admin: Panel;
const seed = (...args: string[]) =>
  execSync(`npx tsx src/scripts/seed.ts ${args.join(' ')}`, { cwd: path.resolve(__dirname, '..'), env: { ...process.env, ...testEnv() }, stdio: 'pipe' }).toString();

beforeAll(async () => {
  await resetDb();
  admin = await login();
});

describe('Seed de marcas y categorías', () => {
  it('sin --catalogo no toca tablas con datos', async () => {
    await prisma.brand.create({ data: { name: 'Cerave Vieja', normalizedName: 'cerave vieja', slug: 'cerave-vieja' } });
    const before = await prisma.brand.count();
    expect(seed()).toMatch(/Marcas: ya hay datos/);
    expect(await prisma.brand.count()).toBe(before);
  });

  it('con --catalogo agrega las que faltan, sin duplicar nombres parecidos ni cambiar los existentes', async () => {
    // Como en una base creada antes de ampliar la lista: faltan marcas y categorías, y otras tienen otro nombre.
    await prisma.brand.deleteMany({ where: { name: { in: ['Eucerin', 'Tocobo'] } } });
    await prisma.category.deleteMany({ where: { name: 'Bebés' } });
    await prisma.brand.update({ where: { slug: 'cerave' }, data: { name: 'Cerave', normalizedName: 'cerave' } });
    await prisma.brand.update({ where: { slug: 'l-oreal' }, data: { name: 'Loreal', normalizedName: 'loreal', slug: 'loreal' } });
    const out = seed('--catalogo');
    expect(out).toMatch(/Marcas: 2 creadas \(Eucerin, Tocobo\)/);
    expect(out).toMatch(/Categorías: 1 creada \(Bebés\)/);
    const names = (await prisma.brand.findMany()).map((b) => b.name);
    expect(names).toEqual(expect.arrayContaining(['Eucerin', 'Isdin', 'Vichy', 'SKIN1004', 'Dr. Althea', "Paula's Choice", 'PROSA', 'Tocobo', 'Cerave', 'Loreal']));
    expect(names).not.toContain('CeraVe');
    expect(names).not.toContain("L'Oréal");
    const cats = (await prisma.category.findMany()).map((c) => c.name);
    expect(cats).toEqual(expect.arrayContaining(['Cuidado capilar', 'Bebés']));
    // Correrlo otra vez no crea nada.
    const [b, c] = [await prisma.brand.count(), await prisma.category.count()];
    expect(seed('--catalogo')).toMatch(/Marcas: no falta ninguna/);
    expect([await prisma.brand.count(), await prisma.category.count()]).toEqual([b, c]);
  });
});

describe('Excel con nombres parecidos', () => {
  it('"La Roche Posay", "L\'Oréal" y "bebes" encuentran la marca o categoría existente', async () => {
    const buf = await xlsx(PRODUCT_HEADERS, [
      ['LRP-X', 'Producto LRP', '50 ml', 'La Roche Posay', 'Protector solar', 100, '', 1, '', '', '', ''],
      ['LOR-X', 'Producto Loreal', '50 ml', "L'Oréal", 'bebes', 100, '', 1, '', '', '', ''],
    ]);
    const p = await previewImport(admin, 'products', buf);
    expect(p.body.rows.map((r: { errors: string[] }) => r.errors)).toEqual([[], []]);
    const lrp = await prisma.brand.findFirstOrThrow({ where: { slug: 'la-roche-posay' } });
    expect(p.body.rows[0].data.brandId).toBe(lrp.id);
  });
});
