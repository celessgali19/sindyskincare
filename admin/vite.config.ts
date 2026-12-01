import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// El panel se sirve en dominio.com/admin. En desarrollo, /api se redirige al backend.
export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  server: {
    port: 5173,
    // Permite importar la carpeta compartida ../brand (colores y fuentes de la marca).
    fs: { allow: ['..'] },
    proxy: { '/api': 'http://localhost:4000', '/uploads': 'http://localhost:4000' },
  },
});
