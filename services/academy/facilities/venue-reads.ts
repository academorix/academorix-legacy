import type { ActionContext } from "../../lib/kit/action";
import type { AuthData } from "../../lib/auth-data";
import { can, requirePermission } from "../../lib/authz";
import { VenueModelRow, VenueVersionRow } from "./entities";
import {
  modelWire,
  resourcesOf,
  spacesUnder,
  statusOf,
  venueOr404,
  type Resource,
  type VenueModelWire,
  type VenueSummaryWire,
  type VenueVersionWire,
} from "./venues";

/*
 * The handlers of the three venue reads the generator wraps (service.declaration.ts). Each starts
 * with a call to scheduling for the resources (`resourcesOf`), so that step is the endpoint's
 * `prepare`: the wrapper awaits it before it uses a connection, as these reads always did. What
 * follows the transaction opens is here.
 */

/** Step 1 of `venues`: the venues the caller may see (`facilities.view` at each venue's scope). */
export async function prepareVenues(a: AuthData) {
  const all = await resourcesOf();
  const visible = all.filter((r) => r.kind === "venue" && can(a, "facilities.view", r.scopePath));
  return { all, visible };
}

/** Body of `venues`: status (not set up, draft, published) and placed / spaces per venue. */
export async function venuesHandler(
  { a, em }: ActionContext,
  { all, visible }: { all: Resource[]; visible: Resource[] },
): Promise<{ venues: VenueSummaryWire[] }> {
  const rows = await em.find(VenueModelRow, {});
  const versions = await em.find(VenueVersionRow, {}, { fields: ["venueId", "version", "model"] });
  return {
    venues: visible.map((v) => {
      const row = rows.find((x) => x.venueId === v.id) ?? null;
      const live =
        row?.publishedVersion != null
          ? versions.find((x) => x.venueId === v.id && x.version === row.publishedVersion)
          : undefined;
      const model = live?.model ?? row?.draft ?? null;
      const under = spacesUnder(all, v.id);
      const linked = new Set((model?.spaces ?? []).map((s) => s.resourceId).filter(Boolean));
      return {
        venueId: v.id,
        name: v.name,
        status: statusOf(row),
        publishedVersion: row?.publishedVersion ?? null,
        draftVersion: row?.draftVersion ?? 0,
        spaces: under.length,
        placed: under.filter((r) => linked.has(r.id)).length,
        canManage: can(a, "facilities.manage", v.scopePath),
        updatedAt: row?.updatedAt.toISOString() ?? null,
      };
    }),
  };
}

/** Step 1 of `venueModel`: the venue, `not_found` when the caller cannot see it, and the draft right. */
export async function prepareVenueModel(a: AuthData, req: { venueId: string; draft?: boolean }) {
  const all = await resourcesOf();
  const v = venueOr404(all, a, req.venueId);
  const canManage = can(a, "facilities.manage", v.scopePath);
  if (req.draft && !canManage) requirePermission(a, "facilities.manage", v.scopePath);
  return { all, v, canManage };
}

/** Body of `venueModel`: the published model; `?draft=true` for `facilities.manage`. */
export async function venueModelHandler(
  { em }: ActionContext,
  req: { venueId: string; draft?: boolean },
  { all, v, canManage }: { all: Resource[]; v: Resource; canManage: boolean },
): Promise<VenueModelWire> {
  const row = await em.findOne(VenueModelRow, { venueId: v.id });
  const live =
    row?.publishedVersion != null
      ? await em.findOne(VenueVersionRow, { venueId: v.id, version: row.publishedVersion })
      : null;
  const useDraft = Boolean(req.draft) && row != null;
  const model = useDraft ? row!.draft : (live?.model ?? null);
  return modelWire(all, v, row, model, useDraft ? "draft" : live ? "published" : null, canManage);
}

/** Step 1 of `venueVersions`: the venue the caller may see, and `facilities.manage` at its scope. */
export async function prepareVenueVersions(a: AuthData, req: { venueId: string }) {
  const all = await resourcesOf();
  const v = venueOr404(all, a, req.venueId);
  requirePermission(a, "facilities.manage", v.scopePath);
  return { v };
}

/** Body of `venueVersions`: the published versions, newest first. */
export async function venueVersionsHandler(
  { em }: ActionContext,
  _req: { venueId: string },
  { v }: { v: Resource },
): Promise<{ items: VenueVersionWire[] }> {
  const row = await em.findOne(VenueModelRow, { venueId: v.id });
  const list = await em.find(
    VenueVersionRow,
    { venueId: v.id },
    { orderBy: { version: "desc" }, limit: 100 },
  );
  return {
    items: list.map((x) => ({
      version: x.version,
      publishedAt: x.publishedAt.toISOString(),
      publishedByUserId: x.publishedBy,
      note: x.note ?? null,
      restoredFrom: x.restoredFrom ?? null,
      spaces: x.model.spaces.length,
      live: row?.publishedVersion === x.version,
    })),
  };
}
