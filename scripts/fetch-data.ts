/**
 * Runs a Lightdash metric query through API v1 and writes the rows to
 * public/data/metrics.json for the shader renderers to consume.
 *
 * Auth: LIGHTDASH_API_KEY env var, or the PAT stored by `lightdash login`
 * in ~/.config/lightdash/config.yaml.
 */
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// load ./.env so the script sees the same config as the Vite dev server
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].trim();
  }
}

const EXPLORE = process.env.LIGHTDASH_EXPLORE ?? "users_daily";
const DATE_DIMENSION = process.env.LIGHTDASH_X_DIMENSION ?? "users_daily_date_day";
const METRIC = process.env.LIGHTDASH_METRIC ?? "users_daily_active_users_7d";
const WEEKS_BACK = 12;

function cliConfig(): { serverUrl?: string; apiKey?: string } {
  const configPath = join(homedir(), ".config", "lightdash", "config.yaml");
  if (!existsSync(configPath)) return {};
  const raw = readFileSync(configPath, "utf8");
  return {
    serverUrl: raw.match(/serverUrl:\s*(\S+)/)?.[1],
    apiKey: raw.match(/apiKey:\s*(\S+)/)?.[1],
  };
}

const cli = cliConfig();
const SERVER_URL = process.env.LIGHTDASH_URL ?? cli.serverUrl ?? "https://app.lightdash.cloud";

function resolveApiKey(): string {
  const key = process.env.LIGHTDASH_API_KEY ?? cli.apiKey;
  if (key) return key;
  throw new Error(
    "No Lightdash API key found. Set LIGHTDASH_API_KEY or run `lightdash login " + SERVER_URL + "`."
  );
}

async function resolveProjectUuid(apiKey: string): Promise<string> {
  if (process.env.LIGHTDASH_PROJECT_UUID) return process.env.LIGHTDASH_PROJECT_UUID;
  const res = await fetch(`${SERVER_URL}/api/v1/org/projects`, {
    headers: { Authorization: `ApiKey ${apiKey}` },
  });
  const body = await res.json();
  if (!res.ok || body.status === "error" || !body.results?.length) {
    throw new Error("Could not list projects. Set LIGHTDASH_PROJECT_UUID explicitly.");
  }
  console.log(`Using project "${body.results[0].name}" (set LIGHTDASH_PROJECT_UUID to override)`);
  return body.results[0].projectUuid;
}

// MetricQuery body for POST /api/v1/projects/:uuid/explores/:exploreId/runQuery
const metricQuery = {
  exploreName: EXPLORE,
  dimensions: [DATE_DIMENSION],
  metrics: [METRIC],
  filters: {
    dimensions: {
      id: "root",
      and: [
        {
          id: "date-window",
          target: { fieldId: "users_daily_date" },
          operator: "inThePast",
          values: [WEEKS_BACK],
          settings: { unitOfTime: "weeks", completed: false },
        },
      ],
    },
  },
  sorts: [{ fieldId: DATE_DIMENSION, descending: false }],
  limit: 500,
  tableCalculations: [],
};

async function main() {
  const apiKey = resolveApiKey();
  const projectUuid = await resolveProjectUuid(apiKey);
  const url = `${SERVER_URL}/api/v1/projects/${projectUuid}/explores/${EXPLORE}/runQuery`;
  console.log(`POST ${url}`);

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `ApiKey ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(metricQuery),
  });

  const body = await res.json();
  if (!res.ok || body.status === "error") {
    throw new Error(`Lightdash API error (${res.status}): ${JSON.stringify(body.error ?? body)}`);
  }

  const rows: Record<string, { value: { raw: unknown } }>[] = body.results.rows;
  const labels = rows.map((r) => String(r[DATE_DIMENSION].value.raw).slice(0, 10));
  const values = rows.map((r) => Number(r[METRIC].value.raw));

  const out = {
    title: `${METRIC} · ${new URL(SERVER_URL).host}`,
    metric: METRIC,
    dimension: DATE_DIMENSION,
    fetchedAt: new Date().toISOString(),
    labels,
    values,
  };

  mkdirSync("public/data", { recursive: true });
  writeFileSync("public/data/metrics.json", JSON.stringify(out, null, 2));
  console.log(`Wrote public/data/metrics.json — ${values.length} rows, range ${Math.min(...values)}–${Math.max(...values)}`);
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
