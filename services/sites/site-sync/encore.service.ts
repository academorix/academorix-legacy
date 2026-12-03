import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { humanOnly, suspendedGuard } from "#lib/read-only";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("site-sync");

/**
 * site-sync — the academy website's shared live draft (plan sites-builder-2026-11-12 §18, Stage
 * 3b, behind `sites.coedit`): members with `site.content.edit` edit one Yjs document of the draft
 * together over `/website/sync` (`streamInOut`). Marketing owns the site and stores the merged
 * state (`site_live_documents`, RLS) and the snapshot into the draft; this service holds the live
 * copy per instance, fans updates out through `site-sync-fanout`, re-admits every member once a
 * minute, and persists through marketing's internal endpoints as the member. Online only.
 */
export default new Service("site-sync", {
  middlewares: [principalGuard, humanOnly, suspendedGuard],
});
