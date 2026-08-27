// Data-driven metric visual: a glowing area chart traced by the values in the
// storage buffer, with a time-animated shimmer and sweep.
//
// Bindings are set from JS via effect.set({ params, values }).

struct Params {
  count: f32,      // number of data points in `values`
  time: f32,       // seconds (speed-scaled by the caller)
  aspect: f32,     // output width / height
  reserved: f32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> values: array<f32>;

// Smooth-interpolated sample of the series at x in [0, 1).
fn value_at(x: f32) -> f32 {
  let n = params.count;
  let fx = clamp(x, 0.0, 0.9999) * (n - 1.0);
  let i = floor(fx);
  let t = fx - i;
  let a = values[u32(i)];
  let b = values[u32(min(i + 1.0, n - 1.0))];
  let tt = t * t * (3.0 - 2.0 * t);
  return mix(a, b, tt);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = vec2f(uv.x, 1.0 - uv.y);

  let norm = value_at(p.x);
  let wobble = 0.006 * sin(params.time * 1.7 + p.x * 24.0);
  let h = mix(0.18, 0.82, norm) + wobble;
  let d = p.y - h;

  let fill = smoothstep(0.02, -0.45, d);
  let line = exp(-abs(d) * 110.0);
  let shimmer = 0.5 + 0.5 * sin(p.x * params.count * 6.28318 * 0.5 + params.time * 0.6);

  let base = vec3f(0.030, 0.015, 0.070);
  let purple = vec3f(0.45, 0.20, 0.95);
  let cyan = vec3f(0.10, 0.85, 0.95);

  var col = base;
  col += fill * mix(purple, cyan, norm) * (0.38 + 0.10 * shimmer);
  col += line * mix(cyan, vec3f(1.0), 0.35);

  // periodic sweep gliding across the curve
  let sweep = exp(-pow((p.x - fract(params.time * 0.08)) * 8.0, 2.0));
  col += sweep * line * 1.5 * cyan;

  // gentle vignette
  col *= 1.0 - 0.35 * pow(distance(uv, vec2f(0.5)), 2.0);

  return vec4f(col, 1.0);
}
