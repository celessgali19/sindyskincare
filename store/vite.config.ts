import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// La tienda se sirve en la raíz del dominio (dominio.com). En desarrollo, /api se redirige al backend.
export default defineConfig({
  base: '/',
  plugins: [react()],
  server: {
    port: 5174,
    // Permite importar la carpeta compartida ../brand (colores y fuentes de la marca).
    fs: { allow: ['..'] },
    proxy: { '/api': 'http://localhost:4000', '/uploads': 'http://localhost:4000' },
  },
});
