import { defineConfig } from 'vitest/config';
// npx vitest run --config tools/vitest.probe.config.ts
export default defineConfig({ test: { include: ['tools/probe.test.ts'], testTimeout: 3_600_000 } });
