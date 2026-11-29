import { fromPublicId, withTenant } from "@academorix/db";
import { iam, people } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { can } from "../../../../../../lib/authz";
import { coded } from "../../../../../../lib/errors";
import { isFamilyRole } from "../../../../../../lib/staff-role";
import type { ActionContext, ActionResult } from "../../../../../../lib/kit/action";
import type { PassKind, PassStatus } from "../functions/domain";
import { WalletPassRow, type WalletPassEntity } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { WalletPassWire } from "./wire";

/*
 * Wallet passes (row 2.21, ADR 0023). Tenant, holder and relationships come from AuthData only:
 *
 *   POST /wallet/passes              issue a membership pass for me or my child (revokes the old one)
 *   POST /wallet/passes/own          issue my own staff ID or shop loyalty card (FA-9a; revokes the old one)
 *   GET  /wallet/passes              my passes (no token: it is shown once, at issue)
 *   PUT  /wallet/passes/:id/revoke   holder, or staff scoped to the pass's person; a second call is a no-op
 *   POST /internal/wallet/resolve    (internal) the desk turns a scanned token into its subject
 *
 * The handlers of the two endpoints the generator writes (listPasses, revokePass). The wrappers are
 * in the generated api.ts; issuePass, issueOwnPass (issue.ts) and resolvePass (resolve.ts) are
 * written by hand.
 */

export const wire = (r: WalletPassEntity): WalletPassWire => ({
  id: r.id as string,
  kind: r.kind as PassKind,
  subjectId: (r.subjectId ?? r.holderUserId) as string,
  status: r.status as PassStatus,
  createdAt: r.createdAt.toISOString(),
  revokedAt: r.revokedAt?.toISOString() ?? null,
});

export async function listPassesHandler({
  a,
  em,
}: ActionContext): Promise<{ items: WalletPassWire[] }> {
  const rows = await em.find(
    WalletPassRow,
    { holderUserId: a.userID as never },
    { orderBy: { createdAt: "desc" }, limit: 100 },
  );
  return { items: rows.map(wire) };
}

/**
 * What runs before the replay lookup: the id check, then the row rule (C-37, ACA-830: a replay
 * never runs the handler). The holder always revokes their own pass (the holder of a pass never
 * changes). Someone else's pass (a lost card, a person who left) needs a permission scoped to that
 * person (CTO ruling 28 Nov 2026):
 *   membership  `athletes.status` on the athlete's scope node (the academy's root when the athlete
 *               record is gone);
 *   staff_id    `iam.grants.manage` on every node the holder holds a staff grant on (the root when
 *               they hold none any more);
 *   loyalty     the academy-wide settings permission at the academy's root.
 * Anyone else reads not_found, the same as an unknown pass (no leak). Returns the id it checked.
 */
export async function prepareRevokePass(
  a: AuthData & { tenantID: string },
  req: { id: string },
): Promise<string> {
  try {
    fromPublicId("walletPass", req.id);
  } catch {
    throw coded.invalidArgument("wallet_pass_id_invalid", "not a wallet pass id");
  }
  const held = await withTenant(await getOrm(), a, (em) =>
    em.findOne(WalletPassRow, { id: req.id as never }),
  );
  if (!held) throw coded.notFound("wallet_pass_not_found", "wallet pass not found");
  if (String(held.holderUserId) === a.userID) return req.id;
  if (held.kind === "membership") {
    const node = await athleteNode(held.subjectId ? String(held.subjectId) : null, held.rootPath);
    if (!can(a, "athletes.status", node))
      throw coded.notFound("wallet_pass_not_found", "wallet pass not found");
  } else if (held.kind === "staff_id") {
    const nodes = await staffNodes(a.tenantID, String(held.holderUserId), held.rootPath);
    if (!nodes.every((node) => can(a, "iam.grants.manage", node)))
      throw coded.notFound("wallet_pass_not_found", "wallet pass not found");
  } else if (!can(a, "settings.tenant.edit", held.rootPath))
    throw coded.notFound("wallet_pass_not_found", "wallet pass not found");
  return req.id;
}

/** The athlete's scope node, read from people as the caller; the academy's root when it is gone. */
async function athleteNode(athleteId: string | null, rootPath: string): Promise<string> {
  if (!athleteId) return rootPath;
  const { athletes } = await people.athleteSummaries({ ids: [athleteId] });
  return athletes.find((x) => x.id === athleteId)?.scopePath ?? rootPath;
}

/**
 * Every node the holder holds a staff grant on (iam); the academy's root when there is none. A
 * grant with no role name is staff: iam expands a custom role into one role-less grant per
 * permission.
 */
async function staffNodes(tenantID: string, userID: string, rootPath: string): Promise<string[]> {
  const { grants } = await iam.resolve({ userID, tenantID });
  const nodes = [
    ...new Set(grants.filter((g) => !g.role || !isFamilyRole(g.role)).map((g) => g.scopePath)),
  ];
  return nodes.length ? nodes : [rootPath];
}

export async function revokePassHandler(
  { a, em }: ActionContext,
  _req: { id: string },
  id: string,
): Promise<ActionResult<WalletPassWire>> {
  // idem-sweep: checked. Authorised in front of the helper (prepareRevokePass); the not-found is
  // the pass's own existence.
  const r = await em.findOne(WalletPassRow, { id: id as never });
  if (!r) throw coded.notFound("wallet_pass_not_found", "wallet pass not found");
  if (r.status === "revoked") return { out: wire(r), audit: null };
  r.status = "revoked";
  r.revokedAt = new Date();
  r.revokedBy = a.userID as never;
  await em.flush();
  return {
    out: wire(r),
    audit: {
      scopePath: r.rootPath,
      target: { type: "wallet_pass", id: r.id as string },
      changes: [{ field: "status", before: "active", after: "revoked", class: "public" }],
    },
  };
}
