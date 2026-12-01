// Almacenamiento de imágenes: disco local en desarrollo, Google Cloud Storage en producción.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Storage } from '@google-cloud/storage';
import { JWT } from 'google-auth-library';
import { env, parseGcsCredentials, type Env } from '../config/env';

export const LOCAL_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const ALLOWED_IMAGE_TYPES = Object.keys(EXT);

/** Comprueba la firma real del archivo, no solo el tipo que dice el navegador. */
export function sniffImage(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

type GcsEnv = Pick<Env, 'GCS_BUCKET' | 'GCS_PROJECT_ID' | 'GCS_CREDENTIALS' | 'GCS_PREFIX' | 'GCS_PUBLIC_URL'>;

/** Opciones del cliente de GCS: llave en GCS_CREDENTIALS o, si no, GOOGLE_APPLICATION_CREDENTIALS. */
export function gcsOptions(e: GcsEnv) {
  const credentials = e.GCS_CREDENTIALS ? parseGcsCredentials(e.GCS_CREDENTIALS) : undefined;
  const projectId = e.GCS_PROJECT_ID ?? credentials?.project_id;
  return {
    ...(projectId ? { projectId } : {}),
    ...(credentials
      ? { authClient: new JWT({ email: credentials.client_email, key: credentials.private_key, scopes: ['https://www.googleapis.com/auth/devstorage.read_write'] }) }
      : {}),
  };
}

/** Ruta del archivo dentro del bucket (con la carpeta GCS_PREFIX si existe). */
export const objectKey = (e: Pick<Env, 'GCS_PREFIX'>, key: string) => (e.GCS_PREFIX ? `${e.GCS_PREFIX}/${key}` : key);

/** Dirección pública de un archivo del bucket (recibe la ruta completa dentro del bucket). */
export const publicUrl = (e: Pick<Env, 'GCS_BUCKET' | 'GCS_PUBLIC_URL'>, fullKey: string) =>
  `${e.GCS_PUBLIC_URL ?? `https://storage.googleapis.com/${e.GCS_BUCKET}`}/${fullKey.split('/').map(encodeURIComponent).join('/')}`;

let gcs: Storage | null = null;
export const bucket = (e: GcsEnv = env) => {
  if (!e.GCS_BUCKET) throw new Error('Falta GCS_BUCKET');
  if (e === env) {
    gcs ??= new Storage(gcsOptions(e));
    return gcs.bucket(e.GCS_BUCKET);
  }
  return new Storage(gcsOptions(e)).bucket(e.GCS_BUCKET);
};

export async function saveImage(buf: Buffer, folder: string): Promise<{ url: string; key: string }> {
  const mime = sniffImage(buf);
  if (!mime) throw new Error('Formato de imagen no permitido (usa JPG, PNG o WEBP)');
  const key = `${folder}/${crypto.randomUUID()}.${EXT[mime]}`;
  if (env.STORAGE_DRIVER === 'gcs') {
    // Se guarda la ruta completa (con GCS_PREFIX) para poder borrarla aunque luego cambie la carpeta.
    const fullKey = objectKey(env, key);
    await bucket().file(fullKey).save(buf, { contentType: mime, resumable: false, metadata: { cacheControl: 'public, max-age=31536000, immutable' } });
    return { url: publicUrl(env, fullKey), key: fullKey };
  }
  const dest = path.join(LOCAL_UPLOAD_DIR, key);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, buf);
  return { url: `/uploads/${key}`, key };
}

export async function deleteImage(key: string) {
  try {
    if (env.STORAGE_DRIVER === 'gcs') await bucket().file(key).delete({ ignoreNotFound: true });
    else await fs.rm(path.join(LOCAL_UPLOAD_DIR, path.normalize(key).replace(/^(\.\.[/\\])+/, '')), { force: true });
  } catch (e) {
    console.warn('No se pudo borrar la imagen', key, e);
  }
}
