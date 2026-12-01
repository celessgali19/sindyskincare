import { defineConfig } from 'vitest/config';

// Pruebas de punta a punta contra una base MySQL/MariaDB de PRUEBAS.
// Nunca apuntes TEST_DATABASE_URL a la base real: las pruebas borran todas sus tablas.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/global-setup.ts'],
    setupFiles: ['tests/env.ts'],
    fileParallelism: false, // todas comparten la misma base de pruebas
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
