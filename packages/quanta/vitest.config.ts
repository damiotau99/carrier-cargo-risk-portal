import { defineConfig } from 'vitest/config'
import svgr from 'vite-plugin-svgr'
import { fileURLToPath } from 'node:url'

const ICONS_SHIM = fileURLToPath(
  new URL('../../src/lib/quanta-material-icons.ts', import.meta.url),
)

export default defineConfig({
  resolve: {
    alias: [{ find: new RegExp('^@higgsfield-ai/icons(?:/.*)?, replacement: ICONS_SHIM }],
  },
  plugins: [
    svgr({
      svgrOptions: {
        icon: true,
        svgProps: { fill: 'currentColor' },
      },
    }),
  ],
  test: {
    projects: [
      {
        test: {
          name: 'codegen',
          environment: 'node',
          include: ['scripts/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'runtime',
          environment: 'happy-dom',
          include: ['src/runtime/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'components',
          environment: 'happy-dom',
          include: ['src/components/**/*.test.tsx'],
          setupFiles: ['./src/test/setup-components.ts'],
          alias: {
            'use-sync-external-store/shim/with-selector':
              'use-sync-external-store/shim/with-selector.js',
            'use-sync-external-store/shim': 'use-sync-external-store/shim/index.js',
            'use-sync-external-store/with-selector': 'use-sync-external-store/with-selector.js',
          },
          server: {
            deps: {
              inline: [/use-sync-external-store/, new RegExp('@base-ui/react')],
            },
          },
        },
      },
    ],
  },
})
), replacement: ICONS_SHIM }],
  },
  plugins: [
    svgr({
      svgrOptions: {
        icon: true,
        svgProps: { fill: 'currentColor' },
      },
    }),
  ],
  test: {
    projects: [
      {
        test: {
          name: 'codegen',
          environment: 'node',
          include: ['scripts/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'runtime',
          environment: 'happy-dom',
          include: ['src/runtime/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'components',
          environment: 'happy-dom',
          include: ['src/components/**/*.test.tsx'],
          setupFiles: ['./src/test/setup-components.ts'],
          alias: {
            'use-sync-external-store/shim/with-selector':
              'use-sync-external-store/shim/with-selector.js',
            'use-sync-external-store/shim': 'use-sync-external-store/shim/index.js',
            'use-sync-external-store/with-selector': 'use-sync-external-store/with-selector.js',
          },
          server: {
            deps: {
              inline: [/use-sync-external-store/, new RegExp('@base-ui/react')],
            },
          },
        },
      },
    ],
  },
})
