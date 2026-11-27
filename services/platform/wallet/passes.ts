import { fromPublicId, withTenant } from "@academorix/db";

import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";
import type { ActionContext, ActionResult } from "../../lib/kit/action";
import type { PassKind, PassStatus } from "./domain";
import { WalletPassRow, type WalletPassEntity } from "./entities";
import { getOrm } from "./orm";
import type { WalletPassWire } from "./wire";

/*
 * Wallet passes (row 2.21, ADR 0023). Tenant, holder and relationships come from AuthData only:
 *
 *   POST /wallet/passes              issue a membership pass for me or my child (revokes the old one)
 *   POST /wallet/passes/own          issue my own staff ID or shop loyalty card (FA-9a; revokes the old one)
 *   GET  /wallet/passes              my passes (no token: it is shown once, at issue)
 *   PUT  /wallet/passes/:id/revoke   holder, or owner / admin; a second call is a no-op
 *   POST /internal/wallet/resolve    (internal) the desk turns a scanned token into its subject
 *
 * The handlers of the two endpoints the generator writes (listPasses, revokePass). The wrappers are
 * in the generated api.ts; issuePass, issueOwnPass (issue.ts) and resolvePass (resolve.ts) are
 * written by hand.
 */

const seesAll = (a: Pick<AuthData, "grants">): boolean =>
  a.grants.some((g) => g.role === "owner" || g.role === "admin");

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
 * never runs the handler). The holder, or an owner / admin; anyone else reads not_found (no leak).
 * The holder of a pass never changes. Returns the id it checked.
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
  if (!held || (!seesAll(a) && (held.holderUserId as string) !== a.userID))
    throw coded.notFound("wallet_pass_not_found", "wallet pass not found");
  return req.id;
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
