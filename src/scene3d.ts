/**
 * Instanced 3D bar scene shared by the browser app and the headless renderer.
 * Supports multiple series (group-by): columns along X, one row per series
 * along Z. Camera is explicit — no auto-spin; the caller owns the orbit.
 */
import type { Frame, Gpu, Surface, Target } from "vgpu";
import { geometry, draw, effect, sampler, target } from "vgpu";
import { perspectiveCamera } from "vgpu/scene";

const SPACING = 0.65;
const ROW_SPACING = 1.1;
const CLEAR = [0.008, 0.014, 0.035, 1] as const;

const PURPLE = [0.48, 0.22, 0.95] as const;
const CYAN = [0.1, 0.85, 0.95] as const;
/** Series palette for grouped datasets. */
const PALETTE = [
  CYAN,
  [1.0, 0.45, 0.75],
  [1.0, 0.72, 0.2],
  [0.35, 0.95, 0.55],
  [0.55, 0.45, 1.0],
  [0.95, 0.9, 0.35],
] as const;

export interface BarsData {
  cols: number;
  rows: number;
  /** row-major normalized values, rows × cols */
  values: Float32Array;
}

export interface CameraState {
  azimuth: number;
  elevation: number;
  /** distance as a multiple of the scene extent */
  distance: number;
}

export const defaultCamera = (): CameraState => ({ azimuth: 1.15, elevation: 0.42, distance: 1.25 });

export interface BarsScene {
  drawable: ReturnType<typeof draw>;
  blit: ReturnType<typeof effect>;
  colorTarget: Target;
  extent: number;
  destroy(): void;
}

export async function createBarsScene(
  gpu: Gpu,
  data: BarsData,
  size: readonly [number, number],
  shaders: { bars: string; blit: string }
): Promise<BarsScene> {
  const colorTarget = target(gpu, { size: [...size], format: "rgba8unorm", depth: true });

  const geo = geometry(gpu, {
    label: "metric-bars",
    buffers: [
      {
        data: barVertices().buffer as ArrayBuffer,
        stride: 24,
        attributes: {
          local_position: "float32x3",
          local_normal: "float32x3",
        },
      },
      {
        data: makeInstances(data).buffer as ArrayBuffer,
        stride: 28,
        stepMode: "instance",
        attributes: {
          i_pos: "float32x2",
          i_value: "float32",
          i_index: "float32",
          i_color: "float32x3",
        },
      },
    ],
  });

  const drawable = draw(gpu, { shader: shaders.bars, geometry: geo, label: "metric-bars" });
  drawable.set({ light: [-0.45, -0.75, -0.35] });
  await drawable.compile(colorTarget);

  const blit = effect(gpu, shaders.blit, { label: "bars-blit" });
  blit.set({
    linear_samp: sampler(gpu, { minFilter: "linear", magFilter: "linear" }),
    scene_tex: colorTarget,
    resolution: [...size],
  });

  return {
    drawable,
    blit,
    colorTarget,
    extent: Math.max(data.cols * SPACING, data.rows * ROW_SPACING, 8),
    destroy: () => geo.destroy(),
  };
}

export function renderBars(
  frame: Frame,
  scene: BarsScene,
  output: Surface | Target,
  time: number,
  cam: CameraState = defaultCamera()
): void {
  const radius = scene.extent * cam.distance + 4;
  const el = Math.min(Math.max(cam.elevation, 0.05), 1.45);
  const camera = perspectiveCamera({
    fov: 42,
    aspect: output.size[0] / Math.max(1, output.size[1]),
    near: 0.1,
    far: radius * 5,
    position: [
      Math.cos(cam.azimuth) * Math.cos(el) * radius,
      Math.sin(el) * radius,
      Math.sin(cam.azimuth) * Math.cos(el) * radius,
    ],
    target: [0, 2.5, 0],
  });
  scene.drawable.set({ time, viewProjection: camera.viewProjection });
  frame.pass({ target: scene.colorTarget, clear: CLEAR }, (p) => p.draw(scene.drawable));
  frame.pass({ target: output }, (p) => p.draw(scene.blit));
}

/** [x, z, value, index, r, g, b] per instance. */
function makeInstances(data: BarsData): Float32Array {
  const { cols, rows, values } = data;
  const centerC = (cols - 1) * 0.5;
  const centerR = (rows - 1) * 0.5;
  const out = new Float32Array(cols * rows * 7);
  let o = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = values[r * cols + c];
      // single series reads as a value gradient; grouped series get one hue per row
      const color =
        rows === 1
          ? PURPLE.map((p, i) => p + (CYAN[i] - p) * v)
          : PALETTE[r % PALETTE.length].map((ch) => ch * (0.45 + 0.55 * v));
      out.set([(c - centerC) * SPACING, (r - centerR) * ROW_SPACING, v, c, ...color], o);
      o += 7;
    }
  }
  return out;
}

/** Unit box: x/z in [-0.5, 0.5], y in [0, 1], with per-face normals. */
function barVertices(): Float32Array {
  const out: number[] = [];
  const faces = [
    [1, 0, 0, 1, 0, -1, 1, 1, -1, 1, 1, 1, 1, 0, 1],
    [-1, 0, 0, -1, 0, 1, -1, 1, 1, -1, 1, -1, -1, 0, -1],
    [0, 1, 0, -1, 1, -1, -1, 1, 1, 1, 1, 1, 1, 1, -1],
    [0, -1, 0, -1, 0, 1, -1, 0, -1, 1, 0, -1, 1, 0, 1],
    [0, 0, 1, -1, 0, 1, 1, 0, 1, 1, 1, 1, -1, 1, 1],
    [0, 0, -1, 1, 0, -1, -1, 0, -1, -1, 1, -1, 1, 1, -1],
  ] as const;
  for (const face of faces)
    for (const i of [3, 6, 9, 3, 9, 12])
      out.push(
        face[i]! * 0.5,
        face[i + 1]!,
        face[i + 2]! * 0.5,
        face[0],
        face[1],
        face[2]
      );
  return new Float32Array(out);
}
