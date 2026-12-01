import 'dotenv/config';
import { z } from 'zod';
import { applyDatabaseUrl, databaseUrl, missingDbMessage } from './database';

/**
 * Credenciales de la cuenta de servicio de GCP en una sola variable (GCS_CREDENTIALS):
 * el contenido del archivo JSON tal cual, o ese mismo contenido en base64 (más cómodo en Heroku).
 */
export function parseGcsCredentials(raw: string): { client_email: string; private_key: string; project_id?: string } {
  const text = raw.trim().startsWith('{') ? raw.trim() : Buffer.from(raw.trim(), 'base64').toString('utf8');
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('GCS_CREDENTIALS no es un JSON válido (pega el contenido del archivo de la cuenta de servicio o ese contenido en base64)');
  }
  if (typeof json.client_email !== 'string' || typeof json.private_key !== 'string') {
    throw new Error('GCS_CREDENTIALS no parece una llave de cuenta de servicio: le faltan client_email o private_key');
  }
  // Algunas plataformas guardan los saltos de línea de la llave como "\n" literal.
  return { client_email: json.client_email, private_key: json.private_key.replace(/\\n/g, '\n'), project_id: typeof json.project_id === 'string' ? json.project_id : undefined };
}

const optional = z.string().trim().optional().transform((v) => v || undefined);

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().default(4000),
    // Se arma con DB_HOST, DB_PORT, DB_NAME, DB_USER y DB_PASS (ver config/database.ts).
    DATABASE_URL: z.string().min(1),
    DB_PORT: z.string().trim().regex(/^\d{0,5}$/, 'DB_PORT debe ser un número (por ejemplo 3306)').optional(),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres'),
    CORS_ORIGINS: z.string().default(''),
    // Imágenes: "local" guarda en ./uploads (desarrollo); "gcs" usa Google Cloud Storage.
    STORAGE_DRIVER: z.enum(['local', 'gcs']).default('local'),
    GCS_BUCKET: optional,
    GCS_PROJECT_ID: optional,
    GCS_CREDENTIALS: optional,
    GOOGLE_APPLICATION_CREDENTIALS: optional,
    // Carpeta dentro del bucket, por ejemplo "produccion" (permite compartir el bucket con pruebas).
    GCS_PREFIX: z.string().trim().optional().transform((v) => (v ? v.replace(/^\/+|\/+$/g, '') : undefined)),
    // Dominio público de las imágenes (CDN o dominio propio). Por defecto, https://storage.googleapis.com/<bucket>.
    GCS_PUBLIC_URL: z.string().trim().optional().transform((v) => (v ? v.replace(/\/+$/, '') : undefined)),
  })
  .superRefine((e, ctx) => {
    if (e.STORAGE_DRIVER !== 'gcs') return;
    if (!e.GCS_BUCKET) ctx.addIssue({ code: 'custom', path: ['GCS_BUCKET'], message: 'Con STORAGE_DRIVER=gcs indica el nombre del bucket' });
    else if (!/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/.test(e.GCS_BUCKET)) ctx.addIssue({ code: 'custom', path: ['GCS_BUCKET'], message: 'Escribe solo el nombre del bucket (sin gs:// ni https://)' });
    if (e.GCS_CREDENTIALS) {
      try {
        parseGcsCredentials(e.GCS_CREDENTIALS);
      } catch (err) {
        ctx.addIssue({ code: 'custom', path: ['GCS_CREDENTIALS'], message: (err as Error).message });
      }
    } else if (!e.GOOGLE_APPLICATION_CREDENTIALS && e.NODE_ENV === 'production') {
      ctx.addIssue({ code: 'custom', path: ['GCS_CREDENTIALS'], message: 'Con STORAGE_DRIVER=gcs en producción, pega la llave de la cuenta de servicio en GCS_CREDENTIALS' });
    }
    if (e.GCS_PUBLIC_URL && !/^https:\/\//.test(e.GCS_PUBLIC_URL)) ctx.addIssue({ code: 'custom', path: ['GCS_PUBLIC_URL'], message: 'Debe empezar con https://' });
  });

export type Env = z.infer<typeof schema>;

/** Valida las variables de entorno. Nunca muestra valores, solo qué falta o está mal. */
export function parseEnv(source: Record<string, string | undefined>) {
  const url = databaseUrl(source);
  return schema
    .superRefine((_e, ctx) => {
      if (!url) ctx.addIssue({ code: 'custom', path: ['DB_HOST'], message: missingDbMessage(source) });
    })
    .safeParse({ ...source, DATABASE_URL: url ?? 'pendiente' });
}

applyDatabaseUrl(); // antes de que Prisma se conecte
const parsed = parseEnv(process.env);
if (!parsed.success) {
  console.error('Variables de entorno inválidas:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
