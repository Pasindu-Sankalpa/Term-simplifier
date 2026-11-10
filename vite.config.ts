import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.join(root, 'client'),
  plugins: [react()],
  resolve: {
    alias: { '@': path.join(root, 'client/src'), '@shared': path.join(root, 'shared') },
  },
  css: { postcss: { plugins: [tailwindcss({ config: path.join(root, 'tailwind.config.ts') }), autoprefixer()] } },
  server: { fs: { allow: [root] } },
  build: { outDir: path.join(root, 'dist'), emptyOutDir: true, chunkSizeWarningLimit: 2000 },
});
