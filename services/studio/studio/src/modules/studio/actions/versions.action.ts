import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { diffContent, parseBoardContent } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  BoardRow,
  BoardVersionRow,
  DrillRow,
  type Board,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { publishRecordChanged } from "../../boards/functions/record-changed.function";
import {
  boardAthletes,
  boardView,
  canEditDrill,
  canEditItem,
  canReadItem,
  checkVersion,
  requireStaff,
  teams,
  validContent,
} from "../../boards/services/shared.service";
import type { BoardContentWire, StudioBoardViewWire } from "../functions/wire.function";
import { gate } from "../functions/gate.function";
import { callerName } from "./caller-name";

/*
 * Board version history (row 5). Every save, Live Board projection and restore keeps the board as
 * it left it (`studio_board_versions`); the history lists them newest first with who saved each
 * one and how, a version can be opened read-only, and restoring makes it current again as a new
 * version — nothing is lost, the restore is undoable by restoring the version before it.
 *
 * A Live Board persists every few seconds, so one coach's live edits fold into one row per
 * `LIVE_FOLD_MS`; each board keeps its newest `MAX_VERSIONS` rows. Same audience as the board:
 * its readers list and open versions, its editors restore. The audit records version numbers and
 * changed element ids, never names or notes.
 */

export const MAX_VERSIONS = 200;
export const LIVE_FOLD_MS = 10 * 60_000;
export const BOARD_VERSION_SOURCES = ["save", "live", "restore"] as const;
export type BoardVersionSource = (typeof BOARD_VERSION_SOURCES)[number];

const userId = (a: AuthData & { userID: string }) =>
  toPublicId("user", fromPublicId("user", a.userID));

/**
 * Keep the board as this write left it (inside the write's transaction). `before` is the board as
 * it was, kept first when the board has no history yet (a board saved before history existed),
 * by its owner and with no name.
 */
export async function keepBoardVersion(
  em: EntityManager,
  a: AuthData & { tenantID: string; userID: string },
  b: Board,
  source: BoardVersionSource,
  before: { version: number; title: string; content: Record<string, unknown>; at: Date } | null,
): Promise<void> {
  const tenantId = toPublicId("tenant", fromPublicId("tenant", a.tenantID));
  const newest = await em.findOne(
    BoardVersionRow,
    { boardId: b.id },
    { orderBy: { version: "desc" } },
  );
  const now = new Date();
  if (!newest && before)
    em.create(BoardVersionRow, {
      id: newPublicId("boardVersion"),
      tenantId,
      boardId: b.id,
      version: before.version,
      title: before.title,
      content: before.content,
      source: "save",
      savedBy: b.ownerUserId,
      savedByName: "",
      savedAt: before.at,
    });
  if (
    source === "live" &&
    newest?.source === "live" &&
    newest.savedBy === a.userID &&
    now.getTime() - newest.savedAt.getTime() < LIVE_FOLD_MS
  ) {
    Object.assign(newest, { version: b.version, title: b.title, content: b.content, savedAt: now });
  } else {
    em.create(BoardVersionRow, {
      id: newPublicId("boardVersion"),
      tenantId,
      boardId: b.id,
      version: b.version,
      title: b.title,
      content: b.content,
      source,
      savedBy: userId(a),
      savedByName: await callerName(a),
      savedAt: now,
    });
  }
  await em.flush();
  const old = await em.find(
    BoardVersionRow,
    { boardId: b.id },
    { orderBy: { version: "desc" }, offset: MAX_VERSIONS, fields: ["id"] },
  );
  if (old.length) await em.nativeDelete(BoardVersionRow, { id: { $in: old.map((v) => v.id) } });
}

/** The board and what the caller may do with it (drill diagrams: Studio users read, drill editors edit). */
async function boardFor(
  em: EntityManager,
  a: ReturnType<typeof tenantCaller>,
  id: string,
): Promise<{ b: Board; canEdit: boolean }> {
  const b = await em.findOne(BoardRow, {
    id: toPublicId("board", fromPublicId("board", id)),
    archivedAt: null,
  });
  const item = b && {
    teamId: b.teamId ?? null,
    scopePath: b.scopePath ?? null,
    ownerUserId: b.ownerUserId,
  };
  if (!b || !item || !(b.drillId || canReadItem(a, item)))
    throw coded.notFound("studio_board_not_found", "board not found");
  if (!b.drillId) return { b, canEdit: canEditItem(a, item) };
  const d = await em.findOne(DrillRow, {
    id: toPublicId("drill", fromPublicId("drill", b.drillId)),
    archivedAt: null,
  });
  return { b, canEdit: !!d && canEditDrill(a, d) };
}

export interface StudioBoardVersionWire {
  id: string;
  /** The board's version this was. */
  version: number;
  title: string;
  /** save | live | restore */
  source: string;
  /** Empty for the version kept from before history existed. */
  savedByName: string;
  savedAt: string;
  /** This is the board as it is now. */
  current: boolean;
  /** Tokens and steps, for the list's one-line summary. */
  tokens: number;
  frames: number;
}

export interface StudioBoardVersionViewWire extends StudioBoardVersionWire {
  boardId: string;
  content: BoardContentWire;
}

const countsOf = (content: unknown) => {
  try {
    const c = parseBoardContent(content);
    return { tokens: c.tokens.length, frames: c.frames.length };
  } catch {
    return { tokens: 0, frames: 0 };
  }
};

/** GET a board's versions, newest first (no content: open one to see it). Its readers. */
export const studioBoardVersions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/studio/boards/:id/versions" },
  async (q: { id: string }): Promise<{ versions: StudioBoardVersionWire[]; canRestore: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const { b, canEdit } = await boardFor(em, a, q.id);
        const rows = await em.find(
          BoardVersionRow,
          { boardId: b.id },
          { orderBy: { version: "desc" }, limit: MAX_VERSIONS },
        );
        return {
          canRestore: canEdit,
          versions: rows.map((v) => ({
            id: v.id,
            version: v.version,
            title: v.title,
            source: v.source,
            savedByName: v.savedByName,
            savedAt: v.savedAt.toISOString(),
            current: v.version === b.version,
            ...countsOf(v.content),
          })),
        };
      });
    }),
);

/** GET one version with its content (the read-only preview). Its readers. */
export const studioBoardVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/studio/boards/:id/versions/:versionId",
  },
  async (q: { id: string; versionId: string }): Promise<StudioBoardVersionViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const { b } = await boardFor(em, a, q.id);
        const v = await em.findOne(BoardVersionRow, {
          id: toPublicId("boardVersion", fromPublicId("boardVersion", q.versionId)),
          boardId: b.id,
        });
        if (!v) throw coded.notFound("studio_board_version_not_found", "version not found");
        return {
          id: v.id,
          boardId: b.id,
          version: v.version,
          title: v.title,
          source: v.source,
          savedByName: v.savedByName,
          savedAt: v.savedAt.toISOString(),
          current: v.version === b.version,
          ...countsOf(v.content),
          content: validContent(v.content),
        };
      });
    }),
);

/**
 * Make an earlier version current again: its content (and title) become a new version of the
 * board. The board's editors only; `version` is the board's current version (a stale one is
 * `aborted`). Athletes who left the team since are taken off their tokens' athlete link, so a
 * restore never puts a child back on a board their team no longer has.
 */
export const restoreStudioBoardVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/studio/boards/:id/versions/:versionId/restore",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    versionId: string;
    version: number;
  }): Promise<StudioBoardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "restoreStudioBoardVersion",
          key: req.idempotencyKey,
        },
        async () => {
          const all = await teams();
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
              `studio:board:${req.id}`,
            ]);
            const { b, canEdit } = await boardFor(em, a, req.id);
            if (!canEdit)
              throw coded.permissionDenied(
                "studio_you_cannot_edit_this_board",
                "you can't edit this board",
              );
            checkVersion(b, req.version, "board");
            const v = await em.findOne(BoardVersionRow, {
              id: toPublicId("boardVersion", fromPublicId("boardVersion", req.versionId)),
              boardId: b.id,
            });
            if (!v) throw coded.notFound("studio_board_version_not_found", "version not found");
            if (v.version === b.version)
              throw coded.failedPrecondition(
                "studio_board_version_is_current",
                "That version is the board as it is now",
              );
            const team = b.teamId ? all.get(b.teamId) : undefined;
            const roster = new Set(team?.roster.map((r) => r.athleteId) ?? []);
            const restored = validContent(v.content);
            const content = team
              ? {
                  ...restored,
                  tokens: restored.tokens.map((t) =>
                    t.athleteId && !roster.has(t.athleteId) ? { ...t, athleteId: null } : t,
                  ),
                  swim: restored.swim && {
                    ...restored.swim,
                    lanes: restored.swim.lanes.map((l) => ({
                      ...l,
                      athleteIds: l.athleteIds.filter((x) => roster.has(x)),
                    })),
                  },
                }
              : restored;
            const before = validContent(b.content);
            const from = {
              version: b.version,
              title: b.title,
              content: b.content,
              at: b.updatedAt,
            };
            Object.assign(b, {
              title: v.title,
              content,
              athleteIds: boardAthletes(content),
              version: b.version + 1,
              updatedAt: new Date(),
            });
            await em.flush();
            await keepBoardVersion(em, a, b, "restore", from);
            return { b, restoredFrom: v.version, elements: diffContent(before, content) };
          });
          await recordAudit(a, a.tenantID, {
            action: "studio_board.restored",
            scopePath: out.b.scopePath ?? a.grantedPaths[0] ?? "root",
            target: { type: "studio_board", id: out.b.id, label: out.b.title },
            changes: [
              { field: "version", after: out.b.version, class: "public" },
              { field: "restoredFrom", after: out.restoredFrom, class: "public" },
              { field: "elements", after: out.elements, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await publishRecordChanged(a, "board", out.b.id, out.b.version);
          const t = out.b.teamId ? (all.get(out.b.teamId) ?? null) : null;
          return boardView(a, out.b, t);
        },
      );
    }),
);
