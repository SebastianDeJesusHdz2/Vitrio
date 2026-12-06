import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  root: 'frontend',
  base: './',
  plugins: [svelte()],
  build: { outDir: '../dist', emptyOutDir: true },
});
