// Academorix file contract:
// Purpose: passes, part of this unit.
// Boundary: what passes declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { fromPublicId } from "@academorix/db";

import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";
import type { ActionContext, ActionResult } from "../../lib/kit/action";
import type { PassKind, PassStatus } from "./domain";
import { WalletPassRow, type WalletPassEntity } from "./entities";
import type { WalletPassWire } from "./wire";

/*
 * Wallet passes (row 2.21, ADR 0023). Tenant, holder and relationships come from AuthData only:
 *
 *   POST /wallet/passes              issue a membership pass for me or my child (revokes the old one)
 *   GET  /wallet/passes              my passes (no token: it is shown once, at issue)
 *   PUT  /wallet/passes/:id/revoke   holder, or owner / admin; a second call is a no-op
 *   POST /internal/wallet/resolve    (internal) the desk turns a scanned token into its subject
 *
 * The handlers of the two endpoints the generator writes (listPasses, revokePass). The wrappers are
 * in the generated api.ts; issuePass and resolvePass are written by hand in issue.ts / resolve.ts.
 */

const seesAll = (a: Pick<AuthData, "grants">): boolean =>
  a.grants.some((g) => g.role === "owner" || g.role === "admin");

export const wire = (r: WalletPassEntity): WalletPassWire => ({
  id: r.id as string,
  kind: r.kind as PassKind,
  subjectId: r.subjectId as string,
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

/** The id check that ran before the replay lookup; returns the id it checked. */
export const prepareRevokePass = (req: { id: string }): string => {
  try {
    fromPublicId("walletPass", req.id);
  } catch {
    throw coded.invalidArgument("wallet_pass_id_invalid", "not a wallet pass id");
  }
  return req.id;
};

export async function revokePassHandler(
  { a, em }: ActionContext,
  _req: { id: string },
  id: string,
): Promise<ActionResult<WalletPassWire>> {
  const r = await em.findOne(WalletPassRow, { id: id as never });
  if (!r || (!seesAll(a) && (r.holderUserId as string) !== a.userID))
    throw coded.notFound("wallet_pass_not_found", "wallet pass not found");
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
