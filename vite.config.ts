import { defineConfig } from 'vite';

// Relative base so the build works from any path (GitHub Pages project site or a custom domain).
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  // In development the API runs separately: `npm run server`.
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
