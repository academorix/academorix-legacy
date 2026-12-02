import { newPublicId, withTenant } from "@academorix/db";
import {
  BOARD_ORIGINS,
  MAX_BATCH_SUMMARIES,
  MAX_SUMMARY_ELEMENT_IDS,
  boardPlanContext,
  diffContent,
  isBatchName,
  mayShareWithAthletes,
  planBlocksIn,
  type BoardContent,
  type BoardOrigin,
  type PlanForContext,
} from "@academorix/domain";
import { api, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../studio/functions/audit-publish.function";
import { publishRecordChanged } from "../functions/record-changed.function";
import { idempotencyStore } from "../../../infra/cache";
import { BoardRow, DrillRow, PlanRow, type Board } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { keepBoardVersion } from "../../studio/actions/versions.action";
import {
  boardAthletes,
  boardSummary,
  boardView,
  canEditDrill,
  canEditItem,
  canEditTeam,
  canReadItem,
  checkVersion,
  requireStaff,
  sessionRef,
  squadPlayers,
  teamOr404,
  teams,
  teamRef,
  canReadTeam,
  validContent,
  withAvatars,
  contentAs,
} from "../services/shared.service";
import type {
  BatchSummaryWire,
  BoardContentWire,
  BoardPlanContextWire,
  StudioBoardSummaryWire,
  StudioBoardViewWire,
  StudioSquadWire,
  StudioTeamWire,
} from "../../studio/functions/wire.function";
import type { ActionContext } from "#lib/kit/action";
import { gate } from "../../studio/functions/gate.function";

/** A stored origin as the domain's word (anything unexpected reads as a Studio board). */
const boardOrigin = (v: string): BoardOrigin => (v === "video" ? "video" : "studio");

/** Teams the caller can plan for (coach: their teams; console: every team). */
export const studioTeams = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/studio/teams" },
  async (): Promise<{ teams: StudioTeamWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const all = [...(await teams()).values()].filter((t) => canReadTeam(a, t));
      return {
        teams: all
          .map((t) => ({ ...teamRef(t), canEdit: canEditTeam(a, t) }))
          .sort((x, y) => x.name.localeCompare(y.name)),
      };
    }),
);

/** A team's squad with RSVP (for a session) and coach-safe medical availability. */
export const studioSquad = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/studio/teams/:teamId/squad" },
  async (q: { teamId: string; eventId?: Query<"eventId"> }): Promise<StudioSquadWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const t = await teamOr404(a, q.teamId);
      const orm = await getOrm();
      const squad = await withTenant(orm, a, (em) => squadPlayers(em, t, q.eventId ?? null));
      // Stylised avatars (row 12.25) for the board tokens and replay figures: consent-checked.
      const players = await withAvatars(a.tenantID, squad);
      return { team: teamRef(t), eventId: q.eventId ?? null, players };
    }),
);

/** Input checks of `studioBoards`: the generated wrapper runs them after the permission check. */
export async function prepareStudioBoards(a: ActionContext["a"], _q: { teamId?: Query<"teamId"> }) {
  requireStaff(a);
  const all = await teams();
  return { all };
}

/** The body of `studioBoards`: the generated wrapper does the session, the permission, the transaction. */
export async function studioBoardsHandler(
  { a, em }: ActionContext,
  q: { teamId?: Query<"teamId"> },
  { all }: Awaited<ReturnType<typeof prepareStudioBoards>>,
): Promise<{ boards: StudioBoardSummaryWire[] }> {
  const rows = await em.find(
    BoardRow,
    { archivedAt: null, drillId: null, ...(q.teamId ? { teamId: q.teamId } : {}) },
    { orderBy: { updatedAt: "desc" }, limit: 200 },
  );
  return {
    boards: rows
      .filter((b) =>
        canReadItem(a, {
          teamId: b.teamId ?? null,
          scopePath: b.scopePath ?? null,
          ownerUserId: b.ownerUserId,
        }),
      )
      .map((b) => boardSummary(b, b.teamId ? (all.get(b.teamId) ?? null) : null)),
  };
}

/** One board. */
export const studioBoard = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/studio/boards/:id" },
  async (q: { id: string }): Promise<StudioBoardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const orm = await getOrm();
      const b = await withTenant(orm, a, (em) =>
        em.findOne(BoardRow, { id: q.id as never, archivedAt: null }),
      );
      const readable =
        b &&
        (b.drillId
          ? true
          : canReadItem(a, {
              teamId: b.teamId ?? null,
              scopePath: b.scopePath ?? null,
              ownerUserId: b.ownerUserId,
            }));
      if (!b || !readable) throw coded.notFound("studio_board_not_found", "board not found");
      const t = b.teamId ? ((await teams()).get(b.teamId) ?? null) : null;
      return boardView(a, b, t, await planContextOf(a, b));
    }),
);

/** Plans read for a board's context at most (a drill is rarely in more). */
const CONTEXT_PLANS = 10;

/**
 * The session plan a drill's board belongs to (the editor's session strip, the Plan tab): of the
 * plans the caller can read whose blocks use the board's drill, the next session's (else the last
 * one's, else the plan edited last). Null for a free board or a drill no plan uses yet.
 */
async function planContextOf(
  a: AuthData & { tenantID: string },
  b: Board,
): Promise<BoardPlanContextWire | null> {
  const drillId = b.drillId;
  if (!drillId) return null;
  const orm = await getOrm();
  const rows = await withTenant(orm, a, (em) =>
    em.find(PlanRow, { archivedAt: null }, { orderBy: { updatedAt: "desc" }, limit: 500 }),
  );
  const using = rows
    .filter(
      (p) =>
        canReadItem(a, {
          teamId: p.teamId ?? null,
          scopePath: p.scopePath ?? null,
          ownerUserId: p.ownerUserId,
        }) && planBlocksIn(p.content).some((x) => x.drillId === drillId),
    )
    .slice(0, CONTEXT_PLANS);
  if (!using.length) return null;
  const plans: PlanForContext[] = await Promise.all(
    using.map(async (p) => ({
      id: p.id,
      title: p.title,
      eventId: p.eventId ?? null,
      startsAt: (await sessionRef(p.eventId))?.startsAt ?? null,
      updatedAt: p.updatedAt.toISOString(),
      blocks: planBlocksIn(p.content),
    })),
  );
  return boardPlanContext(drillId, plans, new Date());
}

interface SaveBoardRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  title: string;
  sportKey: string;
  teamId: string | null;
  content: BoardContentWire;
  sharedWithAthletes: boolean;
  drillId?: string | null;
  version?: number;
  /**
   * Where a new board came from: "video" when opened from a match video moment (such a board is
   * never shared with athletes). Ignored on an update: a board keeps its origin.
   */
  origin?: string;
  /**
   * The operation batches committed since the last save (the editor's `summarizeBatches`):
   * one `studio_board.batch_committed` audit event each. Ids and counts only.
   */
  batches?: BatchSummaryWire[];
}

const BATCH_ID = /^[A-Za-z0-9_-]{1,40}$/;
const OP_TYPES = new Set([
  "add",
  "remove",
  "translate",
  "update",
  "frame_positions",
  "frame_patch",
  "replace",
]);

/**
 * Batch summaries are the client's account of its own edits: validate every field so only ids,
 * fixed names and counts reach the audit log (never a label, a note or a name), and cap them.
 * The actor is always the caller — a summary's `actorId` is ignored.
 */
export function cleanSummaries(input: BatchSummaryWire[] | undefined): BatchSummaryWire[] {
  if (!input?.length) return [];
  if (input.length > MAX_BATCH_SUMMARIES)
    throw coded.invalidArgument(
      "studio_report_at_most",
      `report at most ${MAX_BATCH_SUMMARIES} batches at a time`,
    );
  const seen = new Set<string>();
  return input.map((b) => {
    if (!BATCH_ID.test(b.id ?? ""))
      throw coded.invalidArgument("studio_batch_id_is_invalid", "a batch id is invalid");
    if (seen.has(b.id))
      throw coded.invalidArgument("studio_batch_is_reported_twice", "a batch is reported twice");
    seen.add(b.id);
    if (!isBatchName(b.name))
      throw coded.invalidArgument("studio_unknown_batch_name", "unknown batch name");
    if (b.source !== "user" && b.source !== "ai")
      throw coded.invalidArgument("studio_unknown_source", "unknown source");
    const byType: Record<string, number> = {};
    for (const [k, v] of Object.entries(b.byType ?? {})) {
      if (!OP_TYPES.has(k) || !Number.isInteger(v) || v < 0 || v > 10_000)
        throw coded.invalidArgument(
          "studio_batch_s_operation_counts_are_invalid",
          "a batch's operation counts are invalid",
        );
      byType[k] = v;
    }
    if (!Number.isInteger(b.opCount) || b.opCount < 1 || b.opCount > 100_000)
      throw coded.invalidArgument(
        "studio_batch_s_operation_count_is_invalid",
        "a batch's operation count is invalid",
      );
    const ids = [...new Set(b.elementIds ?? [])];
    if (ids.length > MAX_SUMMARY_ELEMENT_IDS || ids.some((id) => !/^[A-Za-z0-9_-]{1,40}$/.test(id)))
      throw coded.invalidArgument(
        "studio_batch_s_element_ids_are_invalid",
        "a batch's element ids are invalid",
      );
    return {
      id: b.id,
      name: b.name,
      source: b.source,
      actorId: "",
      opCount: b.opCount,
      byType,
      elementIds: ids.sort(),
    };
  });
}

/** One audit event per committed batch, deduplicated per board + batch (retries are safe). */
async function auditBatches(
  a: AuthData & { tenantID: string },
  b: { id: string; title: string; scopePath?: string | null },
  batches: BatchSummaryWire[],
): Promise<void> {
  for (const x of batches)
    await recordAudit(a, a.tenantID, {
      action: "studio_board.batch_committed",
      scopePath: b.scopePath ?? a.grantedPaths[0] ?? "root",
      target: { type: "studio_board", id: b.id, label: b.title },
      changes: [
        { field: "batch", after: x.name, class: "public" },
        { field: "source", after: x.source, class: "public" },
        { field: "operations", after: x.opCount, class: "public" },
        { field: "byType", after: x.byType, class: "public" },
        { field: "elementIds", after: x.elementIds, class: "public" },
      ],
      dedupeKey: `studio_board.batch:${b.id}:${x.id}`,
    });
}

/** Create (no id) or update (id + version; `aborted` when someone saved first). */
export const saveStudioBoard = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/studio/boards" },
  async (req: SaveBoardRequest): Promise<StudioBoardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const title = req.title.trim();
      if (title.length < 2 || title.length > 80)
        throw coded.invalidArgument("studio_give_board_title", "give the board a title");
      const content = validContent(req.content);
      const batches = cleanSummaries(req.batches);
      const origin = req.origin ?? "studio";
      if (!(BOARD_ORIGINS as readonly string[]).includes(origin))
        throw coded.invalidArgument("studio_unknown_board_origin", "unknown board origin");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveStudioBoard",
          key: req.idempotencyKey,
        },
        async () => {
          const t = req.teamId ? await teamOr404(a, req.teamId) : null;
          if (t && t.sportKey !== req.sportKey)
            throw coded.invalidArgument(
              "studio_board_s_sport_must_match",
              "the board's sport must match the team's",
            );
          if (t) {
            const roster = new Set(t.roster.map((r) => r.athleteId));
            if (boardAthletes(content).some((id) => !roster.has(id)))
              throw coded.invalidArgument(
                "studio_token_names_athlete_who_isn",
                "a token names an athlete who isn't in this squad",
              );
          }
          const orm = await getOrm();
          const now = new Date();
          const { b, before } = await withTenant(orm, a, async (em) => {
            if (req.drillId) {
              const d = await em.findOne(DrillRow, { id: req.drillId as never, archivedAt: null });
              if (!d) throw coded.notFound("studio_drill_not_found", "drill not found");
              if (!canEditDrill(a, d))
                throw coded.permissionDenied(
                  "studio_you_cannot_edit_this_drill",
                  "you can't edit this drill",
                );
            }
            if (req.id) {
              const board = await em.findOne(BoardRow, { id: req.id as never, archivedAt: null });
              if (
                !board ||
                !canReadItem(a, {
                  teamId: board.teamId ?? null,
                  scopePath: board.scopePath ?? null,
                  ownerUserId: board.ownerUserId,
                })
              )
                throw coded.notFound("studio_board_not_found", "board not found");
              if (
                !canEditItem(a, {
                  teamId: board.teamId ?? null,
                  scopePath: board.scopePath ?? null,
                  ownerUserId: board.ownerUserId,
                })
              )
                throw coded.permissionDenied(
                  "studio_you_cannot_edit_this_board",
                  "you can't edit this board",
                );
              if (t && !canEditTeam(a, t))
                throw coded.permissionDenied(
                  "studio_you_cannot_move_board",
                  "you can't move a board to that team",
                );
              checkVersion(board, req.version, "board");
              if (req.sharedWithAthletes && !mayShareWithAthletes(boardOrigin(board.origin)))
                throw coded.failedPrecondition(
                  "studio_video_board_stays_with_staff",
                  "a board from a match video stays with the team's staff",
                );
              const previous = contentAs<BoardContent>(board.content);
              const kept = {
                version: board.version,
                title: board.title,
                content: board.content,
                at: board.updatedAt,
              };
              Object.assign(board, {
                title,
                sportKey: req.sportKey,
                teamId: t?.id ?? null,
                scopePath: t?.scopePath ?? null,
                content,
                athleteIds: boardAthletes(content),
                sharedWithAthletes: req.sharedWithAthletes,
                version: board.version + 1,
                updatedAt: now,
              });
              await em.flush();
              await keepBoardVersion(em, a, board, "save", kept);
              return { b: board, before: previous };
            }
            if (t && !canEditTeam(a, t))
              throw coded.permissionDenied(
                "studio_you_cannot_plan_for_this_team",
                "you can't plan for this team",
              );
            if (req.sharedWithAthletes && !mayShareWithAthletes(boardOrigin(origin)))
              throw coded.failedPrecondition(
                "studio_video_board_stays_with_staff",
                "a board from a match video stays with the team's staff",
              );
            const board = em.create(BoardRow, {
              id: newPublicId("board"),
              tenantId: a.tenantID as never,
              teamId: t?.id ?? null,
              scopePath: t?.scopePath ?? null,
              title,
              sportKey: req.sportKey,
              ownerUserId: a.userID as never,
              content: contentAs<Record<string, unknown>>(content),
              athleteIds: boardAthletes(content),
              sharedWithAthletes: req.sharedWithAthletes,
              drillId: req.drillId ?? null,
              origin,
              version: 1,
              updatedAt: now,
              archivedAt: null,
            });
            if (req.drillId) {
              const d = await em.findOneOrFail(DrillRow, { id: req.drillId as never });
              d.boardId = board.id;
            }
            await em.flush();
            await keepBoardVersion(em, a, board, "save", null);
            return { b: board, before: null as BoardContent | null };
          });
          await recordAudit(a, a.tenantID, {
            action: "studio_board.saved",
            scopePath: b.scopePath ?? a.grantedPaths[0] ?? "root",
            target: { type: "studio_board", id: b.id, label: b.title },
            changes: [
              { field: "version", after: b.version, class: "public" },
              // What the save changed, derived here (not taken from the client): element ids
              // only, never names or notes.
              ...(before
                ? [{ field: "elements", after: diffContent(before, content), class: "public" }]
                : []),
              { field: "batches", after: batches.length, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await auditBatches(a, b, batches);
          if (b.version > 1) await publishRecordChanged(a, "board", b.id, b.version);
          return boardView(a, b, t, await planContextOf(a, b));
        },
      );
    }),
);

/**
 * Live Boards (spec 047): the server persists the document as it merges, so there is no save to
 * carry the batches. The editor reports them here as they are committed (debounced); each is one
 * `studio_board.batch_committed` audit event. Editors of the board only.
 */
export const recordStudioBoardBatches = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/studio/boards/:id/batches" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    batches: BatchSummaryWire[];
  }): Promise<{ recorded: number }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const batches = cleanSummaries(req.batches);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordStudioBoardBatches",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const b = await withTenant(orm, a, (em) =>
            em.findOne(BoardRow, { id: req.id as never, archivedAt: null }).catch(() => null),
          );
          const item = b && {
            teamId: b.teamId ?? null,
            scopePath: b.scopePath ?? null,
            ownerUserId: b.ownerUserId,
          };
          if (!b || !item || !(b.drillId || canReadItem(a, item)))
            throw coded.notFound("studio_board_not_found", "board not found");
          if (b.drillId) {
            const d = await withTenant(orm, a, (em) =>
              em.findOne(DrillRow, { id: b.drillId as never, archivedAt: null }),
            );
            if (!d || !canEditDrill(a, d))
              throw coded.permissionDenied(
                "studio_you_cannot_edit_this_board",
                "you can't edit this board",
              );
          } else if (!canEditItem(a, item))
            throw coded.permissionDenied(
              "studio_you_cannot_edit_this_board",
              "you can't edit this board",
            );
          await auditBatches(a, b, batches);
          return { recorded: batches.length };
        },
      );
    }),
);
