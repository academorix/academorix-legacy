/**
 * @file dsl-confirmations.ts
 * @description The 90-day confirmation for the safeguarding lead role (ACA-2885, CTO ruling 30 Nov).
 * Any `dsl` grant, given through iam (`createGrant`) or through an accepted request
 * (`acceptSafeguardingLead`), to someone who asked anyone to be the lead or cancelled a request in
 * the last 90 days is refused (`iam_dsl_confirm_required`) until a DIFFERENT academy-wide owner
 * confirms it: never the person giving it, the person receiving it, nor whoever asked them
 * (dsl-nominations-rules.ts). This closes the chain where admins hand the role round between them,
 * without touching ordinary additions to the lead rota (a grantee who did neither is clear).
 *
 *   PUT /iam/safeguarding-lead/confirmations/:confirmationId/confirm   an academy-wide owner
 *
 * A refusal stores a confirmation request (`dsl_grant_confirmations`, migration 10: grantee, giver,
 * path, the offer) or reuses the one already waiting, audits `dsl_grant.confirmation_required`
 * (actor, grantee, rule, outcome) and tells the owners who may confirm it. A confirmation audits
 * `dsl_grant.confirmed` and tells the person who was refused, who then tries again; the grant
 * spends it (`used`, once). A request ends after 7 days. Support sessions never confirm
 * (`iam_dsl_support_session`). Ids, the rule and the outcome only: never a case or a child.
 *
 * Purpose: the 90-day guard both grant paths call, and the owner's confirmation endpoint.
 * ACA-2894: an owner one of those people made in the last 90 days is not a different owner either
 * (`selfMadeOwners`, `iam_dsl_confirmer_self_made`), behind the `iam.ownerRank` flag; a confirmer
 * refusal is audited (`dsl_grant.confirm_refused`).
 * ACA-2885 s2 (owner ruling 30 Nov): in a one-owner academy an Academorix Ops operator confirms
 * instead (dsl-ops-confirm.ts); the guard counts that confirmation only while the academy still has
 * one owner and the operator is on the roster (dsl-ops-roster.ts), and the wire says who and when
 * (`confirmedByOps`, `confirmedAt`, the name Ops shows academies).
 *
 * Boundary: tenant and member from AuthData only; the confirmer is re-checked as an academy-wide
 * owner when the grant spends the confirmation; nothing here gives a role by itself.
 * Runtime: Encore service (iam).
 * Governing contract: Linear ACA-2885, ACA-2894; services/platform/iam/AGENTS.md.
 */
import { safeguardingLeadConfirmIntents } from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { identity, notifications, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { requirePermission, tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { sendIntents } from "../../../../../service-kit/notify-intents";
import { recordAudit } from "../../../../../../academorix/scheduling/src/modules/scheduling/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  confirmationExpiresAt,
  confirmerRefusal,
  confirmRefusal,
  DSL_ROLE,
  dslGrantCheck,
  excludedConfirmers,
  partyConfirmers,
  type ConfirmationStatus,
  type ConfirmationVia,
  type NominationFact,
  type OwnerGrantFact,
} from "./dsl-nominations-rules";
import {
  academyOwnership,
  CONF_COLS,
  confirmationFact,
  dslFactsIn,
  factOf,
  loadRows,
  lockAcademy,
  type ConfirmationRow,
} from "./dsl-store";
import { dslRefusalReplayOn } from "./dsl-refusal-flag";
import { opsConfirmersOf, opsNamesOf } from "./dsl-ops-roster";
import { getOrm } from "../../../database/orm";
import { ownerRankOn } from "./owner-rank-flag";

/** The rule a refusal names in the audit line. */
export const RECENT_NOMINATOR_RULE = "asked_or_cancelled_within_90_days";

/** The rule a confirmer refusal names when the owner was made lately by someone in it (ACA-2894). */
export const SELF_MADE_OWNER_RULE = "owner_made_by_party_within_90_days";

/** A confirmation request, as owners and admins see it. Names from identity per request. */
export interface DslConfirmationWire {
  /** `dgc_…` */
  id: string;
  subjectUserId: string;
  subjectName: string;
  grantorUserId: string;
  grantorName: string;
  /** grant: given through iam; nomination: an accepted request. */
  via: ConfirmationVia;
  nominationId: string | null;
  /** requested: waiting for an owner; confirmed: the grant may go ahead (once). */
  status: ConfirmationStatus;
  createdAt: string;
  expiresAt: string;
  /** Who confirmed it: an owner's name, or the name Ops shows academies (`confirmedByOps`). */
  confirmedByName: string | null;
  /** When it was confirmed (ISO), else null (ACA-2885 s2: the owner sees who and when). */
  confirmedAt: string | null;
  /** An Academorix Ops operator confirmed it (a one-owner academy, ACA-2885 s2). */
  confirmedByOps: boolean;
  /** The caller may confirm it (an academy-wide owner, own session, not one of the people in it). */
  canConfirm: boolean;
}

/** The name an unknown id reads as. */
const FALLBACK_NAME = "Staff member";

/** A support session never names, answers or confirms anything about the lead (dedicated code). */
export function refuseSupportSession(a: Pick<AuthData, "actingFor">): void {
  if (a.actingFor)
    throw coded.permissionDenied(
      "iam_dsl_support_session",
      "The safeguarding lead is named by the academy's own owner or admin, never under support access",
    );
}

/** Display names for public user ids, from identity (never stored here). */
export async function namesOf(userIds: readonly string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  const { users } = await identity.userDirectory({ userIds: ids });
  return new Map(users.map((u) => [u.userId, u.name]));
}

/** The 90-day guard's answer inside a grant's transaction. */
export type GuardResult =
  | { kind: "clear" }
  | { kind: "confirmed"; confirmationId: string }
  | {
      kind: "refused";
      confirmationId: string;
      /** Academy-wide owners who may confirm it (the people in it left out). */
      confirmers: string[];
      /** ACA-2911: the request was already waiting (reused), so the owners were told before. */
      reused: boolean;
    };

/**
 * Apply the 90-day rule to a `dsl` grant inside `em` (bound to the academy, already locked by
 * the caller when it writes). Refused: a waiting request is reused, or one is stored now, so the
 * caller commits it before it throws (`refuseForConfirmation`).
 */
export async function guardDslGrant(
  em: EntityManager,
  input: {
    tenantUuid: string;
    subject: string;
    grantor: string;
    /** Who acts now: the createGrant caller, or the person accepting. */
    requestedBy: string;
    nominator: string | null;
    via: ConfirmationVia;
    nominationId: string | null;
    rootPath: string;
    now: Date;
    /** ACA-2894 (`iam.ownerRank`): an owner made by someone in the grant lately doesn't count. */
    selfMadeRule: boolean;
  },
): Promise<GuardResult> {
  const facts = await dslFactsIn(em, input.subject, input.rootPath, input.now);
  const ownerGrants = input.selfMadeRule ? facts.ownerGrants : [];
  // ACA-2885 s2: an Ops operator's confirmation counts in a one-owner academy (roster read only
  // when a confirmed request names a confirmer who is not an owner).
  const opsConfirmers = await opsConfirmersOf(facts.confirmations, facts.owners, input.now);
  const check = dslGrantCheck({
    ...input,
    nominations: facts.nominations,
    confirmations: facts.confirmations,
    owners: facts.owners,
    ownerGrants,
    opsConfirmers,
  });
  if (check.kind === "clear") return check;
  if (check.kind === "confirmed") return check;
  const excluded = excludedConfirmers({ ...input, nominations: facts.nominations, ownerGrants });
  const confirmers = [...facts.owners].filter((id) => !excluded.has(id));
  if (check.waitingId)
    return { kind: "refused", confirmationId: check.waitingId, confirmers, reused: true };
  const id = newPublicId("dslConfirmation");
  await em.execute(
    `INSERT INTO dsl_grant_confirmations
       (id, tenant_id, subject_user_id, grantor_user_id, requested_by, via, nomination_id,
        status, created_at, expires_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, ?::uuid, 'requested', ?, ?)`,
    [
      fromPublicId("dslConfirmation", id),
      input.tenantUuid,
      fromPublicId("user", input.subject),
      fromPublicId("user", input.grantor),
      fromPublicId("user", input.requestedBy),
      input.via,
      input.nominationId ? fromPublicId("dslNomination", input.nominationId) : null,
      input.now,
      confirmationExpiresAt(input.now),
    ],
  );
  return { kind: "refused", confirmationId: id, confirmers, reused: false };
}

/**
 * Spend a confirmation in the grant's own transaction: exactly once. A confirmation spent or run
 * out in between answers `iam_dsl_confirm_required` again (the grant rolls back).
 */
export async function spendConfirmation(
  em: EntityManager,
  confirmationId: string,
  grantId: string | null,
): Promise<void> {
  const done = await em.execute<{ id: string }[]>(
    `UPDATE dsl_grant_confirmations SET status = 'used', used_at = now(), grant_id = ?::uuid
      WHERE id = ?::uuid AND status = 'confirmed' AND expires_at > now() RETURNING id::text AS id`,
    [
      grantId ? fromPublicId("grant", grantId) : null,
      fromPublicId("dslConfirmation", confirmationId),
    ],
  );
  if (done.length === 0) throw confirmRequired();
}

/** The refusal of the 90-day rule. */
export const confirmRequired = () =>
  coded.failedPrecondition(
    "iam_dsl_confirm_required",
    "This person asked someone to be the safeguarding lead, or cancelled a request, in the last 90 days. Another owner must confirm before they get the role.",
  );

/**
 * After the transaction that stored (or found) the request has committed: audit the refusal
 * (actor, grantee, rule, outcome), tell the owners who may confirm it, then refuse.
 */
export async function refuseForConfirmation(
  a: AuthData & { tenantID: string },
  r: Extract<GuardResult, { kind: "refused" }>,
  input: { subject: string; grantor: string; via: ConfirmationVia; rootPath: string },
  idempotencyKey: string,
): Promise<never> {
  await recordAudit(a, a.tenantID, {
    action: "dsl_grant.confirmation_required",
    scopePath: input.rootPath,
    target: { type: "dsl_grant_confirmation", id: r.confirmationId, label: DSL_ROLE },
    changes: [
      { field: "subjectUserId", after: input.subject, class: "internal" },
      { field: "grantorUserId", after: input.grantor, class: "internal" },
      { field: "via", after: input.via, class: "public" },
      { field: "rule", after: RECENT_NOMINATOR_RULE, class: "public" },
      { field: "outcome", after: "refused", class: "public" },
    ],
    idempotencyKey,
  });
  // ACA-2911 (`iam.dslRefusalReplay`): a retry of a refusal (same key or not) that finds its request
  // still waiting does not tell the owners a second time. `idempotent()` never stores a refusal
  // (the callback throws), so the retry runs again; only the notice is held back.
  if (r.reused && (await dslRefusalReplayOn())) throw confirmRequired();
  const names = await namesOf([input.subject]);
  await sendIntents(
    (req, o) => notifications.emitIntents(req, o),
    safeguardingLeadConfirmIntents({
      confirmationId: r.confirmationId,
      change: "confirm_needed",
      subjectName: names.get(input.subject) ?? FALLBACK_NAME,
      recipientUserIds: r.confirmers,
      forNominee: false,
      at: new Date().toISOString(),
    }),
    "iam",
  );
  throw confirmRequired();
}

/**
 * Who may never confirm `row`: its grantee, its giver, whoever asked the grantee and, with the
 * ACA-2894 rule on (`ownerGrants` read; empty while the flag is off), an owner one of them made in
 * the last 90 days. `selfMade` is that last group on its own, so a refusal can say why.
 */
export function excludedFor(
  row: ConfirmationRow,
  nominations: readonly NominationFact[],
  ownerGrants: readonly OwnerGrantFact[],
  rootPath: string,
  now: Date,
): { excluded: Set<string>; selfMade: Set<string> } {
  const c = confirmationFact(row);
  const asked = c.nominationId ? nominations.find((n) => n.id === c.nominationId) : undefined;
  const input = {
    subject: c.subject,
    grantor: c.grantor,
    nominator: asked?.nominatedBy ?? null,
    nominations,
    ownerGrants,
    rootPath,
    now,
  };
  const excluded = excludedConfirmers(input);
  const parties = partyConfirmers(input);
  return { excluded, selfMade: new Set([...excluded].filter((id) => !parties.has(id))) };
}

/** The academy's confirmation requests still open, as the drawer shows them to `a`. */
export async function openConfirmations(
  em: EntityManager,
  a: AuthData,
  rootPath: string,
  now: Date,
  /** ACA-2894 (`iam.ownerRank`, read by the caller): self-made owners can't confirm. */
  selfMadeRule: boolean,
): Promise<{
  rows: ConfirmationRow[];
  canConfirm: Map<string, boolean>;
  /** ACA-2885 s2: confirmers who are Ops operators (not owners), with the name Ops shows academies. */
  ops: Map<string, string>;
}> {
  const rows = await em.execute<ConfirmationRow[]>(
    `SELECT ${CONF_COLS} FROM dsl_grant_confirmations
      WHERE status IN ('requested', 'confirmed') AND expires_at > ?
      ORDER BY created_at DESC, id DESC LIMIT 50`,
    [now],
  );
  const { owners, ownerGrants } = await academyOwnership(em, rootPath, now);
  const ownerFacts = selfMadeRule ? ownerGrants : [];
  const nominations = (await loadRows(em)).map(factOf);
  const canConfirm = new Map<string, boolean>();
  for (const r of rows)
    canConfirm.set(
      r.id,
      !a.actingFor &&
        confirmRefusal({
          confirmer: a.userID,
          confirmation: confirmationFact(r),
          owners,
          excluded: excludedFor(r, nominations, ownerFacts, rootPath, now).excluded,
          now,
        }) === null,
    );
  const outside = rows.flatMap((r) => {
    const by = confirmationFact(r).confirmedBy;
    return by && !owners.has(by) ? [by] : [];
  });
  return { rows, canConfirm, ops: await opsNamesOf([...new Set(outside)]) };
}

/** A confirmation row on the wire. */
export function confirmationWire(
  r: ConfirmationRow,
  names: ReadonlyMap<string, string>,
  canConfirm: boolean,
  /** ACA-2885 s2: Ops operators who confirmed (not owners), by user id, with their Ops name. */
  ops: ReadonlyMap<string, string> = new Map(),
): DslConfirmationWire {
  const c = confirmationFact(r);
  const opsName = c.confirmedBy ? ops.get(c.confirmedBy) : undefined;
  return {
    id: c.id,
    subjectUserId: c.subject,
    subjectName: names.get(c.subject) ?? FALLBACK_NAME,
    grantorUserId: c.grantor,
    grantorName: names.get(c.grantor) ?? FALLBACK_NAME,
    via: c.via,
    nominationId: c.nominationId,
    status: c.status,
    createdAt: new Date(r.created_at).toISOString(),
    expiresAt: new Date(r.expires_at).toISOString(),
    confirmedByName: c.confirmedBy ? (opsName ?? names.get(c.confirmedBy) ?? FALLBACK_NAME) : null,
    confirmedAt: r.confirmed_at ? new Date(r.confirmed_at).toISOString() : null,
    confirmedByOps: opsName !== undefined,
    canConfirm,
  };
}

/** The ids a confirmation row names (for one identity read). */
export const confirmationUserIds = (r: ConfirmationRow): string[] => {
  const c = confirmationFact(r);
  return [c.subject, c.grantor, ...(c.confirmedBy ? [c.confirmedBy] : [])];
};

/**
 * Confirm a waiting `dsl` grant: an academy-wide owner (role `owner` on the root, in force), in
 * their own session, who is not the grantee, the giver nor whoever asked the grantee, nor (ACA-2894)
 * an owner one of them made in the last 90 days. A refusal is audited (`dsl_grant.confirm_refused`:
 * ids, the rule, the outcome). The grant
 * itself still waits for the giver (or the person accepting) to try again; it spends this once.
 */
export const confirmSafeguardingLeadGrant = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/iam/safeguarding-lead/confirmations/:confirmationId/confirm",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    confirmationId: string;
  }): Promise<DslConfirmationWire> =>
    guard(async () => {
      const a = tenantCaller();
      const id = fromPublicId("dslConfirmation", req.confirmationId);
      // Authorise before the helper (C-37): a replay never runs the callback. Who may confirm this
      // request (an academy-wide owner who is not in it) doesn't change once it is confirmed.
      const root = await tenancy.rootScope();
      requirePermission(a, "iam.grants.manage", root.path);
      refuseSupportSession(a);
      // ACA-2894: an owner made by someone in the grant in the last 90 days is not a different
      // owner (read once, outside the transactions; on unless the flag store says off).
      const selfMadeRule = await ownerRankOn();
      const asked = await withTenant(await getOrm(), a, async (em) => {
        const [cur] = await em.execute<ConfirmationRow[]>(
          `SELECT ${CONF_COLS} FROM dsl_grant_confirmations WHERE id = ?::uuid`,
          [id],
        );
        if (!cur) return null;
        const now = new Date();
        const { owners, ownerGrants } = await academyOwnership(em, root.path, now);
        const { excluded, selfMade } = excludedFor(
          cur,
          (await loadRows(em)).map(factOf),
          selfMadeRule ? ownerGrants : [],
          root.path,
          now,
        );
        const refusal = confirmerRefusal({ confirmer: a.userID, owners, excluded });
        return {
          refusal,
          selfMade: refusal === "excluded" && selfMade.has(a.userID),
          fact: confirmationFact(cur),
        };
      });
      if (!asked)
        throw coded.notFound(
          "iam_dsl_confirmation_not_found",
          "That confirmation request was not found",
        );
      if (asked.refusal) {
        // ACA-2894: every refusal is audited (ids, the rule and the outcome only).
        const rule = asked.selfMade ? SELF_MADE_OWNER_RULE : `confirmer_${asked.refusal}`;
        await recordAudit(a, a.tenantID, {
          action: "dsl_grant.confirm_refused",
          scopePath: root.path,
          target: { type: "dsl_grant_confirmation", id: asked.fact.id, label: DSL_ROLE },
          changes: [
            { field: "subjectUserId", after: asked.fact.subject, class: "internal" },
            { field: "grantorUserId", after: asked.fact.grantor, class: "internal" },
            { field: "rule", after: rule, class: "public" },
            { field: "outcome", after: "refused", class: "public" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        if (asked.selfMade)
          throw coded.permissionDenied(
            "iam_dsl_confirmer_self_made",
            "An owner made in the last 90 days by the person giving the role, the person getting it, or whoever asked them can't confirm it. Ask another owner.",
          );
        throw coded.permissionDenied(
          "iam_dsl_confirmer_not_allowed",
          "Only another academy owner can confirm this: not the person giving the role, the person getting it, or whoever asked them",
        );
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "confirmSafeguardingLeadGrant",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; inside, the row is read again under the lock and
          // anything that changed in between (confirmed, used, run out, the owner left) is closed.
          const now = new Date();
          const tenantUuid = fromPublicId("tenant", a.tenantID);
          const row = await withTenant(await getOrm(), a, async (em) => {
            await lockAcademy(em, tenantUuid);
            const [cur] = await em.execute<ConfirmationRow[]>(
              `SELECT ${CONF_COLS} FROM dsl_grant_confirmations WHERE id = ?::uuid FOR UPDATE`,
              [id],
            );
            const ownership = await academyOwnership(em, root.path, now);
            const changed =
              !cur ||
              confirmRefusal({
                confirmer: a.userID,
                confirmation: confirmationFact(cur),
                owners: ownership.owners,
                excluded: excludedFor(
                  cur,
                  (await loadRows(em)).map(factOf),
                  selfMadeRule ? ownership.ownerGrants : [],
                  root.path,
                  now,
                ).excluded,
                now,
              }) !== null;
            const [done] = changed
              ? []
              : await em.execute<ConfirmationRow[]>(
                  `UPDATE dsl_grant_confirmations
                      SET status = 'confirmed', confirmed_by = ?::uuid, confirmed_at = ?
                    WHERE id = ?::uuid AND status = 'requested'
                    RETURNING ${CONF_COLS}`,
                  [fromPublicId("user", a.userID), now, id],
                );
            if (!done)
              throw coded.failedPrecondition(
                "iam_dsl_confirmation_closed",
                "This confirmation request was already confirmed, used or ran out",
              );
            return done;
          });
          const c = confirmationFact(row);
          await recordAudit(a, a.tenantID, {
            action: "dsl_grant.confirmed",
            scopePath: root.path,
            target: { type: "dsl_grant_confirmation", id: c.id, label: DSL_ROLE },
            changes: [
              { field: "subjectUserId", after: c.subject, class: "internal" },
              { field: "grantorUserId", after: c.grantor, class: "internal" },
              { field: "via", after: c.via, class: "public" },
              { field: "rule", after: RECENT_NOMINATOR_RULE, class: "public" },
              { field: "outcome", after: "confirmed", class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          const names = await namesOf(confirmationUserIds(row));
          // The person who was refused hears it and tries again (the acceptance page, or the grant).
          await sendIntents(
            (r, o) => notifications.emitIntents(r, o),
            safeguardingLeadConfirmIntents({
              confirmationId: c.id,
              change: "confirmed",
              subjectName: names.get(c.subject) ?? FALLBACK_NAME,
              recipientUserIds: [toPublicId("user", row.requested_by)],
              forNominee: c.via === "nomination",
              at: now.toISOString(),
            }),
            "iam",
          );
          return confirmationWire(row, names, false);
        },
      );
    }),
);
