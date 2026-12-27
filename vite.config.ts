import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { loadEnv, type Plugin } from 'vite';

const REACT_DEVTOOLS_URL = 'http://localhost:8097';

const reactDevToolsConnector = (): Plugin => ({
  name: 'planner-react-devtools-connector',
  apply: 'serve',
  transformIndexHtml: {
    order: 'pre',
    handler: () => ([
      {
        tag: 'script',
        attrs: { src: REACT_DEVTOOLS_URL },
        injectTo: 'head-prepend',
      },
    ]),
  },
});

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, '.', 'NW_');
  const enableReactDevTools = command === 'serve' && env.NW_REACT_DEVTOOLS === '1';

  return {
    plugins: [
      react(),
      ...(enableReactDevTools ? [reactDevToolsConnector()] : []),
    ],
    server: {
      port: 5173,
      strictPort: true,
      watch: {
        // Cargo may hold generated DLLs open during Windows builds; Tauri watches Rust sources separately.
        ignored: ['**/src-tauri/target/**'],
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
      environmentOptions: {
        jsdom: {
          url: 'http://localhost/',
        },
      },
    },
  };
});
