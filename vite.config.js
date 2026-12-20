import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) }, // shown bottom right of the title menu
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  worker: { format: 'es' }, // the ward bake worker (src/world/bake) is a module worker
  server: { host: true },
});
