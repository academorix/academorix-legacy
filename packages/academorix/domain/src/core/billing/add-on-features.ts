import type { AddOnId } from "./pricing-catalogue";

/*
 * A feature of an add-on on sale that is not ready yet (ACA-3030, owner decision 2 Dec 2026, FIG-88:
 * Shop, Showcase and Workforce are on sale). Showcase sells now with still pictures: its video
 * renderer and worker are not wired yet (ACA-3162, services/comms/showcase renderer.ts), so where
 * Showcase is offered, its video feature carries a "video coming" line. The add-on itself is Live;
 * only the feature is Coming. Surfaces read the list here and show one line per feature, in their own
 * words (the console's `billing` locale namespace, `console.billing.addOns.comingFeature.<feature>`).
 */

/**
 * Whether Showcase renders video today. False until the video renderer and worker are wired.
 *
 * TODO(ACA-3162): replace with the stills-only switch ACA-3162 adds (no such flag exists on
 * development yet), or set true once the renderer is green.
 */
export const SHOWCASE_VIDEO_AVAILABLE = false;

/** A feature of an add-on that is on sale but not ready yet. */
export type AddOnComingFeature = "video";

/**
 * The features of `addOn` that are Coming while the add-on itself is on sale, in display order.
 *
 * @param addOn - The price book id.
 * @param showcaseVideo - Whether Showcase renders video (a test passes its own value).
 * @returns The Coming features; empty when every feature of the add-on works today.
 */
export function addOnComingFeatures(
  addOn: AddOnId,
  showcaseVideo: boolean = SHOWCASE_VIDEO_AVAILABLE,
): readonly AddOnComingFeature[] {
  if (addOn === "showcase" && !showcaseVideo) return ["video"];
  return [];
}
