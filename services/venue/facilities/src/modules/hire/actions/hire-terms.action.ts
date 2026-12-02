import { withTenant } from "@academorix/db";
import { validateTerms, type HireTerms } from "@academorix/domain";
import { UniqueConstraintViolationException } from "@mikro-orm/core";
import { api } from "encore.dev/api";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { recordAudit } from "../../facilities/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { HireTermsRow, type HireTermsRecord } from "../../../database/entities/entities";
import {
  hireIdempotency,
  isHireable,
  requireHireOn,
  spaceOr404,
} from "../functions/hire-shared.function";
import { getOrm } from "../../../database/orm";
import { actorIdOf, resourcesOf, supportReason } from "../../facilities/actions/venues.action";
import { gate } from "../../facilities/functions/gate.function";

/*
 * Venue income, slice 2 (wave 6; flag `facilities.hireIncome`, off everywhere): the terms of a space for hire. One row per
 * space; no row = the space is not for hire. `facilities.view` reads, `facilities.manage` at the space's scope writes.
 * Tenant and scope come from the session; the space is a scheduling resource the caller can see (anything else is
 * `not_found`). The pure rules (`validateTerms`) are the domain package's. No hirer data here.
 */

export interface HireTermsWire {
  spaceId: string;
  spaceName: string;
  spaceKind: string;
  /** book_pay | quote | contact */
  ending: string;
  /** The shortest hire, minutes (quarter hours). */
  minMinutes: number;
  /** The longest hire, minutes (quarter hours); null = the general limit of a day. */
  maxMinutes: number | null;
  /** Bookable from this many hours ahead. */
  leadMinHours: number;
  /** ... to this many days ahead. */
  leadMaxDays: number;
  /** Optimistic lock: send it back on the next change. */
  version: number;
  updatedAt: string;
  canManage: boolean;
}

const stale = () =>
  coded.aborted(
    "facilities_hire_terms_changed_while_you_were",
    "the terms of this space changed while you were editing: reload and try again",
  );

const termsWire = (
  row: HireTermsRecord,
  space: { name: string; kind: string },
  canManage: boolean,
): HireTermsWire => ({
  spaceId: row.resourceId,
  spaceName: space.name,
  spaceKind: space.kind,
  ending: row.ending,
  minMinutes: row.minMinutes,
  maxMinutes: row.maxMinutes ?? null,
  leadMinHours: row.leadMinHours,
  leadMaxDays: row.leadMaxDays,
  version: row.version,
  updatedAt: row.updatedAt.toISOString(),
  canManage,
});

/** The terms of every space for hire the caller may see. */
export const hireTerms = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/facilities/hire/terms" },
  async (): Promise<{ terms: HireTermsWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      requirePermission(a, "facilities.view", null);
      const all = await resourcesOf();
      const orm = await getOrm();
      const rows = await withTenant(orm, a, (em) =>
        em.find(HireTermsRow, {}, { orderBy: { resourceId: "asc" } }),
      );
      return {
        terms: rows.flatMap((row) => {
          const space = all.find((r) => r.id === row.resourceId);
          if (!space || !can(a, "facilities.view", space.scopePath)) return [];
          return [termsWire(row, space, can(a, "facilities.manage", space.scopePath))];
        }),
      };
    }),
);

export interface SetHireTermsRequest {
  idempotencyKey: string;
  spaceId: string;
  /** The version the person edited (0 for a space not for hire yet). */
  version: number;
  ending: string;
  minMinutes: number;
  /** The longest hire, minutes (quarter hours, from the shortest hire up to a day); omit or null for the general limit. */
  maxMinutes?: number | null;
  leadMinHours: number;
  leadMaxDays: number;
}

/** Put a space for hire on these terms, or change its terms. */
export const setHireTerms = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/hire/terms/:spaceId",
  },
  async (req: SetHireTermsRequest): Promise<HireTermsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "setHireTerms", req.idempotencyKey),
        async () => {
          const all = await resourcesOf();
          const space = spaceOr404(all, a, req.spaceId);
          requirePermission(a, "facilities.manage", space.scopePath);
          if (!isHireable(space))
            throw coded.failedPrecondition(
              "facilities_hire_space_not_hireable",
              "only a hall, court, pitch, pool or lane can be hired out: choose one of the venue's spaces",
            );
          const terms: HireTerms = {
            ending: req.ending as HireTerms["ending"],
            minMinutes: req.minMinutes,
            ...(req.maxMinutes == null ? {} : { maxMinutes: req.maxMinutes }),
            leadMinHours: req.leadMinHours,
            leadMaxDays: req.leadMaxDays,
          };
          const problem = validateTerms(terms);
          if (problem) throw coded.invalidArgument("facilities_hire_terms_invalid", problem);
          if (!Number.isSafeInteger(req.version) || req.version < 0) throw stale();
          const orm = await getOrm();
          const { out, before } = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(HireTermsRow, { resourceId: space.id });
            if ((row?.version ?? 0) !== req.version) throw stale();
            const was = row
              ? { ending: row.ending, minMinutes: row.minMinutes, version: row.version }
              : null;
            const now = new Date();
            if (row) {
              // The UPDATE itself carries the version the person edited on: two writes on the same version
              // cannot both win, whatever the timing (the loser updates zero rows).
              const n = await em.nativeUpdate(
                HireTermsRow,
                { resourceId: space.id, version: req.version },
                {
                  ...terms,
                  maxMinutes: terms.maxMinutes ?? null, // omitting it clears a longest hire set before
                  version: req.version + 1,
                  updatedBy: actorIdOf(a),
                  updatedAt: now,
                },
              );
              if (n === 0) throw stale();
            } else {
              em.create(HireTermsRow, {
                resourceId: space.id,
                tenantId: a.tenantID,
                scopeId: space.branchScopeId,
                scopePath: space.scopePath,
                ...terms,
                maxMinutes: terms.maxMinutes ?? null,
                version: 1,
                updatedBy: actorIdOf(a),
                updatedAt: now,
              });
              try {
                await em.flush();
              } catch (e) {
                // Two first writes at once: the second meets the first's row.
                if (e instanceof UniqueConstraintViolationException) throw stale();
                throw e;
              }
            }
            const saved = await em.findOneOrFail(
              HireTermsRow,
              { resourceId: space.id },
              { refresh: true },
            );
            return { out: termsWire(saved, space, true), before: was };
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.terms_set",
            scopePath: space.scopePath,
            target: { type: "facility", id: space.id },
            changes: [
              { field: "version", after: out.version, class: "public" },
              {
                field: "ending",
                ...(before ? { before: before.ending } : {}),
                after: out.ending,
                class: "internal",
              },
              {
                field: "minMinutes",
                ...(before ? { before: before.minMinutes } : {}),
                after: out.minMinutes,
                class: "internal",
              },
              ...(out.maxMinutes === null
                ? []
                : [{ field: "maxMinutes", after: out.maxMinutes, class: "internal" as const }]),
              { field: "leadMinHours", after: out.leadMinHours, class: "internal" },
              { field: "leadMaxDays", after: out.leadMaxDays, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export interface HireTermsOffRequest {
  idempotencyKey: string;
  spaceId: string;
  /** The version the person saw. */
  version: number;
}

/** Take a space off hire: its terms row is removed (no row = not for hire). */
export const setHireTermsOff = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/hire/terms/:spaceId/off",
  },
  async (req: HireTermsOffRequest): Promise<{ spaceId: string; forHire: false }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "setHireTermsOff", req.idempotencyKey),
        async () => {
          const all = await resourcesOf();
          const space = spaceOr404(all, a, req.spaceId);
          requirePermission(a, "facilities.manage", space.scopePath);
          const orm = await getOrm();
          const removedVersion = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(HireTermsRow, { resourceId: space.id });
            if (!row)
              throw coded.notFound(
                "facilities_hire_terms_not_found",
                "this space is not for hire: there is nothing to switch off",
              );
            if (row.version !== req.version) throw stale();
            const n = await em.nativeDelete(HireTermsRow, {
              resourceId: space.id,
              version: req.version,
            });
            if (n === 0) throw stale();
            return row.version;
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.terms_off",
            scopePath: space.scopePath,
            target: { type: "facility", id: space.id },
            changes: [{ field: "version", before: removedVersion, class: "public" }],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return { spaceId: space.id, forHire: false as const };
        },
      );
    }),
);
