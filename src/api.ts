/**
 * Thin client for Lightdash API v1, reached through the Vite dev proxy
 * (see vite.config.ts) which injects the PAT server-side.
 */

/** Set via LIGHTDASH_PROJECT_UUID, or picked in the UI from listProjects(). */
export const DEFAULT_PROJECT_UUID: string = import.meta.env.VITE_LIGHTDASH_PROJECT_UUID || "";

let projectUuid = DEFAULT_PROJECT_UUID;

export function setProject(uuid: string) {
  projectUuid = uuid;
}

export interface ProjectSummary {
  projectUuid: string;
  name: string;
}

export interface ExploreSummary {
  name: string;
  label: string;
}

export interface Field {
  fieldId: string;
  name: string;
  table: string;
  label: string;
  tableLabel: string;
  type: string;
  fieldType: "dimension" | "metric";
}

export interface QueryRow {
  [fieldId: string]: { value: { raw: unknown; formatted: string } };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const body = await res.json();
  if (!res.ok || body.status === "error") {
    throw new Error(body.error?.message ?? `HTTP ${res.status}`);
  }
  return body.results as T;
}

export function listProjects(): Promise<ProjectSummary[]> {
  return request(`/org/projects`);
}

export function listExplores(): Promise<ExploreSummary[]> {
  return request(`/projects/${projectUuid}/explores`);
}

interface CompiledField {
  name: string;
  table: string;
  label?: string;
  type?: string;
  hidden?: boolean;
}

interface CompiledExplore {
  name: string;
  label: string;
  tables: Record<
    string,
    {
      label?: string;
      dimensions: Record<string, CompiledField>;
      metrics: Record<string, CompiledField>;
    }
  >;
}

export async function getExploreFields(
  exploreName: string
): Promise<{ dimensions: Field[]; metrics: Field[] }> {
  const explore = await request<CompiledExplore>(
    `/projects/${projectUuid}/explores/${exploreName}`
  );
  const dimensions: Field[] = [];
  const metrics: Field[] = [];
  for (const [tableName, table] of Object.entries(explore.tables ?? {})) {
    const collect = (fields: Record<string, CompiledField>, kind: Field["fieldType"], into: Field[]) => {
      for (const f of Object.values(fields ?? {})) {
        if (f.hidden) continue;
        into.push({
          fieldId: `${f.table}_${f.name}`,
          name: f.name,
          table: f.table,
          label: f.label ?? f.name,
          tableLabel: table.label ?? tableName,
          type: f.type ?? "string",
          fieldType: kind,
        });
      }
    };
    collect(table.dimensions, "dimension", dimensions);
    collect(table.metrics, "metric", metrics);
  }
  const byLabel = (a: Field, b: Field) =>
    a.tableLabel.localeCompare(b.tableLabel) || a.label.localeCompare(b.label);
  return { dimensions: dimensions.sort(byLabel), metrics: metrics.sort(byLabel) };
}

export interface RunQueryOptions {
  exploreName: string;
  xDimension: Field;
  metric: Field;
  groupBy?: Field;
  weeksBack: number;
  limit: number;
}

export async function runQuery(opts: RunQueryOptions): Promise<QueryRow[]> {
  const dimensions = [opts.xDimension.fieldId, ...(opts.groupBy ? [opts.groupBy.fieldId] : [])];
  const isDateX = opts.xDimension.type === "date" || opts.xDimension.type === "timestamp";
  const body = {
    exploreName: opts.exploreName,
    dimensions,
    metrics: [opts.metric.fieldId],
    filters: isDateX
      ? {
          dimensions: {
            id: "root",
            and: [
              {
                id: "date-window",
                target: { fieldId: opts.xDimension.fieldId },
                operator: "inThePast",
                values: [opts.weeksBack],
                settings: { unitOfTime: "weeks", completed: false },
              },
            ],
          },
        }
      : {},
    sorts: [{ fieldId: opts.xDimension.fieldId, descending: false }],
    limit: opts.limit,
    tableCalculations: [],
  };
  const results = await request<{ rows: QueryRow[] }>(
    `/projects/${projectUuid}/explores/${opts.exploreName}/runQuery`,
    { method: "POST", body: JSON.stringify(body) }
  );
  return results.rows;
}
