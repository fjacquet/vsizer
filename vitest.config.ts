import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'tests/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/engines/**/*.ts', 'src/utils/**/*.ts'],
      exclude: ['**/*.d.ts', '**/*.test.ts', '**/*.spec.ts'],
      thresholds: {
        lines: 75,
        functions: 75,
        branches: 75,
        statements: 75,
      },
    },
  },
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
      '@engines': resolve(import.meta.dirname, './src/engines'),
      '@components': resolve(import.meta.dirname, './src/components'),
      '@store': resolve(import.meta.dirname, './src/store'),
      '@types': resolve(import.meta.dirname, './src/types'),
      '@utils': resolve(import.meta.dirname, './src/utils'),
      '@hooks': resolve(import.meta.dirname, './src/hooks'),
    },
  },
})
