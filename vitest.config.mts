import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    exclude: [...configDefaults.exclude, "e2e/**", "scripts/live/**"],
    alias: {
      "server-only": fileURLToPath(
        import.meta.resolve("next/dist/compiled/server-only/empty.js"),
      ),
    },
  },
});
