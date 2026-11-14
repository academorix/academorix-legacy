import {
  CONSENT_CENTER_KINDS,
  CREDENTIAL_LABELS,
  checkSafeguardingTransition,
  dslQueue,
  emergencyAlertIntents,
  isWithin,
  parseIsoDate,
  validateAutonomyPolicy,
  validateBroadcast,
  validateRatioRules,
  type AutonomyPolicy,
  type CredentialKind,
  type NotificationIntent,
  type RatioRule,
} from "@academorix/domain";
import {
  assertLtreePath,
  decodeCursor,
  encodeCursor,
  fromPublicId,
  newPublicId,
  pageLimit,
  toPublicId,
  withTenant,
} from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { files, identity, scheduling } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard, withCode } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  athletesById,
  consoleCovers,
  dslRota,
  emitIntentsOrThrow,
  enrolInRota,
  iso,
  fullName,
  guardiansOf,
  COMMUNITY_RAISER,
  holdsDsl,
  loadSettings,
  notify,
  ownUploads,
  primaryRole,
  publishAlert,
  recordAccess,
  rememberCaller,
  rememberTenant,
  saveSettings,
  sessionOr404,
  sessionRef,
  sessionsBetween,
  userNames,
  DAY,
  type Caller,
  type Em,
  type Session,
} from "./core";
import { caseUpdateNotices } from "./case-notices";
import { notifyRtp } from "./rtp-notices";
import {
  AthleteRow,
  AthleteTeamRow,
  BroadcastRow,
  CaseRow,
  CredentialRow,
  DirectoryRow,
  IncidentRow,
  PickupEventRow,
  RecipientRow,
  StaffRow,
  type Case,
} from "./entities";
import { accessEntries, incidentOr404, incidentViews } from "./family";
import { getOrm } from "./orm";
import {
  CREDENTIAL_KINDS,
  broadcastView,
  caseDetail,
  caseRow,
  consentEntries,
  consentSet,
  credentialRow,
  credentialsOf,
  pickupEventView,
  ratioFor,
  teamNameMap,
} from "./views";
import type { InferEntity } from "@mikro-orm/core";
import type {
  AdminAccessLogRowWire,
  AdminPickupEventWire,
  AdminPickupEventsResponseWire,
  ConsentReportWire,
  CredentialBoardWire,
  CredentialRowWire,
  EmergencyBroadcastWire,
  EmergencyCandidateWire,
  SentEmergencyBroadcastWire,
  SessionNotCancelledWire,
  IncidentWire,
  RatioRuleWire,
  SafeguardingCaseDetailWire,
  SafeguardingQueueWire,
  SafetySettingsWire,
  PickupPolicyWire,
  AutonomyPolicyWire,
} from "./wire";

/*
 * Console endpoints. Safety settings, credentials and broadcasts need `safety.manage`; the
 * read-only boards need the console. Safeguarding cases are the exception: only the DSL rota
 * (the restricted `safeguarding.cases.read`, which owner / admin never hold) and people a DSL
 * assigned or added may read one — and the rows are behind a RESTRICTIVE RLS policy that only
 * `withCases` opens, after that check.
 */

const write = <T>(a: Caller, op: string, key: string | undefined, fn: (em: Em) => Promise<T>) =>
  idempotent(idempotencyStore, { tenant: a.tenantID, op, key }, async () =>
    withTenant(await getOrm(), a, async (em) => {
      await rememberTenant(em, a.tenantID);
      return fn(em);
    }),
  );

function requireConsole(a: Caller) {
  requirePermission(a, "console.access", null);
}

// --- safeguarding cases (restricted) ------------------------------------------------------------

/** Run with the case table opened (RLS `app.safeguarding = 'on'`) — only after the rota check. */
/** The name a case shows when it names no child (a community report on an untagged item). */
const NO_ATHLETE = "No athlete named";

async function withCases<T>(em: Em, fn: () => Promise<T>): Promise<T> {
  await em.execute("select set_config('app.safeguarding', 'on', true)");
  return fn();
}

function canRead(a: Caller, c: Pick<Case, "assignedTo" | "restrictedTo">): boolean {
  return holdsDsl(a) || c.assignedTo === a.userID || c.restrictedTo.includes(a.userID);
}

async function readableCases(em: Em, a: Caller): Promise<Case[]> {
  // Non-rota readers only see the cases they were assigned or added to.
  const where = holdsDsl(a)
    ? {}
    : { $or: [{ assignedTo: a.userID as never }, { restrictedTo: { $contains: [a.userID] } }] };
  return em.find(CaseRow, where as never, { orderBy: { raisedAt: "asc" } });
}

export const safeguardingCases = api(
  { expose: true, auth: true, method: "GET", path: "/safety/safeguarding/cases" },
  async (): Promise<SafeguardingQueueWire> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        await enrolInRota(em, a);
        const mine = await withCases(em, () => readableCases(em, a));
        if (!holdsDsl(a) && mine.length === 0)
          throw coded.permissionDenied(
            "safety_restricted_only_designated_safeguarding_lead",
            "Restricted: only the Designated Safeguarding Lead and people they add can open the case log",
          );
        const kids = await athletesById(
          em,
          mine.map((c) => c.athleteId).filter((id): id is NonNullable<typeof id> => !!id),
        );
        // A case from the community may name no child (an untagged post, a live stream).
        const name = (id: string | null | undefined) => {
          if (!id) return NO_ATHLETE;
          const k = kids.get(id);
          return k ? fullName(k) : "Athlete";
        };
        return {
          queue: dslQueue(
            mine.map((c) => ({
              c,
              status: c.status as never,
              severity: c.severity as never,
              raisedAt: c.raisedAt.toISOString(),
            })),
          ).map((x) => caseRow(x.c, name(x.c.athleteId))),
          closed: mine
            .filter((c) => c.status === "closed")
            .sort((x, y) => y.raisedAt.getTime() - x.raisedAt.getTime())
            .map((c) => caseRow(c, name(c.athleteId))),
          dslNames: (await dslRota(em)).map((r) => r.name),
        };
      });
    }),
);

async function caseOr404(em: Em, a: Caller, id: string): Promise<Case> {
  fromPublicId("safeguardingCase", id);
  const c = await withCases(em, () => em.findOne(CaseRow, { id: id as never }));
  if (!c || !canRead(a, c)) throw coded.notFound("safety_case_not_found", "case not found");
  return c;
}

async function detail(em: Em, c: Case): Promise<SafeguardingCaseDetailWire> {
  const x = c.athleteId ? await em.findOne(AthleteRow, { id: c.athleteId as never }) : null;
  return caseDetail(c, x ? fullName(x) : c.athleteId ? "Athlete" : NO_ATHLETE, await dslRota(em));
}

export const safeguardingCase = api(
  { expose: true, auth: true, method: "GET", path: "/safety/safeguarding/cases/:id" },
  async ({ id }: { id: string }): Promise<SafeguardingCaseDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        await enrolInRota(em, a);
        const c = await caseOr404(em, a, id);
        const x = c.athleteId ? await em.findOne(AthleteRow, { id: c.athleteId as never }) : null;
        if (x)
          await recordAccess(
            em,
            { userId: a.userID, name: a.displayName, role: primaryRole(a) },
            a.tenantID,
            x,
            "safeguarding_case",
            `Case ${c.reference}`,
            null,
            a,
          );
        return caseReporter(em, a, c, await detail(em, c));
      });
    }),
);

/**
 * CD-26: on a case the academy community raised, the safeguarding lead rota sees who reported it.
 * Only a holder of the lead's permission (never a reader the lead added, never the assignee as
 * such), only on opening the case (never in a list, a notification or an update's answer), and
 * every reveal is audited as `record.viewed` with ids only. The name is read from identity each
 * time, so an erased account shows none.
 */
async function caseReporter(
  em: Em,
  a: Caller,
  c: Case,
  d: SafeguardingCaseDetailWire,
): Promise<SafeguardingCaseDetailWire> {
  if (c.raisedByName !== COMMUNITY_RAISER || !holdsDsl(a)) return d;
  const { users } = await identity.userDirectory({ userIds: [c.raisedBy as string] });
  const x = c.athleteId ? await em.findOne(AthleteRow, { id: c.athleteId as never }) : null;
  await recordAudit(a, a.tenantID, {
    action: "record.viewed",
    scopePath: x?.scopePath ?? "",
    target: {
      type: "safeguarding_case",
      id: c.id,
      label: c.reference,
      ...(c.athleteId ? { athleteId: c.athleteId } : {}),
    },
    reason: "Safeguarding lead: who made the community report (CD-26)",
  });
  return { ...d, reportedByName: users[0]?.name ?? null };
}

/** One evidence file on a case, signed (5 min) for the case's readers; each read is logged. */
export const caseEvidenceUrl = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/safety/safeguarding/cases/:caseId/evidence/:fileId",
  },
  async ({
    caseId,
    fileId,
  }: {
    caseId: string;
    fileId: string;
  }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", fileId);
      await withTenant(await getOrm(), a, async (em) => {
        await enrolInRota(em, a);
        const c = await caseOr404(em, a, caseId);
        if (!(c.evidenceFileIds ?? []).includes(fileId))
          throw coded.notFound("safety_evidence_not_found", "evidence not found");
        const x = c.athleteId ? await em.findOne(AthleteRow, { id: c.athleteId as never }) : null;
        if (x)
          await recordAccess(
            em,
            { userId: a.userID, name: a.displayName, role: primaryRole(a) },
            a.tenantID,
            x,
            "safeguarding_case",
            `Case ${c.reference} evidence`,
            null,
            a,
          );
      });
      return files.ownedFileUrl({ fileId, ownerId: caseId, purpose: "safeguarding_evidence" });
    }),
);

export const updateSafeguardingCase = api(
  {
    expose: true,
    auth: true,
    method: "PATCH",
    path: "/safety/safeguarding/cases/:caseId",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    caseId: string;
    status?: string;
    note: string;
    assignTo?: string | null;
    addReader?: string;
    /** More evidence the case's readers uploaded as `safeguarding_evidence` (up to 5 a time). */
    addEvidence?: string[];
  }): Promise<SafeguardingCaseDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      const evidence = await ownUploads(a, req.addEvidence, "safeguarding_evidence");
      // NL7: the case's readers hear "a case was updated", nothing else (case-notices.ts).
      let notices: NotificationIntent[] = [];
      const out = await write(a, "updateSafeguardingCase", req.idempotencyKey, async (em) => {
        const c = await caseOr404(em, a, req.caseId);
        if (!can(a, "safeguarding.cases.manage", null) && !canRead(a, c))
          throw coded.permissionDenied(
            "safety_missing_permission_safeguarding_cases_manage",
            "missing permission safeguarding.cases.manage",
          );
        const before = {
          status: c.status,
          assignedTo: c.assignedTo ?? null,
          readers: c.restrictedTo.length,
        };
        const note = req.note.trim();
        const status = req.status && req.status !== c.status ? req.status : null;
        if (status) {
          const why = checkSafeguardingTransition(c.status as never, status as never, note);
          if (why) throw coded.failedPrecondition("safety_failed_precondition", why);
        } else if (!note && req.assignTo === undefined && !req.addReader && !evidence.length)
          throw coded.invalidArgument("safety_add_note", "Add a note");
        // Assigning / adding readers widens the case: DSL rota only.
        if ((req.assignTo !== undefined || req.addReader) && !holdsDsl(a))
          throw coded.permissionDenied(
            "safety_only_dsl_rota_can_share",
            "Only the DSL rota can share a case",
          );
        if (req.assignTo !== undefined) {
          if (req.assignTo) {
            fromPublicId("user", req.assignTo);
            const n = (await userNames(em, [req.assignTo])).get(req.assignTo);
            if (!n)
              throw coded.invalidArgument(
                "safety_cases_are_assigned_to_dsl",
                "Cases are assigned to the DSL rota or academy staff",
              );
            c.assignedTo = req.assignTo as never;
            c.assignedToName = n;
          } else {
            c.assignedTo = null;
            c.assignedToName = null;
          }
        }
        if (req.addReader && !c.restrictedTo.includes(req.addReader)) {
          fromPublicId("user", req.addReader);
          const n = (await userNames(em, [req.addReader])).get(req.addReader) ?? "Reader";
          c.restrictedTo = [...c.restrictedTo, req.addReader];
          c.readerNames = { ...c.readerNames, [req.addReader]: n };
        }
        if (evidence.length) {
          await files.attachFiles({ fileIds: evidence, ownerId: c.id, readers: [] });
          c.evidenceFileIds = [...new Set([...(c.evidenceFileIds ?? []), ...evidence])];
        }
        if (status) {
          c.status = status;
          c.closedAt = status === "closed" ? new Date() : null;
        }
        if (note || status)
          c.notes = [
            ...c.notes,
            {
              at: new Date().toISOString(),
              by: a.userID as never,
              byName: a.displayName,
              text: note,
              status: status as never,
            },
          ];
        c.version += 1;
        await recordAudit(a, a.tenantID, {
          action: "safeguarding_case.updated",
          scopePath: c.athleteId
            ? ((await em.findOne(AthleteRow, { id: c.athleteId as never }))?.scopePath ?? "")
            : "",
          target: {
            type: "safeguarding_case",
            id: c.id,
            label: c.reference,
            ...(c.athleteId ? { athleteId: c.athleteId } : {}),
          },
          changes: [
            { field: "status", before: before.status, after: c.status, class: "special" },
            {
              field: "assignedTo",
              before: before.assignedTo,
              after: c.assignedTo ?? null,
              class: "special",
            },
            {
              field: "readers",
              before: before.readers,
              after: c.restrictedTo.length,
              class: "special",
            },
            ...(evidence.length
              ? [{ field: "evidence", after: c.evidenceFileIds.length, class: "special" as const }]
              : []),
          ],
          reason: note || null,
          idempotencyKey: req.idempotencyKey,
        });
        await em.flush();
        notices = caseUpdateNotices(
          {
            caseId: c.id as string,
            version: c.version,
            raisedBy: c.raisedBy as string,
            assignedTo: (c.assignedTo as string | null) ?? null,
            readers: [...c.restrictedTo],
          },
          (await dslRota(em)).map((r) => r.userId),
          a.userID,
          new Date().toISOString(),
        );
        return detail(em, c);
      });
      // After the commit, so a rollback never leaves a phantom notice; best effort.
      await notify(notices);
      return out;
    }),
);

// --- credentials --------------------------------------------------------------------------------

export const credentialBoard = api(
  { expose: true, auth: true, method: "GET", path: "/safety/credentials" },
  async (): Promise<CredentialBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireConsole(a);
      return withTenant(await getOrm(), a, async (em) => {
        const staff = await em.find(StaffRow, {}, { orderBy: { name: "asc" } });
        const creds = await credentialsOf(
          em,
          staff.map((s) => s.id),
        );
        const teams = await teamNameMap(em);
        const rows = staff.map((s) => credentialRow(s, creds, teams));
        return {
          rows,
          counts: {
            verified: rows.filter((r) => r.verified).length,
            expiring: rows.filter((r) => r.credentials.some((c) => c.status === "expiring")).length,
            blocked: rows.filter((r) => !r.verified).length,
          },
          kinds: [...CREDENTIAL_KINDS],
        };
      });
    }),
);

export const saveCredential = api(
  { expose: true, auth: true, method: "POST", path: "/safety/credentials" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    staffId: string;
    kind: string;
    issuer: string;
    referenceLast4: string | null;
    issuedOn: string;
    expiresOn: string;
  }): Promise<CredentialRowWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "safety.manage", null);
      return write(a, "saveCredential", req.idempotencyKey, async (em) => {
        fromPublicId("staff", req.staffId);
        const s = await em.findOne(StaffRow, { id: req.staffId as never });
        if (!s) throw coded.notFound("safety_staff_member_not_found", "staff member not found");
        if (!(req.kind in CREDENTIAL_LABELS))
          throw coded.invalidArgument("safety_choose_credential", "Choose the credential");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(req.issuedOn) || !/^\d{4}-\d{2}-\d{2}$/.test(req.expiresOn))
          throw coded.invalidArgument("safety_enter_both_dates", "Enter both dates");
        if (req.expiresOn <= req.issuedOn)
          throw coded.invalidArgument(
            "safety_expiry_must_be_after",
            "The expiry must be after the issue date",
          );
        if (req.referenceLast4 !== null && !/^[A-Za-z0-9]{4}$/.test(req.referenceLast4))
          throw coded.invalidArgument(
            "safety_enter_only_last_4_characters",
            "Enter only the last 4 characters of the reference",
          );
        if (!req.issuer.trim())
          throw coded.invalidArgument("safety_who_issued_it", "Who issued it?");
        const row = em.create(CredentialRow, {
          id: newPublicId("credential") as never,
          tenantId: a.tenantID as never,
          staffId: s.id as never,
          kind: req.kind as CredentialKind,
          issuer: req.issuer.trim(),
          referenceLast4: req.referenceLast4,
          issuedOn: req.issuedOn,
          expiresOn: req.expiresOn,
          verifiedBy: a.userID as never,
          recordedAt: new Date(),
          remindedDays: [],
        });
        await em.flush();
        const creds = await credentialsOf(em, [s.id]);
        const out = credentialRow(s, creds, await teamNameMap(em));
        s.assignmentBlocked = out.assignmentBlocked;
        await recordAudit(a, a.tenantID, {
          action: "credential.saved",
          scopePath: a.grantedPaths[0] ?? "",
          target: { type: "credential", id: row.id, label: s.name },
          changes: [
            { field: "kind", after: req.kind, class: "internal" },
            { field: "expiresOn", after: req.expiresOn, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        return out;
      });
    }),
);

// --- settings -----------------------------------------------------------------------------------

async function settingsView(em: Em, a: Caller): Promise<SafetySettingsWire> {
  const s = await loadSettings(em, a.tenantID);
  const staff = await em.find(StaffRow, {});
  const office = await em.find(DirectoryRow, { kind: "staff" });
  const lead = new Map<string, string>();
  for (const d of office) lead.set(d.userId, d.name);
  for (const x of staff) if (x.userId) lead.set(x.userId, x.name);
  const upcoming = (await sessionsBetween(new Date(), new Date(Date.now() + 2 * DAY)))
    .filter((x) => x.event.status === "scheduled")
    .slice(0, 8);
  const preview = [];
  for (const x of upcoming)
    preview.push({ session: sessionRef(x), ratio: (await ratioFor(em, x, s)).ratio });
  return {
    ratioRules: s.ratioRules,
    pickupPolicy: s.pickupPolicy,
    autonomy: s.autonomy.map((p) => ({ region: p.region, bands: p.bands.map((b) => ({ ...b })) })),
    leadOptions: [...lead]
      .map(([userId, name]) => ({ userId, name }))
      .sort((x, y) => x.name.localeCompare(y.name)),
    dslNames: (await dslRota(em)).map((r) => r.name),
    ratioPreview: preview,
  };
}

export const safetySettings = api(
  { expose: true, auth: true, method: "GET", path: "/safety/settings" },
  async (): Promise<SafetySettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireConsole(a);
      return withTenant(await getOrm(), a, (em) => settingsView(em, a));
    }),
);

export const saveRatioRules = api(
  { expose: true, auth: true, method: "PUT", path: "/safety/settings/ratio" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    rules: RatioRuleWire[];
  }): Promise<SafetySettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "safety.manage", null);
      const rules: RatioRule[] = req.rules.map((r, i) => ({
        ...r,
        id: r.id || `rto_${i}`,
        label: r.label.trim(),
      }));
      const why = validateRatioRules(rules);
      if (why) throw coded.invalidArgument("safety_invalid_argument", why);
      const out = await write(a, "saveRatioRules", req.idempotencyKey, async (em) => {
        const cur = await loadSettings(em, a.tenantID);
        await saveSettings(a.tenantID, cur, { ...cur, ratioRules: rules }, a.userID);
        await recordAudit(a, a.tenantID, {
          action: "policy.updated",
          scopePath: a.grantedPaths[0] ?? "",
          target: { type: "policy", id: "ratio_rules", label: "Coach-to-athlete ratios" },
          changes: [{ field: "rules", before: cur.ratioRules, after: rules, class: "internal" }],
          idempotencyKey: req.idempotencyKey,
        });
        await em.flush();
        return settingsView(em, a);
      });
      // Scheduling's conflict engine reads the same rules (its read model).
      await scheduling.syncRatioRules({ rules });
      return out;
    }),
);

export const savePickupPolicy = api(
  { expose: true, auth: true, method: "PUT", path: "/safety/settings/pickup" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    policy: PickupPolicyWire;
  }): Promise<SafetySettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "safety.manage", null);
      const p = req.policy;
      if (
        !Number.isInteger(p.codeTtlMinutes) ||
        p.codeTtlMinutes < 15 ||
        p.codeTtlMinutes > 24 * 60
      )
        throw coded.invalidArgument(
          "safety_code_lives_between_15_minutes",
          "A code lives between 15 minutes and 24 hours",
        );
      return write(a, "savePickupPolicy", req.idempotencyKey, async (em) => {
        if (p.alertUserId) {
          fromPublicId("user", p.alertUserId);
          if (!(await userNames(em, [p.alertUserId])).has(p.alertUserId))
            throw coded.invalidArgument("safety_choose_pickup_lead", "Choose a pickup lead");
        }
        const cur = await loadSettings(em, a.tenantID);
        await saveSettings(a.tenantID, cur, { ...cur, pickupPolicy: { ...p } as never }, a.userID);
        await recordAudit(a, a.tenantID, {
          action: "policy.updated",
          scopePath: a.grantedPaths[0] ?? "",
          target: { type: "policy", id: "pickup", label: "Pickup policy" },
          changes: [
            { field: "pickupPolicy", before: cur.pickupPolicy, after: p, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        await em.flush();
        return settingsView(em, a);
      });
    }),
);

export const saveAutonomyPolicy = api(
  { expose: true, auth: true, method: "PUT", path: "/safety/settings/autonomy" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    policy: AutonomyPolicyWire;
  }): Promise<SafetySettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "safety.manage", null);
      const policy = req.policy as AutonomyPolicy;
      const why = validateAutonomyPolicy(policy);
      if (why) throw coded.invalidArgument("safety_invalid_argument", why);
      return write(a, "saveAutonomyPolicy", req.idempotencyKey, async (em) => {
        const cur = await loadSettings(em, a.tenantID);
        await saveSettings(
          a.tenantID,
          cur,
          {
            ...cur,
            autonomy: [...cur.autonomy.filter((x) => x.region !== policy.region), policy],
          },
          a.userID,
        );
        await recordAudit(a, a.tenantID, {
          action: "policy.updated",
          scopePath: a.grantedPaths[0] ?? "",
          target: { type: "policy", id: `autonomy:${policy.region}`, label: "Independent pickup" },
          changes: [{ field: "autonomy", after: policy, class: "internal" }],
          idempotencyKey: req.idempotencyKey,
        });
        await em.flush();
        return settingsView(em, a);
      });
    }),
);

// --- boards -------------------------------------------------------------------------------------

export const adminPickupEvents = api(
  { expose: true, auth: true, method: "GET", path: "/safety/admin/pickups" },
  async (req: {
    cursor?: Query<string>;
    limit?: Query<number>;
    from?: Query<string>;
    to?: Query<string>;
    scopePath?: Query<string>;
    athleteId?: Query<string>;
  }): Promise<{ events: AdminPickupEventWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      requireConsole(a);
      const limit = pageLimit(req.limit);
      let cursor: ReturnType<typeof decodeCursor>;
      try {
        cursor = decodeCursor(req.cursor);
      } catch {
        throw coded.invalidArgument("safety_invalid_cursor", "invalid cursor");
      }
      if (cursor) {
        try {
          if (Number.isNaN(Date.parse(String(cursor.k)))) throw new Error("bad k");
          fromPublicId("pickupEvent", cursor.id);
        } catch {
          throw coded.invalidArgument("safety_invalid_cursor", "invalid cursor");
        }
      }
      const from = req.from ? parseIsoDate(req.from, "from") : null;
      const to = req.to ? parseIsoDate(req.to, "to") : null;
      const athleteId = req.athleteId ? fromPublicId("athlete", req.athleteId) : null;
      const scopePath = req.scopePath ? assertLtreePath(req.scopePath) : null;
      return withTenant(await getOrm(), a, async (em) => {
        // Batch fetch: at most 10 batches, fetching limit+1 each time, filtering by consoleCovers
        type PickupEventSqlRow = {
          id: string;
          athlete_id: string;
          at: Date;
          [key: string]: unknown;
        };
        const out: Array<{
          row: PickupEventSqlRow;
          athlete: InferEntity<typeof AthleteRow> | null;
        }> = [];
        let batchCursor = cursor;
        let more = false; // the last scanned batch had rows beyond the page size
        const maxBatches = 10;
        for (let batch = 0; batch < maxBatches && out.length < limit; batch++) {
          const conditions: string[] = [];
          const params: unknown[] = [];
          if (athleteId) {
            conditions.push(`athlete_id = ?::uuid`);
            params.push(athleteId);
          }
          if (from) {
            conditions.push(`at >= ?::timestamptz`);
            params.push(`${from}T00:00:00Z`);
          }
          if (to) {
            // to is exclusive end-of-day, but parseIsoDate returns the date string; next day start
            const toDate = new Date(`${to}T00:00:00Z`);
            const toExclusive = new Date(toDate.getTime() + 24 * 60 * 60 * 1000);
            conditions.push(`at < ?::timestamptz`);
            params.push(toExclusive.toISOString());
          }
          if (batchCursor) {
            conditions.push(`(at, id) < (?::timestamptz, ?::uuid)`);
            params.push(String(batchCursor.k), fromPublicId("pickupEvent", batchCursor.id));
          }
          const whereClause =
            conditions.length > 0 ? `WHERE ${conditions.map((c) => `(${c})`).join(" AND ")}` : "";
          const rows = await em.execute<PickupEventSqlRow[]>(
            `SELECT * FROM pickup_events ${whereClause}
              ORDER BY at DESC, id DESC LIMIT ${limit + 1}`,
            params,
          );
          if (rows.length === 0) break;
          const batchKids = await athletesById(
            em,
            rows.map((r) => toPublicId("athlete", r.athlete_id)),
          );
          for (const row of rows) {
            if (out.length >= limit) break;
            const kid = batchKids.get(toPublicId("athlete", row.athlete_id)) ?? null;
            if (consoleCovers(a, kid?.scopePath ?? null)) {
              // scopePath filter: keep rows whose athlete's scopePath is within the given path
              if (scopePath && kid && !isWithin(kid.scopePath, scopePath)) continue;
              out.push({ row, athlete: kid });
            }
          }
          // Set cursor for next batch: last row fetched (even if filtered out)
          const lastRow = rows[rows.length - 1];
          if (lastRow) {
            const atDate = typeof lastRow.at === "string" ? new Date(lastRow.at) : lastRow.at;
            batchCursor = { k: atDate.toISOString(), id: toPublicId("pickupEvent", lastRow.id) };
            more = rows.length > limit;
          }
          if (rows.length <= limit) break; // no more rows
        }
        // Construct the wire from SQL rows directly
        const events = out.map(({ row, athlete }) => {
          const atDate = typeof row.at === "string" ? new Date(row.at) : row.at;
          return {
            id: toPublicId("pickupEvent", row.id),
            athleteId: toPublicId("athlete", row.athlete_id),
            eventId: row.event_id ? toPublicId("event", row.event_id as string) : null,
            outcome: row.outcome as string,
            method: row.method as string,
            collectorName: row.collector_name as string,
            authorisationId: row.authorisation_id
              ? toPublicId("pickupAuthorisation", row.authorisation_id as string)
              : null,
            code: row.code_hint ? `••••${row.code_hint}` : null,
            verifiedBy: toPublicId("user", row.verified_by as string),
            at: atDate.toISOString(),
            reason: row.reason as string,
            verifiedByName: row.verified_by_name as string,
            eventTitle: row.event_title as string | null,
            athleteName: athlete ? fullName(athlete) : "Athlete",
          };
        });
        const last = events.at(-1);
        return {
          events,
          nextCursor:
            out.length === limit && last
              ? encodeCursor({ k: last.at, id: last.id })
              : more && batchCursor
                ? encodeCursor({ k: batchCursor.k, id: batchCursor.id })
                : null,
        };
      });
    }),
);

export const consentReport = api(
  { expose: true, auth: true, method: "GET", path: "/safety/admin/consents" },
  async (): Promise<ConsentReportWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireConsole(a);
      return withTenant(await getOrm(), a, async (em) => {
        const athletes = (await em.find(AthleteRow, { status: "active" })).filter((x) =>
          consoleCovers(a, x.scopePath),
        );
        const entries = await consentEntries(
          em,
          athletes.map((x) => x.id),
        );
        const teams = await em.find(AthleteTeamRow, {});
        const rows = athletes
          .map((x) => ({
            athleteId: x.id as string,
            athleteName: fullName(x),
            teamName: teams.find((t) => t.athleteId === x.id)?.teamName ?? null,
            current: consentSet(entries, x.id, x),
          }))
          .sort((p, q) => p.athleteName.localeCompare(q.athleteName));
        const totals = {} as ConsentReportWire["totals"];
        for (const k of CONSENT_CENTER_KINDS)
          totals[k] = {
            granted: rows.filter((r) => r.current[k].granted).length,
            total: rows.length,
          };
        return { rows, totals };
      });
    }),
);

export const adminAccessLog = api(
  { expose: true, auth: true, method: "GET", path: "/safety/admin/access-log" },
  async (q: {
    athleteId?: Query<string>;
    actorUserId?: Query<string>;
    resource?: Query<string>;
  }): Promise<{ rows: AdminAccessLogRowWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requireConsole(a);
      return withTenant(await getOrm(), a, async (em) => {
        const where: Record<string, unknown> = {};
        if (q.athleteId) where.athleteId = q.athleteId;
        if (q.actorUserId) where.actorUserId = q.actorUserId;
        if (q.resource) where.resource = q.resource;
        // Safeguarding reads show only to the rota (who reads cases is itself sensitive).
        if (!holdsDsl(a))
          where.resource =
            q.resource && q.resource !== "safeguarding_case"
              ? q.resource
              : { $ne: "safeguarding_case" };
        const entries = await accessEntries(em, where);
        const kids = await athletesById(
          em,
          entries.map((e) => e.athleteId),
        );
        return {
          rows: entries
            .filter((e) => consoleCovers(a, kids.get(e.athleteId)?.scopePath ?? null))
            .map((e) => {
              const k = kids.get(e.athleteId);
              return { ...e, athleteName: k ? fullName(k) : "Athlete" };
            }),
        };
      });
    }),
);

export const adminIncidents = api(
  { expose: true, auth: true, method: "GET", path: "/safety/admin/incidents" },
  async (): Promise<{ incidents: IncidentWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requireConsole(a);
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          IncidentRow,
          {},
          { orderBy: { occurredAt: "desc" }, limit: 300 },
        );
        const kids = await athletesById(
          em,
          rows.map((r) => r.athleteId),
        );
        return {
          incidents: await incidentViews(
            em,
            a,
            rows.filter((r) => consoleCovers(a, kids.get(r.athleteId)?.scopePath ?? null)),
          ),
        };
      });
    }),
);

export const recordRtpClearance = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/safety/incidents/:incidentId/clearance",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    incidentId: string;
    clinician: string;
    reference: string;
  }): Promise<IncidentWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "safety.manage", null);
      let cleared: { recordId: string; athleteId: string } | null = null;
      const out = await write(a, "recordRtpClearance", req.idempotencyKey, async (em) => {
        const { i, x } = await incidentOr404(em, a, req.incidentId);
        if (!i.rtp)
          throw coded.failedPrecondition(
            "safety_this_incident_has_no_return",
            "This incident has no return-to-play plan",
          );
        if (req.clinician.trim().length < 3 || req.reference.trim().length < 3)
          throw coded.invalidArgument(
            "safety_record_clinician_and_clearance",
            "Record the clinician and the clearance reference",
          );
        i.rtp = {
          ...i.rtp,
          medicalClearance: {
            by: req.clinician.trim(),
            at: new Date().toISOString(),
            reference: req.reference.trim(),
          },
        };
        i.version += 1;
        await recordAudit(a, a.tenantID, {
          action: "incident.rtp_updated",
          scopePath: x.scopePath,
          target: { type: "incident", id: i.id, athleteId: x.id },
          changes: [{ field: "medicalClearance", after: "recorded", class: "special" }],
          idempotencyKey: req.idempotencyKey,
        });
        cleared = { recordId: `${i.id}:clearance`, athleteId: x.id as string };
        return (await incidentViews(em, a, [i]))[0]!;
      });
      if (cleared)
        await notifyRtp(a, {
          ...(cleared as { recordId: string; athleteId: string }),
          status: "cleared",
        });
      return out;
    }),
);

// --- emergency broadcasts -----------------------------------------------------------------------

async function recipientsFor(em: Em, eventIds: readonly string[]) {
  const out = new Map<
    string,
    { userId: string; name: string; role: string; athleteIds: Set<string> }
  >();
  for (const id of eventIds) {
    const s = await sessionOr404(id);
    const ids = s.roster.filter((r) => !s.declined.includes(r.athleteId)).map((r) => r.athleteId);
    const g = await guardiansOf(em, ids);
    for (const athleteId of ids)
      for (const u of g.get(athleteId) ?? []) {
        const cur = out.get(u) ?? {
          userId: u,
          name: "",
          role: "guardian",
          athleteIds: new Set<string>(),
        };
        cur.athleteIds.add(athleteId);
        out.set(u, cur);
      }
    for (const st of s.coachStaffIds.length
      ? await em.find(StaffRow, { id: { $in: s.coachStaffIds as never[] } })
      : [])
      if (st.userId && !out.has(st.userId))
        out.set(st.userId, {
          userId: st.userId,
          name: st.name,
          role: "staff",
          athleteIds: new Set(),
        });
  }
  const names = await userNames(em, [...out.keys()]);
  return [...out.values()].map((r) => ({
    ...r,
    name: r.name || names.get(r.userId) || "Guardian",
  }));
}

export const emergencyCandidates = api(
  { expose: true, auth: true, method: "GET", path: "/safety/emergency-candidates" },
  async (): Promise<{ candidates: EmergencyCandidateWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requireConsole(a);
      const sessions = (await sessionsBetween(new Date(), new Date(Date.now() + 2 * DAY))).filter(
        (x) => x.event.status === "scheduled",
      );
      return withTenant(await getOrm(), a, async (em) => {
        const out = [];
        for (const s of sessions)
          out.push({
            session: sessionRef(s),
            recipients: (await recipientsFor(em, [s.event.id])).length,
          });
        return { candidates: out };
      });
    }),
);

export const emergencyBroadcasts = api(
  { expose: true, auth: true, method: "GET", path: "/safety/emergency-broadcasts" },
  async (): Promise<{ broadcasts: EmergencyBroadcastWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requireConsole(a);
      return withTenant(await getOrm(), a, async (em) => {
        const out = [];
        for (const b of await em.find(BroadcastRow, {}, { orderBy: { sentAt: "desc" }, limit: 50 }))
          out.push(await broadcastView(em, b));
        return { broadcasts: out };
      });
    }),
);

/** API error codes whose message is written for people (scheduling's refusals). */
const USER_FACING: ReadonlySet<string> = new Set([
  "invalid_argument",
  "failed_precondition",
  "permission_denied",
  "not_found",
  "already_exists",
  "aborted",
  "out_of_range",
]);

/**
 * Hand a stored broadcast's alert to notifications (chunks of 500, keyed per broadcast and
 * recipient, so a second hand-off sends nobody anything twice), then mark it notified. The first
 * successful hand-off records `emergency.sent` and publishes `safety-alert`; a failed one records
 * `emergency.send_failed` (ids and counts only) and answers "The alert was not sent. Try again."
 * Recipients are read from the stored rows, so a retry or "Send again" reaches the same people.
 */
async function handOff(a: Caller, broadcastId: string): Promise<void> {
  const { b, recipientIds } = await withTenant(await getOrm(), a, async (em) => {
    const b = await em.findOneOrFail(BroadcastRow, { id: broadcastId as never });
    const rs = await em.find(RecipientRow, { broadcastId: b.id as never });
    return { b, recipientIds: rs.map((r) => r.userId as string) };
  });
  try {
    await emitIntentsOrThrow(
      emergencyAlertIntents({
        broadcastId: b.id,
        title: b.title,
        message: b.message,
        recipientUserIds: recipientIds,
        at: iso(b.sentAt)!,
      }),
    );
  } catch (e) {
    warn("safety: emergency alert hand-off failed", {
      error: e instanceof Error ? e.message : String(e),
    });
    await recordAudit(a, a.tenantID, {
      action: "emergency.send_failed",
      scopePath: a.grantedPaths[0] ?? "",
      target: { type: "emergency", id: b.id, label: b.kind },
      changes: [{ field: "recipients", after: recipientIds.length, class: "internal" }],
    });
    throw withCode(
      APIError.unavailable("The alert was not sent. Try again."),
      "safety_alert_not_sent",
    );
  }
  // Only the hand-off that moves it from "Not sent" records it as sent.
  const first = await withTenant(await getOrm(), a, (em) =>
    em.execute<{ id: string }[]>(
      `UPDATE emergency_broadcasts SET notified_at = now()
        WHERE id = ? AND notified_at IS NULL
          AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        RETURNING id::text AS id`,
      [fromPublicId("emergencyBroadcast", b.id)],
    ),
  );
  if (first.length) {
    await recordAudit(a, a.tenantID, {
      action: "emergency.sent",
      scopePath: a.grantedPaths[0] ?? "",
      target: { type: "emergency", id: b.id, label: b.title },
      changes: [
        { field: "kind", after: b.kind, class: "public" },
        { field: "recipients", after: recipientIds.length, class: "internal" },
      ],
    });
  }
  await publishAlert(a.tenantID, {
    kind: "emergency_sent",
    refId: b.id,
    athleteId: null,
    eventId: null,
    staffId: null,
    severity: b.kind,
    recipientUserIds: recipientIds,
  });
}

/**
 * The "cancel sessions" step of a sent alert, after the hand-off. Best effort per session (a
 * refusal is listed, never thrown). While the academy is read-only nothing is cancelled: the
 * alert is child safety, cancelling is a bulk administrative act on the schedule, outside the
 * safety list (lib/read-only.ts SAFETY_ALWAYS).
 */
async function cancelAfterAlert(
  a: Caller,
  b: { id: string; title: string; eventIds: readonly string[] },
): Promise<SessionNotCancelledWire[]> {
  const notCancelled: SessionNotCancelledWire[] = [];
  for (const eventId of b.eventIds) {
    const s = await sessionOr404(eventId).catch(() => null);
    if (!s || s.event.status !== "scheduled") continue;
    if (a.tenantReadOnly === true) {
      notCancelled.push({
        eventId: s.event.id,
        reason: "academy_read_only",
        message:
          "The academy is read-only, so this session was not cancelled. Cancel it from the schedule once a plan is active.",
      });
      continue;
    }
    try {
      await scheduling.cancelSession({
        idempotencyKey: `emb-${b.id}-${s.event.id}`.slice(0, 128),
        eventId: s.event.id,
        reason: b.title,
      });
    } catch (e) {
      // Scheduling's own sentence only when it is an answer written for people (a coded 4xx);
      // anything else (internal, unavailable) gets a generic line.
      notCancelled.push({
        eventId: s.event.id,
        reason: "cancel_failed",
        message:
          e instanceof APIError && USER_FACING.has(String(e.code)) && e.message
            ? e.message
            : "This session couldn't be cancelled. Cancel it from the schedule.",
      });
    }
  }
  return notCancelled;
}

const freshView = async (a: Caller, id: string) =>
  withTenant(await getOrm(), a, async (em) =>
    broadcastView(em, await em.findOneOrFail(BroadcastRow, { id: id as never })),
  );

export const sendEmergencyBroadcast = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/safety/emergency-broadcasts",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    kind: string;
    title: string;
    message: string;
    eventIds: string[];
    /** Also cancel the sessions with the title as the reason (never while read-only). */
    cancelSessions: boolean;
  }): Promise<SentEmergencyBroadcastWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "safety.manage", null);
      if (!["weather", "lightning", "facility", "security", "other"].includes(req.kind))
        throw coded.invalidArgument("safety_choose_kind_of_alert", "Choose the kind of alert");
      const sessions: Session[] = [];
      for (const id of req.eventIds) sessions.push(await sessionOr404(id));
      const out = await write(a, "sendEmergencyBroadcast", req.idempotencyKey, async (em) => {
        // A retry finds its broadcast by the stored key, even when the idempotency record is gone.
        const earlier = req.idempotencyKey
          ? await em.findOne(BroadcastRow, { requestKey: req.idempotencyKey })
          : null;
        if (earlier) return broadcastView(em, earlier);
        await rememberCaller(em, a, "staff");
        const recipients = await recipientsFor(em, req.eventIds);
        const why = validateBroadcast({
          title: req.title,
          message: req.message,
          recipientCount: recipients.length,
        });
        if (why) throw coded.invalidArgument("safety_invalid_argument", why);
        const b = em.create(BroadcastRow, {
          id: newPublicId("emergencyBroadcast") as never,
          tenantId: a.tenantID as never,
          kind: req.kind,
          title: req.title.trim(),
          message: req.message.trim(),
          eventIds: sessions.map((s) => s.event.id),
          sessions: sessions.map(sessionRef),
          sentBy: a.userID as never,
          sentByName: a.displayName,
          sentAt: new Date(),
          closedAt: null,
          notifiedAt: null,
          requestKey: req.idempotencyKey || null,
          cancelSessions: req.cancelSessions,
          discardedAt: null,
        });
        for (const r of recipients)
          em.create(RecipientRow, {
            broadcastId: b.id as never,
            userId: r.userId as never,
            tenantId: a.tenantID as never,
            name: r.name,
            role: r.role,
            athleteIds: [...r.athleteIds],
            ackAt: null,
            ackStatus: null,
            ackNote: null,
          });
        await em.flush();
        return broadcastView(em, b);
      });
      // The alert goes out FIRST, before anything happens to the sessions. A failed hand-off
      // fails the call ("The alert was not sent. Try again.") and leaves the alert "Not sent"
      // (staff see it with Send again / Discard; coaches and families don't); the retry with the
      // same key finds the stored broadcast and sends to the stored recipients, once each.
      await handOff(a, out.id);
      const notCancelled = req.cancelSessions ? await cancelAfterAlert(a, out) : [];
      return { ...(await freshView(a, out.id)), notCancelled };
    }),
);

/**
 * "Send again" for an alert that was stored but not sent (the hand-off failed and staff left the
 * page): hands the stored recipients off again (keyed per recipient, so nobody hears it twice),
 * marks it sent and runs the "cancel sessions" step exactly as the first send would have. An alert
 * that already went out is handed off again harmlessly and answers as it is.
 */
export const resendEmergencyBroadcast = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/safety/emergency-broadcasts/:id/resend",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<SentEmergencyBroadcastWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "safety.manage", null);
      fromPublicId("emergencyBroadcast", req.id);
      const b = await withTenant(await getOrm(), a, (em) =>
        em.findOne(BroadcastRow, { id: req.id as never }),
      );
      if (!b) throw coded.notFound("safety_alert_not_found", "alert not found");
      if (b.discardedAt)
        throw coded.failedPrecondition(
          "safety_alert_was_discarded",
          "This alert was discarded. Send a new alert instead.",
        );
      const wasSent = !!b.notifiedAt;
      await handOff(a, b.id);
      const notCancelled =
        !wasSent && b.cancelSessions
          ? await cancelAfterAlert(a, { id: b.id, title: b.title, eventIds: b.eventIds })
          : [];
      return { ...(await freshView(a, b.id)), notCancelled };
    }),
);

/**
 * "Discard" an alert that was stored but never sent: it is closed and kept for the record
 * (`emergency.discarded`), and never reaches anyone. Not available once the alert was sent.
 */
export const discardEmergencyBroadcast = api(
  { expose: true, auth: true, method: "PUT", path: "/safety/emergency-broadcasts/:id/discard" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<EmergencyBroadcastWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "safety.manage", null);
      return write(a, "discardEmergencyBroadcast", req.idempotencyKey, async (em) => {
        fromPublicId("emergencyBroadcast", req.id);
        const b = await em.findOne(BroadcastRow, { id: req.id as never });
        if (!b) throw coded.notFound("safety_alert_not_found", "alert not found");
        if (b.notifiedAt)
          throw coded.failedPrecondition(
            "safety_alert_was_sent",
            "This alert was sent, so it can't be discarded. Close it instead.",
          );
        if (!b.discardedAt) {
          const now = new Date();
          b.discardedAt = now;
          b.closedAt = now;
          await recordAudit(a, a.tenantID, {
            action: "emergency.discarded",
            scopePath: a.grantedPaths[0] ?? "",
            target: { type: "emergency", id: b.id, label: b.kind },
            idempotencyKey: req.idempotencyKey,
          });
          await em.flush();
        }
        return broadcastView(em, b);
      });
    }),
);

export const closeEmergencyBroadcast = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/safety/emergency-broadcasts/:id/close",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<EmergencyBroadcastWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "safety.manage", null);
      return write(a, "closeEmergencyBroadcast", req.idempotencyKey, async (em) => {
        fromPublicId("emergencyBroadcast", req.id);
        const b = await em.findOne(BroadcastRow, { id: req.id as never });
        if (!b) throw coded.notFound("safety_alert_not_found", "alert not found");
        if (!b.notifiedAt && !b.closedAt)
          throw coded.failedPrecondition(
            "safety_alert_not_sent_yet",
            "This alert was not sent. Send it again or discard it.",
          );
        if (!b.closedAt) {
          b.closedAt = new Date();
          await recordAudit(a, a.tenantID, {
            action: "emergency.closed",
            scopePath: a.grantedPaths[0] ?? "",
            target: { type: "emergency", id: b.id, label: b.title },
            idempotencyKey: req.idempotencyKey,
          });
        }
        return broadcastView(em, b);
      });
    }),
);
