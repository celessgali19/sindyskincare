// Configuración de imágenes: disco local en desarrollo y Google Cloud Storage por variables de entorno.
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseEnv, parseGcsCredentials } from '../src/config/env';
import { gcsOptions, LOCAL_UPLOAD_DIR, objectKey, publicUrl, saveImage, deleteImage } from '../src/services/storage';

const base = { DATABASE_URL: 'mysql://x', JWT_SECRET: 'x'.repeat(40) };
// Llave de ejemplo con la forma de una cuenta de servicio (no es real).
const KEY = { type: 'service_account', project_id: 'sindy-prod', client_email: 'tienda@sindy-prod.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----\n' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
const errors = (r: ReturnType<typeof parseEnv>) => (r.success ? {} : r.error.flatten().fieldErrors);

describe('Variables de entorno de GCP', () => {
  it('local no pide nada de GCP', () => {
    expect(parseEnv(base).success).toBe(true);
  });

  it('gcs exige el nombre del bucket, sin gs:// ni https://', () => {
    expect(errors(parseEnv({ ...base, STORAGE_DRIVER: 'gcs', GCS_CREDENTIALS: JSON.stringify(KEY) }))).toHaveProperty('GCS_BUCKET');
    expect(errors(parseEnv({ ...base, STORAGE_DRIVER: 'gcs', GCS_BUCKET: 'gs://sindy-imagenes', GCS_CREDENTIALS: JSON.stringify(KEY) }))).toHaveProperty('GCS_BUCKET');
    expect(parseEnv({ ...base, STORAGE_DRIVER: 'gcs', GCS_BUCKET: 'sindy-imagenes', GCS_CREDENTIALS: JSON.stringify(KEY) }).success).toBe(true);
  });

  it('en producción exige la llave de la cuenta de servicio', () => {
    const prod = { ...base, NODE_ENV: 'production', STORAGE_DRIVER: 'gcs', GCS_BUCKET: 'sindy-imagenes' };
    expect(errors(parseEnv(prod))).toHaveProperty('GCS_CREDENTIALS');
    expect(parseEnv({ ...prod, GCS_CREDENTIALS: Buffer.from(JSON.stringify(KEY)).toString('base64') }).success).toBe(true);
    expect(parseEnv({ ...prod, GOOGLE_APPLICATION_CREDENTIALS: 'C:/llaves/sindy.json' }).success).toBe(true);
  });

  it('una llave mal pegada da un mensaje claro y no muestra su contenido', () => {
    const r = parseEnv({ ...base, STORAGE_DRIVER: 'gcs', GCS_BUCKET: 'sindy-imagenes', GCS_CREDENTIALS: '{"secreto": "no-mostrar"' });
    const msg = JSON.stringify(errors(r));
    expect(msg).toContain('no es un JSON válido');
    expect(msg).not.toContain('no-mostrar');
    expect(() => parseGcsCredentials(JSON.stringify({ project_id: 'x' }))).toThrow(/client_email o private_key/);
  });

  it('acepta la llave en JSON o en base64 y corrige los saltos de línea escapados', () => {
    const escaped = JSON.stringify(KEY).replace(/\\n/g, '\\\\n'); // "\n" literal, como lo guardan algunos paneles
    for (const raw of [JSON.stringify(KEY), Buffer.from(JSON.stringify(KEY)).toString('base64'), escaped]) {
      const c = parseGcsCredentials(raw);
      expect(c.client_email).toBe(KEY.client_email);
      expect(c.private_key).toBe(KEY.private_key);
    }
  });

  it('el proyecto se toma de la llave si no se indica GCS_PROJECT_ID', () => {
    const o = gcsOptions({ GCS_BUCKET: 'b', GCS_CREDENTIALS: JSON.stringify(KEY), GCS_PROJECT_ID: undefined, GCS_PREFIX: undefined, GCS_PUBLIC_URL: undefined });
    expect(o.projectId).toBe('sindy-prod');
    expect(o.authClient?.email).toBe(KEY.client_email);
    expect(gcsOptions({ GCS_BUCKET: 'b', GCS_CREDENTIALS: undefined, GCS_PROJECT_ID: 'otro', GCS_PREFIX: undefined, GCS_PUBLIC_URL: undefined })).toEqual({ projectId: 'otro' });
  });

  it('carpeta opcional dentro del bucket y dominio público propio', () => {
    const p = parseEnv({ ...base, STORAGE_DRIVER: 'gcs', GCS_BUCKET: 'sindy-imagenes', GCS_CREDENTIALS: JSON.stringify(KEY), GCS_PREFIX: '/produccion/', GCS_PUBLIC_URL: 'https://img.sindyskincare.com/' });
    expect(p.success).toBe(true);
    const e = p.success ? p.data : ({} as never);
    const key = objectKey(e, 'products/1/foto 1.png');
    expect(key).toBe('produccion/products/1/foto 1.png');
    expect(publicUrl(e, key)).toBe('https://img.sindyskincare.com/produccion/products/1/foto%201.png');
    expect(publicUrl({ GCS_BUCKET: 'sindy-imagenes', GCS_PUBLIC_URL: undefined }, 'site/a.png')).toBe('https://storage.googleapis.com/sindy-imagenes/site/a.png');
    expect(errors(parseEnv({ ...base, GCS_PUBLIC_URL: 'http://inseguro.com', STORAGE_DRIVER: 'gcs', GCS_BUCKET: 'b-1', GCS_CREDENTIALS: JSON.stringify(KEY) }))).toHaveProperty('GCS_PUBLIC_URL');
  });
});

describe.skipIf(process.env.TEST_GCS === '1')('Almacenamiento local (desarrollo)', () => {
  it('guarda y borra la imagen en backend/uploads; rechaza archivos que no son imagen', async () => {
    const saved = await saveImage(PNG, 'prueba');
    expect(saved.url).toMatch(/^\/uploads\/prueba\/.+\.png$/);
    const file = path.join(LOCAL_UPLOAD_DIR, saved.key);
    await expect(fs.stat(file)).resolves.toBeTruthy();
    await deleteImage(saved.key);
    await expect(fs.stat(file)).rejects.toThrow();
    await expect(saveImage(Buffer.from('<script>alert(1)</script>'), 'prueba')).rejects.toThrow(/Formato de imagen/);
  });
});
