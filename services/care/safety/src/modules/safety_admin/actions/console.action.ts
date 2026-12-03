import {
  CONSENT_CENTER_KINDS,
  consentStanding,
  CREDENTIAL_LABELS,
  checkSafeguardingTransition,
  dslQueue,
  isWithin,
  parseIsoDate,
  validateAutonomyPolicy,
  validateBroadcast,
  validateRatioRules,
  type AutonomyPolicy,
  type CredentialKind,
  type NotificationIntent,
  type RatioRule,
  type TriageHours,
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
import { canOpenConsolePath, type AcademorixPermission } from "@academorix/iam";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { files, identity, scheduling } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../safety/functions/audit-publish.function";
import { triageHoursOf } from "../../safety/services/triage-hours";
import { idempotencyStore } from "../../../infra/cache";
import {
  athletesById,
  coachesTeam,
  consoleCovers,
  dslRota,
  enrolInRota,
  fullName,
  guardiansOf,
  COMMUNITY_RAISER,
  holdsDsl,
  leadsCaseAt,
  loadSettings,
  notify,
  ownUploads,
  primaryRole,
  recordAccess,
  rememberCaller,
  rememberTenant,
  saveSettings,
  sessionOr404,
  sessionsByIds,
  academyRootOf,
  academyWide,
  alertInReach,
  sessionPaths,
  sessionRef,
  sessionsBetween,
  userNames,
  today,
  DAY,
  type Caller,
  type Em,
  type Session,
} from "../../read_model/services/core.service";
import { caseUpdateNotices } from "../../safeguarding/functions/case-notices.function";
import { isLimitedUser, limitedUsers } from "../../safety/services/staff-standing.service";
import { routeCase } from "../../safeguarding/actions/case-routing.action";
import { leadNamesWithin, rotaLeadsOf } from "../../safeguarding/actions/lead-scope.action";
import {
  leadsNode,
  ownLeadNodes,
  visibleAccessRows,
} from "../../safeguarding/functions/lead-scope.function";
import { runCancelIfDue } from "../../emergency/services/emergency-cancel.service";
import {
  anyoneTold,
  markLiveForVisibility,
  requestHandOff,
  STALE_ATTEMPT_MS,
} from "../../emergency/listeners/emergency-handoff.listener";
import { notifyRtp } from "../../session_safety/services/rtp-notices.service";
import {
  AthleteRow,
  AthleteTeamRow,
  BroadcastRow,
  type Broadcast,
  CaseRow,
  CredentialRow,
  DirectoryRow,
  IncidentRow,
  RecipientRow,
  StaffRow,
  type Case,
  type Staff,
} from "../../../database/entities/entities";
import { visibleKindsFor } from "../../safety/listeners/consent-features.listener";
import {
  accessEntries,
  incidentOr404,
  incidentViews,
} from "../../family_safety/actions/family.action";
import { unversionedPhotoPolicy } from "../services/consent-policy.service";
import { getOrm } from "../../../database/orm";
import {
  CREDENTIAL_KINDS,
  broadcastView,
  caseDetail,
  caseRow,
  consentEntries,
  consentSet,
  credentialRow,
  credentialsOf,
  ratioFor,
  teamNameMap,
} from "../../read_model/functions/views.function";
import { UniqueConstraintViolationException, raw, type InferEntity } from "@mikro-orm/core";
import type {
  AdminAccessLogRowWire,
  AdminPickupEventWire,
  ConsentReportWire,
  CredentialBoardWire,
  CredentialRowWire,
  EmergencyBroadcastWire,
  EmergencyCandidateWire,
  SentEmergencyBroadcastWire,
  IncidentWire,
  RatioRuleWire,
  SafeguardingCaseDetailWire,
  SafeguardingQueueWire,
  SafetySettingsWire,
  PickupPolicyWire,
  AutonomyPolicyWire,
} from "../../safety/functions/wire.function";
import { gate } from "../../safety/functions/gate";
import { callerName } from "../../safety/functions/caller-name";

/*
 * Console endpoints. Safety settings, credentials and broadcasts need `safety.manage`; the
 * read-only boards need the console. Safeguarding cases are the exception: only the DSL rota
 * (the restricted `safeguarding.cases.read`, which owner / admin never hold) and people a DSL
 * assigned or added may read one — and the rows are behind a RESTRICTIVE RLS policy that only
 * `withCases` opens, after that check.
 */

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

function requireConsole(a: Caller) {
  requirePermission(a, "console.access", null);
}

/** The console page the credential board serves (/health/credentials). */
const CREDENTIALS_PAGE = "/health/credentials";

/**
 * ACA-3192: the credential board is the Staff credentials page's data, so it answers only a caller
 * who may open that page: the same console-area rule the console's nav and route gate read
 * (`safety.manage`, or `reception.checkin`: the front desk and a head coach). Before, any console
 * role (a coach, finance, medical staff) read every staff member's credentials.
 */
function mayReadCredentialBoard(a: Caller): boolean {
  return canOpenConsolePath((p) => can(a, p, null), CREDENTIALS_PAGE);
}

function requireCredentialsPage(a: Caller) {
  if (!mayReadCredentialBoard(a))
    throw coded.permissionDenied(
      "missing_permission",
      "missing permission safety.manage or reception.checkin",
    );
}

/**
 * The permissions a credential row is read under, node by node: the Staff credentials page's own
 * (console area "credentials"). Written out here, not read from the area, so a later widening of
 * the page for presentation never widens whose rows a caller gets.
 */
const CREDENTIAL_READERS = [
  "safety.manage",
  "reception.checkin",
] as const satisfies readonly AcademorixPermission[];

/**
 * ACA-3192 follow-up (CTO 3 Dec): whose credentials the caller may see, by node (grants and
 * scope), decided here and never by the client. One of `perms` held on the academy's root (owner,
 * admin, the academy's front desk): every staff member. Otherwise (a head coach, whose grant sits
 * on their team's node; any role granted on a branch or a team) only staff on a team whose node
 * such a grant covers. Staff with no team, or whose teams have no node here, are the academy's:
 * root holders only (fail closed). RLS keeps every other academy's staff out first.
 */
async function staffReach(
  em: Em,
  a: Caller,
  perms: readonly AcademorixPermission[],
): Promise<(s: Staff) => boolean> {
  const root = academyRootOf(a);
  if (root && perms.some((p) => can(a, p, root))) return () => true;
  const nodes = new Map(
    (await em.find(AthleteTeamRow, {})).map((r) => [r.teamId as string, r.teamPath]),
  );
  return (s) =>
    s.teamIds.some((t) => {
      const path = nodes.get(t);
      return !!path && perms.some((p) => can(a, p, path));
    });
}

// --- safeguarding cases (restricted) ------------------------------------------------------------

/** Run with the case table opened (RLS `app.safeguarding = 'on'`) — only after the rota check. */
/** The name a case shows when it names no child (a community report on an untagged item). */
const NO_ATHLETE = "No athlete named";

async function withCases<T>(em: Em, fn: () => Promise<T>): Promise<T> {
  await em.execute("select set_config('app.safeguarding', 'on', true)");
  return fn();
}

/**
 * Whether the caller may read the case on `node` (ACA-3088, grants ∩ scope): a lead of that node by
 * the shared lead rule (a root lead every case, a branch lead the cases inside their branch), or a
 * person the case names (assigned, or a reader a lead added). Owner and admin are neither.
 */
function canRead(
  a: Caller,
  c: Pick<Case, "id" | "assignedTo" | "restrictedTo">,
  node: string,
): boolean {
  return (
    c.assignedTo === a.userID ||
    c.restrictedTo.includes(a.userID) ||
    (!!node && leadsCaseAt(a, node, c.id as string))
  );
}

async function readableCases(em: Em, a: Caller): Promise<Case[]> {
  // ACA-1372: staff under 18 and volunteers never see a safeguarding case, whoever named them.
  if (await isLimitedUser(em, a.userID, today())) return [];
  // Non-leads only see the cases they were assigned or added to.
  if (!holdsDsl(a))
    return em.find(
      CaseRow,
      {
        $or: [{ assignedTo: a.userID as never }, { restrictedTo: { $contains: [a.userID] } }],
      } as never,
      { orderBy: { raisedAt: "asc" } },
    );
  // A lead of some node: each case on its own node (ACA-3088), so a branch lead sees only the
  // cases inside their branch (and any case that names them).
  const all = await em.find(CaseRow, {}, { orderBy: { raisedAt: "asc" } });
  const kids = await athletesById(
    em,
    all.map((c) => c.athleteId).filter((id): id is NonNullable<typeof id> => !!id),
  );
  const root = academyRootOf(a) ?? "";
  return all.filter((c) =>
    canRead(a, c, (c.athleteId ? kids.get(String(c.athleteId))?.scopePath : undefined) ?? root),
  );
}

export const safeguardingCases = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/safeguarding/cases",
    sensitive: true,
  },
  async (): Promise<SafeguardingQueueWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("safeguarding", a.tenantID);
      const hours = await triageHoursOf(a.tenantID);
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
          ).map((x) => caseRow(x.c, name(x.c.athleteId), hours)),
          closed: mine
            .filter((c) => c.status === "closed")
            .sort((x, y) => y.raisedAt.getTime() - x.raisedAt.getTime())
            .map((c) => caseRow(c, name(c.athleteId), hours)),
          // ACA-3101: the leads whose reach meets the nodes this queue is about (the caller's own
          // lead nodes and its cases' nodes): never a lead of another branch.
          dslNames: await leadNamesWithin(a.tenantID, await dslRota(em), [
            ...ownLeadNodes(a.grants, a.userID, new Date()),
            ...mine.map((c) => kids.get(String(c.athleteId ?? ""))?.scopePath ?? academyRootOf(a)),
          ]),
          triageHours: { ...hours },
        };
      });
    }),
);

/** A case's node (ACA-2649): its athlete's, or the academy root for a concern with no athlete. */
async function caseNode(em: Em, a: Caller, c: Pick<Case, "athleteId">): Promise<string> {
  const id = c.athleteId ? String(c.athleteId) : null;
  const x = id ? (await athletesById(em, [id])).get(id) : undefined;
  return x?.scopePath ?? academyRootOf(a) ?? "";
}

async function caseOr404(em: Em, a: Caller, id: string): Promise<Case> {
  fromPublicId("safeguardingCase", id);
  // ACA-1372: staff under 18 and volunteers never read a case (answered as not found).
  if (await isLimitedUser(em, a.userID, today()))
    throw coded.notFound("safety_case_not_found", "case not found");
  const c = await withCases(em, () => em.findOne(CaseRow, { id: id as never }));
  if (!c || !canRead(a, c, await caseNode(em, a, c)))
    throw coded.notFound("safety_case_not_found", "case not found");
  return c;
}

async function detail(
  em: Em,
  a: Caller,
  c: Case,
  hours: TriageHours,
): Promise<SafeguardingCaseDetailWire> {
  const x = c.athleteId ? await em.findOne(AthleteRow, { id: c.athleteId as never }) : null;
  return caseDetail(
    c,
    x ? fullName(x) : c.athleteId ? "Athlete" : NO_ATHLETE,
    // ACA-3101: the readers it lists are the leads of the case's own node, never the whole rota.
    await rotaLeadsOf(a.tenantID, await dslRota(em), await caseNode(em, a, c)),
    hours,
  );
}

export const safeguardingCase = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/safeguarding/cases/:id",
    sensitive: true,
  },
  async ({ id }: { id: string }): Promise<SafeguardingCaseDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("safeguarding", a.tenantID);
      const hours = await triageHoursOf(a.tenantID);
      return withTenant(await getOrm(), a, async (em) => {
        await enrolInRota(em, a);
        const c = await caseOr404(em, a, id);
        const x = c.athleteId ? await em.findOne(AthleteRow, { id: c.athleteId as never }) : null;
        if (x)
          await recordAccess(
            em,
            { userId: a.userID, name: await callerName(a), role: primaryRole(a) },
            a.tenantID,
            x,
            "safeguarding_case",
            `Case ${c.reference}`,
            null,
            a,
            { id: c.id as string, reference: c.reference },
          );
        return caseReporter(em, a, c, await detail(em, a, c, hours));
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
  if (c.raisedByName !== COMMUNITY_RAISER) return d;
  // A lead of the case's own node only (ACA-3088), never a reader the lead added.
  if (!leadsCaseAt(a, await caseNode(em, a, c), c.id as string)) return d;
  const { users } = await identity.userDirectory({ userIds: [c.raisedBy as string] });
  const x = c.athleteId ? await em.findOne(AthleteRow, { id: c.athleteId as never }) : null;
  await recordAudit(a, a.tenantID, {
    action: "record.viewed",
    scopePath: x?.scopePath ?? "",
    target: { type: "safeguarding_case", id: c.id, label: c.reference },
    reason: "Safeguarding lead: who made the community report (CD-26)",
  });
  return { ...d, reportedByName: users[0]?.name ?? null };
}

/** One evidence file on a case, signed (5 min) for the case's readers; each read is logged. */
export const caseEvidenceUrl = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/safeguarding/cases/:caseId/evidence/:fileId",
    sensitive: true,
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
      await gate.requireModule("safeguarding", a.tenantID);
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
            { userId: a.userID, name: await callerName(a), role: primaryRole(a) },
            a.tenantID,
            x,
            "safeguarding_case",
            `Case ${c.reference} evidence`,
            null,
            a,
            { id: c.id as string, reference: c.reference },
          );
      });
      return files.ownedFileUrl({ fileId, ownerId: caseId, purpose: "safeguarding_evidence" });
    }),
);

export const updateSafeguardingCase = api(
  {
    expose: true,
    sensitive: true,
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
      await gate.requireModule("safeguarding", a.tenantID);
      const hours = await triageHoursOf(a.tenantID);
      const evidence = await ownUploads(a, req.addEvidence, "safeguarding_evidence");
      // NL7: the case's readers hear "a case was updated", nothing else (case-notices.ts).
      let notices: NotificationIntent[] = [];
      const out = await write(a, "updateSafeguardingCase", req.idempotencyKey, async (em) => {
        const c = await caseOr404(em, a, req.caseId);
        // On the case's own node (ACA-2649): the rota's permissions decide there, never from a
        // grant on another branch; the people the case names (assigned, added) keep their access.
        const node = await caseNode(em, a, c);
        const named = c.assignedTo === a.userID || c.restrictedTo.includes(a.userID);
        // ACA-3088: a lead of the case's node by the shared lead rule (a branch lead inside their
        // branch, a conditioned grant only while iam's evaluator says its conditions hold).
        const rota = leadsCaseAt(a, node, c.id as string);
        if (!can(a, "safeguarding.cases.manage", node) && !named && !rota)
          throw coded.notFound("safety_case_not_found", "case not found");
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
        if ((req.assignTo !== undefined || req.addReader) && !rota)
          throw coded.permissionDenied(
            "safety_only_dsl_rota_can_share",
            "Only the DSL rota can share a case",
          );
        // ACA-1372: never to a member of staff under 18 or a volunteer.
        const sharedWith = [req.assignTo, req.addReader].filter((u): u is string => !!u);
        if (sharedWith.length && (await limitedUsers(em, sharedWith, today())).size)
          throw coded.failedPrecondition(
            "safety_case_reader_limited",
            "Staff under 18 and volunteers can't be given a safeguarding case",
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
              byName: await callerName(a),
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
          // No child, no assignee and no lead's note on the chain (ACA-2200): the chain is wider than
          // the rota. Who the case is about, who holds it and what was written stay in the case.
          target: { type: "safeguarding_case", id: c.id, label: c.reference },
          changes: [
            { field: "status", before: before.status, after: c.status, class: "special" },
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
          // ACA-3088: the leads of the case's own node (its branch's and the root's), never a
          // branch lead from elsewhere on the rota.
          (
            await routeCase(
              a.tenantID,
              (await dslRota(em)).map((r) => r.userId),
              node,
              c.id as string,
            )
          ).recipients,
          a.userID,
          new Date().toISOString(),
        );
        return detail(em, a, c, hours);
      });
      // After the commit, so a rollback never leaves a phantom notice; best effort.
      await notify(notices);
      return out;
    }),
);

// --- credentials --------------------------------------------------------------------------------

export const credentialBoard = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/credentials",
  },
  async (): Promise<CredentialBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("credentials", a.tenantID);
      requireCredentialsPage(a);
      return withTenant(await getOrm(), a, async (em) => {
        const inReach = await staffReach(em, a, CREDENTIAL_READERS);
        const staff = (await em.find(StaffRow, {}, { orderBy: { name: "asc" } })).filter(inReach);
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
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/safety/credentials" },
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
      await gate.requireModule("credentials", a.tenantID);
      requirePermission(a, "safety.manage", null);
      return write(a, "saveCredential", req.idempotencyKey, async (em) => {
        fromPublicId("staff", req.staffId);
        const s = await em.findOne(StaffRow, { id: req.staffId as never });
        // ACA-3192 follow-up: a staff member outside the caller's safety.manage reach is not found
        // (the answer is their credential row), as one in another academy is.
        if (!s || !(await staffReach(em, a, ["safety.manage"]))(s))
          throw coded.notFound("safety_staff_member_not_found", "staff member not found");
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
  // A preview: the first 8 scheduled sessions only (never the whole two days).
  const upcoming = await sessionsBetween(new Date(), new Date(Date.now() + 2 * DAY), {
    first: 8,
    scheduledOnly: true,
  });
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
    // ACA-3101: the leads whose reach meets the caller's own nodes (a branch's console sees its
    // branch's leads and the root's), never a lead of another branch.
    dslNames: await leadNamesWithin(a.tenantID, await dslRota(em), a.grantedPaths),
    ratioPreview: preview,
  };
}

export const safetySettings = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/safety/settings" },
  async (): Promise<SafetySettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
      requireConsole(a);
      return withTenant(await getOrm(), a, (em) => settingsView(em, a));
    }),
);

export const saveRatioRules = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/safety/settings/ratio" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    rules: RatioRuleWire[];
  }): Promise<SafetySettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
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
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/safety/settings/pickup" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    policy: PickupPolicyWire;
  }): Promise<SafetySettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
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
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/safety/settings/autonomy" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    policy: AutonomyPolicyWire;
  }): Promise<SafetySettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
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
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/admin/pickups",
    sensitive: true,
  },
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
      await gate.requireModule("pickup", a.tenantID);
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
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/admin/consents",
  },
  async (): Promise<ConsentReportWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("consents", a.tenantID);
      requireConsole(a);
      const visibleKinds = await visibleKindsFor(a);
      return withTenant(await getOrm(), a, async (em) => {
        const athletes = (await em.find(AthleteRow, { status: "active" })).filter((x) =>
          consoleCovers(a, x.scopePath),
        );
        const entries = await consentEntries(
          em,
          athletes.map((x) => x.id),
        );
        const photoPolicy = await unversionedPhotoPolicy(a.tenantID);
        const teams = await em.find(AthleteTeamRow, {});
        const rows = athletes
          .map((x) => ({
            athleteId: x.id as string,
            athleteName: fullName(x),
            teamName: teams.find((t) => t.athleteId === x.id)?.teamName ?? null,
            current: consentSet(entries, x.id, x, photoPolicy),
          }))
          .sort((p, q) => p.athleteName.localeCompare(q.athleteName));
        const totals = {} as ConsentReportWire["totals"];
        const now = new Date();
        for (const k of CONSENT_CENTER_KINDS) {
          const standing = rows.map((r) => ({
            s: consentStanding(k, r.current[k], now),
            askAgain: !!r.current[k].askAgain,
          }));
          totals[k] = {
            // In force only: a yes to an older wording is "ask again", not granted (ACA-2158).
            // ACA-2584: only the person's own yes is "granted"; a paper form on file and a migrated
            // staff-recorded yes are counted apart, never added to it.
            granted: standing.filter((x) => x.s === "given" && !x.askAgain).length,
            paper: standing.filter((x) => x.s === "paper").length,
            paperLegacy: standing.filter((x) => x.s === "paper_legacy").length,
            total: rows.length,
          };
        }
        return { visibleKinds, rows, totals };
      });
    }),
);

export const adminAccessLog = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/admin/access-log",
  },
  async (q: {
    athleteId?: Query<string>;
    actorUserId?: Query<string>;
    resource?: Query<string>;
  }): Promise<{ rows: AdminAccessLogRowWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("accessLog", a.tenantID);
      requireConsole(a);
      return withTenant(await getOrm(), a, async (em) => {
        const where: Record<string, unknown> = {};
        if (q.athleteId) where.athleteId = q.athleteId;
        if (q.actorUserId) where.actorUserId = q.actorUserId;
        if (q.resource) where.resource = q.resource;
        // Safeguarding reads show only to a lead of the child's node (who reads cases is itself
        // sensitive; ACA-3101: a branch lead sees their branch's case reads, a root lead all).
        const lead = holdsDsl(a);
        if (!lead)
          where.resource =
            q.resource && q.resource !== "safeguarding_case"
              ? q.resource
              : { $ne: "safeguarding_case" };
        const all = await accessEntries(em, where);
        const kids = await athletesById(
          em,
          all.map((e) => e.athleteId),
        );
        const root = academyRootOf(a);
        const now = new Date();
        const entries = lead
          ? visibleAccessRows(all, (id) =>
              leadsNode(a.grants, a.userID, kids.get(id)?.scopePath || root, now),
            )
          : all;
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

/**
 * Whether the caller could report an incident for at least one athlete: attendance.take on one
 * of the athletes' teams, decided as `reportIncident` decides it (`coachesTeam`). One query.
 */
export const adminIncidentReporting = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/admin/incidents/reporting",
  },
  async (): Promise<{ canReport: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("incidents", a.tenantID);
      requireConsole(a);
      return withTenant(await getOrm(), a, async (em) => {
        const teams = await em.find(AthleteTeamRow, {});
        return { canReport: teams.some((t) => coachesTeam(a, t.teamId, t.teamPath)) };
      });
    }),
);

export const adminIncidents = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/admin/incidents",
    sensitive: true,
  },
  async (): Promise<{ incidents: IncidentWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("incidents", a.tenantID);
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
    sensitive: true,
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
      await gate.requireModule("incidents", a.tenantID);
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

interface Recipient {
  userId: string;
  name: string;
  role: string;
  athleteIds: Set<string>;
}

/**
 * Who an alert for each of these sessions reaches, per session: the guardians of the roster
 * (minus the athletes who declined), then the session's coaches who have a login. Counted from
 * the sessions in hand: one guardian lookup over every athlete and one staff lookup over every
 * coach, whatever the number of sessions (the emergency list may hold hundreds).
 */
async function recipientsBySession(
  em: Em,
  sessions: readonly Session[],
): Promise<Map<string, Map<string, Recipient>>> {
  const athletesOf = (s: Session) =>
    s.roster.filter((r) => !s.declined.includes(r.athleteId)).map((r) => r.athleteId);
  const guardians = await guardiansOf(em, sessions.flatMap(athletesOf));
  const coachIds = [...new Set(sessions.flatMap((s) => s.coachStaffIds))];
  const staff = new Map(
    (coachIds.length ? await em.find(StaffRow, { id: { $in: coachIds as never[] } }) : []).map(
      (st) => [st.id as string, st],
    ),
  );
  const out = new Map<string, Map<string, Recipient>>();
  for (const s of sessions) {
    const by = new Map<string, Recipient>();
    for (const athleteId of athletesOf(s))
      for (const u of guardians.get(athleteId) ?? []) {
        const cur = by.get(u) ?? { userId: u, name: "", role: "guardian", athleteIds: new Set() };
        cur.athleteIds.add(athleteId);
        by.set(u, cur);
      }
    for (const id of s.coachStaffIds) {
      const st = staff.get(id);
      if (st?.userId && !by.has(st.userId))
        by.set(st.userId, {
          userId: st.userId,
          name: st.name,
          role: "staff",
          athleteIds: new Set(),
        });
    }
    out.set(s.event.id, by);
  }
  return out;
}

/** Everyone an alert for these sessions reaches, in session order, each person once, named. */
async function recipientsFor(em: Em, sessions: readonly Session[]) {
  const per = await recipientsBySession(em, sessions);
  const out = new Map<string, Recipient>();
  for (const s of sessions)
    for (const r of per.get(s.event.id)?.values() ?? []) {
      const cur = out.get(r.userId);
      if (!cur) out.set(r.userId, { ...r, athleteIds: new Set(r.athleteIds) });
      else for (const id of r.athleteIds) cur.athleteIds.add(id);
    }
  const names = await userNames(em, [...out.keys()]);
  return [...out.values()].map((r) => ({
    ...r,
    name: r.name || names.get(r.userId) || "Guardian",
  }));
}

export const emergencyCandidates = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/emergency-candidates",
  },
  async (): Promise<{ candidates: EmergencyCandidateWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("emergency", a.tenantID);
      requireConsole(a);
      // Keep the two-day emergency window, narrowed to the sender's own grants.
      const sessions = (
        await sessionsBetween(new Date(), new Date(Date.now() + 2 * DAY), { mine: true })
      ).filter((x) => x.event.status === "scheduled");
      return withTenant(await getOrm(), a, async (em) => {
        const per = await recipientsBySession(em, sessions);
        return {
          candidates: sessions.map((s) => ({
            session: sessionRef(s),
            recipients: per.get(s.event.id)?.size ?? 0,
          })),
        };
      });
    }),
);

const LISTED_ALERTS = 50;
const ALERT_PAGE = 200;

/**
 * The newest 50 alerts the caller may see in the console list (`alertInReach`): every alert for
 * a caller with a grant on the whole academy; otherwise only alerts touching at least one session
 * under the caller's own grants (the scope the candidate list uses). Others are simply absent: no
 * count, no hint. Paged by (sent time to the millisecond, id), the cursor carried from the row as
 * read, so an alert sent while the list is read can't push a row into the next page twice.
 */
async function visibleBroadcasts(a: Caller): Promise<Broadcast[]> {
  const orm = await getOrm();
  const page = (limit: number, after?: { sentAt: Date; id: string }) =>
    withTenant(orm, a, (em) =>
      em.find(
        BroadcastRow,
        after
          ? {
              $and: [
                {
                  [raw(
                    (al) =>
                      `(date_trunc('milliseconds', ${al}.sent_at), ${al}.id) < (?::timestamptz, ?::uuid)`,
                    [after.sentAt.toISOString(), fromPublicId("emergencyBroadcast", after.id)],
                  )]: [],
                },
              ],
            }
          : {},
        {
          // An array: MikroORM 7 refuses a raw SQL key and a field key in one object.
          orderBy: [
            { [raw((al) => `date_trunc('milliseconds', ${al}.sent_at)`)]: "desc" },
            { id: "desc" },
          ],
          limit,
        },
      ),
    );
  if (academyWide(a)) return page(LISTED_ALERTS);
  const out: Broadcast[] = [];
  let after: { sentAt: Date; id: string } | undefined;
  while (out.length < LISTED_ALERTS) {
    const rows = await page(ALERT_PAGE, after);
    const paths = await sessionPaths(rows.flatMap((b) => b.eventIds));
    for (const b of rows) if (out.length < LISTED_ALERTS && alertInReach(a, b, paths)) out.push(b);
    if (rows.length < ALERT_PAGE) break;
    const last = rows[rows.length - 1]!;
    after = { sentAt: last.sentAt, id: last.id as string };
  }
  return out;
}

export const emergencyBroadcasts = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/emergency-broadcasts",
  },
  async (): Promise<{ broadcasts: EmergencyBroadcastWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("emergency", a.tenantID);
      requireConsole(a);
      const shown = await visibleBroadcasts(a);
      return withTenant(await getOrm(), a, async (em) => {
        const out = [];
        for (const b of shown) out.push(await broadcastView(em, b));
        return { broadcasts: out };
      });
    }),
);

const freshView = async (a: Caller, id: string) =>
  withTenant(await getOrm(), a, async (em) =>
    broadcastView(em, await em.findOneOrFail(BroadcastRow, { id: id as never })),
  );

/**
 * Send again, Close and Discard act on an alert only inside the caller's own safety scope, like
 * the send: `safety.manage` on every one of its sessions, or on the whole academy (an unscoped
 * grant: no session read needed). Anything else answers exactly like an alert that doesn't exist
 * (no existence leak). A session scheduling no longer has blocks Send again; Close and Discard
 * pass it when at least one session remains and every remaining one is in scope.
 */
async function requireAlertInScope(
  a: Caller,
  b: { eventIds: readonly string[] },
  opts: { goneSessionsOk?: boolean } = {},
) {
  const root = academyRootOf(a);
  if (root && can(a, "safety.manage", root)) return;
  const ids = [...new Set(b.eventIds)];
  const found = await sessionsByIds(ids);
  // Close and Discard: a session deleted from the schedule doesn't count against the sender, as
  // long as at least one session remains and every remaining one is in scope.
  const goneOk = opts.goneSessionsOk && found.length > 0;
  if (
    (!goneOk && found.length !== ids.length) ||
    found.some((s) => !can(a, "safety.manage", s.scopePath))
  )
    throw coded.notFound("safety_alert_not_found", "alert not found");
}

/**
 * Ask for an alert's hand-off from a request (send, Send again) and answer at once: the job (and the
 * sweeper behind it) delivers, chunk by chunk, so the request never waits for a fan-out that can
 * outlast the gateway's limit (ACA-2190). The "cancel sessions" step runs with the caller's own
 * authority when an earlier delivery already made it due (claimed once across every path:
 * `runCancelIfDue`; the stored `cancel_sessions` decides), and from the job once the first chunk is
 * confirmed. The answer is the alert as it stands ("Sending to N": `handedOff` of the recipients);
 * if the job can't be staged (after a few tries) staff are told and the sweeper still carries on.
 */
async function deliverFromRequest(a: Caller, id: string): Promise<SentEmergencyBroadcastWire> {
  await runCancelIfDue(a, id);
  const r = await requestHandOff(a, id);
  return { ...(await freshView(a, id)), restQueued: r.queued };
}

export const sendEmergencyBroadcast = api(
  {
    expose: true,
    sensitive: true,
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
      await gate.requireModule("emergency", a.tenantID);
      requirePermission(a, "safety.manage", null);
      if (!["weather", "lightning", "facility", "security", "other"].includes(req.kind))
        throw coded.invalidArgument("safety_choose_kind_of_alert", "Choose the kind of alert");
      // Only sessions inside the sender's own safety scope: the set the candidate list shows.
      // Another branch's session answers exactly like one that doesn't exist (no existence
      // leak); an academy-wide alert needs safety.manage on the whole academy.
      const sessions: Session[] = [];
      for (const id of req.eventIds) {
        const s = await sessionOr404(id);
        if (!can(a, "safety.manage", s.scopePath))
          throw coded.notFound("safety_session_not_found", "session not found");
        sessions.push(s);
      }
      const byKey = async () =>
        req.idempotencyKey
          ? withTenant(await getOrm(), a, (em) =>
              em.findOne(BroadcastRow, { requestKey: req.idempotencyKey }),
            )
          : null;
      let out: EmergencyBroadcastWire;
      try {
        out = await write(a, "sendEmergencyBroadcast", req.idempotencyKey, async (em) => {
          // A retry finds its broadcast by the stored key, even when the idempotency record is gone.
          const earlier = req.idempotencyKey
            ? await em.findOne(BroadcastRow, { requestKey: req.idempotencyKey })
            : null;
          if (earlier) return broadcastView(em, earlier);
          await rememberCaller(em, a, "staff");
          const recipients = await recipientsFor(em, sessions);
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
            sentByName: await callerName(a),
            sentAt: new Date(),
            closedAt: null,
            notifiedAt: null,
            handedOff: 0,
            handoffCompletedAt: null,
            handoffStartedAt: null,
            handoffRunning: 0,
            sentRecordedAt: null,
            requestKey: req.idempotencyKey || null,
            cancelSessions: req.cancelSessions,
            cancelClaimedAt: null,
            cancelResult: null,
            discardedAt: null,
            // Asked for with the alert: a process that dies before staging the job leaves a row
            // the sweeper finds.
            handoffRequestedAt: new Date(),
            handoffLease: null,
            handoffSweeps: 0,
            handoffGaveUpAt: null,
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
              notifiedAt: null,
            });
          await em.flush();
          return broadcastView(em, b);
        });
      } catch (e) {
        // Two first sends with the same key at once: the loser's insert hits the unique key; it
        // is a replay of the winner's broadcast, not an error.
        const earlier = isUniqueViolation(e) ? await byKey() : null;
        if (!earlier) throw e;
        out = await freshView(a, earlier.id);
      }
      // The alert goes out FIRST, before anything happens to the sessions; the stored
      // `cancel_sessions` decides the cancel step (a retry's own flag doesn't).
      return deliverFromRequest(a, out.id);
    }),
);

const isUniqueViolation = (e: unknown) =>
  e instanceof UniqueConstraintViolationException ||
  (e as { code?: string } | null)?.code === "23505";

/**
 * "Send again" an alert that is not yet sent to everyone ("Not sent", or "Sending: n of N"):
 * hands the remaining recipients off (keyed per recipient, so nobody hears it twice). If this
 * call makes the alert live, it runs the "cancel sessions" step the first send asked for, once.
 */
export const resendEmergencyBroadcast = api(
  {
    expose: true,
    sensitive: true,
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
      await gate.requireModule("emergency", a.tenantID);
      requirePermission(a, "safety.manage", null);
      fromPublicId("emergencyBroadcast", req.id);
      const b = await withTenant(await getOrm(), a, (em) =>
        em.findOne(BroadcastRow, { id: req.id as never }),
      );
      if (!b) throw coded.notFound("safety_alert_not_found", "alert not found");
      await requireAlertInScope(a, b);
      return deliverFromRequest(a, b.id);
    }),
);

/**
 * "Discard" an alert nobody was told about: it is closed and kept for the record
 * (`emergency.discarded`) and never handed off. Refused once anyone was told (`notified_at`) and
 * while a hand-off attempt is running; the hand-off takes the same row lock, so neither can slip
 * past the other. Tagged `safety-always`: it sends nothing, and in a read-only academy it is the
 * only way out of an unsent alert.
 */
export const discardEmergencyBroadcast = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/safety/emergency-broadcasts/:id/discard",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<EmergencyBroadcastWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("emergency", a.tenantID);
      requirePermission(a, "safety.manage", null);
      fromPublicId("emergencyBroadcast", req.id);
      const marker = async () =>
        withTenant(await getOrm(), a, (em) => em.findOne(BroadcastRow, { id: req.id as never }));
      // A hand-off was ever requested (or an attempt started) and nobody is recorded as told: ask
      // notifications first (an attempt can fail part-way, or crash; a job lost before it claimed
      // the alert is covered too). Someone has it: it is live, refuse. Can't tell: refuse and ask
      // to try again (never discard an alert someone may have).
      const before = await marker();
      if (!before) throw coded.notFound("safety_alert_not_found", "alert not found");
      await requireAlertInScope(a, before, { goneSessionsOk: true });
      if (!before.notifiedAt && (before.handoffRequestedAt || before.handoffStartedAt)) {
        const told = await anyoneTold(a, req.id);
        if (told === "unknown")
          throw withCode(
            APIError.unavailable(
              "We couldn't check whether anyone got this alert. Try again in a moment.",
            ),
            "safety_alert_check_failed",
          );
        if (told === "yes") {
          await markLiveForVisibility(a, req.id);
          throw coded.failedPrecondition(
            "safety_alert_was_sent",
            "This alert reached people, so it can't be discarded. Close it instead.",
          );
        }
      }
      const stale =
        !before.notifiedAt &&
        before.handoffRunning > 0 &&
        (!before.handoffStartedAt ||
          Date.now() - before.handoffStartedAt.getTime() > STALE_ATTEMPT_MS);
      return write(a, "discardEmergencyBroadcast", req.idempotencyKey, async (em) => {
        const [row] = await em.execute<
          { notified: boolean; running: boolean; discarded: boolean }[]
        >(
          `SELECT notified_at IS NOT NULL AS notified,
                  (handoff_running > 0 AND (? = false OR handoff_started_at > now() - interval '2 minutes'))
                    AS running,
                  discarded_at IS NOT NULL AS discarded
             FROM emergency_broadcasts
            WHERE id = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
            FOR UPDATE`,
          [stale, fromPublicId("emergencyBroadcast", req.id)],
        );
        if (!row) throw coded.notFound("safety_alert_not_found", "alert not found");
        if (row.notified)
          throw coded.failedPrecondition(
            "safety_alert_was_sent",
            "This alert reached people, so it can't be discarded. Close it instead.",
          );
        if (row.running)
          throw coded.failedPrecondition(
            "safety_alert_sending",
            "This alert is being sent. Wait a moment, then look again.",
          );
        const b = await em.findOneOrFail(BroadcastRow, { id: req.id as never });
        if (!row.discarded) {
          const now = new Date();
          b.discardedAt = now;
          b.closedAt = now;
          // A crashed attempt's marker (checked above: nobody holds the alert) is cleared.
          b.handoffRunning = 0;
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

/** Recipients of an alert shown "not delivered": not delivered, not acknowledged (ACA-2251). */
async function unconfirmedUndelivered(em: Em, broadcastId: string): Promise<number> {
  const [row] = await em.execute<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM emergency_recipients
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND broadcast_id = ?::uuid AND undelivered_at IS NOT NULL AND ack_at IS NULL`,
    [fromPublicId("emergencyBroadcast", broadcastId)],
  );
  return row?.n ?? 0;
}

/**
 * ACA-2251 (completes ACA-2242): staff confirm, per recipient, that they reached someone the alert
 * could not be delivered to another way (a phone call, in person). The confirmation IS that
 * person's acknowledgement: `ack_at` now, status "reached", `ack_by` / `ack_by_name` the caller
 * (who and when, on the roll-call row), audited as `emergency.reached_otherwise` with user ids and a
 * count only. That clears them from the roll-call's "not delivered" and from the emergency
 * heartbeat. Only people shown "not delivered" can be confirmed (anyone else is refused); one
 * already acknowledged is left as they are, so a repeat is harmless. Close refuses while any
 * remain (`safety_emergency_close_unconfirmed_undelivered`).
 */
export const confirmEmergencyReached = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/safety/emergency-broadcasts/:id/reached",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    /** The recipients (user public ids) staff reached another way. */
    userIds: string[];
  }): Promise<EmergencyBroadcastWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("emergency", a.tenantID);
      requirePermission(a, "safety.manage", null);
      fromPublicId("emergencyBroadcast", req.id);
      const wanted = [...new Set(Array.isArray(req.userIds) ? req.userIds : [])];
      if (wanted.length === 0 || wanted.length > 5000)
        throw coded.invalidArgument(
          "safety_choose_people_reached",
          "Choose the people you reached another way.",
        );
      for (const u of wanted) fromPublicId("user", u);
      const target = await withTenant(await getOrm(), a, (em) =>
        em.findOne(BroadcastRow, { id: req.id as never }),
      );
      if (!target) throw coded.notFound("safety_alert_not_found", "alert not found");
      await requireAlertInScope(a, target, { goneSessionsOk: true });
      return write(a, "confirmEmergencyReached", req.idempotencyKey, async (em) => {
        const b = await em.findOne(BroadcastRow, { id: req.id as never });
        if (!b) throw coded.notFound("safety_alert_not_found", "alert not found");
        if (!b.notifiedAt)
          throw coded.failedPrecondition(
            "safety_alert_not_sent_yet",
            "This alert was not sent. Send it again or discard it.",
          );
        if (b.closedAt)
          throw coded.failedPrecondition("safety_alert_is_closed", "This alert is closed.");
        const rows = new Map(
          (await em.find(RecipientRow, { broadcastId: b.id as never })).map((r) => [
            r.userId as string,
            r,
          ]),
        );
        if (wanted.some((u) => !rows.get(u)?.undeliveredAt))
          throw coded.invalidArgument(
            "safety_reached_only_not_delivered",
            "Only people the alert could not be delivered to can be confirmed as reached another way.",
          );
        const now = new Date();
        const confirmed: string[] = [];
        for (const u of wanted) {
          const r = rows.get(u)!;
          if (r.ackAt) continue;
          r.ackAt = now;
          r.ackStatus = "reached";
          r.ackNote = null;
          r.ackBy = a.userID as never;
          r.ackByName = await callerName(a);
          confirmed.push(u);
        }
        if (confirmed.length) {
          await recordAudit(a, a.tenantID, {
            action: "emergency.reached_otherwise",
            scopePath: a.grantedPaths[0] ?? "",
            target: { type: "emergency", id: b.id, label: b.title },
            changes: [
              { field: "recipients", after: confirmed, class: "internal" },
              { field: "count", after: confirmed.length, class: "internal" },
            ],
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
    sensitive: true,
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
      await gate.requireModule("emergency", a.tenantID);
      requirePermission(a, "safety.manage", null);
      fromPublicId("emergencyBroadcast", req.id);
      const target = await withTenant(await getOrm(), a, (em) =>
        em.findOne(BroadcastRow, { id: req.id as never }),
      );
      if (!target) throw coded.notFound("safety_alert_not_found", "alert not found");
      await requireAlertInScope(a, target, { goneSessionsOk: true });
      const out = await write(a, "closeEmergencyBroadcast", req.idempotencyKey, async (em) => {
        const b = await em.findOne(BroadcastRow, { id: req.id as never });
        if (!b) throw coded.notFound("safety_alert_not_found", "alert not found");
        if (!b.notifiedAt && !b.closedAt)
          throw coded.failedPrecondition(
            "safety_alert_not_sent_yet",
            "This alert was not sent. Send it again or discard it.",
          );
        if (!b.closedAt) {
          // ACA-2251: nobody the alert could not reach is left unconfirmed. Staff confirm each one
          // was reached another way first (`confirmEmergencyReached`, which is their ack).
          const unconfirmed = await unconfirmedUndelivered(em, b.id);
          if (unconfirmed > 0)
            throw coded.failedPrecondition(
              "safety_emergency_close_unconfirmed_undelivered",
              `${unconfirmed} ${unconfirmed === 1 ? "person" : "people"} the alert could not reach ${unconfirmed === 1 ? "is" : "are"} not confirmed yet. Confirm you reached each of them another way, then close the alert.`,
            );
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
      // A cancel step still pending (nobody could run it yet) runs now, with the closer's
      // authority.
      if (await runCancelIfDue(a, out.id)) return freshView(a, out.id);
      return out;
    }),
);
