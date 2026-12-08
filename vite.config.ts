import { defineConfig } from 'vite';

// `base: './'` lets the build run from any sub-path (GitHub Pages project sites, a folder on a server…)
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // the map engine rarely changes: keep it in its own long-cached file so app updates stay tiny
        manualChunks: (id: string) => (/node_modules[\/](maplibre-gl|pmtiles)/.test(id) ? 'vendor' : undefined)
      }
    }
  }
});
