import { newPublicId, withTenant } from "@academorix/db";
import { diffContent, type BoardContent } from "@academorix/domain";
import { api, APIError, type Header, type Query } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { publishRecordChanged } from "./record-changed";
import { idempotencyStore } from "./cache";
import { BoardRow, DrillRow } from "./entities";
import { getOrm } from "./orm";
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
  squadPlayers,
  teamOr404,
  teams,
  teamRef,
  canReadTeam,
  validContent,
} from "./shared";
import type {
  BoardContentWire,
  StudioBoardSummaryWire,
  StudioBoardViewWire,
  StudioSquadWire,
  StudioTeamWire,
} from "./wire";

/** Teams the caller can plan for (coach: their teams; console: every team). */
export const studioTeams = api(
  { expose: true, auth: true, method: "GET", path: "/studio/teams" },
  async (): Promise<{ teams: StudioTeamWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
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
  { expose: true, auth: true, method: "GET", path: "/studio/teams/:teamId/squad" },
  async (q: { teamId: string; eventId?: Query<"eventId"> }): Promise<StudioSquadWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      const t = await teamOr404(a, q.teamId);
      const orm = await getOrm();
      const players = await withTenant(orm, a, (em) => squadPlayers(em, t, q.eventId ?? null));
      return { team: teamRef(t), eventId: q.eventId ?? null, players };
    }),
);

/** Live boards the caller can read (optionally one team's). */
export const studioBoards = api(
  { expose: true, auth: true, method: "GET", path: "/studio/boards" },
  async (q: { teamId?: Query<"teamId"> }): Promise<{ boards: StudioBoardSummaryWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      const all = await teams();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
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
      });
    }),
);

/** One board. */
export const studioBoard = api(
  { expose: true, auth: true, method: "GET", path: "/studio/boards/:id" },
  async (q: { id: string }): Promise<StudioBoardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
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
      if (!b || !readable) throw APIError.notFound("board not found");
      const t = b.teamId ? ((await teams()).get(b.teamId) ?? null) : null;
      return boardView(a, b, t);
    }),
);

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
}

/** Create (no id) or update (id + version; `aborted` when someone saved first). */
export const saveStudioBoard = api(
  { expose: true, auth: true, method: "POST", path: "/studio/boards" },
  async (req: SaveBoardRequest): Promise<StudioBoardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      const title = req.title.trim();
      if (title.length < 2 || title.length > 80)
        throw APIError.invalidArgument("give the board a title");
      const content = validContent(req.content);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "saveStudioBoard", key: req.idempotencyKey },
        async () => {
          const t = req.teamId ? await teamOr404(a, req.teamId) : null;
          if (t && t.sportKey !== req.sportKey)
            throw APIError.invalidArgument("the board's sport must match the team's");
          if (t) {
            const roster = new Set(t.roster.map((r) => r.athleteId));
            if (boardAthletes(content).some((id) => !roster.has(id)))
              throw APIError.invalidArgument("a token names an athlete who isn't in this squad");
          }
          const orm = await getOrm();
          const now = new Date();
          let before: BoardContent | null = null;
          const b = await withTenant(orm, a, async (em) => {
            if (req.drillId) {
              const d = await em.findOne(DrillRow, { id: req.drillId as never, archivedAt: null });
              if (!d) throw APIError.notFound("drill not found");
              if (!canEditDrill(a, d)) throw APIError.permissionDenied("you can't edit this drill");
            }
            if (req.id) {
              const b = await em.findOne(BoardRow, { id: req.id as never, archivedAt: null });
              if (
                !b ||
                !canReadItem(a, {
                  teamId: b.teamId ?? null,
                  scopePath: b.scopePath ?? null,
                  ownerUserId: b.ownerUserId,
                })
              )
                throw APIError.notFound("board not found");
              if (
                !canEditItem(a, {
                  teamId: b.teamId ?? null,
                  scopePath: b.scopePath ?? null,
                  ownerUserId: b.ownerUserId,
                })
              )
                throw APIError.permissionDenied("you can't edit this board");
              if (t && !canEditTeam(a, t))
                throw APIError.permissionDenied("you can't move a board to that team");
              checkVersion(b, req.version, "board");
              before = b.content as unknown as BoardContent;
              Object.assign(b, {
                title,
                sportKey: req.sportKey,
                teamId: t?.id ?? null,
                scopePath: t?.scopePath ?? null,
                content,
                athleteIds: boardAthletes(content),
                sharedWithAthletes: req.sharedWithAthletes,
                version: b.version + 1,
                updatedAt: now,
              });
              await em.flush();
              return b;
            }
            if (t && !canEditTeam(a, t))
              throw APIError.permissionDenied("you can't plan for this team");
            const b = em.create(BoardRow, {
              id: newPublicId("board"),
              tenantId: a.tenantID as never,
              teamId: t?.id ?? null,
              scopePath: t?.scopePath ?? null,
              title,
              sportKey: req.sportKey,
              ownerUserId: a.userID as never,
              content: content as unknown as Record<string, unknown>,
              athleteIds: boardAthletes(content),
              sharedWithAthletes: req.sharedWithAthletes,
              drillId: req.drillId ?? null,
              version: 1,
              updatedAt: now,
              archivedAt: null,
            });
            if (req.drillId) {
              const d = await em.findOneOrFail(DrillRow, { id: req.drillId as never });
              d.boardId = b.id;
            }
            await em.flush();
            return b;
          });
          await recordAudit(a, a.tenantID, {
            action: "studio_board.saved",
            scopePath: b.scopePath ?? a.grantedPaths[0] ?? "root",
            target: { type: "studio_board", id: b.id, label: b.title },
            changes: [
              { field: "version", after: b.version, class: "public" },
              // One save is one batch: element ids only, never names or notes.
              ...(before
                ? [
                    {
                      field: "elements",
                      after: diffContent(before, content as unknown as BoardContent),
                      class: "public",
                    },
                  ]
                : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          if (b.version > 1) await publishRecordChanged(a, "board", b.id, b.version);
          return boardView(a, b, t);
        },
      );
    }),
);
