import {
  DEFAULT_PUBLIC_RULES,
  effectivePricing,
  validateProfile,
  type FacilityPricing,
  type FacilityProfile,
  type PublicBookingRules,
  type WeeklyHours,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import type { Header } from "encore.dev/api";
import { scheduling } from "~encore/clients";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { facilityOr404, facilityView, labelOf, loadCtx, profileOf } from "./context";
import { ProfileRow } from "./entities";
import { getOrm } from "./orm";
import type { FacilityViewWire, UpdateFacilityRequest } from "./wire";

/*
 * The two console writes that announce a change to live tables, by hand: the notice names the
 * resource "facility" (the console's live table maps that word, and a test pins it), while hooks and
 * the catalogue name these endpoints' resource "facilities", and a declaration has one \`meta.resource\`
 * for both. The permission is checked inside the transaction at the scope of the space they name.
 */

/** Hours, pricing, public rules, notes (+ name / capacity on the resource). Optimistic lock. */
export const updateFacility = api(
  { expose: true, auth: true, method: "PATCH", path: "/facilities/:resourceId" },
  async (req: UpdateFacilityRequest): Promise<FacilityViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateFacility",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const view = await withTenant(orm, a, async (em) => {
            const now = new Date();
            const c = await loadCtx(em, a, now, now);
            const r = facilityOr404(c, req.resourceId);
            requirePermission(a, "facilities.manage", r.scopePath);
            const row = c.profileRows.find((p) => p.resourceId === r.id);
            if ((row?.version ?? 0) !== req.version)
              throw coded.aborted(
                "facilities_this_facility_changed_while_you_were",
                "this facility changed while you were editing",
              );
            const current = row ? profileOf(row) : null;
            const next: Omit<FacilityProfile, "version"> = {
              resourceId: r.id,
              openingHours:
                req.openingHours !== undefined
                  ? (req.openingHours as WeeklyHours | null)
                  : (current?.openingHours ?? null),
              pricing:
                req.pricing !== undefined
                  ? (req.pricing as FacilityPricing | null)
                  : (current?.pricing ?? null),
              publicBooking:
                (req.publicBooking as PublicBookingRules | undefined) ??
                current?.publicBooking ??
                DEFAULT_PUBLIC_RULES,
              notes: req.notes !== undefined ? req.notes?.trim() || null : (current?.notes ?? null),
            };
            if (next.pricing && next.pricing.currency !== c.currency)
              throw coded.invalidArgument(
                "facilities_academy_bills",
                `the academy bills in ${c.currency}`,
              );
            const problem = validateProfile({
              ...next,
              pricing: next.pricing ?? effectivePricing(r.id, c.resources, c.profiles).pricing,
            });
            if (problem) throw coded.invalidArgument("facilities_invalid_argument", problem);
            if (req.name !== undefined || req.capacity !== undefined) {
              if (req.name !== undefined) {
                const name = req.name.trim();
                if (!name)
                  throw coded.invalidArgument(
                    "facilities_facility_needs_name",
                    "a facility needs a name",
                  );
                if (
                  c.resources.some(
                    (x) =>
                      x.id !== r.id &&
                      x.parentId === r.parentId &&
                      x.branchScopeId === r.branchScopeId &&
                      x.name.toLowerCase() === name.toLowerCase(),
                  )
                )
                  throw coded.invalidArgument(
                    "facilities_already_exists_here",
                    `"${name}" already exists here`,
                  );
              }
              if (
                req.capacity !== undefined &&
                req.capacity !== null &&
                (!Number.isInteger(req.capacity) || req.capacity < 1)
              )
                throw coded.invalidArgument(
                  "facilities_capacity_must_be_whole_number",
                  "capacity must be a whole number of at least 1",
                );
              const updated = await scheduling.updateResource({
                resourceId: r.id,
                name: req.name,
                capacity: req.capacity,
              });
              r.name = updated.name;
              r.capacity = updated.capacity;
            }
            if (row) {
              row.openingHours = next.openingHours;
              row.pricing = next.pricing;
              row.publicBooking = next.publicBooking;
              row.notes = next.notes;
              row.version += 1;
              row.updatedAt = now;
            } else
              em.create(ProfileRow, {
                resourceId: r.id as never,
                tenantId: a.tenantID as never,
                scopeId: r.branchScopeId as never,
                scopePath: r.scopePath,
                openingHours: next.openingHours,
                pricing: next.pricing,
                publicBooking: next.publicBooking,
                notes: next.notes,
                version: 1,
                updatedAt: now,
              });
            await em.flush();
            const fresh = await em.find(ProfileRow, {});
            c.profiles = fresh.map(profileOf);
            return { view: facilityView(c, r), scopePath: r.scopePath };
          });
          await recordAudit(a, a.tenantID, {
            action: "facility.updated",
            scopePath: view.scopePath,
            target: { type: "facility", id: req.resourceId, label: view.view.label },
            changes: [{ field: "version", after: view.view.profile.version, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, view.scopePath, "facility", req.resourceId, "update"),
            ),
          );
          return view.view;
        },
      );
    }),
);

/** Split a space (half pitches, lanes, courts). `facilities.manage`. */
export const subdivideFacility = api(
  { expose: true, auth: true, method: "POST", path: "/facilities/:resourceId/subdivide" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    resourceId: string;
    plan: { kind: string; names: string[]; capacityEach: number | null };
  }): Promise<{ facilities: FacilityViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "subdivideFacility",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const res = await withTenant(orm, a, async (em) => {
            const now = new Date();
            const before = await loadCtx(em, a, now, now);
            const parent = facilityOr404(before, req.resourceId);
            requirePermission(a, "facilities.manage", parent.scopePath);
            const made = await scheduling.subdivideResource({
              resourceId: parent.id,
              plan: req.plan,
            });
            const c = await loadCtx(em, a, now, now);
            return {
              label: labelOf(c, parent),
              scopePath: parent.scopePath,
              views: made.created.map((m) => facilityView(c, facilityOr404(c, m.id))),
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "facility.subdivided",
            scopePath: res.scopePath,
            target: { type: "facility", id: req.resourceId, label: res.label },
            changes: [
              { field: "parts", after: res.views.map((v) => v.resource.name), class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          for (const v of res.views) {
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, res.scopePath, "facility", v.resource.id, "create"),
              ),
            );
          }
          return { facilities: res.views };
        },
      );
    }),
);
