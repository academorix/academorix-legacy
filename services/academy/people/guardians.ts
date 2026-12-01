import {
  checkGuardianRemoval,
  CONSENT_KINDS,
  isEmail,
  RELATIONSHIPS,
  validateCommunicationPrefs,
  type CommunicationPrefs,
  type ConsentKind,
  type Relationship,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { ADULT_DECIDES_CONSENT, guardianDecidesConsent } from "../../lib/adult-consent";
import { can, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { guardianOrStaff, loadViewer, visibleAthlete } from "./access";
import { identityOf, type GuardianDraftWire } from "./athletes";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  actorOf,
  afterGuardianLinked,
  consentsFrom,
  linkGuardian,
  liveAthlete,
  publishAthleteUpdated,
  renumber,
  resolveGuardian,
  toComm,
} from "./core";
import { GuardianLinkRow } from "./entities";
import { dropFromInvites, inviteGuardians } from "./invites";
import { getOrm } from "./orm";
import { guardianViews, loadBundle } from "./views";
import type { GuardianViewWire } from "./wire";

/*
 * Guardian links: link / edit (staff: `guardians.manage`), unlink (never the last guardian of
 * a minor or the membership payer), consents and communication preferences (the guardian for
 * themselves, or staff on a guardian's behalf). Every write is audited.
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
  canPickUp?: boolean;
  communication?: { channels: string[]; language: string };
  consents?: Record<string, boolean>;
}

/** `upsertGuardianLink` — link a guardian or edit an existing link. `guardians.manage`. */
export const upsertGuardianLink = api(
  { expose: true, auth: true, method: "PUT", path: "/people/athletes/:athleteId/guardians" },
  async (req: UpsertGuardianLinkRequest): Promise<GuardianViewWire> =>
    guard(async () => {
      const a = tenantCaller();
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
  const orm = await getOrm();
  // h5: staff linking a guardian to their OWN athlete record (an athlete who is also staff) record
  // no consent ticks on it: a staff grant never lets an athlete decide their own consent.
  let ownRecord = false;
  const athlete = await withTenant(orm, a, async (em) => {
    const v = await loadViewer(em, a);
    const { athlete: athleteInner3 } = await visibleAthlete(em, v, req.athleteId);
    if (!can(a, "guardians.manage", athleteInner3.scopePath))
      throw coded.permissionDenied(
        "people_your_role_cannot_manage_guardians",
        "your role can't manage guardians",
      );
    ownRecord =
      v.selfAthleteId === athleteInner3.id ||
      (athleteInner3.userId != null && athleteInner3.userId === a.userID);
    return athleteInner3;
  });
  const g = await resolveGuardian(
    a.tenantID,
    identityOf({ ...req.guardian, relationship: req.relationship }),
  );
  const { before, isNew } = await withTenant(orm, a, async (em) => {
    const prev = await em.findOne(GuardianLinkRow, {
      athleteId: athlete.id as never,
      userId: g.userId as never,
    });
    const beforeInner2 = prev
      ? { relationship: prev.relationship, isPrimary: prev.isPrimary }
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
    await linkGuardian(
      em,
      a.tenantID,
      athlete.id,
      g,
      {
        relationship: req.relationship as Relationship,
        isPrimary: req.isPrimary === false ? undefined : req.isPrimary,
        order: req.order,
        custodyNote: req.custodyNote === undefined ? undefined : req.custodyNote?.trim() || null,
        canPickUp: req.canPickUp,
        communication: req.communication as CommunicationPrefs | undefined,
        consents: req.consents as Partial<Record<ConsentKind, boolean>>,
        // R6: from 18 (or unknown age) the link's consent ticks are not recorded; h5: nor on the
        // caller's own athlete record (no birth date passed = no ticks, fails closed).
        // h5v: nor on a link whose guardian is the athlete's own login.
        athleteDateOfBirth:
          ownRecord || (athlete.userId != null && athlete.userId === g.userId)
            ? null
            : athlete.dateOfBirth,
      },
      actorOf(a),
    );
    await em.flush();
    return { before: beforeInner2, isNew: !prev };
  });
  // The link (its photo consent, above all) is part of the athlete snapshot: publish after commit.
  await publishAthleteUpdated(a.tenantID, athlete.id);
  if (isNew) {
    await afterGuardianLinked(a.tenantID, athlete.id, g.userId, "linked");
    await inviteGuardians(a.tenantID, athlete.id, { userId: a.userID, name: a.displayName }, a, {
      hold: opts.holdInvites,
    });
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
    auth: true,
    method: "DELETE",
    path: "/people/athletes/:athleteId/guardians/:userId",
  },
  async (req: RemoveGuardianLinkRequest): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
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
  /** Staff: whose decision this is. Guardians: omitted (or themselves). */
  guardianUserId?: string;
}

/**
 * Guardians record their own decision; staff record one on a guardian's behalf. R6 (ACA-2584, CTO
 * ruling FIG-88, 28 Nov; main hotfix 1 Dec): from the athlete's 18th birthday neither takes a new
 * decision on any kind (`people_adult_decides_consent`), nor for an athlete with no readable birth
 * date (fails closed); only the athlete decides. Decisions already on record are not changed.
 */
export const setConsents = api(
  { expose: true, auth: true, method: "PUT", path: "/people/athletes/:athleteId/consents" },
  async (req: SetConsentsRequest): Promise<GuardianViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const keys = Object.keys(req.consents);
      if (!keys.length)
        throw coded.invalidArgument("people_nothing_to_change", "nothing to change");
      const unknown = keys.find((k) => !CONSENT_KINDS.includes(k as ConsentKind));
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
          const { athlete, target, before, after } = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { athlete: athleteInner } = await visibleAthlete(em, v, req.athleteId);
            const as = guardianOrStaff(v, athleteInner, "guardians.manage", "record consent");
            // R6: a guardian's decision (theirs, or staff recording it for them) never counts for
            // an athlete of 18 or over, or of unknown age. After the access check, so another
            // family's athlete still answers as before.
            if (!guardianDecidesConsent(athleteInner.dateOfBirth))
              throw coded.failedPrecondition("people_adult_decides_consent", ADULT_DECIDES_CONSENT);
            // h5: a staff grant never lets a child record a guardian's consent on their own record
            // (an athlete who is also staff, e.g. a 17-year-old assistant coach). h5v: nor does a
            // guardian link to themself, and no one records it as the athlete's own login's.
            const ownLogin = athleteInner.userId ?? null;
            if (
              v.selfAthleteId === athleteInner.id ||
              (ownLogin !== null &&
                (ownLogin === a.userID || (as === "staff" && req.guardianUserId === ownLogin)))
            )
              throw coded.permissionDenied(
                "people_only_athlete_s_guardians",
                "only the athlete's guardians or other staff can record consent",
              );
            const targetInner =
              as === "guardian" ? (req.guardianUserId ?? a.userID) : req.guardianUserId;
            if (as === "guardian" && targetInner !== a.userID)
              throw coded.permissionDenied(
                "people_guardians_record_their_own_consent_only",
                "guardians record their own consent only",
              );
            if (!targetInner)
              throw coded.invalidArgument(
                "people_choose_which_guardian_gave_this_consent",
                "choose which guardian gave this consent",
              );
            const link = await em.findOne(GuardianLinkRow, {
              athleteId: athleteInner.id as never,
              userId: targetInner as never,
            });
            if (!link)
              throw coded.notFound(
                "people_guardian_not_linked_to_this_athlete",
                "guardian not linked to this athlete",
              );
            const beforeInner = { ...link.consents };
            const next = consentsFrom(
              req.consents as Partial<Record<ConsentKind, boolean>>,
              actorOf(a),
              link,
            );
            link.consents = next.consents;
            link.consentLog = next.consentLog;
            link.updatedAt = new Date();
            await em.flush();
            return {
              athlete: athleteInner,
              target: targetInner,
              before: beforeInner,
              after: { ...next.consents },
            };
          });
          // Publish first (consent is the most sensitive field): an audit failure must not skip it.
          await publishAthleteUpdated(a.tenantID, athlete.id);
          await recordAudit(a, a.tenantID, {
            action: "consent.changed",
            scopePath: athlete.scopePath,
            target: {
              type: "consent",
              id: `${athlete.id}:${target}`,
              label: null,
              athleteId: athlete.id,
              parent: { type: "guardian", id: target },
            },
            changes: CONSENT_KINDS.filter((k) => before[k] !== after[k]).map((k) => ({
              field: k,
              before: before[k] ?? false,
              after: after[k],
              class: "public",
            })),
            idempotencyKey: req.idempotencyKey,
          });
          await liveAthlete(a.tenantID, athlete);
          return viewOf(a.tenantID, athlete.id, target);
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
  { expose: true, auth: true, method: "PUT", path: "/people/athletes/:athleteId/preferences" },
  async (req: SetPreferencesRequest): Promise<GuardianViewWire> =>
    guard(async () => {
      const a = tenantCaller();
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
