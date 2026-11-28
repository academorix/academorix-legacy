import { describe, expect, it } from "vitest";
import { z } from "zod";

import { resolveBlocks } from "../blocks";
import { Handles } from "./handles";
import {
  answerProcessedIn,
  farthestAbroad,
  placedToolResult,
  processedAbroad,
  toolProcessedIn,
} from "./processed-in-facts";
import { advance, newTurn, type TurnDeps } from "./turn";
import type { AgentModel, ModelCallOptions, ModelPart, ReadTool } from "./types";
import { videoAskFacts, type VideoAskRead } from "./video-ask-facts";
import { videoStatsFacts, type VideoStatsRead } from "./video-stats-facts";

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
