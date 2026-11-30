import { describe, expect, it } from "vitest";
import { z } from "zod";

import { resolveBlocks } from "../../chat/functions/blocks.function";
import { disclosureOf, foldDisclosure, NO_DISCLOSURE } from "../functions/disclosure.function";
import { Handles } from "../../chat/functions/handles.function";
import {
  answerProcessedIn,
  farthestAbroad,
  placedToolResult,
  processedAbroad,
  toolProcessedIn,
} from "../functions/processed-in-facts.function";
import {
  advance,
  newTurn,
  type TurnDeps,
  type TurnState,
} from "../../chat/functions/turn.function";
import type {
  AgentModel,
  ModelCallOptions,
  ModelPart,
  ReadTool,
} from "../../chat/functions/types.function";
import { videoAskFacts, type VideoAskRead } from "../../chat/functions/video-ask-facts.function";
import { videoStatsFacts, type VideoStatsRead } from "../functions/video-stats-facts.function";

/*
 * "Analysed on secure servers in the EU" in the assistant (ADR 0073 EU GPU addendum: every video
 * analysis output, assistant answers included, discloses a place outside Doha). video-analysis'
 * `processedIn` reaches the answer as a server-built `processed_in` block beside the sample block,
 * which the apps show as `ProcessedInNotice` (console answer-blocks.tsx, mobile answer-blocks.tsx;
 * pinned by their processed-in-notice tests). The model's facts are unchanged. A scripted fake
 * model, no provider; the tools are built on the same pure facts and the same `placedToolResult`
 * as `video_match_stats` and `video_match_events`.
 */

type Step = { text?: string; calls?: { name: string; input: unknown }[] };

function scripted(steps: Step[]) {
  const calls: ModelCallOptions[] = [];
  let n = 0;
  const model: AgentModel = {
    specificationVersion: "v4",
    provider: "test",
    modelId: "scripted",
    supportedUrls: {},
    doGenerate: () => Promise.reject(new Error("streams only")),
    doStream: async (o) => {
      calls.push(o);
      const s = steps[n] ?? { text: "Done." };
      n++;
      const parts: ModelPart[] = [{ type: "stream-start", warnings: [] }];
      if (s.text)
        parts.push(
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: s.text },
          { type: "text-end", id: "t" },
        );
      (s.calls ?? []).forEach((c, i) =>
        parts.push({
          type: "tool-call",
          toolCallId: `c${n}_${i}`,
          toolName: c.name,
          input: JSON.stringify(c.input),
        }),
      );
      return {
        stream: new ReadableStream({
          start(ctl) {
            for (const p of parts) ctl.enqueue(p);
            ctl.close();
          },
        }),
      };
    },
  };
  return { model, calls };
}

const deps = (model: AgentModel, tools: ReadTool[]): TurnDeps => ({
  model,
  tools,
  send: async () => undefined,
  issueConfirmation: () => Promise.reject(new Error("no writes here")),
  consumeConfirmation: async () => null,
  dropConfirmation: async () => undefined,
  askOptions: async () => [],
  specialTerms: () => [],
  check: () => true,
});

const start = () =>
  newTurn({
    turnId: "0b6e7d2a-4c3f-4f1e-8a9b-1c2d3e4f5a6b",
    locale: "en",
    system: "rules",
    history: [],
    question: "How fast was Adam on Saturday?",
  });

const match = (processedIn: string | null, sample = false) => ({
  sportKey: "football",
  approvedAt: "2026-11-22T12:00:00Z",
  sample,
  processedIn,
  athletes: [
    {
      athleteId: "ath_adam",
      firstName: "Adam",
      metrics: [{ metric: "top_speed_mps", value: 7.2, confidence: 0.9 }],
    },
  ],
});

const stats = (...places: (string | null)[]): VideoStatsRead => ({
  matches: places.map((p) => match(p)),
});

/** `video_match_stats` over a stand-in for video-analysis' read (the tool's own facts and result). */
const statsTool = (read: VideoStatsRead): ReadTool => ({
  kind: "read",
  name: "video_match_stats",
  description: "Approved video numbers",
  audiences: ["staff", "family"],
  input: z.object({}).strict(),
  run: async () => placedToolResult(videoStatsFacts(read, new Set(["ath_adam"]))),
});

/** The model reads the numbers, then shows one figure from them. */
const answering = () =>
  scripted([
    { calls: [{ name: "video_match_stats", input: {} }] },
    {
      text: "Adam reached 7.2 m/s.",
      calls: [
        {
          name: "show_blocks",
          input: {
            blocks: [
              {
                kind: "kpi",
                label: "Top speed",
                value: {
                  call: "video_match_stats",
                  path: "matches[0].players[0].metrics[0].value",
                },
              },
            ],
          },
        },
      ],
    },
  ]);

async function ask(read: VideoStatsRead) {
  const m = answering();
  const o = await advance(deps(m.model, [statsTool(read)]), start());
  if (o.kind !== "answered") throw new Error(`expected an answer, got ${o.kind}`);
  const resolved = resolveBlocks(
    o.blocks,
    o.state.raws,
    new Handles(o.state.handles),
    o.state.tools,
    { disclosure: o.state.disclosure },
  );
  return { m, o, blocks: resolved.blocks };
}

describe("an assistant answer from video output processed abroad (video_match_stats)", () => {
  it("the tool's server copy carries the place; the model's facts never do", async () => {
    const { m, o } = await ask(stats("eu"));
    expect(o.state.raws.video_match_stats).toMatchObject({ processedIn: "eu" });
    const sent = JSON.stringify(m.calls[1]!.prompt);
    expect(sent).toContain("Adam");
    expect(sent).not.toContain("processedIn");
  });

  it("the answer gets the server's processed_in block, whatever the model asked for", async () => {
    const { blocks } = await ask(stats("eu"));
    expect(blocks.map((b) => b.kind)).toEqual(["processed_in", "kpi", "source"]);
    expect(blocks[0]).toEqual({ kind: "processed_in", processedIn: "eu" });
    expect(blocks[1]).toMatchObject({ kind: "kpi", value: 7.2 });
  });

  it("several matches: the US before the EU", async () => {
    const { blocks } = await ask(stats("eu", "us", null));
    expect(blocks[0]).toEqual({ kind: "processed_in", processedIn: "us" });
  });

  it("Doha, the demo engine and no succeeded run (null) add no block and no field", async () => {
    for (const read of [stats(null), stats("doha")]) {
      const { o, blocks } = await ask(read);
      expect(o.state.raws.video_match_stats).not.toHaveProperty("processedIn");
      expect(blocks.map((b) => b.kind)).toEqual(["kpi", "source"]);
    }
  });

  it("the summary draft's context carries the same place (videoStatsFacts)", () => {
    expect(videoStatsFacts(stats("us"), new Set()).processedIn).toBe("us");
    expect(videoStatsFacts(stats(null), new Set()).processedIn).toBeNull();
  });
});

/** `video_match_stats` answering each call with the next read (the same tool, called again). */
const statsToolSeq = (...reads: VideoStatsRead[]): ReadTool => {
  let n = 0;
  return {
    ...statsTool({ matches: [] }),
    run: async () => {
      const read = reads[n] ?? { matches: [] };
      n++;
      return placedToolResult(videoStatsFacts(read, new Set(["ath_adam"])));
    },
  };
};

const figure = {
  name: "show_blocks",
  input: {
    blocks: [
      {
        kind: "kpi",
        label: "Top speed",
        value: { call: "video_match_stats", path: "matches[0].players[0].metrics[0].value" },
      },
    ],
  },
};

/** The model calls `video_match_stats` twice in one question (two steps, or both in one step). */
async function askTwice(
  first: VideoStatsRead,
  second: VideoStatsRead,
  opts: { sameStep?: boolean; state?: TurnState } = {},
) {
  const call = { name: "video_match_stats", input: {} };
  const m = scripted(
    opts.sameStep
      ? [{ calls: [call, call] }, { text: "Adam reached 7.2 m/s.", calls: [figure] }]
      : [{ calls: [call] }, { calls: [call] }, { text: "Adam reached 7.2 m/s.", calls: [figure] }],
  );
  const o = await advance(deps(m.model, [statsToolSeq(first, second)]), opts.state ?? start());
  if (o.kind !== "answered") throw new Error(`expected an answer, got ${o.kind}`);
  expect(o.state.tools.filter((t) => t === "video_match_stats")).toHaveLength(2);
  const blocks = resolveBlocks(
    o.blocks,
    o.state.raws,
    new Handles(o.state.handles),
    o.state.tools,
    {
      disclosure: o.state.disclosure,
    },
  ).blocks;
  return { o, blocks };
}

const one = (processedIn: string | null, sample = false): VideoStatsRead => ({
  matches: [match(processedIn, sample)],
});

describe("the same video tool called twice in one question (every call is disclosed)", () => {
  it("EU then Doha: the EU notice stays, though the Doha raw replaced the EU one", async () => {
    const { o, blocks } = await askTwice(one("eu"), one("doha"));
    expect(o.state.raws.video_match_stats).not.toHaveProperty("processedIn");
    expect(o.state.disclosure).toEqual({ sample: false, processedIn: "eu" });
    expect(blocks.map((b) => b.kind)).toEqual(["processed_in", "kpi", "source"]);
    expect(blocks[0]).toEqual({ kind: "processed_in", processedIn: "eu" });
  });

  it("Doha then the US: the US notice", async () => {
    const { blocks } = await askTwice(one(null), one("us"));
    expect(blocks[0]).toEqual({ kind: "processed_in", processedIn: "us" });
  });

  it("the US then the EU: the farthest place (the US) stays", async () => {
    const { o, blocks } = await askTwice(one("us"), one("eu"));
    expect(o.state.raws.video_match_stats).toMatchObject({ processedIn: "eu" });
    expect(blocks[0]).toEqual({ kind: "processed_in", processedIn: "us" });
  });

  it("both calls in one step: the EU notice stays after a Doha result", async () => {
    const { blocks } = await askTwice(one("eu"), one("doha"), { sameStep: true });
    expect(blocks[0]).toEqual({ kind: "processed_in", processedIn: "eu" });
  });

  it("a sample then a real result: the sample notice stays", async () => {
    const { o, blocks } = await askTwice(one(null, true), one(null));
    expect(o.state.raws.video_match_stats).not.toHaveProperty("sample");
    expect(blocks.map((b) => b.kind)).toEqual(["sample", "kpi", "source"]);
  });

  it("a real result then a sample: the sample notice", async () => {
    const { blocks } = await askTwice(one(null), one(null, true));
    expect(blocks.map((b) => b.kind)).toEqual(["sample", "kpi", "source"]);
  });

  it("a sample processed in the EU, then Doha: both notices, the sample first", async () => {
    const { blocks } = await askTwice(one("eu", true), one("doha"));
    expect(blocks.slice(0, 2)).toEqual([
      { kind: "sample" },
      { kind: "processed_in", processedIn: "eu" },
    ]);
  });

  it("a turn saved before the disclosure field still keeps the replaced call's notice", async () => {
    const saved = start();
    delete saved.disclosure;
    const { o, blocks } = await askTwice(one("eu"), one("doha"), { state: saved });
    expect(o.state.disclosure).toEqual({ sample: false, processedIn: "eu" });
    expect(blocks[0]).toEqual({ kind: "processed_in", processedIn: "eu" });
  });

  it("two Doha results disclose nothing", async () => {
    const { o, blocks } = await askTwice(one(null), one("doha"));
    expect(o.state.disclosure).toEqual({ sample: false, processedIn: null });
    expect(blocks.map((b) => b.kind)).toEqual(["kpi", "source"]);
  });
});

describe("'Ask about this match' (video_match_events)", () => {
  const read = (processedIn: string | null): VideoAskRead => ({
    match: {
      sportKey: "football",
      status: "approved",
      durationS: 600,
      tracks: [
        {
          trackId: "t2",
          side: "ours",
          role: "player",
          shirtNumber: 4,
          athleteId: "ath_adam",
          firstName: "Adam",
        },
      ],
      events: [{ kind: "shot", tMs: 125_000, trackId: "t2", confidence: 0.9 }],
      metrics: [{ trackId: "t2", metric: "top_speed_mps", value: 7.2, confidence: 0.9 }],
      eventsLeftOut: 0,
      processedIn,
    },
  });

  it("carries the place from the read to the answer's processed_in block", () => {
    const out = placedToolResult(videoAskFacts(read("eu"), new Set(["ath_adam"]), {}));
    expect(out.model).not.toHaveProperty("processedIn");
    expect(resolveBlocks(null, { video_match_events: out.raw }, new Handles(), []).blocks).toEqual([
      { kind: "processed_in", processedIn: "eu" },
    ]);
  });

  it("Doha and a match not analysed carry nothing", () => {
    expect(videoAskFacts(read(null), new Set(), {}).processedIn).toBeNull();
    expect(videoAskFacts({ match: null }, new Set(), {}).processedIn).toBeNull();
  });
});

describe("the processed_in block", () => {
  const kinds = (raws: Record<string, unknown>) =>
    resolveBlocks(null, raws, new Handles(), []).blocks;

  it("sits beside the sample block, after it", () => {
    expect(
      kinds({
        video_match_stats: { sample: true },
        video_match_events: { processedIn: "us" },
      }),
    ).toEqual([{ kind: "sample" }, { kind: "processed_in", processedIn: "us" }]);
  });

  it("needs the server's top-level place, never a nested or look-alike field", () => {
    expect(kinds({ video_match_stats: { matches: [{ processedIn: "eu" }] } })).toEqual([]);
    expect(kinds({ video_match_stats: { processedIn: "doha" } })).toEqual([]);
    expect(kinds({ video_match_stats: { processedIn: "EU" } })).toEqual([]);
    expect(kinds({ video_match_stats: [{ processedIn: "eu" }] })).toEqual([]);
    expect(toolProcessedIn(null)).toBeNull();
  });

  it("folds the places: the US before the EU; Doha and null are nothing", () => {
    expect(processedAbroad("eu")).toBe("eu");
    expect(processedAbroad("doha")).toBeNull();
    expect(farthestAbroad(["eu", "us", "eu"])).toBe("us");
    expect(farthestAbroad(["doha", null, undefined])).toBeNull();
    expect(answerProcessedIn({ a: { processedIn: "eu" }, b: { processedIn: "us" } })).toBe("us");
  });
});

describe("the question's disclosure (disclosure.ts)", () => {
  it("folds every result: a sample anywhere, the farthest place, top-level marks only", () => {
    let d = foldDisclosure(undefined, { processedIn: "eu" });
    d = foldDisclosure(d, { sample: true, processedIn: "doha" });
    d = foldDisclosure(d, { matches: [{ processedIn: "us", sample: true }] });
    expect(d).toEqual({ sample: true, processedIn: "eu" });
    expect(foldDisclosure(d, { processedIn: "us" }).processedIn).toBe("us");
    expect(foldDisclosure(null, null)).toEqual(NO_DISCLOSURE);
  });

  it("resolveBlocks adds the notices from the folded disclosure when the kept raws lack them", () => {
    const raws = { video_match_stats: { matches: [] } };
    expect(resolveBlocks(null, raws, new Handles(), []).blocks).toEqual([]);
    expect(
      resolveBlocks(null, raws, new Handles(), [], {
        disclosure: { sample: true, processedIn: "eu" },
      }).blocks,
    ).toEqual([{ kind: "sample" }, { kind: "processed_in", processedIn: "eu" }]);
    expect(
      disclosureOf({ a: { processedIn: "us" } }, { sample: false, processedIn: "eu" }),
    ).toEqual({ sample: false, processedIn: "us" });
  });
});
