import { defineConfig } from 'vite';

// Supports GitHub Pages subdirectory deployment via VITE_BASE (e.g. "/NIGHTSHIFT/")
// Defaults to "./" so built assets resolve relative to index.html anywhere.
const base = process.env.VITE_BASE ?? './';

export default defineConfig({
  base,
  server: {
    host: true, // Exposes dev server on local Wi-Fi network
    port: 5173,
    strictPort: false,
  },
  preview: {
    host: true,
    port: 4173,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          rapier: ['@dimforge/rapier3d-compat'],
          colyseus: ['colyseus.js'],
        },
      },
    },
  },
  optimizeDeps: {
    exclude: ['@dimforge/rapier3d-compat'],
  },
});
