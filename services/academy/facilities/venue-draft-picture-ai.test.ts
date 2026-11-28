import { withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { parseVenueModel } from "@academorix/venue";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ai, facilities } from "~encore/clients";

import { idem } from "../../lib/testing";
import { fakeEngine, overrideEngine, type EngineRequest } from "../../platform/ai/engine";
import { opsWorld, type OpsWorld } from "../scheduling/test-world";
import { VenueModelRow, VenueVersionRow } from "./entities";
import { getOrm } from "./orm";
import { VENUE_DRAFT_TOOL } from "./venue-draft-core";
import { PICTURE_GUESS_REASON, venuePictureToolSchema } from "./venue-draft-picture";

/*
 * Venue in 3D, E6 (ACA-1275): POST /facilities/venues/:venueId/draft-from-picture. A fake AI engine answers with a plan
 * in picture pixels: the endpoint sends the picture as one image with the vision need, converts the plan to metres with
 * the marked length, marks every size and position as a guess, repairs once, and NEVER writes `venue_models`.
 * Written, run by box-green.
 */

// a 1 x 1 PNG (the server checks the type from the first bytes, not the pixel size)
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** 100 px = 40 m. The plot is 160 m by 100 m; one pitch 70 m by 40 m at (4 m, 4 m). */
const MARK = { a: { x: 100, y: 100 }, b: { x: 200, y: 100 }, metres: 40 };
const PLAN = {
  plot: [50, 50, 400, 250],
  buildings: [],
  spaces: [{ id: "p1", kind: "football", name: "Pitch 1", rect: [60, 60, 175, 100] }],
};

function script(answers: (object | string)[]) {
  const seen: EngineRequest[] = [];
  let n = 0;
  overrideEngine({
    ...fakeEngine(),
    generate: async (r) => {
      seen.push(r);
      const a = answers[Math.min(n++, answers.length - 1)] ?? "";
      return {
        text: "",
        toolCalls: [
          { name: r.tools?.[0]?.name ?? "", input: typeof a === "string" ? a : JSON.stringify(a) },
        ],
        usage: { inputTokens: 100, outputTokens: 100 },
      };
    },
  });
  return seen;
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

describe("the picture tool (pure)", () => {
  it("asks for pixels and the catalogue's kinds, inside the AI service's tool limit", () => {
    const schema = venuePictureToolSchema();
    expect(JSON.stringify(schema).length).toBeLessThan(16_000);
    expect(JSON.stringify(schema)).toContain("picture pixels");
    expect(JSON.stringify(schema)).not.toContain("person");
  });
});

describe("POST /facilities/venues/:venueId/draft-from-picture (E6)", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld("venuepicture");
  });
  afterEach(() => overrideEngine(null));

  const call = (over: Record<string, unknown> = {}, who = w.owner) =>
    facilities.draftVenueFromPicture(
      {
        idempotencyKey: idem(),
        venueId: w.resources.venue,
        picture: { mediaType: "image/png", data: PNG },
        size: { width: 500, height: 400 },
        mark: MARK,
        ...over,
      },
      { authData: who },
    );
  const rows = async () => {
    const orm = await getOrm();
    return withTenant(orm, w.owner, async (em) => ({
      models: await em.count(VenueModelRow, {}),
      versions: await em.count(VenueVersionRow, {}),
    }));
  };

  it("is refused while the academy's AI is off, for non-managers, and for a bad picture or mark", async () => {
    expect(await code(call())).toBe("failed_precondition");
    expect(await code(call({}, w.guardian))).not.toBe("ok");
    expect(await code(call({ picture: { mediaType: "image/gif", data: PNG } }))).toBe(
      "invalid_argument",
    );
    expect(await code(call({ picture: { mediaType: "image/png", data: "" } }))).toBe(
      "invalid_argument",
    );
    // points too close, off the picture, a picture too small
    expect(
      await code(call({ mark: { a: { x: 10, y: 10 }, b: { x: 12, y: 10 }, metres: 5 } })),
    ).toBe("invalid_argument");
    expect(
      await code(call({ mark: { a: { x: 10, y: 10 }, b: { x: 900, y: 10 }, metres: 5 } })),
    ).toBe("invalid_argument");
    expect(await code(call({ size: { width: 4, height: 4 } }))).toBe("invalid_argument");
  });

  it("sends the picture as one image with the vision need and returns the plan in metres, guesses marked, never saved", async () => {
    await ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled: true,
        provider: "anthropic",
        monthlyCap: null,
      },
      { authData: w.owner },
    );
    const before = await rows();
    const seen = script([PLAN]);
    const r = await call();

    expect(r.aiGenerated).toBe(true);
    expect(r.repaired).toBe(false);
    const parsed = parseVenueModel(r.model);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.problems.join("; "));
    const m = parsed.model;
    expect(m.plot.size).toEqual([160, 100]);
    expect(m.spaces.map((s) => s.kind)).toEqual(["football"]);
    expect(r.guessed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ spaceId: "plot", field: "size", reason: PICTURE_GUESS_REASON }),
        expect.objectContaining({ field: "position", reason: PICTURE_GUESS_REASON }),
        expect.objectContaining({ field: "size", reason: PICTURE_GUESS_REASON }),
      ]),
    );

    // What the model got: the picture once, the pixel tool, the size and the mark; no person.
    expect(seen).toHaveLength(1);
    const [sent] = seen;
    expect(sent?.images).toEqual([{ mediaType: "image/png", data: PNG }]);
    expect(sent?.tools?.[0]?.name).toBe(VENUE_DRAFT_TOOL);
    expect(JSON.stringify(sent?.tools?.[0]?.inputSchema)).toContain("picture pixels");
    expect(sent?.system).toContain("PICTURE PIXELS");
    expect(sent?.prompt).toContain("The picture is 500 by 400 pixels.");
    expect(sent?.prompt).toContain("40 m");

    expect(await rows()).toEqual(before);
  });

  it("makes one repair round with the picture sent again, then answers", async () => {
    const seen = script([{ plot: [0, 0, 10, 10], spaces: "none" }, PLAN]);
    const r = await call();
    expect(r.repaired).toBe(true);
    expect(seen).toHaveLength(2);
    const [, again] = seen;
    expect(again?.images).toHaveLength(1);
    expect(again?.prompt).toContain("Your previous answer could not be used");
  });

  it("answers a coded error when a shape leaves the plot twice, and writes nothing", async () => {
    const before = await rows();
    const outside = {
      ...PLAN,
      spaces: [{ id: "p1", kind: "football", name: "Pitch 1", rect: [400, 60, 175, 100] }],
    };
    const seen = script([outside, outside]);
    expect(await code(call())).toBe("failed_precondition");
    expect(seen).toHaveLength(2);
    expect(await rows()).toEqual(before);
  });
});
