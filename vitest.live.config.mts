import { existsSync } from "node:fs";
import config from "./vitest.config.mjs";

for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}
const liveConfig = {
  ...config,
  test: {
    ...config.test,
    include: ["scripts/live/analysis.test.ts"],
    exclude: [],
  },
};

export default liveConfig;
