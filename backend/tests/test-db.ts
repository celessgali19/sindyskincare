// Configuración de la base de pruebas. Por seguridad, el nombre de la base
// debe terminar en "_test": así nunca se borra la base real por error.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { databaseUrl } from '../src/config/database';

export const DEFAULT_TEST_DB = 'mysql://root:@localhost:3306/sindyskincare_test';

/** Mismo servidor, usuario y clave que DB_* del .env, pero con la base "<DB_NAME>_test". */
function testUrlFromDotenv(): string | undefined {
  const file = path.resolve(__dirname, '../.env');
  if (!fs.existsSync(file)) return undefined;
  const vars = dotenv.parse(fs.readFileSync(file));
  if (!vars.DB_NAME) return undefined;
  return databaseUrl({ ...vars, DATABASE_URL: undefined, DB_NAME: `${vars.DB_NAME.replace(/_test$/, '')}_test` });
}

export function testDatabaseUrl() {
  const url = process.env.TEST_DATABASE_URL || testUrlFromDotenv() || DEFAULT_TEST_DB;
  const name = new URL(url).pathname.replace(/^\//, '');
  if (!/_test$/.test(name)) {
    throw new Error(`TEST_DATABASE_URL debe apuntar a una base que termine en "_test" (recibí "${name}"). Las pruebas borran sus datos.`);
  }
  return url;
}

export function testEnv() {
  return {
    NODE_ENV: 'test',
    DATABASE_URL: testDatabaseUrl(),
    JWT_SECRET: 'pruebas-pruebas-pruebas-pruebas-pruebas-0123456789',
    CORS_ORIGINS: '',
    // Por defecto las imágenes van a una carpeta local. Con TEST_GCS=1 se prueban contra el bucket real
    // (credenciales de backend/.env), siempre dentro de la carpeta aislada "pruebas-automaticas".
    ...(process.env.TEST_GCS === '1' ? { STORAGE_DRIVER: 'gcs', GCS_PREFIX: 'pruebas-automaticas' } : { STORAGE_DRIVER: 'local' }),
    SEED_ADMIN_EMAIL: 'admin@pruebas.test',
    SEED_ADMIN_PASSWORD: 'ClaveDePrueba123',
  };
}

/** Aplica las migraciones pendientes en la base de pruebas (crea las tablas si está vacía). */
export function migrate() {
  const env = { ...process.env, ...testEnv() };
  const cwd = path.resolve(__dirname, '..');
  try {
    execSync('npx prisma migrate deploy', { cwd, env, stdio: 'pipe' });
  } catch (e) {
    const err = e as { stdout?: Buffer; stderr?: Buffer };
    throw new Error(`No se pudieron aplicar las migraciones en la base de pruebas:\n${err.stderr?.toString() ?? ''}${err.stdout?.toString() ?? ''}`);
  }
}
