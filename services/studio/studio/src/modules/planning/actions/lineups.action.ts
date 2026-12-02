import { checkLineup, sport, surface, type LineupContent } from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../studio/functions/audit-publish.function";
import { publishRecordChanged } from "../../boards/functions/record-changed.function";
import { idempotencyStore } from "../../../infra/cache";
import { LineupRow, type LineupEntity } from "../../../database/entities/entities";
import { resolveLineupFormation } from "./formations.action";
import { getOrm } from "../../../database/orm";
import { linkEvent } from "./plans.action";
import {
  canEditTeam,
  canReadTeam,
  checkVersion,
  lineupSummary,
  lineupView,
  requireStaff,
  sessionRef,
  squadPlayers,
  teamOr404,
  teams,
  contentAs,
} from "../../boards/services/shared.service";
import type {
  LineupContentWire,
  StudioFormationWire,
  StudioLineupSummaryWire,
  StudioLineupViewWire,
} from "../../studio/functions/wire.function";
import type { ActionContext } from "#lib/kit/action";
import { gate } from "../../studio/functions/gate.function";

/** A lineup's academy formation at its pinned version (null for a built-in or none). */
async function pinned(a: AuthData, l: LineupEntity): Promise<StudioFormationWire | null> {
  const c = contentAs<LineupContentWire>(l.content);
  if (!c.formationId?.startsWith("fmn_")) return null;
  const orm = await getOrm();
  const r = await withTenant(orm, a, (em) =>
    resolveLineupFormation(em, a, c.formationId!, c.formationVersion),
  );
  return r?.custom ?? null;
}

/** Input checks of `studioLineups`: the generated wrapper runs them after the permission check. */
export async function prepareStudioLineups(
  a: ActionContext["a"],
  _q: { teamId?: Query<"teamId"> },
) {
  requireStaff(a);
  const all = await teams();
  return { all };
}

/** The body of `studioLineups`: the generated wrapper does the session, the permission, the transaction. */
export async function studioLineupsHandler(
  { a, em }: ActionContext,
  q: { teamId?: Query<"teamId"> },
  { all }: Awaited<ReturnType<typeof prepareStudioLineups>>,
): Promise<{ lineups: StudioLineupSummaryWire[] }> {
  const rows = await em.find(
    LineupRow,
    { archivedAt: null, ...(q.teamId ? { teamId: q.teamId } : {}) },
    { orderBy: { updatedAt: "desc" }, limit: 200 },
  );
  return {
    lineups: rows.flatMap((l) => {
      const t = all.get(l.teamId);
      return t && canReadTeam(a, t) ? [lineupSummary(l, t)] : [];
    }),
  };
}

/** One lineup, with its match. */
export const studioLineup = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/studio/lineups/:id" },
  async (q: { id: string }): Promise<StudioLineupViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const orm = await getOrm();
      const l = await withTenant(orm, a, (em) =>
        em.findOne(LineupRow, { id: q.id as never, archivedAt: null }),
      );
      const t = l ? (await teams()).get(l.teamId) : undefined;
      if (!l || !t || !canReadTeam(a, t))
        throw coded.notFound("studio_lineup_not_found", "lineup not found");
      return lineupView(a, l, t, await sessionRef(l.eventId), await pinned(a, l));
    }),
);

interface SaveLineupRequest extends LineupContentWire {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  title: string;
  teamId: string;
  eventId: string | null;
  surfaceId: string | null;
  sharedWithAthletes: boolean;
  version?: number;
}

/** Create or update a lineup: formation slots, bench, captain, set pieces (optimistic lock). */
export const saveStudioLineup = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/studio/lineups" },
  async (req: SaveLineupRequest): Promise<StudioLineupViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const title = req.title.trim();
      if (title.length < 2 || title.length > 80)
        throw coded.invalidArgument("studio_give_lineup_title", "give the lineup a title");
      const resolved = req.formationId
        ? await withTenant(await getOrm(), a, (em) =>
            resolveLineupFormation(em, a, req.formationId!, req.formationVersion),
          )
        : null;
      if (req.formationId && !resolved)
        throw coded.invalidArgument("studio_unknown_formation", "unknown formation");
      const fm = resolved?.fm ?? null;
      if (fm && req.surfaceId && fm.format !== surface(req.surfaceId).format)
        throw coded.invalidArgument(
          "studio_lineups_invalid_input",
          `${fm.name} doesn't fit ${surface(req.surfaceId).label}`,
        );
      if (
        fm &&
        (req.slots.length !== fm.slots.length ||
          req.slots.some((s, i) => s.slotId !== fm.slots[i]!.id))
      )
        throw coded.invalidArgument(
          "studio_slots_do_not_match_formation",
          "slots don't match the formation",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveStudioLineup",
          key: req.idempotencyKey,
        },
        async () => {
          const t = await teamOr404(a, req.teamId);
          if (!canEditTeam(a, t))
            throw coded.permissionDenied(
              "studio_you_cannot_pick_this_team",
              "you can't pick this team",
            );
          const content: LineupContentWire = {
            formationId: req.formationId,
            // Academy formations pin the version picked against; built-ins have none.
            formationVersion: resolved?.custom?.version ?? null,
            slots: req.slots,
            bench: req.bench,
            captainId: req.captainId,
            setPieces: req.setPieces,
            notes: req.notes,
          };
          const orm = await getOrm();
          const now = new Date();
          const { l, from } = await withTenant(orm, a, async (em) => {
            const squad = await squadPlayers(em, t, req.eventId);
            const issues = checkLineup(
              contentAs<LineupContent>(content),
              squad.map((p) => ({
                athleteId: p.athleteId as never,
                availability: p.availability as "available",
                eligible: p.eligibility !== "ineligible",
              })),
              {
                playersPerSide: req.surfaceId ? surface(req.surfaceId).playersPerSide : null,
                maxBench: sport(t.sportKey).studio.maxBench,
              },
            ).filter((i) => i.level === "error");
            // An unavailable pick is allowed as a draft; duplicates and outsiders are not.
            const blocking = issues.filter((i) => !/unavailable|isn't eligible/.test(i.message));
            if (blocking.length)
              throw coded.invalidArgument("studio_lineups_invalid_input", blocking[0]!.message);
            const athleteIds = [
              ...content.slots.map((s) => s.athleteId).filter((x): x is string => !!x),
              ...content.bench,
            ];
            if (req.id) {
              const row = await em.findOne(LineupRow, { id: req.id as never, archivedAt: null });
              if (!row) throw coded.notFound("studio_lineup_not_found", "lineup not found");
              checkVersion(row, req.version, "lineup");
              if (row.teamId !== t.id)
                throw coded.failedPrecondition(
                  "studio_lineup_cannot_change_team",
                  "a lineup can't change team",
                );
              const previousEventId = row.eventId ?? null;
              Object.assign(row, {
                title,
                eventId: req.eventId,
                surfaceId: req.surfaceId,
                content,
                athleteIds,
                sharedWithAthletes: req.sharedWithAthletes,
                version: row.version + 1,
                updatedAt: now,
              });
              await em.flush();
              return { l: row, from: previousEventId };
            }
            const row = em.create(LineupRow, {
              id: newPublicId("lineup"),
              tenantId: a.tenantID as never,
              teamId: t.id,
              scopePath: t.scopePath,
              title,
              sportKey: t.sportKey,
              eventId: req.eventId,
              surfaceId: req.surfaceId,
              ownerUserId: a.userID as never,
              content: contentAs<Record<string, unknown>>(content),
              athleteIds,
              sharedWithAthletes: req.sharedWithAthletes,
              version: 1,
              updatedAt: now,
              archivedAt: null,
            });
            await em.flush();
            return { l: row, from: null };
          });
          await linkEvent("lineup", l.id, from, l.eventId ?? null, t.id);
          await recordAudit(a, a.tenantID, {
            action: "lineup.saved",
            scopePath: t.scopePath,
            target: { type: "lineup", id: l.id, label: l.title },
            changes: [
              { field: "version", after: l.version, class: "public" },
              { field: "eventId", after: l.eventId ?? null, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          if (l.version > 1) await publishRecordChanged(a, "lineup", l.id, l.version);
          return lineupView(a, l, t, await sessionRef(l.eventId), resolved?.custom ?? null);
        },
      );
    }),
);
