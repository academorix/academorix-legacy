import { applyFormation, emptyBoardContent, type BoardContent } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { studio } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { MAX_VERSIONS } from "../actions/versions";

/*
 * Board version history (row 5): every save keeps the board as it left it, the history lists
 * versions newest first with who saved each, a version opens read-only, and a restore makes it
 * current again as a new version — the board's editors only.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e ? String(e.code) : String(e);
  }
};

const field = (): BoardContent => applyFormation(emptyBoardContent("field", "football-11"), "433");

let w: OpsWorld;
let boardId = "";
let v1Version = 0;
beforeAll(async () => {
  w = await opsWorld("studiovers");
  const created = await studio.saveStudioBoard(
    {
      idempotencyKey: idem(),
      title: "Pressing shape",
      sportKey: "football",
      teamId: w.u10.id,
      content: field(),
      sharedWithAthletes: false,
    },
    { authData: w.headCoach },
  );
  boardId = created.id;
  v1Version = created.version;
  const moved = field();
  const first = moved.tokens[0];
  if (first) moved.tokens[0] = { ...first, x: first.x + 10 };
  await studio.saveStudioBoard(
    {
      idempotencyKey: idem(),
      id: boardId,
      version: created.version,
      title: "Pressing shape v2",
      sportKey: "football",
      teamId: w.u10.id,
      content: moved,
      sharedWithAthletes: false,
    },
    { authData: w.headCoach },
  );
});

describe("version history", () => {
  it("lists every saved version newest first, with who saved it and how", async () => {
    const { versions, canRestore } = await studio.studioBoardVersions(
      { id: boardId },
      { authData: w.headCoach },
    );
    expect(canRestore).toBe(true);
    expect(versions.map((v) => [v.version, v.title, v.source, v.current])).toEqual([
      [v1Version + 1, "Pressing shape v2", "save", true],
      [v1Version, "Pressing shape", "save", false],
    ]);
    expect(versions[0]?.savedByName).toBe("Omar Head");
    expect(versions[0]?.tokens).toBe(11);
    expect(MAX_VERSIONS).toBe(200);
  });

  it("opens one version with its content, read-only", async () => {
    const { versions } = await studio.studioBoardVersions({ id: boardId }, { authData: w.owner });
    const old = versions.find((v) => !v.current);
    const v = await studio.studioBoardVersion(
      { id: boardId, versionId: old?.id ?? "" },
      { authData: w.owner },
    );
    expect(v.title).toBe("Pressing shape");
    expect(v.content.tokens).toHaveLength(11);
  });

  it("restores an earlier version as a new one, and keeps the history", async () => {
    const { versions } = await studio.studioBoardVersions(
      { id: boardId },
      { authData: w.headCoach },
    );
    const old = versions.find((v) => !v.current);
    const current = versions.find((v) => v.current);
    const restored = await studio.restoreStudioBoardVersion(
      {
        idempotencyKey: idem(),
        id: boardId,
        versionId: old?.id ?? "",
        version: current?.version ?? 0,
      },
      { authData: w.headCoach },
    );
    expect(restored.title).toBe("Pressing shape");
    expect(restored.version).toBe((current?.version ?? 0) + 1);
    const after = await studio.studioBoardVersions({ id: boardId }, { authData: w.headCoach });
    expect(after.versions.map((v) => v.source)).toEqual(["restore", "save", "save"]);
  });

  it("refuses a stale restore, restoring the current version, and anyone who can't edit", async () => {
    const { versions } = await studio.studioBoardVersions(
      { id: boardId },
      { authData: w.headCoach },
    );
    const current = versions.find((v) => v.current);
    const old = versions.find((v) => !v.current);
    expect(
      await code(
        studio.restoreStudioBoardVersion(
          { idempotencyKey: idem(), id: boardId, versionId: old?.id ?? "", version: 1 },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("aborted");
    expect(
      await code(
        studio.restoreStudioBoardVersion(
          {
            idempotencyKey: idem(),
            id: boardId,
            versionId: current?.id ?? "",
            version: current?.version ?? 0,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await code(studio.studioBoardVersions({ id: boardId }, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
    expect(
      await code(
        studio.restoreStudioBoardVersion(
          {
            idempotencyKey: idem(),
            id: boardId,
            versionId: old?.id ?? "",
            version: current?.version ?? 0,
          },
          { authData: w.frontDesk },
        ),
      ),
    ).not.toBe("ok");
  });
});
