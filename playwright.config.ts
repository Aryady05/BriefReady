import { defineConfig } from "playwright/test";

const baseURL = "http://127.0.0.1:4179";

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL, browserName: "chromium", colorScheme: "light" },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 4179",
    url: baseURL,
    env: {
      GEMINI_API_KEY: "playwright-fixture",
      LLM_MODEL: "playwright-fixture",
    },
  },
});
