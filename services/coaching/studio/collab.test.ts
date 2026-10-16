import {
  BOARD_SHAPE,
  Y,
  fromBase64,
  readJson,
  toBase64,
  writeJson,
} from "@academorix/collaboration";
import {
  boardFormationOf,
  emptyBoardContent,
  formation,
  type BoardContent,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { studio } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";

/*
 * Spec 047 Phase 2 — studio's side of Live Boards: admission, the stored Yjs document (seeded
 * from content, merged on save, projected back to content with a version bump), concurrent
 * persists from two instances, a single-editor save folded into the document, and the caps.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const token = (id: string, x: number) => ({
  id,
  layerId: "players",
  kind: "player" as const,
  athleteId: null,
  label: id,
  number: null,
  role: null,
  slotId: null,
  x,
  y: 10,
  note: null,
});

let w: OpsWorld;
let boardId: string;

const load = async () => {
  const d = await studio.studioBoardDocument({ id: boardId }, { authData: w.owner });
  const doc = new Y.Doc();
  Y.applyUpdate(doc, fromBase64(d.state));
  return { doc, d };
};

/** Edit a local copy of the document; return the full state to persist. */
const edit = (doc: Y.Doc, f: (c: BoardContent) => BoardContent) => {
  const before = readJson<BoardContent>(doc, BOARD_SHAPE);
  writeJson(doc, BOARD_SHAPE, before, f(before));
  return toBase64(Y.encodeStateAsUpdate(doc));
};

beforeAll(async () => {
  w = await opsWorld("collab");
  boardId = (
    await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title: "Pressing",
        sportKey: "football",
        teamId: w.u10.id,
        content: emptyBoardContent("field", "football-11" as never),
        sharedWithAthletes: false,
      },
      { authData: w.owner },
    )
  ).id;
});

describe("studio collaboration hooks", () => {
  it("admits staff who can read, and nobody else", async () => {
    expect(
      await studio.studioRecordAccess({ type: "board", id: boardId }, { authData: w.owner }),
    ).toEqual({ readable: true, editable: true, version: 1 });
    expect(
      await studio.studioRecordAccess({ type: "board", id: boardId }, { authData: w.guardian }),
    ).toEqual({ readable: false, editable: false, version: null });
    expect(
      await studio.studioRecordAccess({ type: "athlete", id: boardId }, { authData: w.owner }),
    ).toMatchObject({ readable: false });
    expect(
      await studio.studioRecordAccess({ type: "board", id: "brd_nonsense" }, { authData: w.owner }),
    ).toMatchObject({ readable: false });
  });

  it("seeds the document from content, then merges saves and projects them to content", async () => {
    const { doc, d } = await load();
    expect(d).toMatchObject({ version: 1, canEdit: true });
    expect(readJson<BoardContent>(doc, BOARD_SHAPE).tokens).toEqual([]);

    const r = await studio.saveStudioBoardDocument(
      { id: boardId, update: edit(doc, (c) => ({ ...c, tokens: [token("pa-1", 5)] })) },
      { authData: w.owner },
    );
    expect(r).toMatchObject({ version: 2, changed: true });
    const view = await studio.studioBoard({ id: boardId }, { authData: w.owner });
    expect(view.version).toBe(2);
    expect(view.content.tokens.map((t) => t.id)).toEqual(["pa-1"]);

    // Same state again: nothing changes, no version bump.
    const again = await studio.saveStudioBoardDocument(
      { id: boardId, update: toBase64(Y.encodeStateAsUpdate(doc)) },
      { authData: w.owner },
    );
    expect(again).toMatchObject({ version: 2, changed: false });
  });

  it("two instances persisting concurrently keep both edits (Property 8)", async () => {
    const a = (await load()).doc;
    const b = (await load()).doc;
    const sa = edit(a, (c) => ({ ...c, tokens: [...c.tokens, token("pa-2", 20)] }));
    const sb = edit(b, (c) => ({ ...c, tokens: [...c.tokens, token("pb-1", 30)] }));
    await Promise.all([
      studio.saveStudioBoardDocument({ id: boardId, update: sa }, { authData: w.owner }),
      studio.saveStudioBoardDocument({ id: boardId, update: sb }, { authData: w.owner }),
    ]).catch(async () => {
      // A serialization retry is acceptable: replay sequentially.
      await studio.saveStudioBoardDocument({ id: boardId, update: sa }, { authData: w.owner });
      await studio.saveStudioBoardDocument({ id: boardId, update: sb }, { authData: w.owner });
    });
    const ids = (await studio.studioBoard({ id: boardId }, { authData: w.owner })).content.tokens
      .map((t) => t.id)
      .sort();
    expect(ids).toEqual(["pa-1", "pa-2", "pb-1"]);
  });

  it("a single-editor save made outside a live session is folded into the document", async () => {
    const view = await studio.studioBoard({ id: boardId }, { authData: w.owner });
    await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        id: boardId,
        version: view.version,
        title: view.title,
        sportKey: "football",
        teamId: w.u10.id,
        content: { ...view.content, formation: boardFormationOf(formation("433")!) } as never,
        sharedWithAthletes: false,
      },
      { authData: w.owner },
    );
    const { doc } = await load();
    expect(readJson<BoardContent>(doc, BOARD_SHAPE)).toMatchObject({
      formation: { templateId: "433", name: "4-3-3" },
    });
  });

  it("repairs cross-references a merge can break instead of refusing the board", async () => {
    const a = (await load()).doc;
    const b = (await load()).doc;
    // a deletes pb-1 while b draws a pass to it.
    const sa = edit(a, (c) => ({ ...c, tokens: c.tokens.filter((t) => t.id !== "pb-1") }));
    const sb = edit(b, (c) => ({
      ...c,
      arrows: [
        {
          id: "ab-1",
          layerId: "drawing",
          type: "pass",
          points: [0, 0, 30, 10],
          fromTokenId: "pa-1",
          toTokenId: "pb-1",
          appearsAt: 0,
          label: null,
        },
      ],
    }));
    await studio.saveStudioBoardDocument({ id: boardId, update: sa }, { authData: w.owner });
    await studio.saveStudioBoardDocument({ id: boardId, update: sb }, { authData: w.owner });
    const c = (await studio.studioBoard({ id: boardId }, { authData: w.owner })).content;
    expect(c.tokens.map((t) => t.id)).not.toContain("pb-1");
    expect(c.arrows[0]).toMatchObject({ id: "ab-1", fromTokenId: "pa-1", toTokenId: null });
  });

  it("refuses garbage, oversize documents, and readers without the edit right", async () => {
    expect(
      await code(
        studio.saveStudioBoardDocument({ id: boardId, update: "/////w==" }, { authData: w.owner }),
      ),
    ).toBe("invalid_argument");
    const huge = toBase64(new Uint8Array(700 * 1024));
    expect(
      await code(
        studio.saveStudioBoardDocument({ id: boardId, update: huge }, { authData: w.owner }),
      ),
    ).toBe("resource_exhausted");
    expect(
      await code(studio.studioBoardDocument({ id: boardId }, { authData: w.guardian })),
    ).not.toBe("ok");
  });
});
