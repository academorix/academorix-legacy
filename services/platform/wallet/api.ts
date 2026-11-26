import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { people, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { holdsStaffRole } from "../../lib/staff-role";
import { buildPkpass } from "./apple";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  hashToken,
  isLocale,
  isOwnPassKind,
  newPassToken,
  ownPassMemberName,
  passMemberName,
  TOKEN_SHAPE,
  type PassKind,
  type PassStatus,
} from "./domain";
import { WalletPassRow, type WalletPassEntity } from "./entities";
import { googleSaveUrl } from "./google";
import { getOrm } from "./orm";
import { appleWalletConfig, googleWalletConfig } from "./secrets";

/*
 * Wallet passes (row 2.21, ADR 0023). Tenant, holder and relationships come from AuthData only:
 *
 *   POST /wallet/passes              issue a membership pass for me or my child (revokes the old one)
 *   POST /wallet/passes/own          issue my own staff ID or shop loyalty card (FA-9a; revokes the old one)
 *   GET  /wallet/passes              my passes (no token: it is shown once, at issue)
 *   PUT  /wallet/passes/:id/revoke   holder, or owner / admin; a second call is a no-op
 *   POST /internal/wallet/resolve    (internal) the desk turns a scanned token into its subject
 */

export interface WalletPassWire {
  id: string;
  kind: PassKind;
  /** Membership: the athlete (`ath_…`). The holder's own passes (staff ID, loyalty): the holder (`usr_…`). */
  subjectId: string;
  status: PassStatus;
  createdAt: string;
  revokedAt: string | null;
}

export interface IssuedPassWire {
  pass: WalletPassWire;
  /** The QR payload. Returned once; only its hash is kept. */
  token: string;
  /** The signed .pkpass (base64), or null when Apple Wallet is not configured here. */
  applePkpassBase64: string | null;
  /** "Add to Google Wallet" link, or null when Google Wallet is not configured here. */
  googleSaveUrl: string | null;
}

/** The academy's root ltree label from any granted path. */
const rootPathOf = (paths: readonly string[]): string | null =>
  [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? null;

const seesAll = (a: Pick<AuthData, "grants">): boolean =>
  a.grants.some((g) => g.role === "owner" || g.role === "admin");

const wire = (r: WalletPassEntity): WalletPassWire => ({
  id: r.id as string,
  kind: r.kind as PassKind,
  subjectId: (r.subjectId ?? r.holderUserId) as string,
  status: r.status as PassStatus,
  createdAt: r.createdAt.toISOString(),
  revokedAt: r.revokedAt?.toISOString() ?? null,
});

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
  { expose: true, auth: true, method: "POST", path: "/wallet/passes/own" },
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
          const displayName = a.displayName ?? null;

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

export const listPasses = api(
  { expose: true, auth: true, method: "GET", path: "/wallet/passes" },
  async (): Promise<{ items: WalletPassWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          WalletPassRow,
          { holderUserId: a.userID as never },
          { orderBy: { createdAt: "desc" }, limit: 100 },
        );
        return { items: rows.map(wire) };
      });
    }),
);

interface RevokeRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export const revokePass = api(
  { expose: true, auth: true, method: "PUT", path: "/wallet/passes/:id/revoke" },
  async (req: RevokeRequest): Promise<WalletPassWire> =>
    guard(async () => {
      const a = tenantCaller();
      try {
        fromPublicId("walletPass", req.id);
      } catch {
        throw coded.invalidArgument("wallet_pass_id_invalid", "not a wallet pass id");
      }
      // Authorise before the helper (C-37): a replay never runs the callback. The holder, or an
      // owner / admin; anyone else reads not_found (no leak). The holder of a pass never changes.
      const held = await withTenant(await getOrm(), a, (em) =>
        em.findOne(WalletPassRow, { id: req.id as never }),
      );
      if (!held || (!seesAll(a) && (held.holderUserId as string) !== a.userID))
        throw coded.notFound("wallet_pass_not_found", "wallet pass not found");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `revoke:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const { row, changed } = await withTenant(await getOrm(), a, async (em) => {
            // idem-sweep: checked. Authorised above; the not-found is the pass's own existence.
            const r = await em.findOne(WalletPassRow, { id: req.id as never });
            if (!r) throw coded.notFound("wallet_pass_not_found", "wallet pass not found");
            if (r.status === "revoked") return { row: r, changed: false };
            r.status = "revoked";
            r.revokedAt = new Date();
            r.revokedBy = a.userID as never;
            await em.flush();
            return { row: r, changed: true };
          });
          if (changed)
            await recordAudit(a, a.tenantID, {
              action: "wallet_pass.revoked",
              scopePath: row.rootPath,
              target: { type: "wallet_pass", id: row.id as string },
              changes: [{ field: "status", before: "active", after: "revoked", class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
          return wire(row);
        },
      );
    }),
);

export interface ResolvedPassWire {
  passId: string;
  kind: PassKind;
  subjectId: string;
  holderUserId: string;
}

/**
 * Internal: a scanned QR → the pass's subject, in the caller's academy. Unknown, malformed,
 * revoked or another academy's token all answer not_found. The caller (the desk) decides what
 * the subject may do; this only says which record the code stands for.
 */
export const resolvePass = api(
  { expose: false, auth: true, method: "POST", path: "/internal/wallet/resolve" },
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
