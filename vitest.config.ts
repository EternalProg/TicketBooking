import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    env: {
      DATABASE_URL:
        process.env.DATABASE_URL ??
        "mysql://ticket_user:ticket_pass@localhost:3306/ticket_booking_test",
      REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379",
      JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET ?? "unit-access-secret",
      JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET ?? "unit-refresh-secret",
    },
    environment: "node",
    testTimeout: 30000,
    fileParallelism: false,
    pool: "forks",
    sequence: { concurrent: false },
    exclude: ["src/__tests__/integration/**"],
    coverage: {
      provider: "v8",
      include: [
        "src/modules/**",
        "src/middleware/**",
        "src/plugins/**",
        "src/lib/jwt.ts",
        "src/lib/logger.ts",
        "src/lib/prisma.ts",
        "src/lib/schema-helper.ts",
        "src/app.ts",
      ],
      exclude: ["src/**/*.test.ts", "src/__tests__/**"],
      reporter: ["text", "lcov", "html"],
      reportsDirectory: "./coverage",
    },
  },
});
