import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Pages Functions under test; their types live in typings/functions
  resolve: { alias: { '@fn': fileURLToPath(new URL('./functions', import.meta.url)) } },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/utils/**', 'src/services/**'],
    },
  },
});
