/**
 * Headless render: reads public/data/metrics.json and renders both effects
 * with vgpu's Node (Dawn) backend — out/pulse.png (2D) and out/bars.png (3D).
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";
import { init, effect, target, storage, frame } from "vgpu/node";
import { normalize, type MetricsFile } from "../src/lib/data.js";
import { createBarsScene, renderBars } from "../src/scene3d.js";

const WIDTH = 1024;
const HEIGHT = 512;

const data: MetricsFile = JSON.parse(readFileSync("public/data/metrics.json", "utf8"));
const values = normalize(data.values);
const shader = (name: string) => readFileSync(`src/shaders/${name}.wgsl`, "utf8");

function writePng(path: string, pixels: Uint8Array) {
  const png = new PNG({ width: WIDTH, height: HEIGHT });
  png.data.set(pixels);
  writeFileSync(path, PNG.sync.write(png));
}

const gpu = await init();
try {
  mkdirSync("out", { recursive: true });

  // 2D storage-buffer effects
  const valuesBuffer = storage(gpu, values.byteLength, "read");
  valuesBuffer.write(values);
  for (const name of ["pulse", "tunnel", "orb"]) {
    const fxTarget = target(gpu, { size: [WIDTH, HEIGHT] });
    const fx = effect(gpu, shader(name));
    fx.set({
      params: { count: values.length, time: 4.2, aspect: WIDTH / HEIGHT, reserved: 0 },
      values: valuesBuffer,
    });
    fx.draw(fxTarget);
    writePng(`out/${name}.png`, new Uint8Array(await fxTarget.read()));
  }

  // 3D instanced bars
  const barsTarget = target(gpu, { size: [WIDTH, HEIGHT], format: "rgba8unorm" });
  const scene = await createBarsScene(
    gpu,
    { cols: values.length, rows: 1, values },
    [WIDTH, HEIGHT],
    { bars: shader("bars"), blit: shader("blit") }
  );
  frame(gpu, (f) => renderBars(f, scene, barsTarget, 6.5));
  writePng("out/bars.png", new Uint8Array(await barsTarget.read()));

  console.log(`Rendered ${data.values.length} data points ("${data.title}") to out/{pulse,tunnel,orb,bars}.png`);
} finally {
  gpu.dispose();
}
