// Sky, sun, moon, environment light, fog and exposure, driven by the venue's pin, the date and the time
// (G3). The sun's compass azimuth is turned into the plan's frame by the plot's bearing.
import { Sky } from "three/addons/objects/Sky.js";

import { dayOfYear, DEFAULT_PIN, sunPosition, type SunPosition } from "../planning/sun";
import { THREE } from "./three";

const HORIZON: [number, number][] = [
  [-30, 0x04060c],
  [-16, 0x070b18],
  [-10, 0x111a36],
  [-5, 0x2a3263],
  [-2, 0x5c4a78],
  [0, 0xd98a76],
  [3, 0xeea887],
  [8, 0xe2bd99],
  [18, 0xcdd0c4],
  [40, 0xb4cfe6],
  [90, 0xa6c8ea],
];
const SUNCOL: [number, number[]][] = [
  [-2, [1, 0.38, 0.18]],
  [1.5, [1, 0.5, 0.26]],
  [6, [1, 0.67, 0.4]],
  [14, [1, 0.82, 0.62]],
  [30, [1, 0.93, 0.82]],
  [90, [1, 0.97, 0.92]],
];
const EXPO: [number, number][] = [
  [-30, 1.55],
  [-16, 1.5],
  [-10, 1.28],
  [-5, 0.98],
  [0, 0.72],
  [6, 0.58],
  [14, 0.5],
  [90, 0.46],
];

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function ramp<T>(table: [number, T][], x: number, f: (a: T, b: T, t: number) => T): T {
  if (x <= table[0]![0]) return table[0]![1];
  for (let i = 1; i < table.length; i++)
    if (x <= table[i]![0])
      return f(
        table[i - 1]![1],
        table[i]![1],
        (x - table[i - 1]![0]) / (table[i]![0] - table[i - 1]![0]),
      );
  return table[table.length - 1]![1];
}

export interface LightState {
  elDeg: number;
  /** 0 by day, 1 in full night. */
  dark: number;
  /** When lamps read as on (a little before full dark). */
  lampDark: number;
}

export interface Place {
  pin: { lat: number; lng: number } | null;
  bearingDeg: number;
  /** ISO date "2026-11-12" and the local clock's UTC offset in hours. */
  date: string;
  utcOffset: number;
}

/** The sun for a place and a clock time, with its azimuth turned into the plan's frame (plan up = the bearing). */
export function sunFor(hour: number, place: Place): SunPosition & { azPlan: number } {
  const pin = place.pin ?? DEFAULT_PIN;
  const s = sunPosition({
    lat: pin.lat,
    lng: pin.lng,
    day: dayOfYear(place.date),
    hour,
    utcOffset: place.utcOffset,
  });
  return { ...s, azPlan: s.az - (place.bearingDeg * Math.PI) / 180 };
}

export function createLighting(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const sky = new Sky();
  sky.scale.setScalar(4000);
  sky.userData.noAO = true;
  scene.add(sky);
  const skyScene = new THREE.Scene();
  const sky2 = new Sky();
  sky2.scale.setScalar(4000);
  skyScene.add(sky2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT: THREE.WebGLRenderTarget | null = null;
  let envAt = -99;

  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const moon = new THREE.DirectionalLight(0x86a4e6, 0);
  moon.position.set(-30, 80, 40);
  scene.add(moon);
  const hemi = new THREE.HemisphereLight(0xbdd4f0, 0x6f6454, 0.4);
  scene.add(hemi);
  scene.fog = new THREE.FogExp2(0xa6c8ea, 0.0011);

  const state: LightState & { shadowRadius: number } = {
    elDeg: 20,
    dark: 0,
    lampDark: 0,
    shadowRadius: 100,
  };

  function setSky(s: Sky, dir: THREE.Vector3, el: number) {
    const u = s.material.uniforms as Record<string, { value: unknown }>;
    (u.sunPosition!.value as THREE.Vector3).copy(dir).multiplyScalar(450000);
    const low = 1 - smooth(2, 22, el);
    u.turbidity!.value = 2.6 + 3.2 * low;
    u.rayleigh!.value = 1.1 + 2.4 * low;
    u.mieCoefficient!.value = 0.004 + 0.003 * low;
    u.mieDirectionalG!.value = 0.86;
  }

  function update(hour: number, place: Place, force = false): LightState {
    const s = sunFor(hour, place);
    const el = s.elDeg;
    state.elDeg = el;
    // compass azimuth into the plan's frame: plan up is the bearing, world -Z is plan up
    const az = s.azPlan;
    const dirOf = (e: number) =>
      new THREE.Vector3(
        Math.sin(az) * Math.cos(e),
        Math.sin(e),
        -Math.cos(az) * Math.cos(e),
      ).normalize();
    const trueDir = dirOf(s.el);
    const lightDir = dirOf(Math.max(s.el, (13 * Math.PI) / 180)); // readable evening shadows
    setSky(sky, trueDir, el);
    setSky(sky2, trueDir, el);
    const sunI = 4.2 * smooth(-2.5, 7, el) * (0.6 + 0.4 * smooth(2, 22, el));
    const col = ramp(SUNCOL, el, (a, b, k) => [
      lerp(a[0]!, b[0]!, k),
      lerp(a[1]!, b[1]!, k),
      lerp(a[2]!, b[2]!, k),
    ]);
    sun.color.setRGB(col[0]!, col[1]!, col[2]!, THREE.SRGBColorSpace);
    sun.intensity = sunI;
    sun.position.copy(lightDir).multiplyScalar(state.shadowRadius * 2.2);
    sun.target.position.set(0, 0, 0);
    sun.visible = sunI > 0.01;
    sun.castShadow = sunI > 0.05;
    const R = state.shadowRadius;
    const cam = sun.shadow.camera;
    if (cam.right !== R) {
      cam.left = -R;
      cam.right = R;
      cam.top = R;
      cam.bottom = -R;
      cam.near = 1;
      cam.far = R * 4.6;
      cam.updateProjectionMatrix();
    }
    state.dark = smooth(4, -9, el);
    state.lampDark = smooth(9, -3, el);
    const dayK = smooth(-4, 10, el);
    moon.intensity = 0.22 * state.dark;
    hemi.intensity = lerp(0.045, 0.5, dayK) + 0.08 * (1 - state.dark);
    hemi.color.setHex(0xbdd4f0).lerp(new THREE.Color(0x4a5a8a), state.dark);
    hemi.groundColor.setHex(0x7a6e5c).lerp(new THREE.Color(0x181a24), state.dark);
    renderer.toneMappingExposure = ramp(EXPO, el, lerp);
    const hz = ramp(
      HORIZON.map(([e, c]) => [e, new THREE.Color(c)] as [number, THREE.Color]),
      el,
      (a, b, k) => a.clone().lerp(b, k),
    );
    (scene.fog as THREE.FogExp2).color.copy(hz);
    (scene.fog as THREE.FogExp2).density =
      lerp(0.0021, 0.0017, state.dark) * (100 / Math.max(60, state.shadowRadius));
    if (force || Math.abs(hour - envAt) > 0.035) {
      envAt = hour;
      envRT?.dispose();
      envRT = pmrem.fromScene(skyScene, 0, 1, 12000);
      scene.environment = envRT.texture;
    }
    return state;
  }

  return {
    sun,
    state,
    update,
    setShadowSize(n: number) {
      if (sun.shadow.mapSize.x === n) return;
      sun.shadow.mapSize.set(n, n);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
    dispose() {
      envRT?.dispose();
      envRT = null;
      pmrem.dispose();
      scene.environment = null;
      scene.fog = null;
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      for (const l of [sun, moon, hemi]) l.dispose();
      for (const s of [sky, sky2]) {
        s.geometry.dispose();
        s.material.dispose();
      }
      scene.remove(sky, sun, sun.target, moon, hemi);
      skyScene.remove(sky2);
    },
  };
}
