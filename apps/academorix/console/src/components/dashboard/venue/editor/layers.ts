/*
 * What the plan shows besides the shapes (the aside's Layers, W5): the names of the spaces and the faint
 * drawing of the other floors. The tracing picture has its own switch in the Underlay panel and here.
 */
export interface PlanLayers {
  /** The name written on each space and building. */
  names: boolean;
  /** The spaces of the other floors, drawn faint under the shown ones. */
  otherLevels: boolean;
}

export const DEFAULT_LAYERS: PlanLayers = { names: true, otherLevels: true };
