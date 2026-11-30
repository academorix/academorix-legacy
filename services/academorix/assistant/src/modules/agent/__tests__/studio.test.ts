import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { Handles } from "../../chat/functions/handles.function";
import { agentInstructions } from "../../chat/functions/instructions.function";
import { boardFacts, MY_BOARDS_MAX } from "../../chat/functions/studio-boards.function";
import { NO_PROFILE } from "../../chat/functions/profile.function";

/*
 * Coach Studio proposals from the assistant (plan 2026-11-11 item 13, `ai.studio.agent`, off):
 * the model reads only safe board facts by handle; with the flag off the system text is exactly
 * as before; and nothing in the assistant ever calls Studio's proposal endpoint (the editor does,
 * on the board on screen, and the coach applies there).
 */

const here = dirname(fileURLToPath(import.meta.url));
const serviceDir = join(here, "../../../..");

const board = (id: string, title: string, team: string | null = "U12 Blue") => ({
  id,
  title,
  mode: "tactics",
  team: team ? { name: team } : null,
  updatedAt: "2026-11-12T08:00:00Z",
  // Fields Studio returns that the model must never see.
  tokens: 11,
  frames: 3,
  surfaceId: "pitch",
});

describe("boardFacts", () => {
  it("lists boards by handle with title, team, mode and update only", () => {
    const h = new Handles();
    const f = boardFacts([board("brd_1", "  U12   pressing  ")], (r) => h.add(r));
    expect(f.model).toEqual({
      boards: [
        {
          handle: "r1",
          title: "U12 pressing",
          team: "U12 Blue",
          mode: "tactics",
          updatedAt: "2026-11-12T08:00:00Z",
        },
      ],
    });
    expect(JSON.stringify(f.model)).not.toContain("brd_1");
    expect(h.get("r1", "board")).toMatchObject({
      kind: "board",
      id: "brd_1",
      label: "U12 pressing",
    });
    expect(f.records).toBe(1);
  });

  it("leaves out (and only counts) a board whose title has health or safeguarding words", () => {
    const h = new Handles();
    const f = boardFacts(
      [board("brd_1", "Return from injury drill"), board("brd_2", "Rondo"), board("brd_3", "   ")],
      (r) => h.add(r),
    );
    expect(f.model).toEqual({
      boards: [expect.objectContaining({ title: "Rondo" })],
      boardsWithheld: 2,
    });
    expect(JSON.stringify(f.model)).not.toMatch(/injur/i);
    expect(h.entries().map(([, r]) => r.id)).toEqual(["brd_2"]);
  });

  it("lists at most 20 boards", () => {
    const h = new Handles();
    const many = Array.from({ length: 30 }, (_, i) => board(`brd_${i}`, `Board ${i}`, null));
    expect(boardFacts(many, (r) => h.add(r)).model.boards).toHaveLength(MY_BOARDS_MAX);
  });
});

describe("agentInstructions and Coach Studio", () => {
  const base = {
    locale: "en",
    profile: { ...NO_PROFILE, staff: true },
    writes: false,
  };

  it("flag off: the system text is byte-for-byte as before", () => {
    expect(agentInstructions({ ...base, studio: false })).toBe(agentInstructions(base));
    expect(agentInstructions(base)).not.toContain("studio_proposal");
  });

  it("flag on: one line explains the studio action; the coach applies in Studio", () => {
    const s = agentInstructions({ ...base, studio: true });
    expect(s).toContain("studio_proposal");
    expect(s).toContain("never say the board was changed");
  });
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "node_modules" ? [] : sources(p);
    return p.endsWith(".ts") && !p.endsWith(".test.ts") ? [p] : [];
  });
}

describe("the assistant never runs a Studio proposal itself", () => {
  it("no assistant source calls the proposal endpoint or applies ops", () => {
    for (const f of sources(serviceDir)) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/proposeStudioBoardChanges|\/studio\/ai\/proposals"|applyAiOps/);
      // Reads only: the board list (chat) and the drill list (auto stories' drill of the week).
      expect(src, f).not.toMatch(/studio\.(?!studioBoards\b|studioDrills\b)[a-zA-Z]+\(/);
    }
  });
});
