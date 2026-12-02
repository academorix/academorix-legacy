import { newPublicId, withTenant } from "@academorix/db";
import {
  pathDepth,
  validateExtra,
  type ExtraKind,
  type ExtraUnit,
  type HireExtra,
} from "@academorix/domain";
import { api } from "encore.dev/api";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { recordAudit } from "../../facilities/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { HireExtraRow, type HireExtraRecord } from "../../../database/entities/entities";
import { hireIdempotency, isHireable, requireHireOn } from "../functions/hire-shared.function";
import { getOrm } from "../../../database/orm";
import {
  actorIdOf,
  resourcesOf,
  supportReason,
  type Resource,
} from "../../facilities/actions/venues.action";
import { gate } from "../../facilities/functions/gate.function";

/*
 * Venue income, slice 2 (wave 6; flag `facilities.hireIncome`, off everywhere): the academy's catalogue of extras
 * (lights, equipment, a person, a room) that can go with a hire. The price is integer minor units in the academy's
 * currency. `facilities.view` reads (managers also see the switched-off ones); `facilities.manage` creates and changes.
 * An extra belongs to the branch of the first space it is offered on (or, offered everywhere, the shallowest branch the
 * caller manages), and is changed only by someone who manages that branch. `space_ids` names spaces of this academy
 * (resource ids; empty = every space for hire). The pure rules (`validateExtra`) are the domain package's.
 * No hirer data here. The audit records the id and the changed fields' numbers and words, never the extra's name.
 */

export interface HireExtraWire {
  id: string;
  name: string;
  /** lights | equipment | person | room */
  kind: string;
  /** Integer minor units per unit. */
  priceMinor: number;
  /** hour | booking */
  unit: string;
  /** Spaces it is offered on; empty = every space for hire. */
  spaceIds: string[];
  active: boolean;
  version: number;
  updatedAt: string;
  canManage: boolean;
}

/** The most spaces one extra can name (a venue's spaces, not a free list). */
const SPACES_MAX = 100;

const stale = () =>
  coded.aborted(
    "facilities_hire_extra_changed_while_you_were",
    "this extra changed while you were editing: reload and try again",
  );

const extraWire = (row: HireExtraRecord, canManage: boolean): HireExtraWire => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  priceMinor: row.priceMinor,
  unit: row.unit,
  spaceIds: row.spaceIds,
  active: row.active,
  version: row.version,
  updatedAt: row.updatedAt.toISOString(),
  canManage,
});

/** The extra's own fields, checked by the domain rule; a problem is an `invalid_argument` the person can act on. */
function checkExtra(input: Pick<HireExtra, "name" | "kind" | "priceMinor" | "unit">) {
  const problem = validateExtra(input);
  if (problem) throw coded.invalidArgument("facilities_hire_extra_invalid", problem);
  return { ...input, name: input.name.trim() };
}

/**
 * The spaces an extra is offered on: each is a hireable space of this academy the caller manages. The same answer for
 * an id that never was and one of another academy (it is simply not among this academy's resources).
 */
function checkSpaces(all: Resource[], a: Parameters<typeof can>[0], raw: unknown): Resource[] {
  if (!Array.isArray(raw) || raw.some((x) => typeof x !== "string"))
    throw coded.invalidArgument(
      "facilities_hire_extra_space_invalid",
      "the spaces an extra is offered on must be a list of space ids",
    );
  const ids = [...new Set(raw as string[])];
  if (ids.length > SPACES_MAX)
    throw coded.invalidArgument(
      "facilities_hire_extra_space_invalid",
      `an extra can be offered on at most ${SPACES_MAX} spaces: leave the list empty to offer it on every space for hire`,
    );
  return ids.map((id) => {
    const r = all.find((x) => x.id === id);
    if (!r || !isHireable(r) || !can(a, "facilities.manage", r.scopePath))
      throw coded.invalidArgument(
        "facilities_hire_extra_space_invalid",
        "an extra can only be offered on a hall, court, pitch, pool or lane of this academy that you manage",
      );
    return r;
  });
}

/** The branch a new extra belongs to: its first space's, else the shallowest hireable space the caller manages. */
function anchorFor(all: Resource[], a: Parameters<typeof can>[0], named: Resource[]): Resource {
  if (named[0]) return named[0];
  const mine = all
    .filter((r) => isHireable(r) && can(a, "facilities.manage", r.scopePath))
    .sort((x, y) => pathDepth(x.scopePath) - pathDepth(y.scopePath) || x.id.localeCompare(y.id));
  if (!mine[0])
    throw coded.failedPrecondition(
      "facilities_hire_needs_a_space_first",
      "add a hall, court, pitch or pool to a venue you manage before adding extras",
    );
  return mine[0];
}

/** The catalogue. Managers also see the extras that are switched off. */
export const hireExtras = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/facilities/hire/extras" },
  async (): Promise<{ extras: HireExtraWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      requirePermission(a, "facilities.view", null);
      const orm = await getOrm();
      const rows = await withTenant(orm, a, (em) =>
        em.find(HireExtraRow, {}, { orderBy: { name: "asc", id: "asc" } }),
      );
      return {
        extras: rows.flatMap((row) => {
          // the `null` gate above only asks "may this caller see hire anything"; each extra is seen at its own scope
          if (!can(a, "facilities.view", row.scopePath)) return [];
          const canManage = can(a, "facilities.manage", row.scopePath);
          return row.active || canManage ? [extraWire(row, canManage)] : [];
        }),
      };
    }),
);

export interface CreateHireExtraRequest {
  idempotencyKey: string;
  name: string;
  kind: string;
  priceMinor: number;
  unit: string;
  /** Spaces it is offered on; empty or left out = every space for hire. */
  spaceIds?: string[];
}

export const createHireExtra = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/facilities/hire/extras" },
  async (req: CreateHireExtraRequest): Promise<HireExtraWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "createHireExtra", req.idempotencyKey),
        async () => {
          requirePermission(a, "facilities.manage", null);
          const fields = checkExtra({
            name: req.name,
            kind: req.kind as ExtraKind,
            priceMinor: req.priceMinor,
            unit: req.unit as ExtraUnit,
          });
          const all = await resourcesOf();
          const spaces = checkSpaces(all, a, req.spaceIds ?? []);
          const anchor = anchorFor(all, a, spaces);
          const orm = await getOrm();
          const now = new Date();
          const out = await withTenant(orm, a, async (em) => {
            const row = em.create(HireExtraRow, {
              id: newPublicId("hireExtra"),
              tenantId: a.tenantID,
              scopeId: anchor.branchScopeId,
              scopePath: anchor.scopePath,
              ...fields,
              spaceIds: spaces.map((s) => s.id),
              active: true,
              version: 1,
              createdBy: actorIdOf(a),
              updatedBy: actorIdOf(a),
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return extraWire(row, true);
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.extra_created",
            scopePath: anchor.scopePath,
            target: { type: "hire_extra", id: out.id },
            changes: [
              { field: "kind", after: out.kind, class: "internal" },
              { field: "unit", after: out.unit, class: "internal" },
              { field: "priceMinor", after: out.priceMinor, class: "internal" },
              { field: "spaces", after: out.spaceIds.length, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export interface UpdateHireExtraRequest {
  idempotencyKey: string;
  extraId: string;
  /** The version the person edited. */
  version: number;
  name: string;
  kind: string;
  priceMinor: number;
  unit: string;
  /** Spaces it is offered on; empty = every space for hire. */
  spaceIds: string[];
}

export const updateHireExtra = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/hire/extras/:extraId",
  },
  async (req: UpdateHireExtraRequest): Promise<HireExtraWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "updateHireExtra", req.idempotencyKey),
        async () => {
          requirePermission(a, "facilities.manage", null);
          const fields = checkExtra({
            name: req.name,
            kind: req.kind as ExtraKind,
            priceMinor: req.priceMinor,
            unit: req.unit as ExtraUnit,
          });
          const all = await resourcesOf();
          const spaces = checkSpaces(all, a, req.spaceIds);
          const orm = await getOrm();
          const { out, was } = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(HireExtraRow, { id: req.extraId });
            if (!row) throw coded.notFound("facilities_hire_extra_not_found", "extra not found");
            requirePermission(a, "facilities.manage", row.scopePath);
            if (row.version !== req.version) throw stale();
            const prior = {
              priceMinor: row.priceMinor,
              kind: row.kind,
              unit: row.unit,
              spaces: row.spaceIds.length,
            };
            // The UPDATE carries the version the person edited on: the loser of a race updates zero rows.
            const n = await em.nativeUpdate(
              HireExtraRow,
              { id: req.extraId, version: req.version },
              {
                ...fields,
                spaceIds: spaces.map((s) => s.id),
                version: req.version + 1,
                updatedBy: actorIdOf(a),
                updatedAt: new Date(),
              },
            );
            if (n === 0) throw stale();
            const saved = await em.findOneOrFail(
              HireExtraRow,
              { id: req.extraId },
              { refresh: true },
            );
            return { out: extraWire(saved, true), was: { ...prior, scopePath: row.scopePath } };
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.extra_updated",
            scopePath: was.scopePath,
            target: { type: "hire_extra", id: out.id },
            changes: [
              { field: "version", after: out.version, class: "public" },
              { field: "kind", before: was.kind, after: out.kind, class: "internal" },
              { field: "unit", before: was.unit, after: out.unit, class: "internal" },
              {
                field: "priceMinor",
                before: was.priceMinor,
                after: out.priceMinor,
                class: "internal",
              },
              {
                field: "spaces",
                before: was.spaces,
                after: out.spaceIds.length,
                class: "internal",
              },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export interface SwitchHireExtraRequest {
  idempotencyKey: string;
  extraId: string;
  /** The version the person saw. */
  version: number;
  active: boolean;
}

/** Switch an extra on or off (an extra that is off is not offered with a hire and is listed to managers only). */
export const setHireExtraActive = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/hire/extras/:extraId/active",
  },
  async (req: SwitchHireExtraRequest): Promise<HireExtraWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "setHireExtraActive", req.idempotencyKey),
        async () => {
          requirePermission(a, "facilities.manage", null);
          const orm = await getOrm();
          const { out, scopePath, before } = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(HireExtraRow, { id: req.extraId });
            if (!row) throw coded.notFound("facilities_hire_extra_not_found", "extra not found");
            requirePermission(a, "facilities.manage", row.scopePath);
            if (row.version !== req.version) throw stale();
            const wasActive = row.active;
            const n = await em.nativeUpdate(
              HireExtraRow,
              { id: req.extraId, version: req.version },
              {
                active: Boolean(req.active),
                version: req.version + 1,
                updatedBy: actorIdOf(a),
                updatedAt: new Date(),
              },
            );
            if (n === 0) throw stale();
            const saved = await em.findOneOrFail(
              HireExtraRow,
              { id: req.extraId },
              { refresh: true },
            );
            return { out: extraWire(saved, true), scopePath: row.scopePath, before: wasActive };
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.extra_switched",
            scopePath,
            target: { type: "hire_extra", id: out.id },
            changes: [
              { field: "version", after: out.version, class: "public" },
              { field: "active", before, after: out.active, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);
