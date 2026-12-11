import * as THREE from 'three';
import type { MapDef } from '@blockops/shared';

/** Cheap gradient sky dome + a soft sun disc. One draw call, follows the camera. */
export function createSky(map: MapDef): THREE.Mesh {
  const sunDir = new THREE.Vector3(...map.sun.dir).normalize();
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      top: { value: new THREE.Color(map.sky.top) },
      horizon: { value: new THREE.Color(map.sky.horizon) },
      bottom: { value: new THREE.Color(map.sky.bottom) },
      sunDir: { value: sunDir },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // push to far plane
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, bottom, pow(-h, 0.5));
        float s = max(dot(vDir, sunDir), 0.0);
        col += vec3(1.0, 0.95, 0.8) * (pow(s, 900.0) * 2.0 + pow(s, 12.0) * 0.18);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 12), mat);
  sky.name = 'sky';
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}
