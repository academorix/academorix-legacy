import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { hashToken, TOKEN_SHAPE, type PassKind } from "../functions/domain.function";
import { WalletPassRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { ResolvedPassWire } from "../services/wire.service";

/*
 * `POST /internal/wallet/resolve`, written by hand (not generated), moved here unchanged from
 * api.ts: an internal read that the desk calls with a body, so it is a POST that reads.
 */

/**
 * Internal: a scanned QR → the pass's subject, in the caller's academy. Unknown, malformed,
 * revoked or another academy's token all answer not_found. The caller (the desk) decides what
 * the subject may do; this only says which record the code stands for.
 */
export const resolvePass = api(
  { expose: false, auth: true, method: "POST", path: "/internal/wallet/resolve", sensitive: true },
  async (req: { token: string }): Promise<ResolvedPassWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!TOKEN_SHAPE.test(req.token))
        throw coded.notFound("wallet_pass_not_found", "pass not found");
      return withTenant(await getOrm(), a, async (em) => {
        const r = await em.findOne(WalletPassRow, {
          tokenHash: hashToken(req.token),
          status: "active",
        });
        if (!r) throw coded.notFound("wallet_pass_not_found", "pass not found");
        return {
          passId: r.id as string,
          kind: r.kind as PassKind,
          subjectId: (r.subjectId ?? r.holderUserId) as string,
          holderUserId: r.holderUserId as string,
        };
      });
    }),
);
