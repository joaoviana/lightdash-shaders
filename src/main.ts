import GUI from "lil-gui";
import { init, effect, surface, frameLoop, storage, clock, type Frame } from "vgpu";
import pulseSource from "./shaders/pulse.wgsl";
import tunnelSource from "./shaders/tunnel.wgsl";
import orbSource from "./shaders/orb.wgsl";
import barsSource from "./shaders/bars.wgsl";
import blitSource from "./shaders/blit.wgsl";
import { normalize, pivot, datasetFromMetricsFile, type Dataset, type MetricsFile } from "./lib/data";
import {
  createBarsScene,
  renderBars,
  defaultCamera,
  type BarsScene,
  type CameraState,
} from "./scene3d";
import {
  listProjects,
  listExplores,
  getExploreFields,
  runQuery,
  setProject,
  DEFAULT_PROJECT_UUID,
  type Field,
} from "./api";

const EFFECT_SOURCES: Record<string, string> = {
  pulse: pulseSource,
  tunnel: tunnelSource,
  orb: orbSource,
};

const hud = document.getElementById("hud")!;
const statusEl = document.getElementById("status")!;
const projectSel = document.getElementById("project") as HTMLSelectElement;
const exploreSel = document.getElementById("explore") as HTMLSelectElement;
const dimensionSel = document.getElementById("dimension") as HTMLSelectElement;
const metricSel = document.getElementById("metric") as HTMLSelectElement;
const groupBySel = document.getElementById("groupby") as HTMLSelectElement;
const weeksInput = document.getElementById("weeks") as HTMLInputElement;
const runBtn = document.getElementById("run") as HTMLButtonElement;

function setStatus(text: string, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("error", isError);
}

function fillSelect(sel: HTMLSelectElement, fields: Field[], noneLabel?: string) {
  sel.innerHTML = "";
  if (noneLabel) sel.add(new Option(noneLabel, ""));
  for (const f of fields) sel.add(new Option(`${f.tableLabel} · ${f.label}`, f.fieldId));
}

async function main() {
  const gpu = await init();
  const canvas = document.querySelector("canvas")!;
  const output = surface(gpu, canvas, { dpr: [1, 2] });
  const time = clock(gpu);

  const state = { fx: "bars", speed: 1 };
  const camera: CameraState = defaultCamera();

  // ---- render plumbing --------------------------------------------------
  let scene: BarsScene | undefined;
  let dataset: Dataset | undefined;
  let flatBuffer: ReturnType<typeof storage> | undefined;
  let flatCount = 0;
  const effectCache = new Map<string, ReturnType<typeof effect>>();
  let render: (frame: Frame, t: number) => void = () => {};

  async function applyDataset(ds: Dataset, sourceLabel: string) {
    if (!ds.xLabels.length || !ds.series.length) {
      setStatus("query returned no rows, try a wider date window", true);
      return;
    }
    dataset = ds;
    const rows = ds.series.length;
    const cols = ds.xLabels.length;
    const all = ds.series.flatMap((s) => s.values);
    const norm = normalize(all);

    scene?.destroy();
    scene = await createBarsScene(gpu, { cols, rows, values: norm }, output.size, {
      bars: barsSource,
      blit: blitSource,
    });

    // 2D effects show the series summed across groups
    const flat = Array.from({ length: cols }, (_, c) =>
      ds.series.reduce((acc, s) => acc + s.values[c], 0)
    );
    const flatNorm = normalize(flat);
    flatBuffer?.destroy?.();
    flatBuffer = storage(gpu, flatNorm.byteLength, "read");
    flatBuffer.write(flatNorm);
    flatCount = cols;

    applyEffect();
    hud.textContent =
      `${sourceLabel}\n` +
      `${cols} × ${rows === 1 ? "1 series" : `${rows} series`} · ` +
      `${ds.xLabels[0]} → ${ds.xLabels[cols - 1]}` +
      (rows > 1 ? `\ngroups: ${ds.series.map((s) => s.key).join(", ").slice(0, 120)}` : "");
  }

  function applyEffect() {
    if (state.fx === "bars") {
      render = (frame, t) => {
        if (scene) renderBars(frame, scene, output, t * state.speed, camera);
      };
    } else {
      let fx = effectCache.get(state.fx);
      if (!fx) {
        fx = effect(gpu, EFFECT_SOURCES[state.fx]);
        effectCache.set(state.fx, fx);
      }
      const current = fx;
      render = (frame, t) => {
        if (!flatBuffer) return;
        current.set({
          params: {
            count: flatCount,
            time: t * state.speed,
            aspect: output.size[0] / Math.max(1, output.size[1]),
            reserved: 0,
          },
          values: flatBuffer,
        });
        frame.pass(output, current);
      };
    }
  }

  // ---- camera: drag to orbit, wheel to zoom ------------------------------
  let dragging = false;
  let last = [0, 0];
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    last = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    camera.azimuth += (e.clientX - last[0]) * 0.006;
    camera.elevation += (e.clientY - last[1]) * 0.004;
    last = [e.clientX, e.clientY];
  });
  canvas.addEventListener("pointerup", () => (dragging = false));
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    camera.distance = Math.min(Math.max(camera.distance * (1 + e.deltaY * 0.001), 0.25), 4);
  }, { passive: false });

  // ---- shader controls ---------------------------------------------------
  const gui = new GUI({ title: "shader" });
  gui.add(state, "fx", ["bars", "pulse", "tunnel", "orb"]).name("Effect").onChange(applyEffect);
  gui.add(state, "speed", 0, 4, 0.05).name("Speed");

  frameLoop(gpu, (frame) => render(frame, time.time));

  // ---- fallback dataset so the canvas is never empty ---------------------
  try {
    const res = await fetch("/data/metrics.json");
    if (res.ok) {
      const file: MetricsFile = await res.json();
      await applyDataset(datasetFromMetricsFile(file), file.title);
    }
  } catch {
    // no cached data — the explorer can still run live queries
  }

  // ---- explorer ----------------------------------------------------------
  let fields: { dimensions: Field[]; metrics: Field[] } = { dimensions: [], metrics: [] };

  async function loadExplore(name: string) {
    setStatus("loading fields…");
    try {
      fields = await getExploreFields(name);
      fillSelect(dimensionSel, fields.dimensions);
      fillSelect(metricSel, fields.metrics);
      fillSelect(groupBySel, fields.dimensions.filter((f) => f.type === "string" || f.type === "boolean"), "— none —");
      // prefer a date dimension for X
      const dateDim = fields.dimensions.find((f) => f.type === "date" || f.type === "timestamp");
      if (dateDim) dimensionSel.value = dateDim.fieldId;
      setStatus(`${fields.dimensions.length} dimensions · ${fields.metrics.length} metrics`);
    } catch (err: any) {
      setStatus(`fields failed: ${err.message}`, true);
    }
  }

  exploreSel.addEventListener("change", () => loadExplore(exploreSel.value));

  runBtn.addEventListener("click", async () => {
    const xDimension = fields.dimensions.find((f) => f.fieldId === dimensionSel.value);
    const metric = fields.metrics.find((f) => f.fieldId === metricSel.value);
    const groupBy = fields.dimensions.find((f) => f.fieldId === groupBySel.value);
    if (!xDimension || !metric) {
      setStatus("pick an X dimension and a metric first", true);
      return;
    }
    runBtn.disabled = true;
    setStatus("running query…");
    try {
      const rows = await runQuery({
        exploreName: exploreSel.value,
        xDimension,
        metric,
        groupBy,
        weeksBack: Number(weeksInput.value) || 12,
        limit: 2000,
      });
      const ds = pivot(rows, xDimension.fieldId, metric.fieldId, groupBy?.fieldId);
      await applyDataset(
        ds,
        `${metric.label} by ${xDimension.label}` + (groupBy ? ` / ${groupBy.label}` : "")
      );
      setStatus(`${rows.length} rows`);
    } catch (err: any) {
      setStatus(`query failed: ${err.message}`, true);
    } finally {
      runBtn.disabled = false;
    }
  });

  async function loadProject(uuid: string) {
    setProject(uuid);
    setStatus("loading explores…");
    try {
      const explores = await listExplores();
      exploreSel.innerHTML = "";
      for (const e of explores) exploreSel.add(new Option(e.label ?? e.name, e.name));
      if (explores[0]) {
        exploreSel.value = explores[0].name;
        await loadExplore(explores[0].name);
      } else {
        setStatus("project has no explores", true);
      }
    } catch (err: any) {
      setStatus(`explores failed: ${err.message}`, true);
    }
  }

  projectSel.addEventListener("change", () => loadProject(projectSel.value));

  try {
    setStatus("loading projects…");
    const projects = await listProjects();
    projectSel.innerHTML = "";
    for (const p of projects) projectSel.add(new Option(p.name, p.projectUuid));
    const preferred =
      projects.find((p) => p.projectUuid === DEFAULT_PROJECT_UUID) ?? projects[0];
    if (preferred) {
      projectSel.value = preferred.projectUuid;
      await loadProject(preferred.projectUuid);
    } else {
      setStatus("no projects visible to this token", true);
    }
  } catch (err: any) {
    setStatus(
      `API unavailable: ${err.message}\nRun \`lightdash login <your instance url>\` and restart \`npm run dev\`.`,
      true
    );
  }
}

main().catch((err) => {
  hud.textContent = `error: ${err.message ?? err}`;
  console.error(err);
});
