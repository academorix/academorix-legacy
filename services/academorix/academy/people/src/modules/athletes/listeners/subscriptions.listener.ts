import { withCardValues, type SportKey } from "@academorix/domain";
import { toPublicId, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { accounts as identity } from "~encore/clients";

import {
  invoiceIssuedForRegistration,
  type InvoiceIssuedForRegistrationV1,
} from "../../../../../../money/commerce/src/infra/topics";
import {
  emailVerified,
  type EmailVerifiedV1,
} from "../../../../../../../platform/identity/accounts/src/infra/topics";
import { cardUpdated, type CardUpdatedV1 } from "../../../../../../coaching/player-development/src/infra/topics";
import {
  medicalStatusChanged,
  type MedicalStatusChangedV1,
} from "../../../../../../care/medical/src/infra/topics";
import {
  trialSessionChanged,
  type TrialSessionChangedV1,
} from "../../../../../../operations/scheduling/src/infra/topics";
import {
  scopeChanged,
  type ScopeChangedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import {
  afterGuardianLinked,
  liveAthlete,
  publishAthleteUpdated,
  rememberRoot,
} from "../services/core.service";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../../platform/live/src/infra/topics";
import {
  AthleteRow,
  EnrollmentRow,
  GuardianLinkRow,
  OfferRow,
  RegistrationRow,
  WaitlistEntryRow,
} from "../../../database/entities/entities";
import { applyTrialSession } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import { rebaseParams, rebaseSql } from "#lib/ltree";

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
  "trial_slots",
  "trial_candidates",
] as const;

/**
 * `scope-changed`: a move rewrites every scope_path under the old path (and the team read
 * model's branch paths); the root node is remembered for rows with no team.
 */
export async function onScopeChanged(msg: ScopeChangedV1): Promise<void> {
  if (!msg.path.includes(".") && msg.kind !== "archived")
    await rememberRoot(msg.tenantId, msg.scopeId, msg.path);
  if (msg.kind !== "moved" || !msg.oldPath) return;
  const orm = await getOrm();
  let moved: string[] = [];
  await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    // Lock the athletes first, in uuid order (see lockAthletesInOrder): link writers lock their
    // athlete row, so an unordered bulk UPDATE could deadlock with them.
    await em.execute(
      `SELECT id FROM athletes
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND scope_path <@ ?::ltree
        ORDER BY id FOR UPDATE`,
      [msg.oldPath],
    );
    for (const t of SCOPED_TABLES) {
      const rows = (await em.execute(
        `UPDATE ${t} SET scope_path = ${rebaseSql("scope_path")}
          WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND scope_path <@ ?::ltree
          ${t === "athletes" ? "RETURNING id" : ""}`,
        [...rebaseParams(msg.oldPath!, msg.path), msg.oldPath],
      )) as { id: string }[];
      if (t === "athletes") moved = rows.map((r) => toPublicId("athlete", r.id) as string);
    }
    await em.execute(
      `UPDATE team_refs SET branch_path = (${rebaseSql("branch_path::ltree")})::text
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND branch_path::ltree <@ ?::ltree`,
      [...rebaseParams(msg.oldPath!, msg.path), msg.oldPath],
    );
  });
  // The scope path is part of the athlete snapshot: tell the subscribers, after commit.
  for (const athleteId of moved) await publishAthleteUpdated(msg.tenantId, athleteId);
}

export const _scopeChanges = new Subscription(scopeChanged, "people-follow-scopes", {
  handler: onScopeChanged,
});

/**
 * `commerce.invoice-issued-for-registration`: the first invoice of a placement. An offer keeps
 * its id + pay link (the family's "Pay now"); a registration's result keeps the invoice id.
 * Idempotent: redelivery writes the same values.
 */
export async function onRegistrationInvoiced(msg: InvoiceIssuedForRegistrationV1): Promise<void> {
  if (msg.version !== 1 || !msg.sourceId) return;
  if (msg.source !== "offer" && msg.source !== "registration") return;
  const orm = await getOrm();
  await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    if (msg.source === "offer") {
      const o = await em.findOne(
        OfferRow,
        { id: msg.sourceId as never },
        { filters: { scope: false } },
      );
      if (!o) return;
      o.invoiceId = msg.invoiceId as never;
      o.payLink = {
        invoiceId: msg.invoiceId,
        number: msg.number,
        amountDue: { ...msg.amountDue },
        status: msg.status,
        path: msg.payPath,
      };
    } else {
      const r = await em.findOne(
        RegistrationRow,
        { id: msg.sourceId as never },
        { filters: { scope: false } },
      );
      if (!r) return;
      r.result = {
        athleteId: r.result?.athleteId ?? msg.athleteId,
        teamId: r.result?.teamId ?? null,
        enrollmentId: r.result?.enrollmentId ?? null,
        waitlistEntryId: r.result?.waitlistEntryId ?? null,
        invoiceId: msg.invoiceId,
      };
    }
    await em.flush();
  });
}

export const _registrationInvoices = new Subscription(
  invoiceIssuedForRegistration,
  "people-registration-invoices",
  { handler: onRegistrationInvoiced },
);

/** `scheduling.trial-session-changed` → the CRM's trial-session read model. */
export async function onTrialSessionChanged(msg: TrialSessionChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  await applyTrialSession(msg.tenantId, msg.session);
}

/**
 * `development.card-updated` → the placement's `attributes` (development is the one writer of a
 * rating; people only mirrors the whole card for the athlete page / squads).
 */
export async function onCardUpdated(msg: CardUpdatedV1): Promise<void> {
  if (msg.version !== 1) return;
  const changed = await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const e = await em.findOne(
      EnrollmentRow,
      { id: msg.enrollmentId as never },
      { filters: { scope: false } },
    );
    if (!e) return null;
    // The card owns the coded values; the academy's custom fields stay (row 2.52b).
    e.attributes = withCardValues(e.sportKey as SportKey, e.attributes, msg.values);
    e.updatedAt = new Date();
    await em.flush();
    return e;
  });
  if (changed)
    await announce(
      recordChanged.publish(
        recordChange(msg.tenantId, changed.scopePath, "enrollment", changed.id, "update"),
      ),
    );
}

/** `medical.medical-status-changed` → the athlete's clearance for eligibility. */
export async function onMedicalStatus(msg: MedicalStatusChangedV1): Promise<void> {
  const athlete = await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const x = await em.findOne(
      AthleteRow,
      { id: msg.athleteId as never },
      { filters: { scope: false } },
    );
    if (!x) return null;
    if (x.medicalClearance === msg.clearance) return null;
    x.medicalClearance = msg.clearance;
    await em.flush();
    return x;
  });
  // Live: status words only reach the client through people's read checks.
  if (athlete) await liveAthlete(msg.tenantId, athlete);
}

export const _trialSessions = new Subscription(trialSessionChanged, "people-trial-sessions", {
  handler: onTrialSessionChanged,
});
export const _cards = new Subscription(cardUpdated, "people-card-mirror", {
  handler: onCardUpdated,
});
export const _medical = new Subscription(medicalStatusChanged, "people-medical-clearance", {
  handler: onMedicalStatus,
});

/**
 * The guardian proved their address: `pending_confirmation` links (the family's own request)
 * and active ones held back by a pending membership become effective. A `pending_claim` link
 * (a staff-typed address) is untouched — it needs the invite accepted (spec 052, invites.ts).
 */
export async function onEmailVerified(msg: EmailVerifiedV1): Promise<void> {
  if (msg.version !== 1) {
    warn("email-verified: unknown version, skipped", { version: msg.version });
    return;
  }
  const orm = await getOrm();
  const { links, waiting } = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => ({
    links: await em.find(GuardianLinkRow, {
      userId: msg.userId as never,
      status: { $in: ["pending_confirmation", "active"] },
    }),
    waiting: await em.count(WaitlistEntryRow, {
      guardianUserId: msg.userId as never,
      status: { $in: ["waiting", "offered"] },
    }),
  }));
  // Only a person with a child (linked or waitlisted) here is admitted. A verified user with
  // none holds a dead pending row: delete it so the identity reconcile stops republishing it.
  if (!links.length && !waiting) {
    await identity.removePendingMembership({
      userId: msg.userId,
      tenantId: msg.tenantId,
    });
    return;
  }
  let admitted = true;
  for (const l of links)
    admitted =
      (await afterGuardianLinked(msg.tenantId, l.athleteId, msg.userId, "linked")) && admitted;
  // Throw so Pub/Sub redelivers: the user is verified, so an inactive membership is an error.
  if (!admitted) throw new Error("email-verified: membership not active, retrying");
  if (!links.length && waiting)
    await identity.addMembership({
      userId: msg.userId,
      tenantId: msg.tenantId,
      personas: ["family"],
    });
}

export const _emailVerified = new Subscription(emailVerified, "people-guardian-verified", {
  handler: onEmailVerified,
});
