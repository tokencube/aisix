import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/lib/**/*.ts', 'src/middleware/**/*.ts', 'src/routes/**/*.ts', 'src/providers/**/*.ts'],
      exclude: [
        'src/routes/**/*_page.ts',
        // Full-page HTML renderers — tested via E2E/visual regression
        'src/routes/home.ts',
        'src/routes/home_shared.ts',
        'src/routes/billing.ts',
        'src/routes/admin.ts',
        'src/routes/docs.ts',
        'src/routes/anthropic.ts',
        // Providers call external APIs — tested via integration tests
        'src/providers/cf-aigw.ts',
        'src/providers/deepseek.ts',
        'src/providers/openrouter.ts',
        // Thin wrappers with no business logic — infrastructure glue
        'src/lib/email.ts',
        'src/lib/logger.ts',
        'src/lib/redis.ts',
        'src/providers/registry.ts',
        'src/providers/types.ts',
      ],
      thresholds: {
        lines: 90,
        branches: 85,
        functions: 90,
        statements: 90,
      },
      reporter: ['text', 'json', 'html'],
      reportsDirectory: 'tests/coverage',
    },
  },
});
