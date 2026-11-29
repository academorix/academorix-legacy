import { describe, expect, it } from "vitest";

import { parseEventLine, summarizeEptsEvents } from "../epts-events";
import { parseEptsMetadata } from "../epts-metadata";
import { aggregateTracking, bandOf, parseTrackingLine, readTrackingFrames } from "../epts-tracking";
import { EPTS_EVENTS, EPTS_METADATA, EPTS_TRACKING } from "../../__recorded__/recorded";
import { readLines, streamFromChunks } from "../lines";

/** Split a text into awkward chunks (mid-line, mid-number) to prove the line reader. */
const chunked = (s: string, size = 7) =>
  streamFromChunks(s.match(new RegExp(`[\\s\\S]{1,${size}}`, "g")) ?? []);

describe("line streaming", () => {
  it("yields whole lines across chunk boundaries, including a final unterminated one", async () => {
    const out: string[] = [];
    for await (const l of readLines(streamFromChunks(["a,b", "\nc", "d\r\n", "\n", "last"])))
      out.push(l);
    expect(out).toEqual(["a,b", "cd", "last"]);
  });

  it("is lazy: frames arrive before the stream ends", async () => {
    let closed = false;
    const enc = new TextEncoder();
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          if (sent++ === 0) c.enqueue(enc.encode("1:2026-09-21T09:45:00.000Z:1.0:0:0\n"));
          else {
            closed = true;
            c.close();
          }
        },
      },
      { highWaterMark: 0 },
    );
    const itInner = readTrackingFrames(stream);
    const first = await itInner.next();
    expect(first.value).toMatchObject({ frameId: 1, speedMps: 1 });
    expect(closed).toBe(false);
    await itInner.return(undefined);
  });
});

describe("EPTS tracking", () => {
  it("parses colon rows with ISO timestamps and comma rows alike", () => {
    expect(parseTrackingLine("3:2026-09-21T09:45:02.000Z:3.0:1:0")).toEqual({
      frameId: 3,
      timestamp: "2026-09-21T09:45:02.000Z",
      speedMps: 3,
      highAcc: true,
      highDec: false,
    });
    expect(parseTrackingLine("3,2026-09-21T09:45:02Z,3.0,0,1")).toMatchObject({ highDec: true });
    expect(parseTrackingLine("frame_id:timestamp:speed:high_acc:high_dec")).toBeNull();
  });

  it("aggregates speed bands, distance and acc/dec efforts, skipping sensor gaps", async () => {
    const a = await aggregateTracking(chunked(EPTS_TRACKING));
    expect(a.frames).toBe(12);
    expect(a.maxSpeedMps).toBe(8.2);
    expect(a.highAccCount).toBe(2); // frames 3–4 then frame 11
    expect(a.highDecCount).toBe(1); // frames 8–9
    // 10 one-second steps integrate (the 5 s gap is skipped)
    expect(a.durationS).toBe(10);
    expect(a.distanceM).toBe(0.5 + 1.5 + 3 + 5 + 6 + 7.5 + 8.2 + 6 + 3 + 4.5);
    expect(a.bands.sprint.seconds).toBe(2); // 7.5 and 8.2 m/s ≥ 25.2 km/h
    expect(bandOf(0.5)).toBe("walk");
    expect(bandOf(5.8)).toBe("hsr");
  });
});

describe("EPTS events", () => {
  it("parses gestures with probabilities, shots and game phases", () => {
    expect(
      parseEventLine("2026-09-21T09:46:30.000Z,gesture,pass,0.0,0.9,0.05,0.05,0.0,0.0"),
    ).toMatchObject({
      type: "gesture",
      gesture: "pass",
      probabilities: { gesture_pass: 0.9, gesture_walk: 0 },
    });
    expect(parseEventLine("2026-09-21T09:47:10.000Z:shot:24.6")).toEqual({
      type: "shot",
      at: "2026-09-21T09:47:10.000Z",
      speedMps: 24.6,
    });
    expect(parseEventLine("2026-09-21T09:47:10Z,gesture,stance")).toBeNull();
    expect(parseEventLine("timestamp,type,value")).toBeNull();
  });

  it("summarises the gesture timeline, shots and phases", async () => {
    const s = await summarizeEptsEvents(chunked(EPTS_EVENTS, 13), "2026-09-21T11:35:12.000Z");
    expect(s.gestureSeconds.walk).toBe(30);
    expect(s.gestureSeconds.run).toBe(60 + 39);
    expect(s.gestureSeconds.pass).toBe(1);
    expect(s.gestureTransitions).toBe(6);
    expect(s.passes).toBe(1);
    expect(s.shots.map((x) => x.speedMps)).toEqual([24.6, 19.1]);
    expect(s.maxShotSpeedMps).toBe(24.6);
    expect(s.phases.map((p) => p.phase)).toEqual(["beg", "ht", "pp", "end"]);
  });
});

describe("EPTS metadata", () => {
  it("keeps session context and column schema, never player identity", () => {
    const m = parseEptsMetadata(EPTS_METADATA);
    expect(m).toMatchObject({
      sessionId: "90377",
      title: "vs Riffa Juniors",
      startsAt: "2026-09-21T09:45:00Z",
      endsAt: "2026-09-21T11:35:12Z",
      matchType: "11",
      position: "st",
      frameRateHz: 10,
      timezone: "Asia/Bahrain",
      trackingColumns: ["frame_id", "timestamp", "speed", "high_acc", "high_dec"],
      eventColumns: ["timestamp", "type", "value", "extra"],
    });
    expect(JSON.stringify(m)).not.toMatch(/2014-03-02|Zakariya|41\.5/);
  });
});
