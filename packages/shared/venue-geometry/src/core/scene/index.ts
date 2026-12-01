/*
 * @academorix/venue-geometry/scene: the 3D engine (ADR 0058). three.js, no React. Import it only from code that is
 * loaded when 3D is opened (a lazy() chunk); the root export has the model and the plan without three.js.
 */
export {
  buildVenueScene,
  cleanBrand,
  disposeSharedAssets,
  sceneCounts,
  sharedAssets,
  type BuildOptions,
  type SceneCounts,
  type SpaceRecord,
  type VenueScene,
} from "./build";
export { fitDistance, SPACE_FILL } from "./camera";
export type { Brand } from "./geo";
export { createMaterials, type Materials } from "./materials";
export { browserPainter, type Painter } from "./textures";
export {
  createVenueView,
  type LabelAnchor,
  type Quality,
  type VenueView,
  type ViewOptions,
} from "./view";
