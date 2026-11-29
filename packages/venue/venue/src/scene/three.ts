// The only external code of the engine: three.js (ADR 0058). Everything else is ours.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export { THREE, mergeGeometries };
