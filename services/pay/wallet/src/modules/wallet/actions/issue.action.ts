import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { people, tenancy } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { holdsStaffRole } from "#lib/staff-role";
import { buildPkpass } from "../drivers/apple-wallet.driver";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  hashToken,
  isLocale,
  isOwnPassKind,
  newPassToken,
  ownPassMemberName,
  passMemberName,
} from "../functions/domain.function";
import { WalletPassRow } from "../../../database/entities/entities";
import { googleSaveUrl } from "../drivers/google-wallet.driver";
import { getOrm } from "../../../database/orm";
import { wire } from "../services/passes.service";
import { appleWalletConfig, googleWalletConfig } from "../services/secrets.service";
import type { IssuedPassWire } from "../services/wire.service";
import { callerName } from "../functions/caller-name";

/*
 * `POST /wallet/passes` and `POST /wallet/passes/own`, written by hand (not generated), moved here
 * from api.ts as they are today: they call people / tenancy before their transaction, record one
 * audit line per revoked pass and one for the new pass, and build the answer (the signed .pkpass,
 * the Google link) after the audit, with the provider secrets. issuePass authorises the athlete in
 * front of the idempotency helper (C-37, ACA-830). See service.declaration.ts.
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
  { expose: true, auth: true, method: "POST", path: "/wallet/passes", sensitive: true },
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
      // Authorise before the helper (C-37): a replay never runs the callback.
      // Only the athlete or their guardian holds the pass; anyone else gets not_found (no leak).
      const rel = await people.relationships();
      if (rel.athleteId !== req.athleteId && !rel.childIds.includes(req.athleteId))
        throw coded.notFound("wallet_athlete_not_found", "athlete not found");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `issue:${a.userID}:${req.athleteId}`,
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. The relationship is checked above; the not-found is the
          // athlete's existence.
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
            memberName: passMemberName(athlete, locale),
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

interface IssueOwnRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** staff_id (staff only) | loyalty (any member). The subject is always the caller. */
  kind: string;
  /** en | ar | ru: the pass-face language. */
  locale: string;
}

/**
 * The holder's own pass (FA-9a, ACA-1283): the staff ID a staff member shows at the gate, or the
 * shop loyalty card any member shows at the till. Issuing again revokes the previous one of that
 * kind. The face names the caller's first name only; the QR is the same opaque token as membership.
 */
export const issueOwnPass = api(
  { expose: true, auth: true, method: "POST", path: "/wallet/passes/own", sensitive: true },
  async (req: IssueOwnRequest): Promise<IssuedPassWire> =>
    guard(async () => {
      const a = tenantCaller();
      const kind = req.kind;
      if (!isOwnPassKind(kind))
        throw coded.invalidArgument("wallet_kind_unsupported", "unsupported pass kind");
      const locale = req.locale;
      if (!isLocale(locale))
        throw coded.invalidArgument("wallet_locale_unsupported", "unsupported locale");
      // A staff ID is for staff only; a family member asking gets permission_denied (they know their role).
      if (kind === "staff_id" && !holdsStaffRole(a.grants))
        throw coded.permissionDenied("wallet_staff_only", "a staff ID is for staff members");
      const rootPath = rootPathOf(a.grantedPaths);
      if (!rootPath)
        throw coded.failedPrecondition("wallet_no_root_scope", "the academy has no root scope");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `issue-own:${a.userID}:${kind}`,
          key: req.idempotencyKey,
        },
        async () => {
          const { tenants } = await tenancy.tenantSummaries({ ids: [a.tenantID] });
          // The session's display name; only its first word reaches the pass face.
          const displayName = (await callerName(a)) ?? null;

          const token = newPassToken();
          const now = new Date();
          const { row, revoked } = await withTenant(await getOrm(), a, async (em) => {
            const old = await em.find(WalletPassRow, {
              kind,
              subjectId: null,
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
              kind,
              subjectId: null,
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
            changes: [{ field: "kind", after: kind, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });

          const face = {
            passId: row.id as string,
            kind,
            token,
            memberName: ownPassMemberName(displayName, locale, kind),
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
