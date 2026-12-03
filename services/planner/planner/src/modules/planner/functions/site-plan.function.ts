import type { PlanPlot } from "@academorix/venue";
import { APIError, ErrCode } from "encore.dev/api";
import { files } from "~encore/clients";

import { SITE_PLAN_PURPOSE } from "./plan-input.function";

/*
 * The plot step's site plan (ACA-3919): the person uploads a drawing or a photo of the site plan through platform/files
 * (purpose `planner_site_plan`: JPEG, PNG, WebP or PDF, private, scanned) and the plan keeps only its file id. This file is
 * the one place the planner talks to files about it:
 *
 *   - `attachSitePlan` hands the file to the plan when a create or a change names a new one. Files checks it is the caller's
 *     own clean upload of that purpose, and a site plan belongs to one plan for good (ONE_OWNER_PURPOSES): another plan
 *     needs its own upload. A plan that names the file it already has attaches nothing (another planner may echo the plot
 *     they read, and the file is not their upload).
 *   - `signSitePlan` signs a short-lived link for whoever may read the plan (the caller is checked by the plan endpoint
 *     before this runs). Null while the file is still being scanned; `null` with `gone` when files no longer holds it.
 *
 * The file holds a place (a drawing of a plot), never a person.
 */

/** The site plan file a plot names, or null. */
export const sitePlanOf = (plot: PlanPlot | null | undefined): string | null =>
  plot?.source === "site_plan" && plot.sitePlanFileId ? plot.sitePlanFileId : null;

/** Attach `next`'s site plan to the plan when it is not the one `before` already holds. */
export async function attachSitePlan(
  planId: string,
  before: PlanPlot | null,
  next: PlanPlot,
): Promise<void> {
  const file = sitePlanOf(next);
  if (!file || file === sitePlanOf(before)) return;
  await files.attachFiles({
    fileIds: [file],
    ownerId: planId,
    readers: [],
    purposes: [SITE_PLAN_PURPOSE],
  });
}

/** A signed link to the plan's site plan: `url` null while it is scanned; `gone` when files no longer has it. */
export async function signSitePlan(
  planId: string,
  fileId: string,
): Promise<{ url: string | null; gone: boolean }> {
  try {
    const signed = await files.ownedFileUrl({
      fileId,
      ownerId: planId,
      purpose: SITE_PLAN_PURPOSE,
    });
    return { url: signed.url, gone: false };
  } catch (e) {
    if (e instanceof APIError && e.code === ErrCode.NotFound) return { url: null, gone: true };
    return { url: null, gone: false };
  }
}
