// Carga de imágenes de productos por el panel. Corre con almacenamiento local por defecto.
// Con TEST_GCS=1 (y las credenciales de GCP en backend/.env) usa el bucket real, dentro de la carpeta
// "pruebas-automaticas", y comprueba que las fotos se vean desde internet y que se borren del bucket.
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { createProduct, login, prisma, resetDb, store, receive, type Panel } from './helpers';
import { env } from '../src/config/env';
import { bucket } from '../src/services/storage';

const GCS = process.env.TEST_GCS === '1';
let admin: Panel;

// Imágenes reales mínimas de cada formato aceptado.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
const WEBP = Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 'base64');

const upload = (productId: number, files: [Buffer, string][]) => {
  let req = admin.agent.post(`/api/admin/products/${productId}/images`).set('X-Requested-With', 'XMLHttpRequest');
  for (const [buf, name] of files) req = req.attach('images', buf, name);
  return req;
};
/** ¿Existe el archivo? En GCS se pregunta al bucket; en local, al servidor. */
async function exists(url: string, key: string) {
  if (GCS) return (await bucket().file(key).exists())[0];
  const { default: request } = await import('supertest');
  const { app } = await import('./helpers');
  return (await request(app).get(url)).status === 200;
}
const objects = async () => (GCS ? (await bucket().getFiles({ prefix: 'pruebas-automaticas/' }))[0].map((f) => f.name) : []);

beforeAll(async () => {
  await resetDb();
  admin = await login();
});

afterAll(async () => {
  // Limpia todo lo que las pruebas dejaron en la carpeta del bucket.
  if (GCS) await bucket().deleteFiles({ prefix: 'pruebas-automaticas/', force: true });
});

describe(`Imágenes de productos (${GCS ? 'bucket real de GCP' : 'almacenamiento local'})`, () => {
  it('sube PNG, JPG y WEBP; cada una se ve desde internet con su tipo correcto', async () => {
    const p = await createProduct(admin, { name: 'Con Fotos', variants: [{ presentation: '1', price: 10 }] });
    const r = await upload(p.id, [[PNG, 'a.png'], [JPG, 'b.jpg'], [WEBP, 'c.webp']]);
    expect(r.status).toBe(201);
    expect(r.body).toHaveLength(3);
    for (const [i, img] of r.body.entries()) {
      if (GCS) {
        expect(img.url).toMatch(env.GCS_PUBLIC_URL ? new RegExp(`^${env.GCS_PUBLIC_URL}/pruebas-automaticas/`) : /^https:\/\/storage\.googleapis\.com\//);
        expect(img.storageKey).toMatch(/^pruebas-automaticas\/products\//);
        const res = await fetch(img.url);
        expect(res.status, `La imagen no es pública: ${img.url}`).toBe(200);
        expect(res.headers.get('content-type')).toBe(['image/png', 'image/jpeg', 'image/webp'][i]);
      } else {
        expect(img.url).toMatch(/^\/uploads\/products\//);
      }
      expect(await exists(img.url, img.storageKey)).toBe(true);
    }
    // La tienda muestra la primera foto.
    await receive(admin, p.variants[0].id, 1);
    expect((await store.get(`/products/${p.slug}`)).body.images[0].url).toBe(r.body[0].url);
  }, 60_000);

  it('no deja pasar de 3 imágenes por producto, ni subiendo dos lotes a la vez', async () => {
    const p = await createProduct(admin, { name: 'Límite Fotos', variants: [{ presentation: '1', price: 10 }] });
    const rs = await Promise.all([upload(p.id, [[PNG, '1.png'], [PNG, '2.png']]), upload(p.id, [[PNG, '3.png'], [PNG, '4.png']])]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await prisma.productImage.count({ where: { productId: p.id } })).toBe(2);
    expect((await upload(p.id, [[PNG, '5.png'], [PNG, '6.png']])).status).toBe(400);
    expect((await upload(p.id, [[PNG, '7.png']])).status).toBe(201);
    expect((await upload(p.id, [[PNG, '8.png']])).status).toBe(400);
  }, 60_000);

  it('si una de varias imágenes es inválida, no se sube ninguna (ni queda basura en el bucket)', async () => {
    const p = await createProduct(admin, { name: 'Mezcla Inválida', variants: [{ presentation: '1', price: 10 }] });
    const before = await objects();
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('x');
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());
    const r = await upload(p.id, [[PNG, 'buena.png'], [xlsxBuf, 'mala.png']]);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/JPG, PNG o WEBP/);
    expect(await prisma.productImage.count({ where: { productId: p.id } })).toBe(0);
    expect(await objects()).toEqual(before);
  }, 60_000);

  it('una imagen de más de 5 MB se rechaza antes de subirla', async () => {
    const p = await createProduct(admin, { name: 'Foto Pesada', variants: [{ presentation: '1', price: 10 }] });
    const before = await objects();
    const r = await upload(p.id, [[Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), 'pesada.png']]);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/5 MB/);
    expect(await objects()).toEqual(before);
  }, 60_000);

  it('subir a un producto que no existe no deja archivos huérfanos', async () => {
    const before = await objects();
    const r = await upload(999999, [[PNG, 'x.png']]);
    expect(r.status).toBe(404);
    expect(await objects()).toEqual(before);
  }, 60_000);

  it('borrar una imagen la quita del panel y del almacenamiento', async () => {
    const p = await createProduct(admin, { name: 'Borrar Foto', variants: [{ presentation: '1', price: 10 }] });
    const [img] = (await upload(p.id, [[PNG, 'borrar.png']])).body;
    expect((await admin.del(`/api/admin/products/images/${img.id}`)).status).toBe(204);
    expect(await prisma.productImage.count({ where: { id: img.id } })).toBe(0);
    expect(await exists(img.url, img.storageKey)).toBe(false);
  }, 60_000);

  it('eliminar un producto sin historial borra también sus fotos del almacenamiento', async () => {
    const p = await createProduct(admin, { name: 'Producto Con Fotos A Borrar', variants: [{ presentation: '1', price: 10 }] });
    const imgs = (await upload(p.id, [[PNG, '1.png'], [JPG, '2.jpg']])).body;
    expect((await admin.del(`/api/admin/products/${p.id}`)).status).toBe(204);
    for (const img of imgs) expect(await exists(img.url, img.storageKey)).toBe(false);
  }, 60_000);

  it('una imagen que ya no existe responde 404, no error interno', async () => {
    if (GCS) return;
    const { default: request } = await import('supertest');
    const { app } = await import('./helpers');
    expect((await request(app).get('/uploads/products/1/no-existe.png')).status).toBe(404);
  });

  it('imagen suelta para banners del sitio', async () => {
    const r = await admin.agent.post('/api/admin/site/upload').set('X-Requested-With', 'XMLHttpRequest').attach('image', JPG, 'banner.jpg');
    expect(r.status).toBe(201);
    if (GCS) expect((await fetch(r.body.url)).status).toBe(200);
    expect(await exists(r.body.url, r.body.key)).toBe(true);
  }, 60_000);
});
