import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: '/Validator/',
    build: {
      rolldownOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          preview: path.resolve(__dirname, 'preview.html'),
        },
      },
    },
    css: {
      preprocessorOptions: {
        scss: {
          silenceDeprecations: [
            'import',
            'global-builtin',
            'color-functions',
            'slash-div',
          ] as ('import' | 'global-builtin' | 'color-functions' | 'slash-div')[],
          importers: [
            {
              findFileUrl(url: string) {
                if (url.startsWith('/packages/enketo-core/node_modules/')) {
                  const rel = url.replace('/packages/enketo-core/node_modules/', '');
                  const fullPath = path.resolve(__dirname, 'node_modules', rel);
                  return pathToFileURL(fullPath);
                }
                return null;
              },
            },
          ],
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        'enketo/config': path.resolve(__dirname, 'node_modules/enketo-core/config.js'),
        'enketo/widgets': path.resolve(__dirname, 'node_modules/enketo-core/src/js/widgets.js'),
        'enketo/translator': path.resolve(__dirname, 'node_modules/enketo-core/src/js/fake-translator.js'),
        'enketo/dialog': path.resolve(__dirname, 'node_modules/enketo-core/src/js/fake-dialog.js'),
        'enketo/file-manager': path.resolve(__dirname, 'node_modules/enketo-core/src/js/file-manager.js'),
        'enketo/xpath-evaluator-binding': path.resolve(__dirname, 'node_modules/enketo-core/src/js/xpath-evaluator-binding.js'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
