import type { Catalog } from "./catalog";

/*
 * How a product tells the hooks and <Trackable> its event catalog, so `useTrack()` and
 * `<Trackable event="…" props={…}>` are typed against it without a type argument:
 *
 *   declare module "@academorix/analytics" {
 *     interface AnalyticsRegister {
 *       catalog: typeof MY_EVENTS;
 *     }
 *   }
 *
 * The package itself names no product's events. Its own components send `click`, `impression`,
 * `page_view` and `screen_view`, so a registered catalog declares those four.
 */

/** Augmented by the product with `catalog: <its catalog type>`. */
export interface AnalyticsRegister {}

/** The registered catalog type, or any catalog when the product registered none. */
export type RegisteredCatalog = AnalyticsRegister extends { catalog: infer C extends Catalog }
  ? C
  : Catalog;
