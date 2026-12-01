import 'dotenv/config';

/**
 * Conexión a MySQL a partir de variables separadas (DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASS).
 * Prisma solo entiende DATABASE_URL, así que aquí se arma esa URL, codificando usuario y clave
 * (pueden llevar @, :, /, # …).
 *
 * Si DATABASE_URL ya viene definida, se respeta tal cual: las pruebas automáticas la usan para
 * apuntar siempre a la base "_test" aunque el .env tenga los datos de la base real.
 */
type Source = Record<string, string | undefined>;

const REQUIRED = ['DB_HOST', 'DB_NAME', 'DB_USER'] as const;
const isTrue = (v: string | undefined) => ['1', 'true', 'si', 'sí', 'yes'].includes((v ?? '').trim().toLowerCase());

/** Variables DB_* obligatorias que faltan (DB_PASS puede ir vacía, por ejemplo root en XAMPP). */
export function missingDbVars(src: Source = process.env): string[] {
  return REQUIRED.filter((k) => !src[k]?.trim());
}

/** URL de conexión: DATABASE_URL si existe; si no, la arma con las variables DB_*. */
export function databaseUrl(src: Source = process.env): string | undefined {
  if (src.DATABASE_URL?.trim()) return src.DATABASE_URL.trim();
  if (missingDbVars(src).length) return undefined;
  const host = src.DB_HOST!.trim();
  const port = src.DB_PORT?.trim() || '3306';
  const user = encodeURIComponent(src.DB_USER!.trim());
  const pass = encodeURIComponent(src.DB_PASS ?? '');
  const name = encodeURIComponent(src.DB_NAME!.trim());
  // Cloud SQL usa un certificado propio (no de una autoridad pública): se cifra sin validarlo.
  const params = isTrue(src.DB_SSL) ? '?sslaccept=accept_invalid_certs' : '';
  return `mysql://${user}:${pass}@${host}:${port}/${name}${params}`;
}

/** Deja DATABASE_URL lista en el entorno para Prisma. Devuelve la URL o undefined si faltan datos. */
export function applyDatabaseUrl(src: Source = process.env): string | undefined {
  const url = databaseUrl(src);
  if (url) src.DATABASE_URL = url;
  return url;
}

/** Mensaje para cuando no hay datos de conexión. */
export function missingDbMessage(src: Source = process.env): string {
  return `Faltan datos de la base de datos: ${missingDbVars(src).join(', ')} (revisa DB_HOST, DB_PORT, DB_NAME, DB_USER y DB_PASS)`;
}
