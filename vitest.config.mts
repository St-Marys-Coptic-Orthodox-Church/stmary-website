import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests for member sign-in (tests/members/). The Firestore rules tests in
// tests/rules/ use node:test and run separately (npm run test:rules).
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: {
    include: ["tests/members/**/*.test.ts"],
    environment: "node",
    // The emulator tests share one database, so files run one at a time.
    fileParallelism: false,
  },
});
