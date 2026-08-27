import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vite";
import { wgslVitePlugin } from "@vgpu/wgsl/loader-vite";

const SERVER_URL = process.env.LIGHTDASH_URL ?? "https://analytics.lightdash.cloud";

// PAT comes from the env or the Lightdash CLI login; it is injected into
// proxied requests server-side so it never reaches client code.
function apiKey(): string | undefined {
  if (process.env.LIGHTDASH_API_KEY) return process.env.LIGHTDASH_API_KEY;
  const configPath = join(homedir(), ".config", "lightdash", "config.yaml");
  if (existsSync(configPath)) {
    return readFileSync(configPath, "utf8").match(/apiKey:\s*(\S+)/)?.[1];
  }
}

export default defineConfig({
  plugins: [wgslVitePlugin()],
  server: {
    proxy: {
      "/api": {
        target: SERVER_URL,
        changeOrigin: true,
        headers: { Authorization: `ApiKey ${apiKey() ?? ""}` },
      },
    },
  },
});
