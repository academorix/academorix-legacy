import { describe, expect, it } from "vitest";

import fixtureJson from "../fixtures/result-v1.json";
import { parseVideoResult } from "../result-schema";

/*
 * The match-data fields of a result (ACA-2829): what a valid enriched result looks like and every
 * way the schema refuses an inconsistent one. The fixture's tracks: t1..t6 home (t1 the
 * goalkeeper), t7..t12 away (t7 the goalkeeper), t13 the referee; 600 s long.
 */

type Json = Record<string, unknown>;

interface Doc extends Json {
  events: Json[];
  periods: Json[];
  periodMetrics: Json[];
}

/** The item at an index (negative counts from the end); a missing one is a broken test. */
function item(list: Json[], index: number): Json {
  const found = list.at(index);
  if (!found) throw new Error(`no item at ${index}`);
  return found;
}

function enriched(edit?: (r: Doc) => void): Doc {
  const base = structuredClone(fixtureJson);
  const r: Doc = {
    ...base,
    events: [...base.events],
    periods: [
      { index: 1, startMs: 0, endMs: 290_000, source: "detected", confidence: 0.8 },
      { index: 2, startMs: 310_000, endMs: 600_000, source: "detected", confidence: 0.8 },
    ],
    periodMetrics: [
      { trackId: "t2", period: 0, metric: "distance_m", value: 900, confidence: 0.9 },
      { trackId: "t2", period: 1, metric: "distance_m", value: 450, confidence: 0.9 },
      { trackId: "t2", period: 2, metric: "distance_m", value: 450, confidence: 0.9 },
      { trackId: "t4", period: 0, metric: "passes_received", value: 3, confidence: 0.7 },
    ],
  };
  r.events.push(
    {
      kind: "pass",
      tMs: 1_000,
      trackId: "t2",
      xM: 20,
      yM: 10,
      confidence: 0.75,
      side: "home",
      period: 1,
      receiverTrackId: "t4",
      endXM: 30,
      endYM: 14,
      direction: "forward",
      outcome: "complete",
      detailConfidence: 0.7,
    },
    {
      kind: "pass",
      tMs: 2_000,
      trackId: "t8",
      xM: 40,
      yM: 10,
      confidence: 0.6,
      side: "away",
      period: 1,
      endXM: 35,
      endYM: 12,
      outcome: "incomplete",
      detailConfidence: 0.5,
    },
    {
      kind: "press",
      tMs: 3_000,
      trackId: "t9",
      xM: 30,
      yM: 20,
      confidence: 0.5,
      side: "away",
      period: 1,
      pressers: 3,
      detailConfidence: 0.4,
    },
    {
      kind: "set_piece",
      tMs: 400_000,
      trackId: "t2",
      xM: 0.5,
      yM: 0.5,
      confidence: 0.5,
      side: "home",
      period: 2,
      setPiece: "corner",
      outcome: "shot",
    },
  );
  edit?.(r);
  return r;
}

/** The parsed result; a refusal is a broken test. */
function valid(raw: unknown) {
  const r = parseVideoResult(raw);
  if (!r.ok) throw new Error(r.error);
  return r.result;
}

describe("a result with match data", () => {
  it("is accepted: periods, sides, pass detail, press, set piece and per-period numbers", () => {
    expect(valid(enriched()).periods).toHaveLength(2);
  });

  it("an incomplete pass has an end point and no receiver (the other side stays anonymous)", () => {
    const lost = valid(enriched()).events.find((e) => e.outcome === "incomplete");
    expect(lost?.receiverTrackId).toBeUndefined();
    expect(lost?.endXM).toBe(35);
  });
});

describe("what the schema refuses", () => {
  const refused = (edit: (r: Doc) => void) => parseVideoResult(enriched(edit)).ok === false;
  /** The enriched events, from the end: -1 the set piece, -2 the press, -3 the lost pass, -4 the pass. */
  const setPiece = (r: Doc) => item(r.events, -1);
  const completePass = (r: Doc) => item(r.events, -4);

  it("a receiver, direction or end point on anything but a pass", () => {
    expect(refused((r) => Object.assign(setPiece(r), { receiverTrackId: "t4" }))).toBe(true);
    expect(refused((r) => Object.assign(setPiece(r), { direction: "forward" }))).toBe(true);
    expect(refused((r) => Object.assign(setPiece(r), { endXM: 1, endYM: 1 }))).toBe(true);
  });

  it("an end point that is only half there", () => {
    expect(refused((r) => delete completePass(r).endYM)).toBe(true);
  });

  it("a pass received by the other side, by itself, by nobody known, or an incomplete pass with a receiver", () => {
    expect(refused((r) => Object.assign(completePass(r), { receiverTrackId: "t9" }))).toBe(true);
    expect(refused((r) => Object.assign(completePass(r), { receiverTrackId: "t2" }))).toBe(true);
    expect(refused((r) => Object.assign(completePass(r), { receiverTrackId: "t999" }))).toBe(true);
    expect(refused((r) => Object.assign(completePass(r), { outcome: "incomplete" }))).toBe(true);
  });

  it("an outcome that does not belong to the kind", () => {
    expect(refused((r) => Object.assign(completePass(r), { outcome: "retained" }))).toBe(true);
    expect(refused((r) => Object.assign(setPiece(r), { outcome: "complete" }))).toBe(true);
    expect(refused((r) => Object.assign(item(r.events, 0), { outcome: "complete" }))).toBe(true);
  });

  it("a set piece with no type, a type on another kind, pressers on another kind", () => {
    expect(refused((r) => delete setPiece(r).setPiece)).toBe(true);
    expect(refused((r) => Object.assign(item(r.events, 0), { setPiece: "corner" }))).toBe(true);
    expect(refused((r) => Object.assign(item(r.events, 0), { pressers: 2 }))).toBe(true);
    expect(refused((r) => Object.assign(setPiece(r), { setPiece: "offside" }))).toBe(true);
  });

  it("a detail more certain than its event", () => {
    expect(refused((r) => Object.assign(completePass(r), { detailConfidence: 0.9 }))).toBe(true);
  });

  it("an event whose side is not its track's side, or in a period that does not exist", () => {
    expect(refused((r) => Object.assign(completePass(r), { side: "away" }))).toBe(true);
    expect(refused((r) => Object.assign(completePass(r), { period: 3 }))).toBe(true);
    expect(refused((r) => Object.assign(completePass(r), { period: 0 }))).toBe(true);
  });

  it("periods out of order, overlapping, empty or past the end of the video", () => {
    expect(refused((r) => Object.assign(item(r.periods, 1), { index: 3 }))).toBe(true);
    expect(refused((r) => Object.assign(item(r.periods, 1), { startMs: 289_000 }))).toBe(true);
    expect(refused((r) => Object.assign(item(r.periods, 0), { endMs: 0 }))).toBe(true);
    expect(refused((r) => Object.assign(item(r.periods, 1), { endMs: 601_000 }))).toBe(true);
    expect(refused((r) => Object.assign(item(r.periods, 0), { source: "guess" }))).toBe(true);
  });

  it("a per-period number for an unknown track or period, twice, or outside the list", () => {
    expect(refused((r) => Object.assign(item(r.periodMetrics, 0), { trackId: "t999" }))).toBe(true);
    expect(refused((r) => Object.assign(item(r.periodMetrics, 1), { period: 3 }))).toBe(true);
    expect(refused((r) => r.periodMetrics.push({ ...item(r.periodMetrics, 0) }))).toBe(true);
    expect(refused((r) => Object.assign(item(r.periodMetrics, 0), { metric: "goals" }))).toBe(true);
    expect(refused((r) => Object.assign(item(r.periodMetrics, 0), { athleteId: "ath_x" }))).toBe(
      true,
    );
  });

  it("any face, crop or image field in the new objects", () => {
    expect(refused((r) => Object.assign(completePass(r), { faceEmbedding: [0.1] }))).toBe(true);
    expect(refused((r) => Object.assign(item(r.periods, 0), { crop: "x" }))).toBe(true);
    expect(refused((r) => Object.assign(item(r.periodMetrics, 0), { image: "x" }))).toBe(true);
  });
});
