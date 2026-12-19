import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json';

const APP_NAME = 'Front Page Club';
const BUILD_TIME = new Date().toISOString();

export default defineConfig(({ mode }) => {
  const isTest = mode === 'test' || process.env.VITEST === 'true';
  return {
    plugins: [
      react(),
      ...(isTest
        ? []
        : [
            VitePWA({
              strategies: 'injectManifest',
              srcDir: 'src',
              filename: 'sw.ts',
              registerType: 'prompt',
              injectRegister: false,
              manifest: {
                name: APP_NAME,
                short_name: APP_NAME,
                description: 'Offline-first point of sale for Front Page Club',
                theme_color: '#0b0f14',
                background_color: '#0b0f14',
                display: 'standalone',
                orientation: 'any',
                start_url: '/',
                scope: '/',
                icons: [
                  { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
                  { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
                  {
                    src: '/icons/icon-maskable-512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ],
              },
              injectManifest: {
                globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
                maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
              },
              devOptions: { enabled: false },
            }),
          ]),
    ],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __BUILD_TIME__: JSON.stringify(BUILD_TIME),
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    build: {
      target: 'es2020',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            const path = id.replace(/\\/g, '/');
            if (!path.includes('node_modules')) return undefined;
            if (
              /\/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(
                path,
              ) ||
              path.includes('/node_modules/@remix-run/router/')
            ) {
              return 'vendor-react';
            }
            if (path.includes('/node_modules/@supabase/')) return 'vendor-supabase';
            if (
              path.includes('/node_modules/dexie/') ||
              path.includes('/node_modules/dexie-react-hooks/')
            ) {
              return 'vendor-dexie';
            }
            if (path.includes('/node_modules/zod/')) return 'vendor-zod';
            return undefined;
          },
        },
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      css: false,
      restoreMocks: true,
      exclude: ['node_modules/**', 'dist/**', 'supabase/**'],
      testTimeout: 15000,
    },
  };
});
