import {
  checkGuardianRemoval,
  CONSENT_KINDS,
  includesValue,
  isEmail,
  RELATIONSHIPS,
  validateCommunicationPrefs,
  type CommunicationPrefs,
  type Relationship,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { safety } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  guardianOrStaff,
  loadViewer,
  visibleAthlete,
} from "../../athletes/services/access.service";
import {
  identityOf,
  refuseStaffConsents,
  type GuardianDraftWire,
} from "../../athletes/actions/athletes.action";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  basisOf,
  CENTRE_KIND,
  isMirroredKind,
  mirrorDecision,
} from "../../athletes/actions/consent-mirror";
import {
  afterGuardianLinked,
  linkGuardian,
  liveAthlete,
  publishAthleteUpdated,
  renumber,
  resolveGuardian,
  toComm,
} from "../../athletes/services/core.service";
import { GuardianLinkRow } from "../../../database/entities/entities";
import { dropFromInvites, inviteGuardians } from "../../family_invites/actions/invites.action";
import { getOrm } from "../../../database/orm";
import { guardianViews, loadBundle } from "../../athletes/services/views.service";
import type { GuardianViewWire } from "../../people/functions/wire.function";
import { gate } from "../../people/functions/gate.function";
import { callerName } from "../../athletes/actions/caller-name";

/*
 * Guardian links: link / edit (staff: `guardians.manage`), unlink (never the last guardian of
 * a minor or the membership payer), communication preferences (the guardian for themselves, or
 * staff on a guardian's behalf) and consents (the guardian only, into the Consent Centre:
 * ACA-2584). Every write is audited.
 */

async function viewOf(
  tenantID: string,
  athleteId: string,
  userId: string,
): Promise<GuardianViewWire> {
  const orm = await getOrm();
  return withTenant(orm, { tenantID }, async (em) => {
    const b = await loadBundle(em, [athleteId]);
    const g = guardianViews(b, athleteId).find((x) => x.userId === userId);
    if (!g)
      throw coded.notFound(
        "people_guardian_not_linked_to_this_athlete",
        "guardian not linked to this athlete",
      );
    return g;
  });
}

export function checkLinkInput(input: {
  guardian: Omit<GuardianDraftWire, "relationship">;
  relationship: string;
  custodyNote?: string | null;
  communication?: { channels: string[]; language: string };
}) {
  const g = input.guardian;
  if (!g?.userId) {
    // A new guardian becomes an account: it needs a name and an address to invite.
    if (!g?.firstName?.trim() || !g.lastName?.trim())
      throw coded.invalidArgument(
        "people_new_guardian_needs_first",
        "A new guardian needs a first and last name",
      );
    if (!g.email?.trim() || !isEmail(g.email))
      throw coded.invalidArgument(
        "people_new_guardian_needs_valid",
        "A new guardian needs a valid email",
      );
  }
  if (!RELATIONSHIPS.includes(input.relationship as Relationship))
    throw coded.invalidArgument("people_choose_relationship", "choose a relationship");
  if ((input.custodyNote?.length ?? 0) > 300)
    throw coded.invalidArgument(
      "people_keep_custody_note_under_300",
      "keep the custody note under 300 characters",
    );
  if (input.communication) {
    const why = validateCommunicationPrefs(input.communication as CommunicationPrefs);
    if (why) throw coded.invalidArgument("people_invalid_argument", why);
  }
}

interface UpsertGuardianLinkRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  /** An existing guardian (`userId`) or a new one (name + email; an account is reused). */
  guardian: Omit<GuardianDraftWire, "relationship">;
  relationship: string;
  isPrimary?: boolean;
  order?: number;
  custodyNote?: string | null;
  /**
   * The academy's custody record (ACA-2776): false when this guardian holds no parental authority,
   * so they can't help the child back into their own login. Staff only; unchanged when absent.
   */
  parentalAuthority?: boolean;
  canPickUp?: boolean;
  communication?: { channels: string[]; language: string };
  /**
   * Refused (ACA-2584, CTO ruling FIG-88): staff never record a guardian's consent. Any value
   * answers `people_consent_staff_cannot_record`; put the signed paper form on file instead.
   */
  consents?: Record<string, boolean>;
}

/** `upsertGuardianLink` — link a guardian or edit an existing link. `guardians.manage`. */
export const upsertGuardianLink = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/athletes/:athleteId/guardians",
  },
  async (req: UpsertGuardianLinkRequest): Promise<GuardianViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      checkLinkInput(req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "upsertGuardianLink",
          key: req.idempotencyKey,
        },
        () => saveGuardianLinkAs(a, req),
      );
    }),
);

/**
 * Link a guardian or edit an existing link as the caller — the body of `upsertGuardianLink`,
 * shared with the guardian CSV import. Checks `guardians.manage` on the athlete; the caller
 * runs `checkLinkInput` first.
 */
export async function saveGuardianLinkAs(
  a: ReturnType<typeof tenantCaller>,
  req: Omit<UpsertGuardianLinkRequest, "idempotencyKey"> & { idempotencyKey: string },
  opts: { holdInvites?: boolean } = {},
): Promise<GuardianViewWire> {
  refuseStaffConsents([{ consents: req.consents }, req.guardian]);
  const orm = await getOrm();
  const athlete = await withTenant(orm, a, async (em) => {
    const v = await loadViewer(em, a);
    const { athlete: athleteInner3 } = await visibleAthlete(em, v, req.athleteId);
    if (!can(a, "guardians.manage", athleteInner3.scopePath))
      throw coded.permissionDenied(
        "people_your_role_cannot_manage_guardians",
        "your role can't manage guardians",
      );
    return athleteInner3;
  });
  const g = await resolveGuardian(
    a.tenantID,
    identityOf({ ...req.guardian, relationship: req.relationship }),
  );
  // Hotfix #6 (ACA-2584): the athlete's own login is never linked as their own guardian (the
  // guardian-first twin of `linkAthleteLogin`'s rule, the own-login invite's code): the child's
  // consents would then be decided by the child's own account. Read from the stored login, any
  // status or age.
  if (athlete.userId != null && athlete.userId === g.userId)
    throw coded.failedPrecondition(
      "people_own_login_not_a_guardian",
      "The athlete's own login can't be linked as their guardian",
    );
  const { before, isNew } = await withTenant(orm, a, async (em) => {
    const prev = await em.findOne(GuardianLinkRow, {
      athleteId: athlete.id as never,
      userId: g.userId as never,
    });
    // ACA-2769 b1: re-linking a guardian whose link here ended is treated as a new link: it is
    // made effective (or not) and invited again, never silently brought back.
    const wasEnded = prev?.status === "ended";
    const beforeInner2 = prev
      ? {
          relationship: prev.relationship,
          isPrimary: prev.isPrimary,
          parentalAuthority: prev.parentalAuthority,
        }
      : null;
    if (prev && req.isPrimary === false && prev.isPrimary) {
      const links = await em.find(GuardianLinkRow, { athleteId: athlete.id as never });
      if (links.length > 1) {
        prev.isPrimary = false;
        const next = links
          .filter((l) => l.userId !== g.userId)
          .sort((x, y) => x.order - y.order)[0]!;
        next.isPrimary = true;
        renumber(links);
      }
    }
    await linkGuardian(em, a.tenantID, athlete.id, g, {
      relationship: req.relationship as Relationship,
      isPrimary: req.isPrimary === false ? undefined : req.isPrimary,
      order: req.order,
      custodyNote: req.custodyNote === undefined ? undefined : req.custodyNote?.trim() || null,
      parentalAuthority:
        typeof req.parentalAuthority === "boolean" ? req.parentalAuthority : undefined,
      canPickUp: req.canPickUp,
      communication: req.communication as CommunicationPrefs | undefined,
    });
    await em.flush();
    return { before: beforeInner2, isNew: !prev || wasEnded };
  });
  // The link (its photo consent, above all) is part of the athlete snapshot: publish after commit.
  await publishAthleteUpdated(a.tenantID, athlete.id);
  if (isNew) {
    await afterGuardianLinked(a.tenantID, athlete.id, g.userId, "linked");
    await inviteGuardians(
      a.tenantID,
      athlete.id,
      { userId: a.userID, name: await callerName(a) },
      a,
      {
        hold: opts.holdInvites,
      },
    );
  }
  await recordAudit(a, a.tenantID, {
    action: "guardian_link.saved",
    scopePath: athlete.scopePath,
    target: {
      type: "guardian_link",
      id: `${athlete.id}:${g.userId}`,
      label: `${g.firstName} ${g.lastName}`,
      athleteId: athlete.id,
      // Guardian 360's History (12.28): the link also shows on the guardian's record.
      parent: { type: "guardian", id: g.userId },
    },
    changes: [
      {
        field: "relationship",
        before: before?.relationship,
        after: req.relationship,
        class: "public",
      },
      {
        field: "isPrimary",
        before: before?.isPrimary,
        after: req.isPrimary ?? before?.isPrimary ?? false,
        class: "public",
      },
      ...(req.custodyNote !== undefined
        ? [{ field: "custodyNote", after: req.custodyNote, class: "pii" }]
        : []),
      ...(typeof req.parentalAuthority === "boolean"
        ? [
            {
              field: "parentalAuthority",
              before: before?.parentalAuthority,
              after: req.parentalAuthority,
              class: "pii",
            },
          ]
        : []),
    ],
    idempotencyKey: req.idempotencyKey,
  });
  await liveAthlete(a.tenantID, athlete);
  return viewOf(a.tenantID, athlete.id, g.userId);
}

interface RemoveGuardianLinkRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  userId: string;
}

/** `removeGuardianLink` — failed_precondition for the last guardian of a minor or the payer. */
export const removeGuardianLink = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/people/athletes/:athleteId/guardians/:userId",
  },
  async (req: RemoveGuardianLinkRequest): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      fromPublicId("user", req.userId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeGuardianLink",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const athlete = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { athlete: athleteInner2 } = await visibleAthlete(em, v, req.athleteId);
            if (!can(a, "guardians.manage", athleteInner2.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_manage_guardians",
                "your role can't manage guardians",
              );
            const links = await em.find(GuardianLinkRow, { athleteId: athleteInner2.id as never });
            const why = checkGuardianRemoval({
              athlete: athleteInner2,
              links: links.map((l) => ({ userId: l.userId as never })),
              userId: req.userId,
              payerUserIds: athleteInner2.payerUserId ? [athleteInner2.payerUserId] : [],
              now: new Date(),
            });
            if (why) throw coded.failedPrecondition("people_failed_precondition", why);
            const gone = links.find((l) => l.userId === req.userId)!;
            em.remove(gone);
            await dropFromInvites(em, athleteInner2.id, req.userId);
            const rest = links.filter((l) => l !== gone);
            renumber(rest);
            await em.flush();
            return athleteInner2;
          });
          // Publish first: a throw in a later step must not skip it (the owed marker is the net).
          await publishAthleteUpdated(a.tenantID, athlete.id);
          await afterGuardianLinked(a.tenantID, athlete.id, req.userId, "unlinked");
          await recordAudit(a, a.tenantID, {
            action: "guardian_link.removed",
            scopePath: athlete.scopePath,
            target: {
              type: "guardian_link",
              id: `${athlete.id}:${req.userId}`,
              label: null,
              athleteId: athlete.id,
              parent: { type: "guardian", id: req.userId },
            },
            changes: [{ field: "userId", before: req.userId, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          await liveAthlete(a.tenantID, athlete);
          return { removed: true };
        },
      );
    }),
);

interface SetConsentsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  consents: Record<string, boolean>;
  /**
   * Refused for staff (ACA-2584): whose decision this is was the staff "on a guardian's behalf"
   * path. A guardian may omit it or name themselves.
   */
  guardianUserId?: string;
}

/**
 * The guardian's own decision on photo, emergency treatment (`medical`) and transport. ACA-2584
 * (CTO ruling, FIG-88): staff can NEVER record a consent as if the guardian gave it, so a staff
 * caller answers `people_consent_staff_cannot_record` (they put the guardian's signed paper form
 * on file through safety instead). The decision goes to the Consent Centre, the one store
 * (`safety.recordOwnConsents`, as the guardian themself), and the mirror follows at once. The
 * athlete's own login (linked as their own guardian) answers `people_only_athlete_s_guardians`
 * (hotfix #6); safety checks the same again.
 */
export const setConsents = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/athletes/:athleteId/consents",
  },
  async (req: SetConsentsRequest): Promise<GuardianViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const keys = Object.keys(req.consents);
      if (!keys.length)
        throw coded.invalidArgument("people_nothing_to_change", "nothing to change");
      const unknown = keys.find((k) => !includesValue(CONSENT_KINDS, k));
      if (unknown)
        throw coded.invalidArgument("people_unknown_consent", `unknown consent "${unknown}"`);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setConsents",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const athlete = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { athlete: athleteInner } = await visibleAthlete(em, v, req.athleteId);
            const as = guardianOrStaff(v, athleteInner, "guardians.manage", "record consent");
            // Hotfix #6 (ACA-2584, main's h5v rule): the athlete's own login never records their
            // consent as a guardian (a link to themself), whatever the status or age: from their
            // own record (v.selfAthleteId) or the stored login itself (archived, under 13).
            if (
              v.selfAthleteId === athleteInner.id ||
              (athleteInner.userId != null && athleteInner.userId === a.userID)
            )
              throw coded.permissionDenied(
                "people_only_athlete_s_guardians",
                "only the athlete's guardians can record consent",
              );
            if (as !== "guardian" || (req.guardianUserId && req.guardianUserId !== a.userID))
              throw coded.permissionDenied(
                "people_consent_staff_cannot_record",
                "Staff can't record a guardian's consent. Upload the guardian's signed paper form instead.",
              );
            return athleteInner;
          });
          const decisions = CONSENT_KINDS.flatMap((k) => {
            const granted = req.consents[k];
            return typeof granted === "boolean" ? [{ kind: CENTRE_KIND[k], granted }] : [];
          });
          // The guardian's own decision, recorded by the Consent Centre as theirs (the caller).
          const out = await safety.recordOwnConsents({ athleteId: athlete.id, decisions });
          await withTenant(orm, a, async (em) => {
            for (const s of out.states)
              if (isMirroredKind(s.kind) && s.at)
                await mirrorDecision(em, a.tenantID, athlete.id, s.kind, {
                  granted: s.inForce,
                  inForceUntil: s.inForceUntil,
                  basis: basisOf(s.basis),
                  decidedAt: s.at,
                  decisionsThrough: s.decisionsThrough ?? s.at,
                  resolvedAt: s.resolvedAt,
                  // Whose own decision stands (another guardian's no stays theirs, R3).
                  byUser: s.byUser,
                  unattributed: s.unattributed,
                  pendingPaper: s.pendingPaper,
                });
          });
          // The mirror holds the answer now, so the Consent Centre may tell its consumers
          // (community, people's own mirror sees nothing new), then the snapshot follows.
          await safety.announceConsents({
            athleteId: athlete.id,
            kinds: decisions.map((d) => d.kind),
          });
          // Consent is the most sensitive field: published before anything else can fail.
          await publishAthleteUpdated(a.tenantID, athlete.id);
          await liveAthlete(a.tenantID, athlete);
          return viewOf(a.tenantID, athlete.id, a.userID);
        },
      );
    }),
);

interface SetPreferencesRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  communication: { channels: string[]; language: string };
  guardianUserId?: string;
}

/** Communication channels + language for one guardian ↔ athlete link. */
export const setGuardianPreferences = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/athletes/:athleteId/preferences",
  },
  async (req: SetPreferencesRequest): Promise<GuardianViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      const why = validateCommunicationPrefs(req.communication as CommunicationPrefs);
      if (why) throw coded.invalidArgument("people_invalid_argument", why);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setGuardianPreferences",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { athlete, target, before } = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { athlete: athleteRow } = await visibleAthlete(em, v, req.athleteId);
            const as = guardianOrStaff(
              v,
              athleteRow,
              "guardians.manage",
              "change contact preferences",
            );
            const targetId =
              as === "guardian" ? (req.guardianUserId ?? a.userID) : req.guardianUserId;
            if (as === "guardian" && targetId !== a.userID)
              throw coded.permissionDenied(
                "people_guardians_change_their_own_preferences_only",
                "guardians change their own preferences only",
              );
            if (!targetId)
              throw coded.invalidArgument("people_choose_guardian", "choose a guardian");
            const link = await em.findOne(GuardianLinkRow, {
              athleteId: athleteRow.id as never,
              userId: targetId as never,
            });
            if (!link)
              throw coded.notFound(
                "people_guardian_not_linked_to_this_athlete",
                "guardian not linked to this athlete",
              );
            const previousComm = { ...link.communication };
            link.communication = toComm(req.communication as CommunicationPrefs);
            link.updatedAt = new Date();
            await em.flush();
            return { athlete: athleteRow, target: targetId, before: previousComm };
          });
          await recordAudit(a, a.tenantID, {
            action: "guardian_link.saved",
            scopePath: athlete.scopePath,
            target: {
              type: "guardian_link",
              id: `${athlete.id}:${target}`,
              label: null,
              athleteId: athlete.id,
              parent: { type: "guardian", id: target },
            },
            changes: [
              { field: "communication", before, after: req.communication, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await liveAthlete(a.tenantID, athlete);
          return viewOf(a.tenantID, athlete.id, target);
        },
      );
    }),
);
