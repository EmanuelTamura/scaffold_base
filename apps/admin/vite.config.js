import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Crucial: base must match the subroute where Express serves this app
export default defineConfig({
  plugins: [react()],
  base: '/admin/',
  server: {
    // Permite importar el catálogo compartido (../../shared/catalog.json)
    fs: { allow: ['../..'] },
    // En desarrollo, redirige /api al servidor Express (npm run server)
    proxy: { '/api': 'http://localhost:3000' }
  }
});
