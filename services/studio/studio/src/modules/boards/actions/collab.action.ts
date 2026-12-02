import {
  BOARD_SHAPE,
  MAX_DOC_BYTES,
  MAX_UPDATE_BYTES,
  Y,
  base64Bytes,
  docFromJson,
  fromBase64,
  isEmptyDoc,
  jsonEqual,
  readJson,
  toBase64,
  writeJson,
} from "@academorix/collaboration";
import { repairZoneAssignments, type BoardContent } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { iam } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import {
  BoardDocumentRow,
  BoardRow,
  LineupRow,
  PlanRow,
  type Board,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { publishRecordChanged } from "../functions/record-changed.function";
import {
  boardAthletes,
  canEditItem,
  canReadItem,
  isStaff,
  validContent,
  contentAs,
} from "../services/shared.service";
import { keepBoardVersion } from "../../studio/actions/versions.action";

/*
 * Collaboration hooks for spec 047 — internal only (`expose: false`); the caller's AuthData
 * rides along on the service-to-service call, so tenant and permissions are the Member's.
 *
 *   studioRecordAccess       Room admission for presence and studio-sync (read / edit)
 *   studioBoardDocument      a Live Board's Yjs state (seeded from `content` on first open)
 *   saveStudioBoardDocument  merge an update into the stored state, re-derive `content`,
 *                            bump `version`, publish `record-changed`
 *
 * The stored state is only ever merged (`Y.mergeUpdates`), never replaced, so two presence
 * instances persisting the same board concurrently cannot drop each other's edits.
 */

export type CollabRecordType = "board" | "plan" | "lineup";

interface AccessRequest {
  type: string;
  id: string;
}

export interface RecordAccessWire {
  readable: boolean;
  editable: boolean;
  version: number | null;
}

const NONE: RecordAccessWire = { readable: false, editable: false, version: null };

type Item = {
  teamId?: string | null;
  scopePath?: string | null;
  ownerUserId: string;
  version: number;
};

function access(a: ReturnType<typeof tenantCaller>, row: Item | null, drill = false) {
  if (!row) return NONE;
  const item = {
    teamId: row.teamId ?? null,
    scopePath: row.scopePath ?? null,
    ownerUserId: row.ownerUserId,
  };
  const readable = drill || canReadItem(a, item);
  return readable ? { readable, editable: canEditItem(a, item), version: row.version } : NONE;
}

/** Whether the caller may read / edit a Studio record (cross-tenant and unknown = unreadable). */
export const studioRecordAccess = api(
  { expose: false, auth: true, method: "POST", path: "/internal/studio/record-access" },
  async (req: AccessRequest): Promise<RecordAccessWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isStaff(a)) return NONE;
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        try {
          switch (req.type) {
            case "board": {
              const b = await em.findOne(BoardRow, { id: req.id as never, archivedAt: null });
              return access(a, b, !!b?.drillId);
            }
            case "plan":
              return access(
                a,
                await em.findOne(PlanRow, { id: req.id as never, archivedAt: null }),
              );
            case "lineup":
              return access(
                a,
                await em.findOne(LineupRow, { id: req.id as never, archivedAt: null }),
              );
            default:
              return NONE;
          }
        } catch {
          // A malformed id (wrong prefix) is simply not a readable record.
          return NONE;
        }
      });
    }),
);

export interface BoardDocumentWire {
  /** base64 Y.encodeStateAsUpdate of the merged document. */
  state: string;
  version: number;
  canEdit: boolean;
}

async function readableBoard(em: EntityManager, a: ReturnType<typeof tenantCaller>, id: string) {
  const b = await em.findOne(BoardRow, { id: id as never, archivedAt: null }).catch(() => null);
  const acc = access(a, b, !!b?.drillId);
  if (!b || !acc.readable) throw coded.notFound("studio_board_not_found", "board not found");
  return { b, canEdit: acc.editable };
}

/**
 * Concurrent edits can each be valid and still merge into a board the schema refuses: one Coach
 * deletes a player while another draws a pass to it. Repair the cross-references the merge can
 * break (dangling arrow ends, keyframe positions of removed elements, an athlete placed twice,
 * an element on a removed layer) before validating; the elements themselves are kept.
 */
function repairMerged(merged: BoardContent): BoardContent {
  // Zone audiences and step starters first (domain: `repairZoneAssignments`).
  const c = repairZoneAssignments(merged);
  const tokens = new Set(c.tokens.map((t) => t.id));
  const movable = new Set([...c.tokens, ...c.equipment].map((e) => e.id));
  const layers = c.layers.map((l) => l.id);
  const onLayer = <T extends { layerId: string }>(e: T): T =>
    layers.includes(e.layerId) ? e : { ...e, layerId: layers[layers.length - 1] ?? e.layerId };
  const seenAthletes = new Set<string>();
  return {
    ...c,
    tokens: c.tokens.map((t) => {
      const dup = t.athleteId ? seenAthletes.has(t.athleteId) : false;
      if (t.athleteId) seenAthletes.add(t.athleteId);
      return onLayer(dup ? { ...t, athleteId: null } : t);
    }),
    arrows: c.arrows.map((ar) =>
      onLayer({
        ...ar,
        fromTokenId: ar.fromTokenId && tokens.has(ar.fromTokenId) ? ar.fromTokenId : null,
        toTokenId: ar.toTokenId && tokens.has(ar.toTokenId) ? ar.toTokenId : null,
      }),
    ),
    zones: c.zones.map(onLayer),
    equipment: c.equipment.map(onLayer),
    notes: c.notes.map(onLayer),
    frames: c.frames.map((f) => ({
      ...f,
      positions: Object.fromEntries(Object.entries(f.positions).filter(([id]) => movable.has(id))),
    })),
  };
}

/** The board's stored Yjs state, or one seeded from its `content` when it has none yet. */
function stateOf(b: Board, d: { ydocState: Uint8Array; boardVersion: number } | null): Uint8Array {
  if (!d || !d.ydocState.length) return Y.encodeStateAsUpdate(docFromJson(BOARD_SHAPE, b.content));
  const stored = new Uint8Array(d.ydocState);
  if (d.boardVersion === b.version) return stored;
  // Saved outside a live session since (single-editor mode, flag off): fold that save into the
  // document as one more change, so the next live session starts from it and loses nothing.
  const doc = new Y.Doc();
  Y.applyUpdate(doc, stored);
  writeJson(doc, BOARD_SHAPE, readJson(doc, BOARD_SHAPE), b.content);
  return Y.encodeStateAsUpdate(doc);
}

export const studioBoardDocument = api(
  { expose: false, auth: true, method: "POST", path: "/internal/studio/board-document" },
  async (req: { id: string }): Promise<BoardDocumentWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const { b, canEdit } = await readableBoard(em, a, req.id);
        const d = await em.findOne(BoardDocumentRow, { id: req.id as never });
        const state = stateOf(b, d);
        return { state: toBase64(state), version: b.version, canEdit };
      });
    }),
);

interface SaveDocumentRequest {
  id: string;
  /** base64 Yjs update (any size up to the document cap; studio-sync sends the full state). */
  update: string;
}

export interface SaveDocumentResult {
  version: number;
  sizeBytes: number;
  /** False when the merged document projects to the content already stored. */
  changed: boolean;
}

export const saveStudioBoardDocument = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/studio/board-document/save",
    tags: ["writes-as-caller"],
  },
  async (req: SaveDocumentRequest): Promise<SaveDocumentResult> =>
    guard(async () => {
      const a = tenantCaller();
      if (base64Bytes(req.update) > MAX_DOC_BYTES + MAX_UPDATE_BYTES)
        throw coded.resourceExhausted("studio_board_is_too_large", "the board is too large");
      const incoming = fromBase64(req.update);
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        // Serialise persists of one board (two relay instances): without it both read the same
        // state, both write, and the later write drops the other's edit.
        await em.execute("select pg_advisory_xact_lock(hashtext(?))", [`studio:board:${req.id}`]);
        const { b, canEdit } = await readableBoard(em, a, req.id);
        if (!canEdit)
          throw coded.permissionDenied(
            "studio_you_cannot_edit_this_board",
            "you can't edit this board",
          );
        const d = await em.findOne(BoardDocumentRow, { id: req.id as never });
        const before = stateOf(b, d);
        let merged: Uint8Array;
        try {
          merged = Y.mergeUpdates([before, incoming]);
        } catch {
          throw coded.invalidArgument("studio_not_document_update", "not a document update");
        }
        if (merged.length > MAX_DOC_BYTES)
          throw coded.resourceExhausted("studio_board_is_too_large", "the board is too large");
        const doc = new Y.Doc();
        Y.applyUpdate(doc, merged);
        if (isEmptyDoc(doc))
          throw coded.invalidArgument("studio_not_board_document", "not a board document");
        let content: ReturnType<typeof validContent> | null = null;
        try {
          content = validContent(repairMerged(readJson<BoardContent>(doc, BOARD_SHAPE)));
        } catch (e) {
          // Keep the merged state (no edit is lost) but leave the readable projection as it
          // was; the next persist after the editors fix the board re-projects it.
          warn("live board did not project to valid content", {
            board: b.id,
            error: String(e),
          });
        }
        const changed = content !== null && !jsonEqual(content, b.content);
        const now = new Date();
        const kept = { version: b.version, title: b.title, content: b.content, at: b.updatedAt };
        if (changed && content)
          Object.assign(b, {
            content: contentAs<Record<string, unknown>>(content),
            athleteIds: boardAthletes(content),
            version: b.version + 1,
            updatedAt: now,
          });
        const row =
          d ??
          em.create(BoardDocumentRow, {
            id: b.id,
            tenantId: a.tenantID as never,
            ydocState: Buffer.alloc(0),
            sizeBytes: 0,
            boardVersion: 0,
            updatedBy: a.userID as never,
            updatedAt: now,
          });
        Object.assign(row, {
          ydocState: Buffer.from(merged),
          sizeBytes: merged.length,
          boardVersion: b.version,
          updatedBy: a.userID,
          updatedAt: now,
        });
        await em.flush();
        if (changed) await keepBoardVersion(em, a, b, "live", kept);
        return { version: b.version, sizeBytes: merged.length, changed, id: b.id };
      });
      if (out.changed) await publishRecordChanged(a, "board", out.id, out.version);
      return { version: out.version, sizeBytes: out.sizeBytes, changed: out.changed };
    }),
);

/** Most users one `studioRecordReaders` call checks (a mention picker's candidate list). */
const MAX_READER_CHECKS = 300;

/**
 * Which of `userIds` may read a Studio record (Activity mentions on a board, X.76). Each user's
 * grants come from iam (cached by grants version) and go through the same read check as the
 * caller's own; the caller must be able to read the record first. Unknown / cross-tenant = [].
 */
export const studioRecordReaders = api(
  { expose: false, auth: true, method: "POST", path: "/internal/studio/record-readers" },
  async (req: { type: string; id: string; userIds: string[] }): Promise<{ userIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isStaff(a) || req.type !== "board") return { userIds: [] };
      const orm = await getOrm();
      const b = await withTenant(orm, a, (em) =>
        em.findOne(BoardRow, { id: req.id as never, archivedAt: null }).catch(() => null),
      );
      if (!b || !access(a, b, !!b.drillId).readable) return { userIds: [] };
      const out: string[] = [];
      for (const userId of [...new Set(req.userIds)].slice(0, MAX_READER_CHECKS)) {
        const r = await iam.resolve({ userID: userId, tenantID: a.tenantID });
        const who = {
          ...a,
          userID: userId,
          grants: r.grants,
          grantedPaths: r.grantedPaths,
          permissions: [],
          activeScopePath: null,
          actingFor: undefined,
        };
        if (isStaff(who) && access(who, b, !!b.drillId).readable) out.push(userId);
      }
      return { userIds: out };
    }),
);
