// Instanced 3D bar chart: one box per (x, series) cell, height driven by the
// metric, color chosen per instance on the CPU.

struct Uniforms {
  viewProjection: mat4x4f,
  light: vec3f,
  time: f32,
};
@group(0) @binding(0) var<uniform> uniforms: Uniforms;

struct VertexIn {
  @location(0) local_position: vec3f,
  @location(1) local_normal: vec3f,
  @location(2) i_pos: vec2f,     // world x/z offset
  @location(3) i_value: f32,     // normalized 0..1
  @location(4) i_index: f32,     // column index, staggers the grow-in
  @location(5) i_color: vec3f,
};
struct VertexOut {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  @location(1) color: vec3f,
  @location(2) world: vec3f,
  @location(3) height_frac: f32,
};

const BAR_WIDTH: f32 = 0.5;
const MAX_HEIGHT: f32 = 9.0;

@vertex
fn vs_main(input: VertexIn) -> VertexOut {
  // grow-in on load, then a gentle traveling pulse
  let grow = smoothstep(0.0, 1.2, uniforms.time - input.i_index * 0.015);
  let pulse = 1.0 + 0.02 * sin(uniforms.time * 2.0 + input.i_index * 0.35);
  let height = max(0.05, (0.4 + input.i_value * MAX_HEIGHT) * grow * pulse);

  let world = vec3f(
    input.local_position.x * BAR_WIDTH + input.i_pos.x,
    input.local_position.y * height,
    input.local_position.z * BAR_WIDTH + input.i_pos.y
  );

  var out: VertexOut;
  out.position = uniforms.viewProjection * vec4f(world, 1.0);
  out.normal = input.local_normal;
  out.color = input.i_color;
  out.world = world;
  out.height_frac = input.local_position.y;
  return out;
}

@fragment
fn fs_main(input: VertexOut) -> @location(0) vec4f {
  let normal = normalize(input.normal);
  let diffuse = max(dot(normal, normalize(-uniforms.light)), 0.0);
  let rim = pow(1.0 - abs(normal.z), 2.2);
  var lit = input.color * (0.25 + diffuse * 0.75) + vec3f(0.14, 0.25, 0.42) * rim * 0.6;
  // emissive cap so the data reads from any angle
  lit += input.color * smoothstep(0.85, 1.0, input.height_frac) * 0.9;
  let fog = smoothstep(40.0, 110.0, length(input.world));
  return vec4f(mix(lit, vec3f(0.008, 0.014, 0.035), fog * 0.6), 1.0);
}
