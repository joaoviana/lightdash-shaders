# lightdash-shaders

Drive WebGPU shaders with live Lightdash metrics, using [vgpu](https://vgpu.sh).

A metric query runs against the Lightdash API v1 (`analytics.lightdash.cloud`,
project *Analytics*), and the resulting time series — daily 7-day-active users —
drives two WebGPU visuals:

- **bars** (default) — a 3D instanced bar chart: one lit box per day, height
  from the metric, grow-in animation and an orbiting camera.
- **pulse** (`?fx=pulse`) — a fullscreen fragment shader tracing the series as
  an animated glowing curve from a storage buffer.

![3D bars](out/bars.png)
![pulse](out/pulse.png)

## Setup

```bash
npm install
lightdash login https://analytics.lightdash.cloud   # stores a PAT in ~/.config/lightdash/config.yaml
```

Auth is picked up from `LIGHTDASH_API_KEY` if set, otherwise from the CLI's
stored PAT. See `.env.example` for overrides (server URL, project UUID).

## Usage

```bash
npm run fetch    # POST /api/v1/projects/:uuid/explores/users_daily/runQuery → public/data/metrics.json
npm run dev      # Vite + WebGPU canvas at http://localhost:5173 (needs a WebGPU browser, e.g. Chrome)
npm run render   # headless Node render via Dawn → out/bars.png + out/pulse.png
```

## How it works

- `scripts/fetch-data.ts` — builds a `MetricQuery` (explore `users_daily`,
  dimension `users_daily_date_day`, metric `users_daily_active_users_7d`,
  last 12 weeks) and calls the `runQuery` REST endpoint with
  `Authorization: ApiKey <PAT>`.
- `src/scene3d.ts` + `src/shaders/bars.wgsl` — the 3D path: `geometry()` with a
  box vertex buffer plus a per-instance buffer (`i_x`, `i_value`, `i_index`),
  `draw()` with a vertex+fragment WGSL shader, `perspectiveCamera` from
  `vgpu/scene`, rendered into a depth-enabled `target()` and blitted to the
  output (`src/shaders/blit.wgsl`).
- `src/shaders/pulse.wgsl` — the 2D path: fragment-only `effect()` with a
  `Params` uniform (`count`, `time`) and a `var<storage, read> values:
  array<f32>` holding the normalized series.
- `src/main.ts` — browser entry: `init()` → `surface()` on the canvas →
  `frameLoop()`; picks the effect from the `fx` query param.
- `scripts/render.ts` — both effects headless: `vgpu/node` (Dawn) renders into
  `target()`s and the pixels are encoded to PNGs.

Note: `effect.set()` packs plain JS objects into uniform buffers, but a
runtime-sized storage array must be bound as a real buffer — create it with
`storage(gpu, byteLength, "read")` and `write()` the Float32Array into it.

`public/data/metrics.json` is gitignored (it contains internal usage numbers);
run `npm run fetch` to regenerate it.
