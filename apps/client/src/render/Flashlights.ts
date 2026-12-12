import * as THREE from 'three';

/**
 * Flashlights on any map, baked or not: a spot-light term added in the map materials' shaders (onBeforeCompile).
 * Baked maps (Saffron) use unlit MeshBasicMaterial + lightmap, which three's lights can't touch; lit maps use
 * Lambert/Toon. Every map material gets the same few ALU ops per pixel for up to MAX_LIGHTS flashlights (yours + the
 * nearest others'): cone falloff × facing × distance falloff, added on top of the (baked) light. No shadows — the
 * light is short-range, the usual trade-off for cheap flashlights. One shared uniform block = no per-frame material work.
 */
export const MAX_LIGHTS = 4;
const RANGE = 24;

const uniforms = {
  uFlPos: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3()) },
  uFlDir: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3(0, 0, -1)) },
  uFlPower: { value: new Array<number>(MAX_LIGHTS).fill(0) },
};

/** Set flashlight `i` (0 = yours). power 0 = off. */
export function setFlashlight(i: number, pos: THREE.Vector3 | null, dir?: THREE.Vector3, power = 1) {
  if (i >= MAX_LIGHTS) return;
  uniforms.uFlPower.value[i] = pos ? power : 0;
  if (pos) uniforms.uFlPos.value[i]!.copy(pos);
  if (dir) uniforms.uFlDir.value[i]!.copy(dir);
}

export function clearFlashlights(from = 0) {
  for (let i = from; i < MAX_LIGHTS; i++) uniforms.uFlPower.value[i] = 0;
}

const VERT_DECL = /* glsl */ `
varying vec3 vFlPos;
varying vec3 vFlNrm;
`;
const VERT_MAIN = /* glsl */ `
  vFlPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vFlNrm = normalize(mat3(modelMatrix) * normal);
`;
const FRAG_DECL = /* glsl */ `
varying vec3 vFlPos;
varying vec3 vFlNrm;
uniform vec3 uFlPos[${MAX_LIGHTS}];
uniform vec3 uFlDir[${MAX_LIGHTS}];
uniform float uFlPower[${MAX_LIGHTS}];
vec3 flashlights(vec3 albedo) {
  vec3 n = normalize(vFlNrm);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (uFlPower[i] <= 0.0) continue;
    vec3 L = uFlPos[i] - vFlPos;
    float d = length(L);
    L /= max(d, 1e-3);
    float cone = smoothstep(0.86, 0.97, dot(-L, uFlDir[i]));   // ~29° outer, ~14° hot centre
    float facing = max(dot(n, L), 0.0) * 0.8 + 0.2;
    float fall = 1.0 / (1.0 + 0.09 * d * d) * (1.0 - smoothstep(${(RANGE * 0.6).toFixed(1)}, ${RANGE.toFixed(1)}, d));
    sum += cone * facing * fall * uFlPower[i];
  }
  return albedo * sum * vec3(1.6, 1.5, 1.32);
}
`;

const PATCHED = 'flashlightPatched';

/** Add the flashlight term to a material (idempotent). */
export function patchFlashlights(mat: THREE.Material) {
  if (mat.userData[PATCHED]) return;
  mat.userData[PATCHED] = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERT_DECL + shader.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>' + VERT_MAIN);
    shader.fragmentShader = FRAG_DECL + shader.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight += flashlights(diffuseColor.rgb);\n#include <opaque_fragment>');
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => key() + '|fl';
  mat.needsUpdate = true;
}

/**
 * Light every mesh under `root` (the map). Materials can be swapped later (baked lightmaps load async), so each mesh
 * checks its current material just before it draws — a flag test, no per-frame work once patched.
 */
export function enableFlashlights<T extends THREE.Object3D>(root: T): T {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.onBeforeRender = () => {
      const m = mesh.material;
      if (Array.isArray(m)) m.forEach(patchFlashlights);
      else patchFlashlights(m);
    };
  });
  return root;
}
