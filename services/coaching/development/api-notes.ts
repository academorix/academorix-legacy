import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";
import { rootOf } from "./api-pathways";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { CoachNoteRow, DevTeamRow, type CoachNoteRec, type DevTeam } from "./entities";
import { coachNoteShared } from "./events";
import {
  activeEnrollments,
  athleteOr404,
  athletesById,
  canOnTeam,
  canReadTeam,
  canSeeAthlete,
  loadViewer,
  nameOf,
  teamOr404,
  teamsById,
  type Caller,
  type Em,
} from "./model";
import { getOrm } from "./orm";
import type { CoachNoteListWire, CoachNoteWire } from "./wire";

/*
 * Coach notes (§14.1): free-text observations a coach writes on an athlete, on one of the
 * athlete's teams. `coach_only` notes are read by staff covering that team; `family` notes are
 * also read by the athlete's guardians and the athlete. A family viewer's query filters on
 * `visibility = 'family'` in SQL — a coach-only note never reaches a family client. Writing
 * and sharing need `playercard.assess` on the note's team (or being its author). Audit records
 * ids only, never the body.
 */

export const NOTE_VISIBILITIES = ["coach_only", "family"] as const;
export type NoteVisibility = (typeof NOTE_VISIBILITIES)[number];
export const NOTE_MAX = 2000;
const PREVIEW_MAX = 90;

/** `null` when valid, else why not. */
export function validateNote(body: string, visibility: string): string | null {
  const t = body.trim();
  if (!t) return "Write the note first";
  if (t.length > NOTE_MAX) return `A note is at most ${NOTE_MAX} characters`;
  if (!(NOTE_VISIBILITIES as readonly string[]).includes(visibility))
    return "Visibility is coach_only or family";
  return null;
}

/** The notification preview: the first ≤ 90 characters, on one line, cut at a word. */
export function notePreview(body: string): string {
  const flat = body.replace(/\s+/g, " ").trim();
  if (flat.length <= PREVIEW_MAX) return flat;
  const cut = flat.slice(0, PREVIEW_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 40 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

const clampLimit = (n?: number) => Math.min(Math.max(n ?? 50, 1), 100);

function mayShare(a: Caller, n: CoachNoteRec, team: DevTeam): boolean {
  return (
    canReadTeam(a, team) && (n.authorUserId === a.userID || canOnTeam(a, "playercard.assess", team))
  );
}

async function views(em: Em, a: Caller, rows: CoachNoteRec[]): Promise<CoachNoteWire[]> {
  const teams = await teamsById(
    em,
    rows.map((n) => n.teamId),
  );
  const athletes = await athletesById(
    em,
    rows.map((n) => n.athleteId),
  );
  return rows.map((n) => {
    const team = teams.get(n.teamId);
    const athlete = athletes.get(n.athleteId);
    return {
      id: n.id,
      athleteId: n.athleteId,
      athleteName: athlete ? nameOf(athlete) : "",
      teamId: n.teamId,
      teamName: team?.name ?? "",
      authorName: n.authorName,
      body: n.body,
      visibility: n.visibility,
      period: n.period ?? null,
      sharedAt: n.sharedAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
      canShare: !!team && mayShare(a, n, team),
    };
  });
}

async function page(
  em: Em,
  a: Caller,
  where: Record<string, unknown>,
  q: { cursor?: string; limit?: number },
): Promise<{ items: CoachNoteWire[]; nextCursor: string | null }> {
  const limit = clampLimit(q.limit);
  const before = q.cursor ? new Date(q.cursor) : null;
  if (before && Number.isNaN(before.getTime()))
    throw coded.invalidArgument("development_bad_cursor", "Bad cursor");
  const rows = await em.find(
    CoachNoteRow,
    before ? { $and: [where, { createdAt: { $lt: before } }] } : where,
    { orderBy: { createdAt: "desc", id: "desc" }, limit: limit + 1 },
  );
  const more = rows.length > limit;
  const kept = rows.slice(0, limit);
  return {
    items: await views(em, a, kept),
    nextCursor: more ? kept[kept.length - 1]!.createdAt.toISOString() : null,
  };
}

interface NoteListQuery {
  cursor?: Query<string>;
  limit?: Query<number>;
}

/**
 * One athlete's notes: staff covering a note's team see every note on it; the athlete's
 * guardians and the athlete see `family` notes only. Anyone else: not found.
 */
export const athleteNotes = api(
  { expose: true, auth: true, method: "GET", path: "/development/athletes/:athleteId/notes" },
  async (req: NoteListQuery & { athleteId: string }): Promise<CoachNoteListWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        const ens = await activeEnrollments(em, [req.athleteId]);
        if (!canSeeAthlete(v, req.athleteId, ens))
          throw coded.notFound("development_athlete_not_found", "athlete not found");
        await athleteOr404(em, req.athleteId);
        const family = v.childIds.has(req.athleteId) || v.selfAthleteId === req.athleteId;
        // The teams this athlete has notes on (ended placements too), narrowed to the readable.
        const noteTeams = await em.find(
          CoachNoteRow,
          { athleteId: req.athleteId as never },
          { fields: ["teamId"] },
        );
        const teams = await teamsById(em, [
          ...noteTeams.map((n) => n.teamId),
          ...ens.map((e) => e.teamId),
        ]);
        const readable = [...teams.values()].filter((t) => canReadTeam(a, t)).map((t) => t.id);
        const or: Record<string, unknown>[] = [];
        if (readable.length) or.push({ teamId: { $in: readable } });
        if (family) or.push({ visibility: "family" });
        const canAdd = ens.some((e) => {
          const t = teams.get(e.teamId);
          return !!t && canReadTeam(a, t) && canOnTeam(a, "playercard.assess", t);
        });
        if (!or.length) return { items: [], nextCursor: null, canAdd };
        return {
          ...(await page(em, a, { athleteId: req.athleteId, $or: or }, req)),
          canAdd,
        };
      });
    }),
);

/** The coach's feed: notes on the teams the caller's grants cover (optionally one team). */
export const coachNotes = api(
  { expose: true, auth: true, method: "GET", path: "/development/notes" },
  async (req: NoteListQuery & { teamId?: Query<string> }): Promise<CoachNoteListWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        let teams: DevTeam[];
        if (req.teamId) {
          const t = await teamOr404(em, req.teamId);
          if (!canReadTeam(a, t))
            throw coded.notFound("development_team_not_found", "team not found");
          teams = [t];
        } else {
          const all = await em.find(DevTeamRow, {}, { filters: { scope: false } });
          teams = all.filter((t) => canReadTeam(a, t));
        }
        const canAdd = teams.some((t) => canOnTeam(a, "playercard.assess", t));
        if (!teams.length) return { items: [], nextCursor: null, canAdd };
        return {
          ...(await page(em, a, { teamId: { $in: teams.map((t) => t.id) } }, req)),
          canAdd,
        };
      });
    }),
);

interface AddCoachNoteRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  teamId: string;
  body: string;
  visibility: string;
  period?: string | null;
}

/** Add a note on one of the athlete's current teams (`playercard.assess` on that team). */
export const addCoachNote = api(
  { expose: true, auth: true, method: "POST", path: "/development/athletes/:athleteId/notes" },
  async (req: AddCoachNoteRequest): Promise<CoachNoteWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addCoachNote",
          key: req.idempotencyKey,
        },
        async () => {
          const why = validateNote(req.body ?? "", req.visibility);
          if (why) throw coded.invalidArgument("development_api_notes_invalid_input", why);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const team = await teamOr404(em, req.teamId);
            if (!canReadTeam(a, team))
              throw coded.notFound("development_team_not_found", "team not found");
            const ens = await activeEnrollments(em, [req.athleteId]);
            if (!ens.some((e) => e.teamId === team.id))
              throw coded.notFound(
                "development_athlete_not_found_on_this_team",
                "athlete not found on this team",
              );
            if (!canOnTeam(a, "playercard.assess", team))
              throw coded.permissionDenied(
                "development_only_owners_admins_and_this_team_s_2",
                "Only owners, admins and this team's coaches can write notes",
              );
            const now = new Date();
            const n = em.create(CoachNoteRow, {
              id: newPublicId("coachNote"),
              tenantId: a.tenantID as never,
              athleteId: req.athleteId as never,
              teamId: team.id,
              authorUserId: a.userID as never,
              authorName: a.displayName,
              body: req.body.trim(),
              visibility: req.visibility,
              period: req.period?.trim() || null,
              sharedAt: req.visibility === "family" ? now : null,
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return { n, team, view: (await views(em, a, [n]))[0]! };
          });
          await afterWrite(a, out.n, out.team, "coach_note.added", req.idempotencyKey);
          return out.view;
        },
      );
    }),
);

interface CoachNoteVisibilityRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  noteId: string;
  visibility: string;
}

/** Share with the family or take back to coach-only. Idempotent: the same value is a no-op. */
export const setCoachNoteVisibility = api(
  { expose: true, auth: true, method: "PUT", path: "/development/notes/:noteId/visibility" },
  async (req: CoachNoteVisibilityRequest): Promise<CoachNoteWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setCoachNoteVisibility",
          key: req.idempotencyKey,
        },
        async () => {
          if (!(NOTE_VISIBILITIES as readonly string[]).includes(req.visibility))
            throw coded.invalidArgument(
              "development_visibility_is_coach_only_or_family",
              "Visibility is coach_only or family",
            );
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const n = await em.findOne(CoachNoteRow, { id: req.noteId as never });
            if (!n) throw coded.notFound("development_note_not_found", "note not found");
            const team = await teamOr404(em, n.teamId);
            if (!canReadTeam(a, team))
              throw coded.notFound("development_note_not_found", "note not found");
            if (!mayShare(a, n, team))
              throw coded.permissionDenied(
                "development_only_author_or_this_team_s",
                "Only the author or this team's coaches can share",
              );
            const changed = n.visibility !== req.visibility;
            if (changed) {
              const now = new Date();
              n.visibility = req.visibility;
              n.updatedAt = now;
              if (req.visibility === "family") n.sharedAt = now;
              await em.flush();
            }
            return { n, team, changed, view: (await views(em, a, [n]))[0]! };
          });
          if (out.changed)
            await afterWrite(
              a,
              out.n,
              out.team,
              "coach_note.visibility_changed",
              req.idempotencyKey,
            );
          return out.view;
        },
      );
    }),
);

/** Event (when now family-visible), audit (ids only — never the body) and the live change. */
async function afterWrite(
  a: Caller,
  n: CoachNoteRec,
  team: DevTeam,
  action: "coach_note.added" | "coach_note.visibility_changed",
  idempotencyKey: string,
): Promise<void> {
  if (n.visibility === "family")
    await coachNoteShared.publish({
      version: 1,
      dedupeKey: `coach-note-shared:${n.id}:${n.sharedAt?.toISOString() ?? ""}`,
      tenantId: a.tenantID,
      noteId: n.id,
      athleteId: n.athleteId,
      authorName: n.authorName,
      preview: notePreview(n.body),
      occurredAt: (n.sharedAt ?? n.updatedAt).toISOString(),
    });
  await recordAudit(a, a.tenantID, {
    action,
    scopePath: team.scopePath || rootOf(a),
    target: { type: "coach_note", id: n.id, athleteId: n.athleteId },
    reason: action === "coach_note.visibility_changed" ? `visibility: ${n.visibility}` : null,
    idempotencyKey,
  });
  await announce(
    recordChanged.publish(
      recordChange(a.tenantID, team.scopePath || rootOf(a), "athlete", n.athleteId, "update"),
    ),
  );
}
