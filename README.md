# lightdash-shaders

Drive WebGPU shaders with live Lightdash metrics, using [vgpu](https://vgpu.sh).

A mini **explorer** in the browser lets you pick a table (explore), an X
dimension, a metric and an optional group-by; the query runs against the
Lightdash API v1 (`analytics.lightdash.cloud`, project *Analytics*) and the
result drives four WebGPU visuals:

- **bars** (default) — 3D instanced bar chart: one lit box per (x, series)
  cell, group-by values become rows along Z. Drag to orbit, wheel to zoom.
- **pulse** — fullscreen fragment shader tracing the series as a glowing curve.
- **tunnel** — fly through a tube whose rings are lit by the data.
- **orb** — the series wrapped around a spinning radial-equalizer creature.

![3D bars](out/bars.png)
![orb](out/orb.png)

## Setup

```bash
npm install
lightdash login https://analytics.lightdash.cloud   # stores a PAT in ~/.config/lightdash/config.yaml
```

Auth is picked up from `LIGHTDASH_API_KEY` if set, otherwise from the CLI's
stored PAT — by both the fetch script and the Vite dev proxy, which injects
`Authorization: ApiKey …` server-side so the PAT never reaches client code.
See `.env.example` for overrides (server URL, project UUID).

## Usage

```bash
npm run dev      # explorer + WebGPU canvas (needs a WebGPU browser, e.g. Chrome)
npm run fetch    # optional: cache a default series → public/data/metrics.json
npm run render   # headless Node render via Dawn → out/{bars,pulse,tunnel,orb}.png
```

The app boots with the cached `metrics.json` series (if present) so the canvas
is never empty, then live queries replace it.

## How it works

- `src/api.ts` — API v1 client via the dev proxy: `GET /projects/:uuid/explores`
  (tables), `GET …/explores/:name` (dimensions + metrics), `POST
  …/explores/:name/runQuery` (MetricQuery). A date X dimension gets an
  `inThePast N weeks` filter, which also satisfies explores with required date
  filters.
- `src/lib/data.ts` — pivots rows into x-labels × series and normalizes to
  [0, 1] for the GPU.
- `src/scene3d.ts` + `src/shaders/bars.wgsl` — `geometry()` with a box vertex
  buffer plus a per-instance buffer (`i_pos`, `i_value`, `i_index`, `i_color`),
  `draw()` with a vertex+fragment WGSL shader, `perspectiveCamera` from
  `vgpu/scene`, rendered into a depth-enabled `target()` and blitted to the
  output. The camera is explicit state (azimuth/elevation/distance) driven by
  pointer events — no auto-spin.
- `src/shaders/{pulse,tunnel,orb}.wgsl` — fragment-only `effect()`s sharing one
  binding contract: a `Params` uniform (`count`, `time`, `aspect`) and a
  `var<storage, read> values: array<f32>` with the normalized series (grouped
  results are summed per x for these).
- `scripts/render.ts` — all effects headless: `vgpu/node` (Dawn) renders into
  `target()`s and encodes PNGs.

Note: `effect.set()` packs plain JS objects into uniform buffers, but a
runtime-sized storage array must be bound as a real buffer — create it with
`storage(gpu, byteLength, "read")` and `write()` the Float32Array into it.

`public/data/metrics.json` is gitignored (it contains internal usage numbers);
run `npm run fetch` to regenerate it.
