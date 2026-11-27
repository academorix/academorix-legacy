import { describe, expect, it } from "vitest";
import { z } from "zod";

import { resolveBlocks } from "../blocks";
import { Handles } from "./handles";
import { isSampleToolResult, SAMPLE_FACTS_NOTE } from "./sample-facts";
import { advance, newTurn, type TurnDeps } from "./turn";
import type { AgentModel, ModelCallOptions, ModelPart, ReadTool } from "./types";
import { videoAskFacts, type VideoAskRead } from "./video-ask-facts";
import { videoStatsFacts, type VideoStatsRead } from "./video-stats-facts";

/*
 * "Sample result" in the assistant (vision engine G-15): the demo engine's video numbers reach the
 * model marked, with the instruction to say so, and the answer carries the server-built `sample`
 * block the apps show as the "Sample result" notice (console answer-blocks.tsx, mobile
 * answer-blocks.tsx; pinned by their sample-result-notice tests). A scripted fake model, no
 * provider; the tools are built on the same pure facts as `video_match_stats` and
 * `video_match_events`.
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
    turnId: "6c1f0a2e-8c1d-4e5f-9a7b-2c3d4e5f6a7b",
    locale: "en",
    system: "rules",
    history: [],
    question: "How fast was Adam on Saturday?",
  });

const stats = (sample: boolean): VideoStatsRead => ({
  matches: [
    {
      sportKey: "football",
      approvedAt: "2026-11-22T12:00:00Z",
      sample,
      athletes: [
        {
          athleteId: "ath_adam",
          firstName: "Adam",
          metrics: [{ metric: "top_speed_mps", value: 7.2, confidence: 0.9 }],
        },
      ],
    },
  ],
});

/** `video_match_stats` over a stand-in for video-analysis' read (the tool's own facts rule). */
const statsTool = (read: VideoStatsRead): ReadTool => ({
  kind: "read",
  name: "video_match_stats",
  description: "Approved video numbers",
  audiences: ["staff", "family"],
  input: z.object({}).strict(),
  run: async () => {
    const c = videoStatsFacts(read, new Set(["ath_adam"]));
    return { model: c.facts, raw: c.facts, records: c.records };
  },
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

describe("a sample result in an assistant answer", () => {
  it("the tool output carries the mark and the instruction to say so", async () => {
    const { m, o } = await ask(stats(true));
    expect(o.state.raws.video_match_stats).toMatchObject({
      sample: true,
      sampleNote: SAMPLE_FACTS_NOTE,
      matches: [{ sample: true, players: [{ firstName: "Adam" }] }],
    });
    // The model's next step read the mark and the note with the numbers.
    const sent = JSON.stringify(m.calls[1]!.prompt);
    expect(sent).toContain('"sample":true');
    expect(sent).toContain("made by the demo engine, not measured from the match video");
  });

  it("the answer's blocks start with the server's sample block, whatever the model asked for", async () => {
    const { blocks } = await ask(stats(true));
    expect(blocks.map((b) => b.kind)).toEqual(["sample", "kpi", "source"]);
    expect(blocks[1]).toMatchObject({ kind: "kpi", value: 7.2 });
  });

  it("a real engine's result has no mark, no note and no sample block", async () => {
    const { o, blocks } = await ask(stats(false));
    const facts = o.state.raws.video_match_stats as Record<string, unknown>;
    expect(facts).not.toHaveProperty("sample");
    expect(facts).not.toHaveProperty("sampleNote");
    expect(JSON.stringify(facts)).not.toContain("demo engine");
    expect(blocks.map((b) => b.kind)).toEqual(["kpi", "source"]);
  });

  it("the sample block needs the server's mark, never a nested or look-alike field", () => {
    const h = new Handles();
    const kinds = (raws: Record<string, unknown>) =>
      resolveBlocks(null, raws, h, []).blocks.map((b) => b.kind);
    expect(kinds({ video_match_stats: { sample: true } })).toEqual(["sample"]);
    expect(kinds({ video_match_stats: { matches: [{ sample: true }] } })).toEqual([]);
    expect(kinds({ video_match_stats: { sample: "true" } })).toEqual([]);
    expect(kinds({ video_match_stats: [{ sample: true }] })).toEqual([]);
    expect(isSampleToolResult(null)).toBe(false);
  });
});

describe("'Ask about this match' facts (video_match_events)", () => {
  const read = (sample: boolean): VideoAskRead => ({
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
      sample,
    },
  });

  it("carry the mark and the note for a sample, so the answer gets its sample block", () => {
    const f = videoAskFacts(read(true), new Set(["ath_adam"]), {});
    expect(f.facts).toMatchObject({ analysed: true, sample: true, sampleNote: SAMPLE_FACTS_NOTE });
    expect(
      resolveBlocks(null, { video_match_events: f.facts }, new Handles(), []).blocks[0],
    ).toEqual({ kind: "sample" });
  });

  it("are unchanged for a real engine's result", () => {
    const f = videoAskFacts(read(false), new Set(["ath_adam"]), {});
    expect(f.facts).not.toHaveProperty("sample");
    expect(f.facts).not.toHaveProperty("sampleNote");
  });
});
