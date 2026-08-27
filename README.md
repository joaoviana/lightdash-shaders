# lightdash-shaders

Render Lightdash query results as WebGPU shaders.

Built with [vgpu](https://vgpu.sh) (`npm install vgpu`), a small WebGPU library
that runs the same API in the browser and headless in Node via Dawn.

## What it does

A small explorer UI lets you pick a table, an X dimension, a metric and an
optional group by. The query runs against the Lightdash API v1 and the result
drives one of four visuals:

- `bars`: 3D instanced bar chart. One box per data point, group by values
  become rows. Drag to orbit, scroll to zoom.
- `pulse`: the series as a glowing line, drawn by a fragment shader.
- `tunnel`: fly through a tube whose rings are lit by the data.
- `orb`: the series wrapped around a circle, radius pushed out by value.

## Setup

```bash
npm install
lightdash login https://your-instance.lightdash.cloud
```

Instance URL and auth come from `LIGHTDASH_URL` and `LIGHTDASH_API_KEY` if
set, otherwise from what `lightdash login` stored in
`~/.config/lightdash/config.yaml`. The Vite dev server proxies `/api` to your
instance and adds the auth header server side, so the token never reaches
client code.

The explorer lists your projects in a dropdown. Set `LIGHTDASH_PROJECT_UUID`
to pick the default. See `.env.example` for all options.

## Run

```bash
npm run dev      # explorer at localhost:5173, needs a WebGPU browser like Chrome
npm run fetch    # cache a default series to public/data/metrics.json
npm run render   # headless render to out/{bars,pulse,tunnel,orb}.png
```

Query results and rendered images stay local, both paths are gitignored.

## How it works

- `src/api.ts` calls API v1 through the dev proxy: list explores, get an
  explore's dimensions and metrics, and `runQuery` with a MetricQuery body.
  A date X dimension gets an `inThePast N weeks` filter.
- `src/lib/data.ts` pivots rows into x labels times series and normalizes
  values to 0..1 for the GPU.
- `src/scene3d.ts` and `src/shaders/bars.wgsl` build the 3D scene with vgpu:
  `geometry()` with a box vertex buffer plus a per instance buffer, `draw()`
  with a WGSL vertex and fragment shader, `perspectiveCamera` from
  `vgpu/scene`, rendered into a depth target and blitted to the canvas.
- `src/shaders/{pulse,tunnel,orb}.wgsl` are fragment only `effect()`s. They
  share one contract: a `Params` uniform (count, time, aspect) and a
  `var<storage, read> values: array<f32>` with the series.
- `scripts/render.ts` renders everything headless with `vgpu/node`.

One vgpu note: `effect.set()` packs plain JS objects into uniform buffers,
but a runtime sized storage array needs a real buffer. Create it with
`storage(gpu, byteLength, "read")` and `write()` the Float32Array into it.
