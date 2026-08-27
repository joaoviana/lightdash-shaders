// Radial equalizer orb: the series is wrapped around a circle, each angle's
// radius pushed out by its value — a slowly spinning data creature.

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

  let r = length(p);
  let ang = atan2(p.y, p.x) / 6.28318 + 0.5;

  // sample the series around the circle, spinning slowly
  let t0 = ang + params.time * 0.03;
  let v = value_at(t0);

  // breathing base radius + data spikes
  let breathe = 0.02 * sin(params.time * 1.3);
  let radius = 0.34 + breathe + v * 0.38 * (1.0 + 0.06 * sin(params.time * 3.0 + ang * 40.0));
  let d = r - radius;

  let purple = vec3f(0.48, 0.22, 0.95);
  let cyan = vec3f(0.10, 0.85, 0.95);
  let hot = vec3f(1.0, 0.45, 0.75);
  let tone = mix(purple, cyan, v);

  var col = vec3f(0.02, 0.01, 0.05);
  // interior plasma
  let plasma = 0.5 + 0.5 * sin(r * 24.0 - params.time * 2.0 + v * 9.0);
  col += tone * smoothstep(0.015, -0.25, d) * (0.16 + 0.22 * plasma);
  // bright edge membrane
  col += mix(tone, hot, v) * exp(-abs(d) * 60.0) * (0.8 + 0.8 * v);
  // outer halo rays
  let rays = pow(0.5 + 0.5 * cos(ang * 6.28318 * params.count * 0.5 - params.time * 1.5), 8.0);
  col += cyan * rays * exp(-max(d, 0.0) * 7.0) * 0.35 * v;
  // core
  col += vec3f(0.9, 0.95, 1.0) * exp(-r * 9.0) * 0.5;

  return vec4f(col, 1.0);
}
