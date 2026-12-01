// Ejecuta la CLI de Prisma con DATABASE_URL armada a partir de DB_HOST, DB_PORT, DB_NAME, DB_USER y DB_PASS.
// Uso: npm --prefix backend run db:deploy  (o en Heroku: node backend/dist/scripts/prisma.js migrate deploy)
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { applyDatabaseUrl, missingDbMessage } from '../config/database';

if (!applyDatabaseUrl()) {
  console.error(`✖ ${missingDbMessage()}`);
  process.exit(1);
}

const cli = require.resolve('prisma/build/index.js');
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: process.env,
  cwd: path.resolve(__dirname, '../..'), // carpeta backend/, donde está prisma/schema.prisma
});
process.exit(result.status ?? 1);
