import { defineConfig } from "playwright/test";

const externalURL = process.env.E2E_BASE_URL;
const baseURL = externalURL ?? "http://127.0.0.1:4179";
const production = process.env.E2E_PRODUCTION === "1";

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL, browserName: "chromium", colorScheme: "light" },
  webServer: externalURL
    ? undefined
    : {
        command: `npm run ${production ? "start" : "dev"} -- --hostname 127.0.0.1 --port 4179`,
        url: baseURL,
        env: {
          GEMINI_API_KEY: "playwright-fixture",
          LLM_MODEL: "playwright-fixture",
        },
      },
});
