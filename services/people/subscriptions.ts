import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { scopeChanged } from "../tenancy/events";
import { rememberRoot } from "./core";
import { getOrm } from "./orm";

/** Every table of this service that carries a denormalised scope_path. */
const SCOPED_TABLES = [
  "athletes",
  "enrollments",
  "transfers",
  "team_refs",
  "trial_sessions",
  "leads",
  "registrations",
  "waitlist_entries",
  "offers",
] as const;

/**
 * `scope-changed`: a move rewrites every scope_path under the old path (and the team read
 * model's branch paths); the root node is remembered for rows with no team.
 */
export const _scopeChanges = new Subscription(scopeChanged, "people-follow-scopes", {
  handler: async (msg) => {
    if (!msg.path.includes(".") && msg.kind !== "archived")
      await rememberRoot(msg.tenantId, msg.scopeId, msg.path);
    if (msg.kind !== "moved" || !msg.oldPath) return;
    const orm = await getOrm();
    await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
      for (const t of SCOPED_TABLES)
        await em.execute(
          `UPDATE ${t} SET scope_path = ?::ltree || subpath(scope_path, nlevel(?::ltree))
            WHERE scope_path <@ ?::ltree`,
          [msg.path, msg.oldPath, msg.oldPath],
        );
      await em.execute(
        `UPDATE team_refs SET branch_path = (?::ltree || subpath(branch_path::ltree, nlevel(?::ltree)))::text
          WHERE branch_path::ltree <@ ?::ltree`,
        [msg.path, msg.oldPath, msg.oldPath],
      );
    });
  },
});
