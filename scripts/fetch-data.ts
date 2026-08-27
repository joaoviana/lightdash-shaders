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

const SERVER_URL = process.env.LIGHTDASH_URL ?? "https://analytics.lightdash.cloud";
const PROJECT_UUID = process.env.LIGHTDASH_PROJECT_UUID ?? "352eeb91-6881-43a1-aa8b-0c69328ab0f6";

const EXPLORE = "users_daily";
const DATE_DIMENSION = "users_daily_date_day";
const METRIC = "users_daily_active_users_7d";
const WEEKS_BACK = 12;

function resolveApiKey(): string {
  if (process.env.LIGHTDASH_API_KEY) return process.env.LIGHTDASH_API_KEY;
  const configPath = join(homedir(), ".config", "lightdash", "config.yaml");
  if (existsSync(configPath)) {
    const match = readFileSync(configPath, "utf8").match(/apiKey:\s*(\S+)/);
    if (match) return match[1];
  }
  throw new Error(
    "No Lightdash API key found. Set LIGHTDASH_API_KEY or run `lightdash login " + SERVER_URL + "`."
  );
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
  const url = `${SERVER_URL}/api/v1/projects/${PROJECT_UUID}/explores/${EXPLORE}/runQuery`;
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
    title: "Active users (7d) — analytics.lightdash.cloud",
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
