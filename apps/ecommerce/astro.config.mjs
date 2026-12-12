import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  output: 'static',
  build: {
    format: 'directory'
  },
  vite: {
    // Permite importar el catálogo compartido (../../shared/catalog.json)
    server: { fs: { allow: ['../..'] } }
  }
});
