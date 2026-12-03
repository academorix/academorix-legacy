import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { studioKeys } from "../studio";

/*
 * ACA-183: the Coach Studio reads and all but two writes are generated. Every read keeps the "studio"
 * root, so a write refreshes the Studio screens; the AI proposal and the session draft refresh none.
 */

const E = endpointSpecs.studio;
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("generated Coach Studio hooks", () => {
  it("every read keeps the studio root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(18);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("studio");
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  it("the board keys the save's cache work uses are the generated read keys", () => {
    expect(studioKeys.board("brd_1")).toEqual(endpointKey(E.studioBoard, { id: "brd_1" }));
    expect(studioKeys.boards()).toEqual(endpointKey(E.studioBoardsFor, {}));
    expect(studioKeys.board("brd_1").slice(0, 2)).toEqual(["studio", "board"]);
  });

  it("a write refreshes the studio root; a lineup or an attachment also the agenda", () => {
    const writes = [
      E.saveStudioDrill,
      E.forkStudioDrill,
      E.saveStudioPlan,
      E.saveStudioCurriculum,
      E.archiveStudioCurriculum,
      E.planFromCurriculumUnit,
      E.saveStudioFormation,
      E.createStudioProp,
      E.archiveStudioProp,
      E.archiveStudioItem,
      E.tagMapEvent,
      E.voidMapEvent,
    ];
    for (const w of writes) expect(invalidationKeys(w)).toEqual([["studio"]]);
    expect(invalidationKeys(E.saveStudioLineup)).toEqual(
      expect.arrayContaining([["studio"], ["event"], ["events"]]),
    );
    expect(invalidationKeys(E.attachToSession)).toEqual(
      expect.arrayContaining([["studio"], ["event"], ["events"], ["admin"]]),
    );
  });

  it("the AI proposal and the session draft save nothing, so they refresh no read", () => {
    expect(invalidationKeys(E.proposeStudioBoardChanges)).toEqual([["studioAi"]]);
    expect(invalidationKeys(E.draftStudioSession)).toEqual([["studioAi"]]);
  });

  it("the hand file keeps the board save and the batch report, each with a reason", () => {
    const src = read("../studio.tsx");
    expect(src).toContain("Stays here, with its reason");
    for (const name of [
      "saveStudioBoardOptions",
      "useSaveStudioBoard",
      "useRecordStudioBoardBatches",
    ])
      expect(src).toContain(`export const ${name}`);
  });
});
