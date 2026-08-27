import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig, loadEnv } from "vite";
import { wgslVitePlugin } from "@vgpu/wgsl/loader-vite";

// Instance and auth resolve from env first, then from the Lightdash CLI login
// (~/.config/lightdash/config.yaml). The PAT is injected into proxied requests
// server side so it never reaches client code.
function cliConfig(): { serverUrl?: string; apiKey?: string } {
  const configPath = join(homedir(), ".config", "lightdash", "config.yaml");
  if (!existsSync(configPath)) return {};
  const raw = readFileSync(configPath, "utf8");
  return {
    serverUrl: raw.match(/serverUrl:\s*(\S+)/)?.[1],
    apiKey: raw.match(/apiKey:\s*(\S+)/)?.[1],
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
  const cli = cliConfig();
  const serverUrl = env.LIGHTDASH_URL ?? cli.serverUrl ?? "https://app.lightdash.cloud";
  const apiKey = env.LIGHTDASH_API_KEY ?? cli.apiKey ?? "";

  return {
    plugins: [wgslVitePlugin()],
    define: {
      "import.meta.env.VITE_LIGHTDASH_PROJECT_UUID": JSON.stringify(
        env.LIGHTDASH_PROJECT_UUID ?? ""
      ),
    },
    server: {
      proxy: {
        "/api": {
          target: serverUrl,
          changeOrigin: true,
          headers: { Authorization: `ApiKey ${apiKey}` },
        },
      },
    },
  };
});
