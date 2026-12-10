import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Solo el alias '@/' del tsconfig, para que los tests puedan importar modulos de la app.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
});
