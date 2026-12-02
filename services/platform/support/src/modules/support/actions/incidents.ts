import { toPublicId, tryFromPublicId, uuidv7, withGlobal } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { info } from "encore.dev/log";

import { coded, guard } from "../../../../../service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../service-kit/idempotency";
import { operatorWith } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import {
  checkDeclare,
  checkUpdate,
  incidentState,
  trailAction,
  type Checked,
} from "./incident-rule";
import { operatorFor } from "./operator-console.action";
import { getOrm } from "../../../database/orm";
import { logOperatorActionQuietly } from "../../operator_roster/services/trail.service";
import type {
  PlatformIncidentAreaWire,
  PlatformIncidentDetailWire,
  PlatformIncidentSeverityWire,
  PlatformIncidentStatusWire,
  PlatformIncidentUpdateWire,
  PlatformIncidentWire,
} from "../functions/wire.function";
import { callerName } from "./caller-name";

/*
 * Platform incidents (R1-108d, ACA-1054; boards OpsIncidents, OpsIncident). An outage or a
 * degradation of Academorix itself, declared and updated by operators in Ops; there was no incident
 * service. The public status page stays on Better Stack: nothing here publishes to it.
 *
 *   GET  /support/operator/incidents              open ones first, then the newest (every operator)
 *   GET  /support/operator/incidents/:id          one incident and its updates, oldest first
 *   POST /support/operator/incidents              declare (roster `support`)
 *   POST /support/operator/incidents/:id/updates  post an update; `resolved` closes it (`support`)
 *
 * Global tables (`platform_incidents`, `platform_incident_updates`; migration 12), read and written
 * through operator routes only. The words pass `checkDeclare` / `checkUpdate` (incident-rule.ts):
 * no email address, phone number or person's id. Updates are append-only in the database. Each
 * write lands in the operator trail (platform-wide, no academy). No step-up: an incident is
 * declared while something is broken and changes nothing a member sees; it names its capability
 * (`support`) as the AGENTS.md rule asks.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const LIST_MAX = 200;

interface IncidentRow {
  id: string;
  title: string;
  severity: PlatformIncidentSeverityWire;
  status: PlatformIncidentStatusWire;
  areas: PlatformIncidentAreaWire[] | null;
  declared_by_name: string;
  declared_at: Date | string;
  updated_at: Date | string;
  resolved_at: Date | string | null;
  update_count: string | number;
}

interface UpdateRow {
  id: string;
  status: PlatformIncidentStatusWire;
  severity: PlatformIncidentSeverityWire;
  body: string;
  posted_by_name: string;
  posted_at: Date | string;
}

const iso = (d: Date | string) => new Date(d).toISOString();

/** The incident read back inside its own write; gone only if something removed it in between. */
function writtenIncident(row: IncidentRow | undefined): PlatformIncidentWire {
  if (!row) throw coded.notFound("support_incident_not_found", "incident not found");
  return toIncident(row);
}

function toIncident(r: IncidentRow): PlatformIncidentWire {
  return {
    id: toPublicId("incident", r.id),
    title: r.title,
    severity: r.severity,
    status: r.status,
    areas: r.areas ?? [],
    declaredByName: r.declared_by_name,
    declaredAt: iso(r.declared_at),
    updatedAt: iso(r.updated_at),
    resolvedAt: r.resolved_at ? iso(r.resolved_at) : null,
    updateCount: Number(r.update_count),
  };
}

function toUpdate(r: UpdateRow): PlatformIncidentUpdateWire {
  return {
    id: toPublicId("event", r.id),
    status: r.status,
    severity: r.severity,
    body: r.body,
    postedByName: r.posted_by_name,
    postedAt: iso(r.posted_at),
  };
}

const SELECT_INCIDENT = `SELECT i.id, i.title, i.severity, i.status, i.areas, i.declared_by_name,
       i.declared_at, i.updated_at, i.resolved_at,
       (SELECT count(*) FROM platform_incident_updates u WHERE u.incident_id = i.id) AS update_count
  FROM platform_incidents i`;

/** The checked value, or the refusal as an API error. */
function accepted<T>(c: Checked<T>): T {
  if (c.ok) return c.value;
  if (c.code === "support_incident_resolved") throw coded.failedPrecondition(c.code, c.message);
  throw coded.invalidArgument(c.code, c.message);
}

/** The incident's row id, or `not_found` (also for a malformed id). */
function incidentUuid(id: string): string {
  const uuid = tryFromPublicId("incident", id);
  if (!uuid) throw coded.notFound("support_incident_not_found", "incident not found");
  return uuid;
}

/** `GET /support/operator/incidents` — open ones first, then the newest (every operator). */
export const operatorIncidents = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/incidents" },
  async (req: {
    /** `open`, `resolved` or `all` (the default). */
    state?: Query<string>;
  }): Promise<{ items: PlatformIncidentWire[] }> =>
    guard(async () => {
      await operatorFor(false);
      const state = incidentState(req.state);
      const where =
        state === "open"
          ? "WHERE i.resolved_at IS NULL"
          : state === "resolved"
            ? "WHERE i.resolved_at IS NOT NULL"
            : "";
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<IncidentRow[]>(
          `${SELECT_INCIDENT} ${where}
            ORDER BY (i.resolved_at IS NULL) DESC, i.declared_at DESC, i.id DESC LIMIT ?`,
          [LIST_MAX],
        ),
      );
      return { items: rows.map(toIncident) };
    }),
);

/** `GET /support/operator/incidents/:id` — one incident and its updates, oldest first. */
export const operatorIncident = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/incidents/:id",
  },
  async (req: { id: string }): Promise<PlatformIncidentDetailWire> =>
    guard(async () => {
      await operatorFor(false);
      const uuid = incidentUuid(req.id);
      return withGlobal(await getOrm(), async (em) => {
        const [row] = await em.execute<IncidentRow[]>(`${SELECT_INCIDENT} WHERE i.id = ?::uuid`, [
          uuid,
        ]);
        if (!row) throw coded.notFound("support_incident_not_found", "incident not found");
        const updates = await em.execute<UpdateRow[]>(
          `SELECT id, status, severity, body, posted_by_name, posted_at
             FROM platform_incident_updates WHERE incident_id = ?::uuid
            ORDER BY posted_at ASC, id ASC`,
          [uuid],
        );
        return { incident: toIncident(row), updates: updates.map(toUpdate) };
      });
    }),
);

/** `POST /support/operator/incidents` — declare a platform incident (roster `support`). */
export const declareOperatorIncident = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/incidents",
  },
  async (
    req: Idem & {
      title: string;
      severity: PlatformIncidentSeverityWire;
      /** The parts of the platform affected; none while that is not known yet. */
      areas: PlatformIncidentAreaWire[];
      /** The first update: what is happening. */
      body: string;
    },
  ): Promise<PlatformIncidentWire> =>
    guard(async () => {
      const a = await operatorWith("support");
      const d = accepted(checkDeclare(req));
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `declareOperatorIncident:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const id = uuidv7();
          const now = new Date();
          const incident = await withGlobal(await getOrm(), async (em) => {
            await em.execute(
              `INSERT INTO platform_incidents
                 (id, title, severity, status, areas, declared_by, declared_by_name,
                  declared_at, updated_at, resolved_at)
               VALUES (?::uuid, ?, ?, 'investigating', ?::text[], ?, ?, ?, ?, NULL)`,
              // The areas are words from a fixed list: a Postgres array literal, never a list binding.
              [
                id,
                d.title,
                d.severity,
                `{${d.areas.join(",")}}`,
                a.userID,
                await callerName(a),
                now,
                now,
              ],
            );
            await em.execute(
              `INSERT INTO platform_incident_updates
                 (id, incident_id, status, severity, body, posted_by, posted_by_name, posted_at)
               VALUES (?::uuid, ?::uuid, 'investigating', ?, ?, ?, ?, ?)`,
              [uuidv7(), id, d.severity, d.body, a.userID, await callerName(a), now],
            );
            const [row] = await em.execute<IncidentRow[]>(
              `${SELECT_INCIDENT} WHERE i.id = ?::uuid`,
              [id],
            );
            return writtenIncident(row);
          });
          await logOperatorActionQuietly(
            a,
            null,
            "incident.declared",
            `${incident.id} — ${d.title}`,
            { key: "incident", after: { id: incident.id, severity: d.severity, areas: d.areas } },
          );
          info("support: operator declared a platform incident", {
            operator: a.userID,
            incident: incident.id,
            severity: d.severity,
          });
          return incident;
        },
      );
    }),
);

/** `POST /support/operator/incidents/:id/updates` — post an update (roster `support`). */
export const postOperatorIncidentUpdate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/incidents/:id/updates",
  },
  async (
    req: Idem & {
      id: string;
      status: PlatformIncidentStatusWire;
      body: string;
      /** A new severity; absent keeps the incident's. */
      severity?: PlatformIncidentSeverityWire;
    },
  ): Promise<PlatformIncidentWire> =>
    guard(async () => {
      const a = await operatorWith("support");
      const uuid = incidentUuid(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `postOperatorIncidentUpdate:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const { incident, before, u } = await withGlobal(await getOrm(), async (em) => {
            // The row is locked for the update, so two operators posting at once are ordered.
            const [cur] = await em.execute<
              { status: PlatformIncidentStatusWire; severity: PlatformIncidentSeverityWire }[]
            >(`SELECT status, severity FROM platform_incidents WHERE id = ?::uuid FOR UPDATE`, [
              uuid,
            ]);
            if (!cur) throw coded.notFound("support_incident_not_found", "incident not found");
            const next = accepted(checkUpdate(cur, req));
            await em.execute(
              `INSERT INTO platform_incident_updates
                 (id, incident_id, status, severity, body, posted_by, posted_by_name, posted_at)
               VALUES (?::uuid, ?::uuid, ?, ?, ?, ?, ?, ?)`,
              [
                uuidv7(),
                uuid,
                next.status,
                next.severity,
                next.body,
                a.userID,
                await callerName(a),
                now,
              ],
            );
            await em.execute(
              `UPDATE platform_incidents
                  SET status = ?, severity = ?, updated_at = ?,
                      resolved_at = CASE WHEN ? = 'resolved' THEN ?::timestamptz ELSE NULL END
                WHERE id = ?::uuid`,
              [next.status, next.severity, now, next.status, now, uuid],
            );
            const [row] = await em.execute<IncidentRow[]>(
              `${SELECT_INCIDENT} WHERE i.id = ?::uuid`,
              [uuid],
            );
            return { incident: writtenIncident(row), before: cur, u: next };
          });
          await logOperatorActionQuietly(
            a,
            null,
            trailAction(u.status),
            `${incident.id} — ${incident.title}`,
            {
              key: "incident",
              before: { id: incident.id, status: before.status, severity: before.severity },
              after: { id: incident.id, status: u.status, severity: u.severity },
            },
          );
          info("support: operator updated a platform incident", {
            operator: a.userID,
            incident: incident.id,
            status: u.status,
          });
          return incident;
        },
      );
    }),
);
