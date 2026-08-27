import type { QueryRow } from "../api";

export interface MetricsFile {
  title: string;
  metric: string;
  dimension: string;
  fetchedAt: string;
  labels: string[];
  values: number[];
}

export interface Dataset {
  xLabels: string[];
  series: { key: string; values: number[] }[];
}

/** Normalizes raw metric values into [0, 1] for the shader. */
export function normalize(values: number[]): Float32Array {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return new Float32Array(values.map((v) => (v - min) / span));
}

/** Pivots API v1 rows into x labels × one series per group-by value. */
export function pivot(
  rows: QueryRow[],
  xField: string,
  metricField: string,
  groupField?: string
): Dataset {
  const xLabels: string[] = [];
  const xIndex = new Map<string, number>();
  const series = new Map<string, number[]>();

  for (const row of rows) {
    const x = String(row[xField]?.value.formatted ?? row[xField]?.value.raw ?? "∅");
    if (!xIndex.has(x)) {
      xIndex.set(x, xLabels.length);
      xLabels.push(x);
    }
    const key = groupField
      ? String(row[groupField]?.value.formatted ?? row[groupField]?.value.raw ?? "∅")
      : "value";
    if (!series.has(key)) series.set(key, []);
    const values = series.get(key)!;
    values[xIndex.get(x)!] = Number(row[metricField]?.value.raw ?? 0);
  }

  return {
    xLabels,
    series: [...series.entries()].map(([key, values]) => ({
      key,
      // fill gaps left by sparse group × x combinations
      values: Array.from({ length: xLabels.length }, (_, i) => values[i] ?? 0),
    })),
  };
}

export function datasetFromMetricsFile(data: MetricsFile): Dataset {
  return { xLabels: data.labels, series: [{ key: data.metric, values: data.values }] };
}
