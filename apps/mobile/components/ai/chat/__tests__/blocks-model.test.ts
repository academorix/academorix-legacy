import type { AssistantBlock } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  blockRoute,
  groupBlocks,
  hasSampleBlock,
  kpiChange,
  processedInOfBlocks,
  studioProposalRoute,
  toolKey,
} from "../blocks-model";

describe("blockRoute", () => {
  it("opens the app's own screen for known record kinds", () => {
    expect(blockRoute({ kind: "athlete", id: "ath_1" })).toEqual({
      pathname: "/players/[id]",
      params: { id: "ath_1" },
    });
    expect(blockRoute({ kind: "session", id: "evt_1" })?.pathname).toBe("/events/[id]");
    expect(blockRoute({ kind: "team", id: "team_1" })?.pathname).toBe("/teams/[id]");
    expect(blockRoute({ kind: "invoice", id: "inv_1" })?.pathname).toBe("/invoices/[id]");
  });

  it("has no route for a booking, a tool, an empty id or an id that is not an id", () => {
    expect(blockRoute({ kind: "booking", id: "bkg_1" })).toBeNull();
    expect(blockRoute({ kind: "tool", id: "my_teams" })).toBeNull();
    expect(blockRoute({ kind: "event", id: "" })).toBeNull();
    expect(blockRoute({ kind: "athlete", id: "../safety/x" })).toBeNull();
    expect(blockRoute({ kind: "toString", id: "x" })).toBeNull();
  });
});

describe("studioProposalRoute (item 13)", () => {
  it("opens the board in Coach Studio; the instruction never rides in the route", () => {
    expect(studioProposalRoute({ kind: "board", id: "brd_1" }, "  Add a 4v4 rondo ")).toEqual({
      pathname: "/studio/board/[id]",
      params: { id: "brd_1" },
    });
  });

  it("has no route for anything but a board, a bad id or an empty instruction", () => {
    expect(studioProposalRoute({ kind: "session", id: "evt_1" }, "Add a rondo")).toBeNull();
    expect(studioProposalRoute({ kind: "board", id: "../x" }, "Add a rondo")).toBeNull();
    expect(studioProposalRoute({ kind: "board", id: "brd_1" }, "   ")).toBeNull();
  });
});

describe("groupBlocks", () => {
  it("joins consecutive figures, keeps order and lists each source tool once", () => {
    const blocks: AssistantBlock[] = [
      { kind: "kpi", label: "Present", value: 12 },
      { kind: "kpi", label: "Absent", value: 2 },
      { kind: "record_list", title: "Missing", items: [] },
      { kind: "kpi", label: "Rate", value: 86, unit: "percent" },
      { kind: "source", items: [{ kind: "tool", id: "my_teams", label: "my_teams" }] },
      { kind: "source", items: [{ kind: "tool", id: "my_teams", label: "my_teams" }] },
    ];
    const { groups, sources } = groupBlocks(blocks);
    expect(groups.map((g) => g.map((b) => b.kind))).toEqual([
      ["kpi", "kpi"],
      ["record_list"],
      ["kpi"],
    ]);
    expect(sources).toEqual(["my_teams"]);
  });

  it("a web answer's sources are links (http(s) only, once each), not tool names", () => {
    const { sources, pages } = groupBlocks([
      {
        kind: "source",
        items: [
          { kind: "web", id: "https://www.theifab.com/laws", label: "Laws" },
          { kind: "web", id: "https://www.theifab.com/laws", label: "Laws" },
          { kind: "web", id: "javascript:alert(1)", label: "x" },
        ],
      },
    ]);
    expect(sources).toEqual([]);
    expect(pages).toEqual([{ url: "https://www.theifab.com/laws", label: "Laws" }]);
  });
});

describe("hasSampleBlock (G-15)", () => {
  const answer: AssistantBlock[] = [
    { kind: "sample" },
    { kind: "kpi", label: "Top speed", value: 7.2 },
    {
      kind: "source",
      items: [{ kind: "tool", id: "video_match_stats", label: "video_match_stats" }],
    },
  ];

  it("shows the label only on the server's mark, and the mark is no block of its own", () => {
    expect(hasSampleBlock(answer)).toBe(true);
    expect(groupBlocks(answer).groups.map((g) => g.map((b) => b.kind))).toEqual([["kpi"]]);
    expect(hasSampleBlock(answer.slice(1))).toBe(false);
    expect(hasSampleBlock([])).toBe(false);
  });
});

describe("processedInOfBlocks (video output processed abroad)", () => {
  const answer: AssistantBlock[] = [
    { kind: "sample" },
    { kind: "processed_in", processedIn: "eu" },
    { kind: "kpi", label: "Top speed", value: 7.2 },
    {
      kind: "source",
      items: [{ kind: "tool", id: "video_match_stats", label: "video_match_stats" }],
    },
  ];

  it("reads the server's place, and the mark is no block of its own", () => {
    expect(processedInOfBlocks(answer)).toBe("eu");
    expect(groupBlocks(answer).groups.map((g) => g.map((b) => b.kind))).toEqual([["kpi"]]);
    expect(processedInOfBlocks([{ kind: "processed_in", processedIn: "us" }])).toBe("us");
  });

  it("is nothing without the server's block (Doha, the demo engine, no video output)", () => {
    expect(processedInOfBlocks(answer.filter((b) => b.kind !== "processed_in"))).toBeUndefined();
    expect(processedInOfBlocks([])).toBeUndefined();
  });
});

describe("kpiChange", () => {
  it("gives a direction and keeps the signed number", () => {
    expect(kpiChange(3)).toEqual({ direction: "up", delta: 3 });
    expect(kpiChange(-2)).toEqual({ direction: "down", delta: -2 });
    expect(kpiChange(0)).toEqual({ direction: "neutral", delta: 0 });
    expect(kpiChange(undefined)).toBeNull();
    expect(kpiChange(Number.NaN)).toBeNull();
  });
});

describe("toolKey", () => {
  it("names known tools and falls back for the rest", () => {
    expect(toolKey("my_teams")).toBe("assistant.tool.my_teams");
    expect(toolKey("hasOwnProperty")).toBe("assistant.tool.other");
  });
});
