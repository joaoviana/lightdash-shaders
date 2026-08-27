// Data tunnel: fly through a tube whose rings are lit by the metric values.
// Each ring band samples the series; brightness and hue follow the data.

struct Params {
  count: f32,
  time: f32,
  aspect: f32,
  reserved: f32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> values: array<f32>;

fn value_at(x: f32) -> f32 {
  let n = params.count;
  let fx = clamp(fract(x), 0.0, 0.9999) * (n - 1.0);
  let i = floor(fx);
  let t = fx - i;
  let a = values[u32(i)];
  let b = values[u32(min(i + 1.0, n - 1.0))];
  return mix(a, b, t * t * (3.0 - 2.0 * t));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var p = (uv - 0.5) * 2.0;
  p.x *= params.aspect;

  let r = max(length(p), 1e-3);
  let ang = atan2(p.y, p.x) / 6.28318 + 0.5;

  // classic tunnel projection: depth ~ 1/r, scrolled by time
  let z = 0.6 / r + params.time * 1.2;

  // one ring per data point; the whole series scrolls past as you fly
  let slice = z * 1.5;
  let v = value_at(slice / max(params.count, 1.0));

  // ring walls between slices
  let ring = pow(0.5 + 0.5 * cos(slice * 6.28318), 4.0);
  // rotating spokes, brighter where the value is high
  let twist = ang * 6.28318 * 16.0 + params.time * 0.8 + z * 0.5;
  let spokes = pow(0.5 + 0.5 * cos(twist), 3.0);

  let purple = vec3f(0.48, 0.22, 0.95);
  let cyan = vec3f(0.10, 0.85, 0.95);
  let hot = vec3f(1.0, 0.45, 0.75);
  let tone = mix(purple, cyan, v);

  var col = tone * (0.05 + 0.4 * v) * (0.3 + ring);
  col += mix(tone, hot, v * v) * spokes * (0.15 + 0.9 * v) * (0.2 + ring);
  col += cyan * 0.02 / r;                      // center glow
  col *= smoothstep(0.0, 0.18, r);             // fade the singularity
  col *= exp(-r * 0.22);                       // gentle vignette outward

  return vec4f(col, 1.0);
}
