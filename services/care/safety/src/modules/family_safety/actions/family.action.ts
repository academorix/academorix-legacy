import {
  CONSENT_CENTER_KINDS,
  CONSENT_NOT_FOR_ADULT_ATHLETE,
  acknowledge,
  autonomyFor,
  checkSignOff,
  confirmsPaper,
  consentInForceWindow,
  consentTextVersion,
  generatePickupCode,
  isConsentCenterKind,
  guardianAccessView,
  ownLatestDecision,
  pickupCodeState,
  selfMayDecideConsentKind,
  supersededGuardianDecision,
  summarizeAccess,
  validatePickupAuthorisation,
  type AccessLogEntry,
  type ConsentCenterKind,
  type EmergencyBroadcast,
} from "@academorix/domain";
import { fromPublicId, newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { files, people as peopleService } from "~encore/clients";
import { api, type Header, type Query } from "encore.dev/api";

import { warn } from "encore.dev/log";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { readOnlyError } from "#lib/read-only";
import { recordAudit } from "../../safety/functions/audit-publish.function";
import { consentChangeDetails } from "../../safety/functions/consent-audit";
import { visibleKindsFor } from "../../safety/listeners/consent-features.listener";
import { consentChanged } from "../../../infra/topics";
import { idempotencyStore } from "../../../infra/cache";
import {
  ageOf,
  athleteOr404,
  athletesById,
  childIdsOf,
  coachesAthlete,
  fullName,
  guardiansOf,
  hashCode,
  isConsole,
  isGuardianOf,
  iso,
  loadSettings,
  primaryRole,
  recordAccess,
  regionPolicy,
  rememberCaller,
  rememberTenant,
  requireConsentDecider,
  requireGuardian,
  selfAthleteOf,
  teamIdsOfAthletes,
  type Caller,
  type Em,
} from "../../read_model/services/core.service";
import {
  AccessRow,
  AthleteRow,
  AuthorisationRow,
  BroadcastRow,
  CodeRow,
  ConsentRow,
  IncidentRow,
  PickupEventRow,
  RecipientRow,
  type Incident,
} from "../../../database/entities/entities";
import { unversionedPhotoPolicy } from "../../safety_admin/services/consent-policy.service";
import { lockAthlete } from "../../read_model/actions/internal.action";
import { getOrm } from "../../../database/orm";
import {
  alertView,
  codeView,
  consentEntries,
  consentEntriesFor,
  consentSet,
  consentView,
  photoInForce,
  latestConsent,
  incidentView,
  personView,
  pickupEventView,
  pickupList,
  todaysSessions,
  toDomainCode,
  trackerView,
} from "../../read_model/functions/views.function";
import type {
  AccessLogWire,
  ConsentCenterWire,
  EmergencyAlertWire,
  FamilySafetyWire,
  IncidentWire,
  PickupCodeWire,
  PickupOverviewWire,
  PickupPersonWire,
  SessionTrackerWire,
} from "../../safety/functions/wire.function";
import { gate } from "../../safety/functions/gate";
import { callerName } from "../../safety/functions/caller-name";

/*
 * Family endpoints. A guardian reads and manages only their own children (another family's
 * child is `not_found`); an athlete with a login reads their own tracker and incidents.
 */

const MAX_PICKUP_PEOPLE = 10;

const write = <T>(a: Caller, op: string, key: string | undefined, fn: (em: Em) => Promise<T>) =>
  idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op, key },
    async () => {
      // Committed before the write's transaction opens (core.ts `rememberTenant`).
      await rememberTenant(a.tenantID);
      return withTenant(await getOrm(), a, fn);
    },
  );

const read = async <T>(a: Caller, fn: (em: Em) => Promise<T>) => withTenant(await getOrm(), a, fn);

// --- overview -----------------------------------------------------------------------------------

/**
 * The family's safety home. Its own cards (each child, autonomy, team photos) are the family's;
 * each module's part is filled only while that module is on for the caller (ACA-2630): the
 * tracker and live codes are `pickup`'s, the incidents to sign `incidents`', the open alerts
 * `emergency`'s. A module switched off answers its part empty (no session, nothing counted), the
 * same as a quiet day, so the home never shows what the module's own endpoints refuse.
 */
export const familySafety = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/family",
  },
  async (): Promise<FamilySafetyWire> =>
    guard(async () => {
      const a = tenantCaller();
      const [pickupOn, incidentsOn, emergencyOn] = await Promise.all([
        gate.moduleOn("pickup", a.tenantID),
        gate.moduleOn("incidents", a.tenantID),
        gate.moduleOn("emergency", a.tenantID),
      ]);
      const teams = pickupOn
        ? await read(a, async (em) => teamIdsOfAthletes(em, [...(await childIdsOf(em, a.userID))]))
        : [];
      const sessions = pickupOn ? await todaysSessions(teams) : [];
      return read(a, async (em) => {
        const kids = [
          ...(await athletesById(em, [...(await childIdsOf(em, a.userID))])).values(),
        ].sort((x, y) => x.firstName.localeCompare(y.firstName));
        const settings = await loadSettings(em, a.tenantID);
        const photoPolicy = await unversionedPhotoPolicy(a.tenantID);
        const entries = await consentEntries(
          em,
          kids.map((k) => k.id),
        );
        const now = new Date();
        const children = [];
        for (const k of kids) {
          // Pickup off: no code is read and no session was, so the tracker answers as on a day
          // without a session and no code counts.
          const codes = pickupOn ? await em.find(CodeRow, { athleteId: k.id as never }) : [];
          children.push({
            athleteId: k.id,
            name: fullName(k),
            // ACA-3954 (CTO ruling 3 Dec): the family's child card shows the character or
            // initials, never a realistic photo.
            photoUrl: null,
            age: ageOf(k),
            autonomy: autonomyFor(k.dateOfBirth, regionPolicy(settings), now),
            tracker: await trackerView(em, k.id, fullName(k), sessions),
            liveCodes: codes.filter((c) => pickupCodeState(toDomainCode(c, null), now) === "live")
              .length,
            incidentsAwaitingSignOff: incidentsOn
              ? await em.count(IncidentRow, {
                  athleteId: k.id as never,
                  status: "awaiting_sign_off",
                })
              : 0,
            inTeamPhotos: photoInForce(entries, k.id, photoPolicy),
          });
        }
        // Only alerts this person was handed (their own `notified_at`): a recipient still waiting in
        // a long hand-off doesn't see it yet. Not answered yet: no ack, or only staff's "reached
        // another way" (ACA-2251), which is not the family's own answer (`myAck` reads null for it
        // too). An $or, never `<> 'reached'` alone: the status is NULL for the unanswered and a NULL
        // comparison would drop them.
        const pending = emergencyOn
          ? await em.find(RecipientRow, {
              userId: a.userID as never,
              $or: [{ ackAt: null }, { ackStatus: "reached" }],
              notifiedAt: { $ne: null },
            })
          : [];
        const open = pending.length
          ? await em.count(BroadcastRow, {
              id: { $in: pending.map((p) => p.broadcastId) as never[] },
              closedAt: null,
              notifiedAt: { $ne: null },
            })
          : 0;
        return { children, openAlerts: open };
      });
    }),
);

// --- pickup -------------------------------------------------------------------------------------

async function overview(em: Em, a: Caller, athleteId: string): Promise<PickupOverviewWire> {
  const x = await requireGuardian(em, a, athleteId);
  const people = await pickupList(em, athleteId);
  const byId = new Map(people.map((p) => [p.id as string, p.name]));
  const codes = await em.find(
    CodeRow,
    { athleteId: athleteId as never },
    { orderBy: { issuedAt: "desc" }, limit: 10 },
  );
  const history = await em.find(
    PickupEventRow,
    { athleteId: athleteId as never },
    { orderBy: { at: "desc" }, limit: 50 },
  );
  const settings = await loadSettings(em, a.tenantID);
  return {
    athleteId,
    athleteName: fullName(x),
    people: people.map(personView),
    codes: codes.map((c) =>
      codeView(c, c.authorisationId ? (byId.get(c.authorisationId) ?? null) : null),
    ),
    history: history.map(pickupEventView),
    policy: settings.pickupPolicy,
  };
}

export const pickupOverview = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/pickup-overview/:athleteId",
    sensitive: true,
  },
  async ({ athleteId }: { athleteId: string }): Promise<PickupOverviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
      return read(a, (em) => overview(em, a, athleteId));
    }),
);

interface SavePickupPersonRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  /** Omit to add a new person. */
  id?: string;
  name: string;
  relationship: string;
  phone: string | null;
  photoRef: string | null;
  validFrom: string;
  validUntil: string | null;
  days: number[] | null;
}

/**
 * An uploaded photo (a `pickup_photo` file id) is attached to the pickup person, readable by the
 * child's guardians; the gate reads it through `pickupPersonPhoto`. A device URI from an older
 * app build stays a reference only (no file to attach).
 */
async function attachPhoto(em: Em, athleteId: string, ownerId: string, photoRef: string | null) {
  if (!photoRef || !tryFromPublicId("file", photoRef)) return;
  const { files: found } = await files.fileInfo({ fileIds: [photoRef] });
  if (found[0]?.purpose !== "pickup_photo")
    throw coded.invalidArgument(
      "safety_pickup_photo_must_be_uploaded",
      "A pickup photo must be uploaded as a pickup photo",
    );
  const readers = (await guardiansOf(em, [athleteId])).get(athleteId) ?? [];
  await files.attachFiles({ fileIds: [photoRef], ownerId, readers });
}

export const savePickupPerson = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/safety/pickup-people",
    // A guardian naming who may collect their own child (`requireGuardian`), owner decision
    // 2026-11-14; staff pickup rules (`savePickupPolicy`) stay refused while paused.
    tags: ["safety-always"],
  },
  async (req: SavePickupPersonRequest): Promise<PickupPersonWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
      return write(a, "savePickupPerson", req.idempotencyKey, async (em) => {
        // ACA-2769 d1v: the athlete's lock first, as issuePickupCode and the guardian-link writers
        // take it, so an unlink in flight finishes (and suspends the people this guardian added)
        // before this reads the link; then people decides, not safety's copy: only a guardian who
        // may collect the child themself names or edits who else may.
        fromPublicId("athlete", req.athleteId);
        await lockAthlete(em, req.athleteId);
        const x = await requireGuardian(em, a, req.athleteId);
        await requireCollectingInPeople(req.athleteId, a.userID);
        await rememberCaller(em, a, "guardian");
        const draft = {
          name: req.name.trim(),
          relationship: req.relationship as never,
          phone: req.phone?.trim() || null,
          validFrom: req.validFrom,
          validUntil: req.validUntil,
          days: req.days as never,
        };
        const why = validatePickupAuthorisation(draft);
        if (why) throw coded.invalidArgument("safety_invalid_argument", why);
        if (req.photoRef && /^https?:/i.test(req.photoRef))
          throw coded.invalidArgument(
            "safety_pickup_photo_is_uploaded",
            "A pickup photo is an uploaded file, never a link",
          );
        if (req.id) {
          fromPublicId("pickupAuthorisation", req.id);
          const cur = await em.findOne(AuthorisationRow, {
            id: req.id as never,
            athleteId: req.athleteId as never,
            revokedAt: null,
          });
          if (!cur)
            throw coded.notFound("safety_pickup_person_not_found", "pickup person not found");
          if (cur.isGuardian)
            throw coded.failedPrecondition(
              "safety_guardians_are_managed_on_family",
              "Guardians are managed on the family record",
            );
          // ACA-2769: a person suspended because the guardian who added them lost their link is
          // back on the list only when a remaining guardian saves them again (this step), audited
          // with ids only. ACA-2769 d1v: whoever saves a person takes them over (becomes the
          // adder): the person then stands on the saver's word, which the gate checks in people
          // (a person whose adder may no longer collect is refused there).
          const reconfirmed = cur.suspendedAt != null;
          const before = {
            name: cur.name,
            relationship: cur.relationship,
            validUntil: cur.validUntil,
          };
          if (req.photoRef !== cur.photoRef) await attachPhoto(em, x.id, cur.id, req.photoRef);
          Object.assign(cur, {
            ...draft,
            days: req.days,
            photoRef: req.photoRef,
            addedBy: a.userID as never,
            ...(reconfirmed ? { suspendedAt: null } : {}),
          });
          if (reconfirmed)
            await recordAudit(a, a.tenantID, {
              action: "pickup_person.reconfirmed",
              scopePath: x.scopePath,
              target: { type: "pickup_person", id: cur.id, label: null, athleteId: x.id },
              idempotencyKey: req.idempotencyKey,
            });
          await recordAudit(a, a.tenantID, {
            action: "pickup_person.saved",
            scopePath: x.scopePath,
            target: { type: "pickup_person", id: cur.id, label: cur.name, athleteId: x.id },
            changes: [
              { field: "name", before: before.name, after: cur.name, class: "pii" },
              {
                field: "relationship",
                before: before.relationship,
                after: cur.relationship,
                class: "internal",
              },
              {
                field: "validUntil",
                before: before.validUntil,
                after: cur.validUntil,
                class: "internal",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return personView(cur);
        }
        const count = await em.count(AuthorisationRow, {
          athleteId: req.athleteId as never,
          revokedAt: null,
        });
        if (count >= MAX_PICKUP_PEOPLE)
          throw coded.failedPrecondition(
            "safety_up_to_10_people_can_be",
            "Up to 10 people can be on a pickup list",
          );
        const newId = newPublicId("pickupAuthorisation");
        await attachPhoto(em, x.id, newId, req.photoRef);
        const row = em.create(AuthorisationRow, {
          id: newId as never,
          tenantId: a.tenantID as never,
          athleteId: req.athleteId as never,
          ...draft,
          days: req.days,
          photoRef: req.photoRef,
          isGuardian: false,
          guardianUserId: null,
          addedBy: a.userID as never,
          addedAt: new Date(),
          revokedAt: null,
        });
        await recordAudit(a, a.tenantID, {
          action: "pickup_person.saved",
          scopePath: x.scopePath,
          target: { type: "pickup_person", id: row.id, label: row.name, athleteId: x.id },
          changes: [
            { field: "name", after: row.name, class: "pii" },
            { field: "relationship", after: row.relationship, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        return personView(row);
      });
    }),
);

export const revokePickupPerson = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/safety/pickup-people/:id/revoke",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<PickupPersonWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
      return write(a, "revokePickupPerson", req.idempotencyKey, async (em) => {
        fromPublicId("pickupAuthorisation", req.id);
        const row = await em.findOne(AuthorisationRow, { id: req.id as never });
        if (!row) throw coded.notFound("safety_pickup_person_not_found", "pickup person not found");
        const x = await requireGuardian(em, a, row.athleteId);
        if (row.isGuardian)
          throw coded.failedPrecondition(
            "safety_guardians_are_managed_on_family",
            "Guardians are managed on the family record",
          );
        if (!row.revokedAt) {
          row.revokedAt = new Date();
          for (const c of await em.find(CodeRow, { authorisationId: row.id as never }))
            if (pickupCodeState(toDomainCode(c, null), new Date()) === "live")
              c.cancelledAt = new Date();
          await recordAudit(a, a.tenantID, {
            action: "pickup_person.revoked",
            scopePath: x.scopePath,
            target: { type: "pickup_person", id: row.id, label: row.name, athleteId: x.id },
            idempotencyKey: req.idempotencyKey,
          });
        }
        return personView(row);
      });
    }),
);

/** The pickup row a code is made out to, as far as issuance needs it. */
interface PickupCollector {
  isGuardian: boolean;
  guardianUserId?: unknown;
}

/** Refusal when people can't be asked at issuance (ACA-2769 d1b). */
export const PICKUP_CODE_UNAVAILABLE =
  "Pickup codes can't be issued right now. Try again in a minute.";
/** Refusal when the person who would collect isn't allowed to (ACA-2769 d1b); neutral. */
export const PICKUP_CODE_NOT_ALLOWED =
  "A pickup code can't be issued for this person. Ask the academy.";

/**
 * Whether a code may be issued (ACA-2769, CTO ruling B, d1b), from people at decision time: the
 * issuer is a CURRENTLY linked guardian of the child (else not_found, like `requireGuardian`), and
 * the guardian who would collect with it (the issuer for a code made out to themself, the named
 * guardian for one made out to a guardian's row) is allowed to collect (`canPickUp`); since d1v the
 * issuer must be allowed to collect for every code, whoever it names (a guardian with pickup off
 * can't delegate it). A failed people call refuses.
 *
 * @param athleteId - the child (`ath_…`).
 * @param issuerUserId - the caller (`usr_…`).
 * @param named - the pickup row the code is made out to, or null for the issuer themself.
 */
async function requireIssuableInPeople(
  athleteId: string,
  issuerUserId: string,
  named: PickupCollector | null,
): Promise<void> {
  const answer = await peopleService.releasingGuardiansInternal({ athleteId }).catch(() => null);
  if (!answer || !Array.isArray(answer.userIds) || !Array.isArray(answer.collectorUserIds))
    throw coded.failedPrecondition("safety_pickup_code_unavailable", PICKUP_CODE_UNAVAILABLE);
  if (!answer.userIds.includes(issuerUserId))
    throw coded.notFound("safety_athlete_not_found", "athlete not found");
  // ACA-2769 d1v: a guardian whose pickup is off issues no code at all, not even for someone else
  // (delegating is a path round "never released"); the same neutral refusal.
  if (!answer.collectorUserIds.includes(issuerUserId))
    throw coded.failedPrecondition("safety_pickup_code_not_allowed", PICKUP_CODE_NOT_ALLOWED);
  const collector = named
    ? named.isGuardian
      ? ((named.guardianUserId as string | null | undefined) ?? "")
      : null
    : issuerUserId;
  if (collector !== null && !answer.collectorUserIds.includes(collector))
    throw coded.failedPrecondition("safety_pickup_code_not_allowed", PICKUP_CODE_NOT_ALLOWED);
}

/**
 * Naming or editing a pickup person stands only while people (the source of truth) holds an
 * ACTIVE guardian link for the caller right now AND lets them collect the child themself
 * (`canPickUp`) (ACA-2769 d1v, the development twin of main's h1v and c2 fixes): safety's guardians
 * table is a cache that a lost or stale-overtaken "unlinked" leaves behind, a removed guardian must
 * not add (or re-confirm) someone who could then be released, and a guardian whose pickup is off
 * must not delegate it. Either answers not_found, exactly like `requireGuardian` (no existence
 * leak, no reason); a people call that fails throws, so the act is refused (fail closed).
 *
 * @param athleteId - the child (`ath_…`).
 * @param userId - the caller (`usr_…`).
 */
async function requireCollectingInPeople(athleteId: string, userId: string): Promise<void> {
  const answer = await peopleService.releasingGuardiansInternal({ athleteId });
  if (!Array.isArray(answer?.collectorUserIds) || !answer.collectorUserIds.includes(userId))
    throw coded.notFound("safety_athlete_not_found", "athlete not found");
}

/**
 * A one-time code. The 6 digits are returned once, on this response; only a keyed hash is
 * stored, so neither the database nor a later read can reveal a code.
 */
export const issuePickupCode = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/safety/pickup-codes",
    tags: ["safety-always"],
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    athleteId: string;
    authorisationId: string | null;
  }): Promise<PickupCodeWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
      return write(a, "issuePickupCode", req.idempotencyKey, async (em) => {
        // ACA-2769: the athlete's lock first, as the guardian-link writers take it: an unlink in
        // flight finishes (and its cancel scan runs) before this reads the link, so a code can't
        // be issued past it.
        fromPublicId("athlete", req.athleteId);
        await lockAthlete(em, req.athleteId);
        const x = await requireGuardian(em, a, req.athleteId);
        let forName: string | null = null;
        let named: PickupCollector | null = null;
        if (req.authorisationId) {
          fromPublicId("pickupAuthorisation", req.authorisationId);
          const p = await em.findOne(AuthorisationRow, {
            id: req.authorisationId as never,
            athleteId: req.athleteId as never,
          });
          if (!p) throw coded.notFound("safety_pickup_person_not_found", "pickup person not found");
          const state = personView(p).state;
          if (state !== "active")
            throw coded.failedPrecondition(
              "safety_s_authorisation_is_today",
              `${p.name}'s authorisation is ${state.replace("_", " ")} today`,
            );
          forName = p.name;
          named = p;
        }
        // ACA-2769 (CTO ruling B, d1b): people decides, under the athlete's lock, never safety's
        // copy: the caller must be a CURRENTLY linked guardian, and whoever would collect with the
        // code (the caller for a code made out to themself, or the guardian a code names) must be
        // allowed to collect (`canPickUp`). A people call that fails refuses (fail closed).
        await requireIssuableInPeople(req.athleteId, a.userID, named);
        const settings = await loadSettings(em, a.tenantID);
        const ttl = settings.pickupPolicy.codeTtlMinutes;
        const now = new Date();
        // Unique among the academy's live codes: compare keyed hashes, never digits.
        const live = new Set(
          (
            await em.find(CodeRow, { expiresAt: { $gt: now }, usedAt: null, cancelledAt: null })
          ).map((c) => c.codeHash),
        );
        let digits = "";
        for (let i = 0; i < 20; i++) {
          digits = generatePickupCode(new Set(), cryptoRand);
          if (!live.has(hashCode(a.tenantID, digits))) break;
        }
        const row = em.create(CodeRow, {
          id: newPublicId("pickupCode") as never,
          tenantId: a.tenantID as never,
          athleteId: req.athleteId as never,
          authorisationId: (req.authorisationId ?? null) as never,
          codeHash: hashCode(a.tenantID, digits),
          codeHint: digits.slice(-2),
          issuedBy: a.userID as never,
          issuedAt: now,
          expiresAt: new Date(now.getTime() + ttl * 60_000),
          usedAt: null,
          cancelledAt: null,
        });
        await recordAudit(a, a.tenantID, {
          action: "pickup_code.issued",
          scopePath: x.scopePath,
          target: { type: "pickup_person", id: row.id, label: forName, athleteId: x.id },
          changes: [{ field: "expiresAt", after: iso(row.expiresAt), class: "internal" }],
          idempotencyKey: req.idempotencyKey,
        });
        return codeView(row, forName, digits);
      });
    }),
);

function cryptoRand(): number {
  const b = new Uint32Array(1);
  globalThis.crypto.getRandomValues(b);
  return b[0]! / 2 ** 32;
}

export const cancelPickupCode = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/safety/pickup-codes/cancel",
    tags: ["safety-always"],
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    /** The 6 digits (as issued) … */
    code?: string;
    /** … or the code's id from the overview. */
    codeId?: string;
  }): Promise<PickupCodeWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
      return write(a, "cancelPickupCode", req.idempotencyKey, async (em) => {
        const kids = await childIdsOf(em, a.userID);
        let c = null;
        if (req.codeId) {
          fromPublicId("pickupCode", req.codeId);
          c = await em.findOne(CodeRow, { id: req.codeId as never });
        } else if (req.code) {
          const h = hashCode(a.tenantID, req.code.replace(/\s/g, ""));
          c = (await em.find(CodeRow, { codeHash: h }, { orderBy: { issuedAt: "desc" } })).find(
            (x) => kids.has(x.athleteId),
          );
        }
        if (!c || !kids.has(c.athleteId))
          throw coded.notFound("safety_code_not_found", "code not found");
        if (pickupCodeState(toDomainCode(c, null), new Date()) === "live") {
          c.cancelledAt = new Date();
          const x = await athleteOr404(em, c.athleteId);
          await recordAudit(a, a.tenantID, {
            action: "pickup_code.cancelled",
            scopePath: x.scopePath,
            target: { type: "pickup_person", id: c.id, athleteId: x.id },
            idempotencyKey: req.idempotencyKey,
          });
        }
        return codeView(c, null);
      });
    }),
);

// --- tracker, consents, access log --------------------------------------------------------------

export const sessionTracker = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/tracker/:athleteId",
  },
  async ({ athleteId }: { athleteId: string }): Promise<SessionTrackerWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
      fromPublicId("athlete", athleteId);
      // The child's teams (read before the access check, used only after it).
      const sessions = await todaysSessions(
        await read(a, (em) => teamIdsOfAthletes(em, [athleteId])),
      );
      return read(a, async (em) => {
        const mine =
          (await isGuardianOf(em, a.userID, athleteId)) ||
          (await selfAthleteOf(em, a.userID)) === athleteId;
        if (!mine) throw coded.notFound("safety_athlete_not_found", "athlete not found");
        const x = await athleteOr404(em, athleteId);
        return trackerView(em, athleteId, fullName(x), sessions);
      });
    }),
);

export const consentCenter = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/consents/:athleteId",
  },
  async ({ athleteId }: { athleteId: string }): Promise<ConsentCenterWire> =>
    guard(async () => {
      const a = tenantCaller();
      const visible = await visibleKindsFor(a);
      return read(a, async (em) => {
        // A guardian, or an adult athlete reading their own (R6: from 18 they decide every kind;
        // the view says whether the caller may decide, `canDecide`).
        const { athlete: x, asSelf } = await requireConsentDecider(em, a, athleteId, null);
        return consentView(em, x, await unversionedPhotoPolicy(a.tenantID), visible, asSelf);
      });
    }),
);

/**
 * While the academy is read-only (platform/service-kit/read-only.ts SAFETY_ALWAYS) a WITHDRAWAL of any consent
 * always goes through, but a new GRANT only for the kinds that are child safety: `medical_sharing`
 * (the on-duty coach may see allergies, conditions and emergency contacts). Photos, video,
 * marketing, AI, video analysis, data sharing, leaderboard names and skills challenges get the
 * read-only answer, as before. (Pickup photos need no consent kind.)
 */
const READ_ONLY_GRANTABLE: ReadonlySet<string> = new Set<ConsentCenterKind>([
  "medical_sharing",
  // ACA-2584: emergency treatment moved here from people; it is child safety too.
  "emergency_treatment",
]);

export const setConsent = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/safety/consents/:athleteId",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    athleteId: string;
    kind: string;
    granted: boolean;
    note?: string | null;
    /** The wording version the person had on screen; an app that does not send it is given the current one. */
    shownTextVersion?: string | null;
  }): Promise<ConsentCenterWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (
        a.tenantReadOnly === true &&
        (!(CONSENT_CENTER_KINDS as readonly string[]).includes(req.kind) ||
          (req.granted && !READ_ONLY_GRANTABLE.has(req.kind)))
      )
        throw readOnlyError();
      const visible = await visibleKindsFor(a);
      const out = await write(a, "setConsent", req.idempotencyKey, async (em) => {
        if (!(CONSENT_CENTER_KINDS as readonly string[]).includes(req.kind))
          throw coded.invalidArgument("safety_unknown_consent", "Unknown consent");
        // A guardian decides every kind while the athlete is a child; from 18 only the athlete
        // decides, every kind (R6: a guardian's new decision answers
        // `safety_adult_decides_consent`).
        const { athlete: x, asSelf } = await requireConsentDecider(em, a, req.athleteId, req.kind);
        // ACA-3163 (CTO ruling 3 Dec, FIG-88): a kind whose only signed words are a guardian's
        // ("my child": community video) is never decided by the adult athlete themself, either
        // way, until a self-voice text is signed; their Consent Centre does not show it
        // (`consentKindsShownTo`). Checked before anything is read or written.
        if (asSelf && !selfMayDecideConsentKind(req.kind))
          throw coded.failedPrecondition(
            "safety_consent_not_for_adult_athlete",
            CONSENT_NOT_FOR_ADULT_ATHLETE,
          );
        // From 18 only the athlete's own "ai" decision counts, so their first "yes" is recorded
        // even when a guardian's lapsed "yes" is the latest row.
        const kind = req.kind as ConsentCenterKind;
        const all = await consentEntries(em, [x.id]);
        const entries = consentEntriesFor(all, x);
        // From 18 the athlete's own decision supersedes a guardian's decision from their childhood,
        // for every kind (CTO ruling, 28 Nov, R6): their first own decision records which one (ids
        // only), so the history shows it.
        const supersedes = asSelf ? supersededGuardianDecision(all, x.id, kind, a.userID) : null;
        const cur = consentSet(entries, x.id)[kind];
        // The wording this decision is given against (A9): recorded on the row, so a yes can be
        // matched to the words the person read. The same answer to the same words is not
        // recorded again; the same answer to a newer wording is.
        const textVersion = consentTextVersion(kind);
        // A YES is never recorded against words other than the ones the person read: when the app
        // says which version it showed and the wording has moved on, the accept is refused so the
        // app reloads and shows the new words (MB-3). A withdrawal is never refused: it needs no
        // wording and must always go through.
        if (
          req.granted &&
          textVersion !== null &&
          req.shownTextVersion != null &&
          req.shownTextVersion !== textVersion
        )
          throw coded.failedPrecondition(
            "safety_consent_wording_changed",
            "The consent wording changed. Reload and read it again.",
          );
        const latest = latestConsent(entries, x.id, kind);
        // R3 (ACA-2584): every guardian's own answer counts on its own, so the answer is compared
        // with the CALLER's own latest decision, never another guardian's (one guardian's no
        // standing must not swallow a second guardian's no). A yes over a paper form on file (or a
        // migrated staff-recorded yes) is the guardian CONFIRMING it: always recorded.
        const mine = ownLatestDecision(
          entries.filter((e) => e.athleteId === x.id && e.kind === kind),
          a.userID,
          (e) => e.by,
        );
        // A guardian's "no" while a paper form waits for them (R2) dismisses it: recorded even
        // when it repeats their own no, so the paper form no longer waits (it is history only).
        const dismissed = req.granted ? null : (cur.pendingPaper ?? null);
        if (
          confirmsPaper(latest) ||
          dismissed !== null ||
          !(
            mine !== null &&
            mine.granted === req.granted &&
            (mine.textVersion ?? null) === textVersion
          )
        ) {
          await rememberCaller(em, a, asSelf ? "athlete" : "guardian");
          em.create(ConsentRow, {
            id: newPublicId("consentEntry") as never,
            tenantId: a.tenantID as never,
            athleteId: x.id as never,
            kind: req.kind,
            granted: req.granted,
            byUser: a.userID as never,
            byName: await callerName(a),
            at: new Date(),
            note: req.note?.trim() || null,
            textVersion,
            supersedes,
          });
          await em.flush();
          await recordAudit(a, a.tenantID, {
            action: "consent.changed",
            scopePath: x.scopePath,
            target: { type: "consent", id: x.id, label: req.kind, athleteId: x.id },
            changes: [
              { field: req.kind, before: cur.granted, after: req.granted, class: "internal" },
              ...consentChangeDetails(latest, textVersion, dismissed?.id ?? null, supersedes),
            ],
            idempotencyKey: req.idempotencyKey,
          });
        }
        return consentView(em, x, await unversionedPhotoPolicy(a.tenantID), visible, asSelf);
      });
      // After the commit, the current answer is announced (community follows the Consent Centre;
      // Assistant forgets its stored drafts about the child on an AI withdrawal, C9; video-analysis
      // unlinks on a video_analysis withdrawal and drops skills attempts on a skills_challenges one).
      // On every call — a change, a retry served from the idempotency cache, or a no-op — so a
      // publish that was lost is repeated by the next request; consumers keep the answer with the
      // greater (`decisionsThrough`, `resolvedAt`), never the greater `occurredAt` (D1). Never
      // fatal: the guardian's consent is saved,
      // and community's periodic re-read of `mediaConsents` catches an event that never arrives.
      await announceConsent(a.tenantID, out.athleteId, req.kind, out.current);
      return out;
    }),
);

/** Publish the current answer for one kind; a failure is logged, never thrown. Exported for tests. */
export async function announceConsent(
  tenantId: string,
  athleteId: string,
  kind: string,
  current: ConsentCenterWire["current"],
  /** When `current` was read; consumers order equal `decisionsThrough` by it. Default: now. */
  resolvedAt: string = new Date().toISOString(),
): Promise<boolean> {
  const state = current[kind as keyof ConsentCenterWire["current"]];
  if (!state || state.at === null || !isConsentCenterKind(kind)) return false;
  // What consumers keep is the answer IN FORCE (a lapsed unversioned / legacy photo yes is false),
  // with the time it stops counting on its own; `granted` stays the record.
  const window = consentInForceWindow(kind, state);
  // D1 (ACA-2584): the standing decision can be OLDER than one it outranks (a guardian's own no at
  // t1 over a desk yes at t2), so consumers that keep the answer order by the latest decision on
  // record (`decisionsThrough`), then by when the answer was read (`resolvedAt`, a re-announcement
  // after the academy's re-ask setting changed), never by `occurredAt`.
  const through = state.decisionsThrough ?? state.at;
  try {
    await consentChanged.publish({
      version: 1,
      dedupeKey: `consent:${athleteId}:${kind}:${state.at}:${through}:${window.inForce}:${window.inForceUntil ?? "-"}`,
      tenantId,
      athleteId,
      kind,
      granted: state.granted,
      basis: state.basis ?? "person",
      inForce: window.inForce,
      inForceUntil: window.inForceUntil,
      decisionsThrough: through,
      resolvedAt,
      unattributed: state.paperForm?.unattributed === true,
      pendingPaper: !!state.pendingPaper,
      occurredAt: state.at,
    });
    return true;
  } catch (e) {
    warn("safety: consent-changed not published; consumers reconcile from mediaConsents", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return false;
  }
}

function accessEntry(r: InstanceType<typeof Object> & Record<string, unknown>): AccessLogEntry {
  return r as unknown as AccessLogEntry;
}

export async function accessEntries(em: Em, where: Record<string, unknown>, limit = 500) {
  const rows = await em.find(AccessRow, where as never, { orderBy: { at: "desc" }, limit });
  return rows.map((r) =>
    accessEntry({
      id: r.id,
      athleteId: r.athleteId,
      actorUserId: r.actorUserId,
      actorName: r.actorName,
      actorRole: r.actorRole,
      resource: r.resource,
      action: r.action,
      at: iso(r.at)!,
      reason: r.reason,
      eventId: r.eventId ?? null,
    }),
  );
}

/** "Who viewed my child's data" — safeguarding reads are withheld from the family view. */
export const accessLog = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/access-log/:athleteId",
  },
  async ({ athleteId }: { athleteId: string }): Promise<AccessLogWire> =>
    guard(async () => {
      const a = tenantCaller();
      return read(a, async (em) => {
        const x = await requireGuardian(em, a, athleteId);
        const entries = guardianAccessView(await accessEntries(em, { athleteId }), athleteId);
        return {
          athleteId,
          athleteName: fullName(x),
          entries: entries as never,
          summary: summarizeAccess(entries).map((s) => ({ ...s, resources: [...s.resources] })),
        };
      });
    }),
);

// --- incidents ----------------------------------------------------------------------------------

/** Guardian, the athlete themself, a coach of their team, or console staff — else not_found. */
export async function incidentOr404(em: Em, a: Caller, id: string) {
  fromPublicId("incident", id);
  const i = await em.findOne(IncidentRow, { id: id as never });
  if (!i) throw coded.notFound("safety_incident_not_found", "incident not found");
  const guardian = await isGuardianOf(em, a.userID, i.athleteId);
  const x = await athleteOr404(em, i.athleteId);
  const ok =
    guardian ||
    (await selfAthleteOf(em, a.userID)) === i.athleteId ||
    (await coachesAthlete(em, a, i.athleteId)) ||
    isConsole(a);
  if (!ok) throw coded.notFound("safety_incident_not_found", "incident not found");
  return { i, x, guardian };
}

export async function incidentViews(
  em: Em,
  a: Caller,
  rows: readonly Incident[],
): Promise<IncidentWire[]> {
  const kids = await athletesById(
    em,
    rows.map((r) => r.athleteId),
  );
  const mine = await childIdsOf(em, a.userID);
  return rows.map((i) => {
    const k = kids.get(i.athleteId);
    return incidentView(i, k ? fullName(k) : "Athlete", mine.has(i.athleteId));
  });
}

export const incidents = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/incidents",
    sensitive: true,
  },
  async (q: { athleteId?: Query<string> }): Promise<{ incidents: IncidentWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("incidents", a.tenantID);
      return read(a, async (em) => {
        const kids = await childIdsOf(em, a.userID);
        const self = await selfAthleteOf(em, a.userID);
        const rows = await em.find(
          IncidentRow,
          q.athleteId ? { athleteId: q.athleteId as never } : {},
          { orderBy: { occurredAt: "desc" }, limit: 200 },
        );
        const visible: Incident[] = [];
        for (const i of rows)
          if (
            kids.has(i.athleteId) ||
            self === i.athleteId ||
            (await coachesAthlete(em, a, i.athleteId))
          )
            visible.push(i);
        return { incidents: await incidentViews(em, a, visible) };
      });
    }),
);

export const incident = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/incidents/:id",
    sensitive: true,
  },
  async ({ id }: { id: string }): Promise<IncidentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("incidents", a.tenantID);
      return read(a, async (em) => {
        const { i, x, guardian } = await incidentOr404(em, a, id);
        if (!guardian)
          await recordAccess(
            em,
            { userId: a.userID, name: await callerName(a), role: primaryRole(a) },
            a.tenantID,
            x,
            "incident",
            "Opened the incident report",
            i.eventId ?? null,
            a,
          );
        return (await incidentViews(em, a, [i]))[0]!;
      });
    }),
);

/**
 * A photo / scan on an incident report as a signed URL (5 min): whoever may open the report
 * (the child's guardians, the athlete, their coaches, console staff). A staff read is logged
 * like opening the report.
 */
export const incidentAttachmentUrl = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/incidents/:incidentId/attachments/:fileId",
    sensitive: true,
  },
  async ({
    incidentId,
    fileId,
  }: {
    incidentId: string;
    fileId: string;
  }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("incidents", a.tenantID);
      fromPublicId("file", fileId);
      await read(a, async (em) => {
        const { i, x, guardian } = await incidentOr404(em, a, incidentId);
        if (!(i.attachmentFileIds ?? []).includes(fileId))
          throw coded.notFound("safety_attachment_not_found", "attachment not found");
        if (!guardian)
          await recordAccess(
            em,
            { userId: a.userID, name: await callerName(a), role: primaryRole(a) },
            a.tenantID,
            x,
            "incident",
            "Opened a photo on the incident report",
            i.eventId ?? null,
            a,
          );
      });
      return files.ownedFileUrl({ fileId, ownerId: incidentId, purpose: "incident_attachment" });
    }),
);

export const signOffIncident = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/safety/incidents/:incidentId/sign-off",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    incidentId: string;
    agreed: boolean;
    comment: string | null;
  }): Promise<IncidentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("incidents", a.tenantID);
      return write(a, "signOffIncident", req.idempotencyKey, async (em) => {
        const { i, x, guardian } = await incidentOr404(em, a, req.incidentId);
        const why = checkSignOff(
          { status: i.status as never },
          {
            isGuardian: guardian,
            agreed: req.agreed,
            comment: req.comment,
          },
        );
        if (why)
          throw guardian
            ? coded.failedPrecondition("safety_failed_precondition", why)
            : coded.permissionDenied("safety_permission_denied", why);
        i.status = req.agreed ? "signed_off" : "disputed";
        i.signOff = {
          by: a.userID,
          byName: await callerName(a),
          at: new Date().toISOString(),
          agreed: req.agreed,
          comment: req.comment?.trim() || null,
        };
        i.version += 1;
        await recordAudit(a, a.tenantID, {
          action: "incident.signed_off",
          scopePath: x.scopePath,
          target: { type: "incident", id: i.id, athleteId: x.id },
          changes: [
            { field: "status", before: "awaiting_sign_off", after: i.status, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        return (await incidentViews(em, a, [i]))[0]!;
      });
    }),
);

// --- emergency alerts -----------------------------------------------------------------------------

export const myEmergencyAlerts = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/alerts/mine",
  },
  async (): Promise<{ alerts: EmergencyAlertWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("emergency", a.tenantID);
      return read(a, async (em) => {
        // Only the alerts handed to this person (their own `notified_at`).
        const mine = await em.find(RecipientRow, {
          userId: a.userID as never,
          notifiedAt: { $ne: null },
        });
        const list = mine.length
          ? await em.find(BroadcastRow, {
              id: { $in: mine.map((m) => m.broadcastId) as never[] },
              // Only alerts that went out ("Not sent" ones are staff-only).
              notifiedAt: { $ne: null },
            })
          : [];
        list.sort(
          (x, y) =>
            Number(!!x.closedAt) - Number(!!y.closedAt) || y.sentAt.getTime() - x.sentAt.getTime(),
        );
        const out = [];
        for (const b of list) out.push(await alertView(em, b, a.userID));
        return { alerts: out };
      });
    }),
);

export const acknowledgeEmergency = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/safety/alerts/:broadcastId/ack",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    broadcastId: string;
    status: string;
    note?: string | null;
  }): Promise<EmergencyAlertWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("emergency", a.tenantID);
      return write(a, "acknowledgeEmergency", req.idempotencyKey, async (em) => {
        fromPublicId("emergencyBroadcast", req.broadcastId);
        const r = await em.findOne(RecipientRow, {
          broadcastId: req.broadcastId as never,
          userId: a.userID as never,
        });
        const b = r ? await em.findOne(BroadcastRow, { id: req.broadcastId as never }) : null;
        if (!r || !b || !b.notifiedAt || !r.notifiedAt)
          throw coded.notFound("safety_alert_not_found", "alert not found");
        if (req.status !== "safe" && req.status !== "need_help")
          throw coded.invalidArgument(
            "safety_choose_safe_or_need_help",
            "Choose safe or need help",
          );
        const dom: EmergencyBroadcast = {
          id: b.id,
          kind: b.kind as never,
          title: b.title,
          message: b.message,
          eventIds: [],
          sentBy: b.sentBy as never,
          sentByName: b.sentByName,
          sentAt: iso(b.sentAt)!,
          closedAt: iso(b.closedAt),
          recipients: [
            {
              userId: r.userId as never,
              name: r.name,
              role: r.role as never,
              athleteIds: [],
              ack: r.ackAt
                ? { at: iso(r.ackAt)!, status: r.ackStatus as never, note: r.ackNote ?? null }
                : null,
            },
          ],
        };
        let next: EmergencyBroadcast;
        try {
          next = acknowledge(
            dom,
            a.userID,
            req.status,
            new Date().toISOString(),
            req.note?.trim() || null,
          );
        } catch (e) {
          throw coded.failedPrecondition("safety_failed_precondition", (e as Error).message);
        }
        const ack = next.recipients[0]!.ack!;
        const before = r.ackAt ? (r.ackStatus ?? null) : null;
        r.ackAt = new Date(ack.at);
        r.ackStatus = ack.status;
        r.ackNote = ack.note;
        // Their own answer replaces a staff "reached another way" confirmation (ACA-2251).
        r.ackBy = null;
        r.ackByName = null;
        // The person's own answer is a fact on the alert and on each child's timeline (ACA-2369):
        // one `emergency.acknowledged` per child they answered for (the status words only, never
        // the note), and only when the answer changed (the same answer again keeps the first).
        if (before !== ack.status) {
          const kids = r.athleteIds.length
            ? await em.find(AthleteRow, { id: { $in: r.athleteIds as never[] } })
            : [];
          const targets = kids.length
            ? kids.map((k) => ({ athleteId: k.id as string | null, scopePath: k.scopePath }))
            : [{ athleteId: null, scopePath: a.grantedPaths[0] ?? "" }];
          for (const t of targets)
            await recordAudit(a, a.tenantID, {
              action: "emergency.acknowledged",
              scopePath: t.scopePath,
              target: { type: "emergency", id: b.id, label: b.title, athleteId: t.athleteId },
              changes: [{ field: "ackStatus", before, after: ack.status, class: "internal" }],
              idempotencyKey: req.idempotencyKey,
            });
        }
        return alertView(em, b, a.userID);
      });
    }),
);
