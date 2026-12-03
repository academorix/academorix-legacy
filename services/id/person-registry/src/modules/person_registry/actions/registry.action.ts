import { createHash } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, uuidv7, withGlobal } from "@academorix/db";
import {
  createLinkRequest,
  LOOKUP_LIMIT,
  normalizeAcademorixId,
  queriedHint,
  type PersonLink,
  type ShareField,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { api, type Header } from "encore.dev/api";
import { people, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, tenantCaller } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { allowedOn, type Relations } from "#lib/relations";
import { safeEqual } from "@academorix/backend-kit/token-crypto";
import { recordAudit, recordSystemAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { gate } from "../functions/gate.function";
import { lookupCounter } from "../services/lookups.service";
import { getOrm } from "../../../database/orm";
import type { LinkRequestWire } from "../services/wire.service";

/*
 * The Academorix ID registry. Rules (TASKS "Global ID", domain/global-id):
 *
 *   - the registry holds the ID, a DOB hash and the home pointer — nothing else;
 *   - a lookup needs the ID AND the date of birth and answers exactly `{ found }`, rate limited
 *     per caller (10 / hour, cache counter) and logged with the last 4 characters only;
 *   - a link request names fields from the allowlist (never medical / safeguarding); the family
 *     (guardians, or the athlete once adult) at the HOME academy decides, can share a subset and
 *     can revoke; the requester can withdraw; unanswered requests expire after 14 days (cron);
 *   - every step is audited (person.looked_up, person_link.*, global_person.registered).
 *
 * Gate: `personRegistryEnabled` in `platform/service-kit/env-config.ts` (false) — blocked on the data-residency decision.
 */

const BLOCKED =
  "the Academorix ID registry is not enabled (blocked on the data-residency decision)";

export function registryEnabled(): boolean {
  if (appMeta().environment.type === "test") return true;
  return envConfig().personRegistryEnabled;
}

export function registryGate(): void {
  if (!registryEnabled()) throw coded.failedPrecondition("person_registry_blocked", BLOCKED);
}

export const dobHash = (personId: string, dob: string) =>
  createHash("sha256").update(`academorix-dob:v1:${personId}:${dob.trim()}`).digest("hex");

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

let relationsOverride: ((a: AuthData) => Relations) | null = null;
/** Tests only: answer the caller's relationships without calling people. */
export function setRegistryRelationsForTests(f: ((a: AuthData) => Relations) | null) {
  if (appMeta().environment.type !== "test")
    throw new Error("setRegistryRelationsForTests is for tests only");
  relationsOverride = f;
}
export async function relationsOf(a: AuthData): Promise<Relations> {
  if (relationsOverride) return relationsOverride(a);
  try {
    const r = await people.relationships();
    return { childIds: r.childIds, athleteId: r.athleteId };
  } catch {
    return {};
  }
}

export async function tenantName(tenantId: string): Promise<string> {
  try {
    const r = await tenancy.tenantSummaries({ ids: [tenantId] });
    return r.tenants[0]?.name ?? "Another academy";
  } catch {
    return "Another academy";
  }
}

export const rootOf = (a: AuthData) => a.grantedPaths[0] ?? "root";

// --- lookup ------------------------------------------------------------------------------------------------

interface PersonRow {
  id: string;
  dob_hash: string;
  home_tenant_id: string;
  home_athlete_id: string;
}

/**
 * Rate limit + log + match. Both fields are always compared (no early exit on the id), and a
 * miss is indistinguishable from a wrong DOB. Throws resource_exhausted past the limit (logged).
 */
async function checkedLookup(
  a: AuthData & { tenantID: string },
  input: { academorixId: string; dateOfBirth: string },
) {
  if (!a.grantedPaths.some((p) => can(a, "person_links.request", p)))
    throw coded.permissionDenied(
      "person_registry_missing_permission_person_links_request",
      "missing permission person_links.request",
    );
  const caller = `${a.tenantID}:${a.userID}`;
  const window = String(Math.floor(Date.now() / LOOKUP_LIMIT.windowMs));
  let count = 1;
  try {
    count = await lookupCounter.increment({ caller, window }, 1);
  } catch {
    count = 1; // cache unavailable: the durable log below still records every lookup
  }
  const limited = count > LOOKUP_LIMIT.max;
  const id = normalizeAcademorixId(input.academorixId ?? "");
  const dob = (input.dateOfBirth ?? "").trim();
  const orm = await getOrm();
  const person = await withGlobal(orm, async (em) => {
    let p: PersonRow | null = null;
    if (!limited && id && ISO_DATE.test(dob)) {
      const rows = await em.execute<PersonRow[]>(
        "SELECT id, dob_hash, home_tenant_id::text, home_athlete_id::text FROM persons WHERE id = ?",
        [id],
      );
      const r = rows[0];
      const match = safeEqual(r?.dob_hash ?? "0".repeat(64), dobHash(id, dob));
      p = r && match ? r : null;
    }
    await em.execute(
      "INSERT INTO lookup_log (id, tenant_id, user_id, queried_hint, found, limited, at) VALUES (?, ?, ?, ?, ?, ?, now())",
      [
        uuidv7(),
        fromPublicId("tenant", a.tenantID),
        fromPublicId("user", a.userID),
        queriedHint(input.academorixId ?? ""),
        !!p,
        limited,
      ],
    );
    return p;
  });
  await recordAudit(a, a.tenantID, {
    action: "person.looked_up",
    scopePath: rootOf(a),
    target: {
      type: "person_link",
      id: queriedHint(input.academorixId ?? ""),
      label: limited ? "rate limited" : null,
    },
  });
  if (limited)
    throw coded.resourceExhausted(
      "person_registry_too_many_lookups_try_again",
      "too many lookups — try again in an hour",
    );
  return person;
}

/** `{ found }` for an ID + date of birth — nothing else, ever. */
export const lookupPerson = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/person-registry/lookup" },
  async (req: { academorixId: string; dateOfBirth: string }): Promise<{ found: boolean }> =>
    guard(async () => {
      registryGate();
      const a = tenantCaller();
      await gate.requireModule("globalIds", a.tenantID);
      return { found: !!(await checkedLookup(a, req)) };
    }),
);

// --- link requests ---------------------------------------------------------------------------------------

export interface LinkDbRow {
  id: string;
  person_id: string;
  requester_tenant_id: string;
  requester_tenant_name: string;
  requested_by: string;
  requester_athlete_id: string | null;
  requested_fields: string[];
  purpose: string;
  status: string;
  granted_fields: string[];
  created_at: Date;
  expires_at: Date;
  decided_at: Date | null;
  decided_by: string | null;
  ended_at: Date | null;
  ended_by: string | null;
  version: number;
  home_tenant_id: string;
  home_athlete_id: string;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

export function toLink(r: LinkDbRow): PersonLink {
  return {
    id: toPublicId("personLink", r.id),
    personId: r.person_id as PersonLink["personId"],
    requesterTenantId: toPublicId("tenant", r.requester_tenant_id),
    requesterTenantName: r.requester_tenant_name,
    requestedByUserId: toPublicId("user", r.requested_by),
    requesterAthleteId: r.requester_athlete_id
      ? toPublicId("athlete", r.requester_athlete_id)
      : null,
    requestedFields: r.requested_fields as ShareField[],
    purpose: r.purpose,
    status: r.status as PersonLink["status"],
    grantedFields: r.granted_fields as ShareField[],
    createdAt: iso(r.created_at)!,
    expiresAt: iso(r.expires_at)!,
    decidedAt: iso(r.decided_at),
    decidedByUserId: r.decided_by ? toPublicId("user", r.decided_by) : null,
    endedAt: iso(r.ended_at),
    endedByUserId: r.ended_by ? toPublicId("user", r.ended_by) : null,
    version: r.version,
  };
}

export function linkWire(l: PersonLink, homeAthleteId: string | null): LinkRequestWire {
  return {
    id: l.id,
    personHint: `…${l.personId.slice(-4)}`,
    requesterTenantName: l.requesterTenantName,
    requestedFields: [...l.requestedFields],
    purpose: l.purpose,
    status: l.status,
    grantedFields: [...l.grantedFields],
    createdAt: l.createdAt,
    expiresAt: l.expiresAt,
    decidedAt: l.decidedAt,
    endedAt: l.endedAt,
    homeAthleteId,
    version: l.version,
  };
}

export const LINK_SELECT = `SELECT l.*, l.id::text AS id, l.requester_tenant_id::text AS requester_tenant_id,
    l.requested_by::text AS requested_by, l.requester_athlete_id::text AS requester_athlete_id,
    l.decided_by::text AS decided_by, l.ended_by::text AS ended_by,
    p.home_tenant_id::text AS home_tenant_id, p.home_athlete_id::text AS home_athlete_id
  FROM link_requests l JOIN persons p ON p.id = l.person_id`;

export async function saveLink(
  em: EntityManager,
  l: PersonLink,
  expectedVersion: number,
): Promise<void> {
  const rows = await em.execute<{ id: string }[]>(
    `UPDATE link_requests SET status = ?, granted_fields = ?::text[], decided_at = ?, decided_by = ?,
        ended_at = ?, ended_by = ?, version = ?
      WHERE id = ? AND version = ? RETURNING id::text`,
    [
      l.status,
      `{${l.grantedFields.join(",")}}`,
      l.decidedAt,
      l.decidedByUserId ? fromPublicId("user", l.decidedByUserId) : null,
      l.endedAt,
      l.endedByUserId ? fromPublicId("user", l.endedByUserId) : null,
      l.version,
      fromPublicId("personLink", l.id),
      expectedVersion,
    ],
  );
  if (!rows.length)
    throw coded.aborted(
      "person_registry_this_request_changed_reload_and_try",
      "this request changed — reload and try again",
    );
}

interface RequestLinkRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  academorixId: string;
  dateOfBirth: string;
  fields: string[];
  purpose: string;
  requesterAthleteId?: string | null;
}

/** Ask the family to share named fields. A miss is `not_found` exactly like a lookup miss. */
export const requestLink = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/person-registry/link-requests",
  },
  async (req: RequestLinkRequest): Promise<LinkRequestWire> =>
    guard(async () => {
      registryGate();
      const a = tenantCaller();
      await gate.requireModule("globalIds", a.tenantID);
      if (req.requesterAthleteId) fromPublicId("athlete", req.requesterAthleteId);
      // Authorise before the helper (C-37): a replay never runs the callback. The lookup below
      // checks again; it stays in the callback because every lookup is counted and logged.
      if (!a.grantedPaths.some((p) => can(a, "person_links.request", p)))
        throw coded.permissionDenied(
          "person_registry_missing_permission_person_links_request",
          "missing permission person_links.request",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "requestLink",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found is the lookup's own answer.
          const person = await checkedLookup(a, req);
          if (!person)
            throw coded.notFound(
              "person_registry_no_match_for_that_academorix_id",
              "no match for that Academorix ID and date of birth",
            );
          const name = await tenantName(a.tenantID);
          const orm = await getOrm();
          const link = await withGlobal(orm, async (em) => {
            const existing = (
              await em.execute<LinkDbRow[]>(
                `${LINK_SELECT} WHERE l.person_id = ? AND l.requester_tenant_id = ?`,
                [person.id, fromPublicId("tenant", a.tenantID)],
              )
            ).map(toLink);
            const r = createLinkRequest(
              {
                personId: person.id as PersonLink["personId"],
                requesterTenantId: a.tenantID as PersonLink["requesterTenantId"],
                requesterTenantName: name,
                requestedByUserId: a.userID as PersonLink["requestedByUserId"],
                requesterAthleteId: (req.requesterAthleteId ??
                  null) as PersonLink["requesterAthleteId"],
                requestedFields: req.fields ?? [],
                purpose: req.purpose ?? "",
              },
              {
                id: newPublicId("personLink"),
                now: new Date(),
                person: {
                  id: person.id as PersonLink["personId"],
                  homeTenantId: toPublicId("tenant", person.home_tenant_id),
                },
                existing,
              },
            );
            if (!r.ok)
              throw coded.failedPrecondition("person_registry_failed_precondition", r.reason);
            const l = r.link;
            await em.execute(
              `INSERT INTO link_requests (id, person_id, requester_tenant_id, requester_tenant_name, requested_by,
               requester_athlete_id, requested_fields, purpose, status, granted_fields, created_at, expires_at, version)
             VALUES (?, ?, ?, ?, ?, ?, ?::text[], ?, 'pending', '{}', ?, ?, 1)`,
              [
                fromPublicId("personLink", l.id),
                l.personId,
                fromPublicId("tenant", a.tenantID),
                l.requesterTenantName,
                fromPublicId("user", a.userID),
                req.requesterAthleteId ? fromPublicId("athlete", req.requesterAthleteId) : null,
                `{${l.requestedFields.join(",")}}`,
                l.purpose,
                l.createdAt,
                l.expiresAt,
              ],
            );
            return l;
          });
          await recordAudit(a, a.tenantID, {
            action: "person_link.requested",
            scopePath: rootOf(a),
            target: { type: "person_link", id: link.id, label: `…${link.personId.slice(-4)}` },
            changes: [{ field: "requestedFields", after: link.requestedFields, class: "internal" }],
            idempotencyKey: req.idempotencyKey ?? null,
          });
          return linkWire(link, null);
        },
      );
    }),
);

/** May the caller decide for this home athlete? (guardian: own-children; adult athlete: self) */
export async function mayDecide(
  a: AuthData & { tenantID: string },
  r: LinkDbRow,
): Promise<boolean> {
  if (toPublicId("tenant", r.home_tenant_id) !== a.tenantID) return false;
  const athleteId = toPublicId("athlete", r.home_athlete_id);
  const rel = await relationsOf(a);
  // The family decides — never staff on its behalf: the caller must BE the guardian / the athlete.
  if (!(rel.childIds ?? []).includes(athleteId) && rel.athleteId !== athleteId) return false;
  return a.grantedPaths.some((scopePath) =>
    allowedOn(
      a,
      "person_links.decide",
      { type: "athlete", id: athleteId, scopePath, ownerIds: [athleteId] },
      rel,
    ),
  );
}

/** Requests about the caller's children / themselves (the family's inbox at the home academy). */
export const receivedLinks = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/person-registry/link-requests/received",
  },
  async (): Promise<{ links: LinkRequestWire[] }> =>
    guard(async () => {
      registryGate();
      const a = tenantCaller();
      await gate.requireModule("globalIds", a.tenantID);
      const orm = await getOrm();
      const rows = await withGlobal(orm, (em) =>
        em.execute<LinkDbRow[]>(
          `${LINK_SELECT} WHERE p.home_tenant_id = ? ORDER BY l.created_at DESC LIMIT 200`,
          [fromPublicId("tenant", a.tenantID)],
        ),
      );
      const out: LinkRequestWire[] = [];
      for (const r of rows)
        if (await mayDecide(a, r))
          out.push(linkWire(toLink(r), toPublicId("athlete", r.home_athlete_id)));
      return { links: out };
    }),
);

export async function loadLink(em: EntityManager, id: string): Promise<LinkDbRow | null> {
  const rows = await em.execute<LinkDbRow[]>(`${LINK_SELECT} WHERE l.id = ?`, [
    fromPublicId("personLink", id),
  ]);
  return rows[0] ?? null;
}

// --- 14-day expiry --------------------------------------------------------------------------------------

/** Expire pending requests past their 14 days; audited on the requesting academy's chain. */
export async function expireLinks(now = new Date()): Promise<{ expired: number }> {
  if (!registryEnabled()) return { expired: 0 };
  const orm = await getOrm();
  const rows = await withGlobal(orm, (em) =>
    em.execute<{ id: string; requester_tenant_id: string }[]>(
      `UPDATE link_requests SET status = 'expired', version = version + 1
        WHERE status = 'pending' AND expires_at <= ? RETURNING id::text, requester_tenant_id::text`,
      [now],
    ),
  );
  for (const r of rows)
    await recordSystemAudit(
      toPublicId("tenant", r.requester_tenant_id),
      "Academorix ID link expiry",
      {
        action: "person_link.ended",
        scopePath: "root",
        target: { type: "person_link", id: toPublicId("personLink", r.id) },
        reason: "expired after 14 days without an answer",
        dedupeKey: `plk-expired:${r.id}`,
      },
    );
  return { expired: rows.length };
}

export const runLinkExpiry = api(
  { expose: false, method: "POST", path: "/internal/person-registry/expire-links" },
  async (): Promise<{ expired: number }> => expireLinks(),
);
