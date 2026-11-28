import {
  fromPublicId,
  newPublicId,
  toPublicId,
  tryFromPublicId,
  withGlobal,
  withTenant,
} from "@academorix/db";
import { api } from "encore.dev/api";
import { people } from "~encore/clients";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit, recordSystemAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import type { Caller, Idem } from "./console";
import { ScopeRow } from "./entities";
import { getOrm } from "./orm";
import {
  RESIDENT_CONSENT_VERSION,
  inviteProblem,
  mayShareAthleteRecord,
  nextResidentStatus,
  residentConsentText,
  type ResidentAcademyFacts,
  type ResidentAction,
  type ResidentRecordConsent,
  type ResidentRole,
  type ResidentStatus,
} from "./resident-academies-rule";

/*
 * Resident academies, "rent not hire" (ACA-1497, ADR 0077; rule: resident-academies-rule.ts).
 *
 * A host academy invites another academy on the platform to train at its venue as a resident.
 * One agreement is two rows under one id, one in each academy (`resident_agreements`, RLS ENABLE +
 * FORCE, no cross-tenant policy): the server writes the other academy's row under THAT academy's
 * tenant context, and each row carries only the other academy's id and public name. Nothing about
 * either academy's members is read for, or written to, the other academy.
 *
 *   GET  /tenancy/residents                       both roles' agreements (`facilities.manage`)
 *   POST /tenancy/residents                       host: invite an academy by its workspace address
 *   POST /tenancy/residents/:id/accept | decline  resident: answer an invitation
 *   POST /tenancy/residents/:id/end               either side: withdraw an invitation / end
 *
 * Rule 3 (an athlete's record crosses only with that child's guardian's consent for that academy)
 * is the consent ledger in the RESIDENT academy (`resident_record_consents`):
 *
 *   GET  /tenancy/resident-record-consents/mine     a guardian: their children × the academies
 *                                                   their academy is resident at, with the words
 *   POST /tenancy/resident-record-consents          a guardian gives consent for one child + one academy
 *   POST /tenancy/resident-record-consents/withdraw a guardian of the child withdraws it
 *   POST /internal/tenancy/resident-record-share    the gate any sharing path asks first
 *
 * Audit: each academy records its own fact (the actor's academy as the actor, the other academy as
 * the system "Resident academies"); ids, statuses and the wording version only.
 */

const SYSTEM = "Resident academies";

export interface ResidentAgreementWire {
  /** rag_… the agreement (the same id in both academies). */
  id: string;
  /** This academy's side. */
  role: ResidentRole;
  /** The other academy's public name. */
  academyName: string;
  status: ResidentStatus;
  createdAt: string;
  acceptedAt: string | null;
  endedAt: string | null;
  canAccept: boolean;
  canDecline: boolean;
  canEnd: boolean;
}

export interface ResidentAgreementsWire {
  agreements: ResidentAgreementWire[];
}

export interface ResidentRecordConsentItemWire {
  agreementId: string;
  /** The host academy the record would be shared with. */
  academyName: string;
  /** One of the caller's own children here. */
  athleteId: string;
  consented: boolean;
  givenAt: string | null;
  textVersion: string | null;
}

export interface MyResidentRecordConsentsWire {
  consentVersion: string;
  /** The sentence per host academy, as the guardian agrees to it. */
  texts: { agreementId: string; text: string }[];
  items: ResidentRecordConsentItemWire[];
}

interface AgreementRow {
  id: string;
  role: ResidentRole;
  other_tenant_id: string;
  other_name: string;
  status: ResidentStatus;
  created_at: Date | string;
  accepted_at: Date | string | null;
  ended_at: Date | string | null;
}

const iso = (d: Date | string) => new Date(d).toISOString();
const isoOrNull = (d: Date | string | null) => (d ? iso(d) : null);

const notFound = () =>
  coded.notFound("tenancy_resident_not_found", "No such resident academy agreement");

async function rootPathOf(tenantId: string): Promise<string> {
  return withTenant(
    await getOrm(),
    { tenantID: tenantId },
    async (em) => (await em.findOne(ScopeRow, { parentId: null }))?.path ?? "",
  );
}

/** `facilities.manage` on the academy's root: agreements are academy-wide. */
async function requireManager(a: Caller): Promise<string> {
  const root = await rootPathOf(a.tenantID);
  requirePermission(a, "facilities.manage", root);
  return root;
}

type AcademyFacts = ResidentAcademyFacts & { name: string };

interface RegistryRow {
  id: string;
  name: string;
  status: string;
  sandbox: boolean;
  is_demo: boolean;
  data_region: string;
}

const REGISTRY = `SELECT id::text, name, status, sandbox_of IS NOT NULL AS sandbox, is_demo, data_region
                    FROM tenants`;

const toFacts = (r: RegistryRow): AcademyFacts => ({
  tenantId: toPublicId("tenant", r.id),
  name: r.name,
  status: r.status,
  sandbox: r.sandbox,
  demo: r.is_demo,
  dataRegion: r.data_region,
});

/** Registry facts of academies by public id (public name, flags, region; no member data). */
async function factsOf(tenantIds: readonly string[]): Promise<Map<string, AcademyFacts>> {
  if (!tenantIds.length) return new Map();
  const rows = await withGlobal(await getOrm(), (em) =>
    // guard-queries: global the tenant registry, an academy's public name, flags and region only.
    em.execute<RegistryRow[]>(`${REGISTRY} WHERE id = ANY(?::uuid[])`, [
      `{${[...new Set(tenantIds)].map((t) => fromPublicId("tenant", t)).join(",")}}`,
    ]),
  );
  return new Map(rows.map((r) => [toPublicId("tenant", r.id), toFacts(r)]));
}

/** The academy at a workspace address (the public subdomain), or null. */
async function factsBySlug(slug: string): Promise<AcademyFacts | null> {
  const [r] = await withGlobal(await getOrm(), (em) =>
    // guard-queries: global the tenant registry, the academy at a public workspace address.
    em.execute<RegistryRow[]>(`${REGISTRY} WHERE slug = ?`, [slug]),
  );
  return r ? toFacts(r) : null;
}

const SELECT_AGREEMENT = `SELECT id::text, role, other_tenant_id::text, other_name, status,
                                 created_at, accepted_at, ended_at
                            FROM resident_agreements`;

async function agreementIn(tenantId: string, id: string): Promise<AgreementRow | null> {
  const [r] = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<AgreementRow[]>(`${SELECT_AGREEMENT} WHERE id = ?::uuid`, [id]),
  );
  return r ?? null;
}

function wire(r: AgreementRow, name: string | undefined): ResidentAgreementWire {
  return {
    id: toPublicId("residentAgreement", r.id),
    role: r.role,
    academyName: name ?? r.other_name,
    status: r.status,
    createdAt: iso(r.created_at),
    acceptedAt: isoOrNull(r.accepted_at),
    endedAt: isoOrNull(r.ended_at),
    canAccept: nextResidentStatus(r.status, "accept", r.role) !== null,
    canDecline: nextResidentStatus(r.status, "decline", r.role) !== null,
    canEnd: nextResidentStatus(r.status, "end", r.role) !== null,
  };
}

async function listFor(a: Caller): Promise<ResidentAgreementsWire> {
  const rows = await withTenant(await getOrm(), a, (em) =>
    em.execute<AgreementRow[]>(`${SELECT_AGREEMENT} ORDER BY created_at DESC LIMIT 200`),
  );
  const names = await factsOf(rows.map((r) => toPublicId("tenant", r.other_tenant_id)));
  return {
    agreements: rows.map((r) => wire(r, names.get(toPublicId("tenant", r.other_tenant_id))?.name)),
  };
}

/** `GET /tenancy/residents` — this academy's agreements, as host and as resident. */
export const listResidentAgreements = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/residents" },
  async (): Promise<ResidentAgreementsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireManager(a);
      return listFor(a);
    }),
);

/**
 * `POST /tenancy/residents` — the host invites an academy by its workspace address (`slug`, the
 * public subdomain) to train here as a resident. An unknown, inactive or sandbox academy is
 * `not_found`; the same academy, another data region and an open agreement already between the
 * two are named. Both academies get the agreement as `invited`; only the resident accepts.
 */
export const inviteResidentAcademy = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/residents" },
  async (req: Idem & { slug: string }): Promise<ResidentAgreementsWire> =>
    guard(async () => {
      const a = tenantCaller();
      const slug = String(req.slug ?? "")
        .trim()
        .toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug)) throw notFound();
      const root = await requireManager(a);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "inviteResidentAcademy",
          key: req.idempotencyKey,
        },
        async () => {
          await invite(a, root, slug, req.idempotencyKey);
          return { done: true };
        },
      );
      return listFor(a);
    }),
);

async function invite(a: Caller, root: string, slug: string, idempotencyKey: string) {
  const host = (await factsOf([a.tenantID])).get(a.tenantID);
  const resident = await factsBySlug(slug);
  if (!host) throw notFound();
  const problem = inviteProblem(host, resident);
  if (problem === "not_found" || !resident) throw notFound();
  if (problem === "same_academy")
    throw coded.invalidArgument(
      "tenancy_resident_same_academy",
      "An academy can't be its own resident",
    );
  if (problem === "other_region")
    throw coded.failedPrecondition(
      "tenancy_resident_other_region",
      "That academy's data is kept in another region",
    );
  const orm = await getOrm();
  const id = fromPublicId("residentAgreement", newPublicId("residentAgreement"));
  const insert = (tenantId: string, role: ResidentRole, other: AcademyFacts, by: string | null) =>
    withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `INSERT INTO resident_agreements
           (tenant_id, id, role, other_tenant_id, other_name, status, changed_by)
         VALUES (?::uuid, ?::uuid, ?, ?::uuid, ?, 'invited', ?::uuid)
         ON CONFLICT DO NOTHING
         RETURNING id::text`,
        [
          fromPublicId("tenant", tenantId),
          id,
          role,
          fromPublicId("tenant", other.tenantId),
          other.name,
          by,
        ],
      ),
    );
  const alreadyOpen = () =>
    coded.alreadyExists(
      "tenancy_resident_already_open",
      "These academies already have an open resident agreement",
    );
  // The host's row first; the resident's row second, and the host's undone if that fails.
  if (!(await insert(a.tenantID, "host", resident, fromPublicId("user", a.userID))).length)
    throw alreadyOpen();
  let placed = false;
  try {
    placed = (await insert(resident.tenantId, "resident", host, null)).length > 0;
  } finally {
    if (!placed)
      await withTenant(orm, a, (em) =>
        em.execute(`DELETE FROM resident_agreements WHERE id = ?::uuid`, [id]),
      );
  }
  if (!placed) throw alreadyOpen();
  const agreementId = toPublicId("residentAgreement", id);
  await recordAudit(a, a.tenantID, {
    action: "resident.invited",
    scopePath: root,
    target: { type: "resident_agreement", id: agreementId },
    changes: [
      { field: "role", after: "host", class: "public" },
      { field: "status", after: "invited", class: "public" },
    ],
    idempotencyKey,
  });
  await recordSystemAudit(resident.tenantId, SYSTEM, {
    action: "resident.invited",
    scopePath: await rootPathOf(resident.tenantId),
    target: { type: "resident_agreement", id: agreementId },
    changes: [
      { field: "role", after: "resident", class: "public" },
      { field: "status", after: "invited", class: "public" },
    ],
    dedupeKey: `resident.invited:${agreementId}`,
  });
}

const ACTION_AUDIT: Record<ResidentAction, string> = {
  accept: "resident.accepted",
  decline: "resident.declined",
  end: "resident.ended",
};

/**
 * Move one agreement on this academy's side and the other academy's row to the same status. A
 * retry after a partial run finds this side already moved and finishes the other side. The other
 * academy's row moves only out of an open status, so an ended agreement never reopens.
 */
async function transition(a: Caller, root: string, publicId: string, action: ResidentAction) {
  const id = tryFromPublicId("residentAgreement", publicId);
  if (!id) throw notFound();
  const own = await agreementIn(a.tenantID, id);
  if (!own) throw notFound();
  const target = nextResidentStatus(own.status, action, own.role);
  const done = action === "accept" ? "active" : action === "decline" ? "declined" : "ended";
  if (!target && own.status !== done)
    throw coded.failedPrecondition(
      "tenancy_resident_not_allowed",
      "This agreement can't be changed that way now",
    );
  const set = `status = ?, updated_at = now(),
               accepted_at = CASE WHEN ? = 'active' THEN now() ELSE accepted_at END,
               ended_at = CASE WHEN ? IN ('ended', 'declined') THEN now() ELSE ended_at END`;
  const orm = await getOrm();
  const ownMoved = target
    ? (
        await withTenant(orm, a, (em) =>
          em.execute<{ id: string }[]>(
            `UPDATE resident_agreements SET ${set}, changed_by = ?::uuid
              WHERE id = ?::uuid AND status = ? RETURNING id::text`,
            [done, done, done, fromPublicId("user", a.userID), id, own.status],
          ),
        )
      ).length > 0
    : false;
  if (target && !ownMoved)
    throw coded.aborted("tenancy_resident_not_allowed", "The agreement changed; reload it");
  const otherTenant = toPublicId("tenant", own.other_tenant_id);
  const otherMoved =
    (
      await withTenant(orm, { tenantID: otherTenant }, (em) =>
        em.execute<{ id: string }[]>(
          `UPDATE resident_agreements SET ${set}, changed_by = NULL
            WHERE id = ?::uuid AND other_tenant_id = ?::uuid AND status IN ('invited', 'active')
            RETURNING id::text`,
          [done, done, done, id, fromPublicId("tenant", a.tenantID)],
        ),
      )
    ).length > 0;
  const agreementId = toPublicId("residentAgreement", id);
  const changes = [{ field: "status", before: own.status, after: done, class: "public" as const }];
  if (ownMoved)
    await recordAudit(a, a.tenantID, {
      action: ACTION_AUDIT[action],
      scopePath: root,
      target: { type: "resident_agreement", id: agreementId },
      changes,
      dedupeKey: `${ACTION_AUDIT[action]}:${agreementId}:${a.tenantID}`,
    });
  if (otherMoved)
    await recordSystemAudit(otherTenant, SYSTEM, {
      action: ACTION_AUDIT[action],
      scopePath: await rootPathOf(otherTenant),
      target: { type: "resident_agreement", id: agreementId },
      changes,
      dedupeKey: `${ACTION_AUDIT[action]}:${agreementId}:${otherTenant}`,
    });
}

async function runTransition(
  req: Idem & { id: string },
  action: ResidentAction,
): Promise<ResidentAgreementsWire> {
  const a = tenantCaller();
  const root = await requireManager(a);
  await idempotent(
    idempotencyStore,
    {
      tenant: a.tenantID,
      actor: idempotencyActor(a),
      op: `residentAgreement:${action}:${req.id}`,
      key: req.idempotencyKey,
    },
    async () => {
      await transition(a, root, req.id, action);
      return { done: true };
    },
  );
  return listFor(a);
}

/** `POST /tenancy/residents/:id/accept` — the resident academy accepts an invitation. */
export const acceptResidentAgreement = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/residents/:id/accept" },
  async (req: Idem & { id: string }): Promise<ResidentAgreementsWire> =>
    guard(() => runTransition(req, "accept")),
);

/** `POST /tenancy/residents/:id/decline` — the resident academy declines an invitation. */
export const declineResidentAgreement = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/residents/:id/decline" },
  async (req: Idem & { id: string }): Promise<ResidentAgreementsWire> =>
    guard(() => runTransition(req, "decline")),
);

/** `POST /tenancy/residents/:id/end` — either academy withdraws an invitation or ends the agreement. */
export const endResidentAgreement = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/residents/:id/end" },
  async (req: Idem & { id: string }): Promise<ResidentAgreementsWire> =>
    guard(() => runTransition(req, "end")),
);

// --- Rule 3: the guardian's consent, kept in the resident academy ---------------------------

interface ConsentRow {
  id: string;
  athlete_id: string;
  guardian_user_id: string;
  host_tenant_id: string;
  text_version: string;
  given_at: Date | string;
  withdrawn_at: Date | string | null;
}

const toConsent = (r: ConsentRow): ResidentRecordConsent => ({
  athleteId: toPublicId("athlete", r.athlete_id),
  guardianUserId: toPublicId("user", r.guardian_user_id),
  hostTenantId: toPublicId("tenant", r.host_tenant_id),
  textVersion: r.text_version,
  givenAt: iso(r.given_at),
  withdrawnAt: isoOrNull(r.withdrawn_at),
});

/** The caller's own children here (active guardian links; people's answer, ids only). */
async function myChildren(a: Caller): Promise<string[]> {
  const { links } = await people.guardianChildrenInternal({
    tenantId: a.tenantID,
    userId: a.userID,
  });
  return [...new Set(links.filter((l) => l.active).map((l) => l.athleteId))];
}

/** This academy's active agreements where it is the resident. */
async function hostsOf(a: Caller): Promise<AgreementRow[]> {
  return withTenant(await getOrm(), a, (em) =>
    em.execute<AgreementRow[]>(
      `${SELECT_AGREEMENT} WHERE role = 'resident' AND status = 'active' ORDER BY created_at`,
    ),
  );
}

/**
 * `GET /tenancy/resident-record-consents/mine` — for a guardian: each of their children here ×
 * each academy this academy trains at as a resident, whether they have consented to the child's
 * record being shared with that academy, and the exact sentence they would agree to. Empty for
 * anyone with no child here or an academy that is resident nowhere.
 */
export const myResidentRecordConsents = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/resident-record-consents/mine" },
  async (): Promise<MyResidentRecordConsentsWire> => guard(() => consentsView(tenantCaller())),
);

async function consentsView(a: Caller): Promise<MyResidentRecordConsentsWire> {
  const children = await myChildren(a);
  const hosts = children.length ? await hostsOf(a) : [];
  if (!hosts.length) return { consentVersion: RESIDENT_CONSENT_VERSION, texts: [], items: [] };
  const consents = await withTenant(await getOrm(), a, (em) =>
    em.execute<ConsentRow[]>(
      `SELECT id::text, athlete_id::text, guardian_user_id::text, host_tenant_id::text,
              text_version, given_at, withdrawn_at
         FROM resident_record_consents WHERE athlete_id = ANY(?::uuid[])`,
      [`{${children.map((c) => fromPublicId("athlete", c)).join(",")}}`],
    ),
  );
  const ledger = consents.map(toConsent);
  const names = await factsOf([
    a.tenantID,
    ...hosts.map((h) => toPublicId("tenant", h.other_tenant_id)),
  ]);
  const here = names.get(a.tenantID)?.name ?? "";
  const hostName = (h: AgreementRow) =>
    names.get(toPublicId("tenant", h.other_tenant_id))?.name ?? h.other_name;
  return {
    consentVersion: RESIDENT_CONSENT_VERSION,
    texts: hosts.map((h) => ({
      agreementId: toPublicId("residentAgreement", h.id),
      text: residentConsentText(here, hostName(h)),
    })),
    items: hosts.flatMap((h) =>
      children.map((athleteId) => {
        const d = mayShareAthleteRecord({
          athleteId,
          hostTenantId: toPublicId("tenant", h.other_tenant_id),
          agreementStatus: h.status,
          consents: ledger,
        });
        return {
          agreementId: toPublicId("residentAgreement", h.id),
          academyName: hostName(h),
          athleteId,
          consented: d.allowed,
          givenAt: d.allowed ? d.consent.givenAt : null,
          textVersion: d.allowed ? d.consent.textVersion : null,
        };
      }),
    ),
  };
}

/** The active resident agreement and the caller's own child, or `not_found`. */
async function consentTarget(a: Caller, agreementId: string, athleteId: string) {
  const id = tryFromPublicId("residentAgreement", agreementId);
  const athlete = tryFromPublicId("athlete", athleteId);
  if (!id || !athlete) throw notFound();
  const row = await agreementIn(a.tenantID, id);
  if (!row || row.role !== "resident" || row.status !== "active") throw notFound();
  if (!(await myChildren(a)).includes(athleteId)) throw notFound();
  return { row, athlete };
}

/**
 * `POST /tenancy/resident-record-consents` — a guardian agrees (`consent: true`) that this child's
 * athlete record is shared with the ONE host academy of `agreementId`. Recorded with who, when,
 * the wording version and the exact words. Someone who isn't the child's guardian here, another
 * academy's agreement or one that isn't active is `not_found`. Giving it again while it stands
 * changes nothing.
 */
export const giveResidentRecordConsent = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/resident-record-consents" },
  async (
    req: Idem & { agreementId: string; athleteId: string; consent: boolean },
  ): Promise<MyResidentRecordConsentsWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.consent !== true)
        throw coded.invalidArgument(
          "tenancy_resident_consent_needed",
          "Agree to sharing the record before saving",
        );
      const { row, athlete } = await consentTarget(a, req.agreementId, req.athleteId);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `residentRecordConsent:${a.userID}:${req.agreementId}:${req.athleteId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const names = await factsOf([a.tenantID, toPublicId("tenant", row.other_tenant_id)]);
          const here = names.get(a.tenantID)?.name ?? "";
          const host = names.get(toPublicId("tenant", row.other_tenant_id))?.name ?? row.other_name;
          const consentId = await withTenant(await getOrm(), a, async (em) => {
            const [open] = await em.execute<{ id: string }[]>(
              `SELECT id::text FROM resident_record_consents
                WHERE athlete_id = ?::uuid AND host_tenant_id = ?::uuid AND withdrawn_at IS NULL
                LIMIT 1`,
              [athlete, row.other_tenant_id],
            );
            if (open) return null;
            const [r] = await em.execute<{ id: string }[]>(
              `INSERT INTO resident_record_consents
                 (tenant_id, agreement_id, host_tenant_id, athlete_id, guardian_user_id,
                  text_version, consent_text)
               VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, ?) RETURNING id::text`,
              [
                fromPublicId("tenant", a.tenantID),
                row.id,
                row.other_tenant_id,
                athlete,
                fromPublicId("user", a.userID),
                RESIDENT_CONSENT_VERSION,
                residentConsentText(here, host),
              ],
            );
            return r!.id;
          });
          if (consentId)
            await recordAudit(a, a.tenantID, {
              action: "resident.record_consent_given",
              scopePath: await rootPathOf(a.tenantID),
              // Ids and the wording version only; never the child's name or the other academy.
              target: { type: "resident_consent", id: consentId, athleteId: req.athleteId },
              changes: [
                {
                  field: "agreementId",
                  after: toPublicId("residentAgreement", row.id),
                  class: "internal",
                },
                { field: "consentVersion", after: RESIDENT_CONSENT_VERSION, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return { done: true };
        },
      );
      return consentsView(a);
    }),
);

/**
 * `POST /tenancy/resident-record-consents/withdraw` — a guardian of the child withdraws the
 * consent for the host academy of `agreementId`: sharing stops at once. Recorded on the consent
 * row (when, by whom); the row is kept as the record of what was agreed and when.
 */
export const withdrawResidentRecordConsent = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/resident-record-consents/withdraw" },
  async (
    req: Idem & { agreementId: string; athleteId: string },
  ): Promise<MyResidentRecordConsentsWire> =>
    guard(async () => {
      const a = tenantCaller();
      const { row, athlete } = await consentTarget(a, req.agreementId, req.athleteId);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `residentRecordConsentWithdraw:${a.userID}:${req.agreementId}:${req.athleteId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const withdrawn = await withTenant(await getOrm(), a, (em) =>
            em.execute<{ id: string }[]>(
              `UPDATE resident_record_consents
                  SET withdrawn_at = now(), withdrawn_by = ?::uuid
                WHERE athlete_id = ?::uuid AND host_tenant_id = ?::uuid AND withdrawn_at IS NULL
                RETURNING id::text`,
              [fromPublicId("user", a.userID), athlete, row.other_tenant_id],
            ),
          );
          const root = withdrawn.length ? await rootPathOf(a.tenantID) : "";
          for (const w of withdrawn)
            await recordAudit(a, a.tenantID, {
              action: "resident.record_consent_withdrawn",
              scopePath: root,
              target: { type: "resident_consent", id: w.id, athleteId: req.athleteId },
              changes: [{ field: "withdrawn", after: true, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
          return { done: true };
        },
      );
      return consentsView(a);
    }),
);

/**
 * The gate every path that would share an athlete's record from a resident academy with its host
 * asks first (rule 3): the agreement between the two is active and the newest consent a guardian
 * gave for THIS child and THIS academy stands. Read in the resident academy only; ids in, a
 * decision out — no record content.
 */
export const residentRecordShareAllowed = api(
  { expose: false, method: "POST", path: "/internal/tenancy/resident-record-share" },
  async (req: {
    residentTenantId: string;
    hostTenantId: string;
    athleteId: string;
  }): Promise<{ allowed: boolean; reason: string; consentVersion: string | null }> =>
    guard(async () => {
      const host = fromPublicId("tenant", req.hostTenantId);
      const athlete = fromPublicId("athlete", req.athleteId);
      fromPublicId("tenant", req.residentTenantId);
      const { agreement, consents } = await withTenant(
        await getOrm(),
        { tenantID: req.residentTenantId },
        async (em) => ({
          agreement: (
            await em.execute<{ status: ResidentStatus }[]>(
              `SELECT status FROM resident_agreements
                WHERE role = 'resident' AND other_tenant_id = ?::uuid
                ORDER BY (status = 'active') DESC, updated_at DESC LIMIT 1`,
              [host],
            )
          )[0],
          consents: await em.execute<ConsentRow[]>(
            `SELECT id::text, athlete_id::text, guardian_user_id::text, host_tenant_id::text,
                    text_version, given_at, withdrawn_at
               FROM resident_record_consents WHERE athlete_id = ?::uuid AND host_tenant_id = ?::uuid`,
            [athlete, host],
          ),
        }),
      );
      const d = mayShareAthleteRecord({
        athleteId: req.athleteId,
        hostTenantId: req.hostTenantId,
        agreementStatus: agreement?.status ?? null,
        consents: consents.map(toConsent),
      });
      return {
        allowed: d.allowed,
        reason: d.reason,
        consentVersion: d.allowed ? d.consent.textVersion : null,
      };
    }),
);
