// Academorix file contract:
// Purpose: issue, part of this unit.
// Boundary: what issue declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { people, tenancy } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { buildPkpass } from "./src/modules/wallet/drivers/apple-wallet.driver";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { hashToken, isLocale, newPassToken } from "./domain";
import { WalletPassRow } from "./entities";
import { googleSaveUrl } from "./src/modules/wallet/drivers/google-wallet.driver";
import { getOrm } from "./orm";
import { wire } from "./passes";
import {
  appleWalletConfig,
  googleWalletConfig,
} from "./src/modules/wallet/services/secrets.service";
import type { IssuedPassWire } from "./wire";

/*
 * `POST /wallet/passes`, written by hand (not generated), moved here unchanged from api.ts: it calls
 * people and tenancy before its transaction, records one audit line per revoked pass and one for the
 * new pass, and builds the answer (the signed .pkpass, the Google link) after the audit, with the
 * provider secrets. See service.declaration.ts.
 */

/** The academy's root ltree label from any granted path. */
const rootPathOf = (paths: readonly string[]): string | null =>
  [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? null;

interface IssueRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The athlete the membership pass is for: the caller themself, or one of their children. */
  athleteId: string;
  /** en | ar | ru: the pass-face language. */
  locale: string;
}

export const issuePass = api(
  { expose: true, auth: true, method: "POST", path: "/wallet/passes" },
  async (req: IssueRequest): Promise<IssuedPassWire> =>
    guard(async () => {
      const a = tenantCaller();
      try {
        fromPublicId("athlete", req.athleteId);
      } catch {
        throw coded.invalidArgument("wallet_athlete_id_invalid", "not an athlete id");
      }
      const locale = req.locale;
      if (!isLocale(locale))
        throw coded.invalidArgument("wallet_locale_unsupported", "unsupported locale");
      const rootPath = rootPathOf(a.grantedPaths);
      if (!rootPath)
        throw coded.failedPrecondition("wallet_no_root_scope", "the academy has no root scope");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `issue:${a.userID}:${req.athleteId}`,
          key: req.idempotencyKey,
        },
        async () => {
          // Only the athlete or their guardian holds the pass; anyone else gets not_found (no leak).
          const rel = await people.relationships();
          if (rel.athleteId !== req.athleteId && !rel.childIds.includes(req.athleteId))
            throw coded.notFound("wallet_athlete_not_found", "athlete not found");
          const [{ athletes }, { tenants }] = await Promise.all([
            people.athleteSummaries({ ids: [req.athleteId] }),
            tenancy.tenantSummaries({ ids: [a.tenantID] }),
          ]);
          const athlete = athletes[0];
          if (!athlete) throw coded.notFound("wallet_athlete_not_found", "athlete not found");

          const token = newPassToken();
          const now = new Date();
          const { row, revoked } = await withTenant(await getOrm(), a, async (em) => {
            const old = await em.find(WalletPassRow, {
              kind: "membership",
              subjectId: req.athleteId as never,
              holderUserId: a.userID as never,
              status: "active",
            });
            for (const o of old) {
              o.status = "revoked";
              o.revokedAt = now;
              o.revokedBy = a.userID as never;
            }
            await em.flush();
            const created = em.create(WalletPassRow, {
              id: newPublicId("walletPass") as never,
              tenantId: a.tenantID as never,
              kind: "membership",
              subjectId: req.athleteId as never,
              holderUserId: a.userID as never,
              tokenHash: hashToken(token),
              status: "active",
              rootPath,
              createdAt: now,
              revokedAt: null,
              revokedBy: null,
            });
            await em.flush();
            return { row: created, revoked: old.map((o) => o.id as string) };
          });
          for (const id of revoked)
            await recordAudit(a, a.tenantID, {
              action: "wallet_pass.revoked",
              scopePath: rootPath,
              target: { type: "wallet_pass", id },
              changes: [{ field: "status", before: "active", after: "revoked", class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
          await recordAudit(a, a.tenantID, {
            action: "wallet_pass.issued",
            scopePath: rootPath,
            target: { type: "wallet_pass", id: row.id as string },
            changes: [{ field: "kind", after: "membership", class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });

          const face = {
            passId: row.id as string,
            token,
            memberName: `${athlete.firstName} ${athlete.lastName}`.trim(),
            academyName: tenants[0]?.name ?? "",
            locale,
          };
          const apple = appleWalletConfig();
          const google = googleWalletConfig();
          return {
            pass: wire(row),
            token,
            applePkpassBase64: apple ? buildPkpass(face, apple).toString("base64") : null,
            googleSaveUrl: google ? await googleSaveUrl(face, google) : null,
          };
        },
      );
    }),
);
