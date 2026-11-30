import { withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { parseVenueModel, type VenueModel } from "@academorix/venue";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ai, facilities } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  fakeEngine,
  overrideEngine,
  type EngineRequest,
} from "../../../../../../platform/ai/src/modules/ai/functions/engine.function";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { VenueModelRow, VenueVersionRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  expandProposal,
  kindsCatalogue,
  readProposal,
  repairPrompt,
  venueDraftPrompt,
  venueDraftSystemPrompt,
  venueDraftToolSchema,
  VENUE_DRAFT_TOOL,
} from "../../venues/functions/venue-draft-core.function";
import { DESCRIBED_VENUES } from "../functions/venue-draft-ai-fixtures.function";

/*
 * Venue in 3D, wave 2 (E5). A fake AI client answers with a known plan: the endpoint expands and validates it,
 * marks the guesses, runs the model's checks, repairs once, and NEVER writes `venue_models` (the editor applies
 * the draft only when the person says so). Written, not run (the owner's one test pass comes at the end).
 */

/** A small, valid plan: a padel court of a stated size, a futsal pitch whose size was guessed, a gate. */
const PLAN = {
  plot: { width: 80, depth: 50 },
  buildings: [],
  spaces: [
    { id: "padel-1", kind: "padel", name: "Padel 1", rect: [5, 5, 20, 10] },
    { id: "futsal", kind: "futsal", name: "Futsal pitch", rect: [30, 5, 40, 20] },
    {
      id: "half-a",
      kind: "part",
      name: "Futsal, half A",
      rect: [30, 5, 20, 20],
      parentId: "futsal",
    },
  ],
  gates: [{ name: "Main gate", side: "S", at: 0.5 }],
  guessed: [
    { spaceId: "futsal", field: "width", reason: "No size was given; the usual 40 x 20 m." },
    { spaceId: "plot", field: "size", reason: "The plot was not described." },
    { spaceId: "ghost", field: "size", reason: "A space that does not exist is dropped." },
  ],
};

/** The engine answers each call with the next scripted tool input (a string = raw, an object = JSON). */
function script(answers: (object | string)[]) {
  const seen: EngineRequest[] = [];
  let n = 0;
  overrideEngine({
    ...fakeEngine(),
    generate: async (r) => {
      seen.push(r);
      const a = answers[Math.min(n++, answers.length - 1)]!;
      return {
        text: "",
        toolCalls: [
          { name: r.tools![0]!.name, input: typeof a === "string" ? a : JSON.stringify(a) },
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
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("the compact plan (pure)", () => {
  it("expands into a schema 1 model the package accepts, with ids made safe", () => {
    const read = readProposal(JSON.stringify(PLAN));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const { model, guessed } = expandProposal(read.proposal, "Test Park");
    const parsed = parseVenueModel(model);
    expect(parsed.ok).toBe(true);
    expect(model.name).toBe("Test Park");
    expect(model.plot.size).toEqual([80, 50]);
    expect(model.spaces.map((s) => s.id)).toEqual(["padel-1", "futsal", "half-a"]);
    expect(model.spaces[2]!.parentId).toBe("futsal");
    // A south gate in the middle of the 80 m bottom edge (edge 2).
    expect(model.gates).toEqual([
      expect.objectContaining({ edge: 2, at: 40, width: 5, name: "Main gate" }),
    ]);
    // Guesses name a real space or the plot; the ghost is dropped.
    expect(guessed.map((g) => `${g.spaceId}/${g.field}`)).toEqual(["futsal/width", "plot/size"]);
  });

  it("makes duplicate or unsafe ids unique and follows parents and buildings through the new ids", () => {
    const read = readProposal(
      JSON.stringify({
        plot: { width: 60, depth: 40 },
        buildings: [
          { id: "main hall", name: "Hall", rect: [10, 10, 30, 20], levels: [{ name: "Ground" }] },
        ],
        spaces: [
          {
            id: "room 1",
            kind: "studio",
            name: "A",
            rect: [10, 10, 10, 10],
            buildingId: "main hall",
          },
          {
            id: "room 1",
            kind: "studio",
            name: "B",
            rect: [20, 10, 10, 10],
            buildingId: "main hall",
            rotation: 90,
          },
        ],
        guessed: [],
      }),
    );
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const { model } = expandProposal(read.proposal, "V");
    expect(model.spaces.map((s) => s.id)).toEqual(["room-1", "room-1-2"]);
    expect(model.buildings[0]!.id).toBe("main-hall");
    expect(model.spaces.every((s) => s.buildingId === "main-hall" && s.level === 0)).toBe(true);
    // A room inside a building is never turned (the schema says so).
    expect(model.spaces[1]!.rotation).toBe(0);
    expect(parseVenueModel(model).ok).toBe(true);
  });

  it("reports what is wrong with an answer, in words the repair round can use", () => {
    expect(readProposal(undefined)).toEqual({
      ok: false,
      problems: ["the answer was not valid JSON"],
    });
    const bad = readProposal(
      JSON.stringify({
        plot: { width: 50, depth: 50 },
        spaces: [{ id: "x", kind: "ice-rink", name: "Rink", rect: [0, 0, 10, 10] }],
        guessed: [],
      }),
    );
    expect(bad.ok).toBe(false);
    expect(bad.ok ? "" : bad.problems.join(" ")).toContain("kind from the catalogue");
    const prompt = repairPrompt("first", '{"a":1}', ["spaces.0.kind: a kind from the catalogue"]);
    expect(prompt).toContain("- spaces.0.kind: a kind from the catalogue");
    expect(prompt.trim().split("\n").at(-1)).toContain(VENUE_DRAFT_TOOL);
  });

  it("tells the model the kinds, their sizes and rules, and fits the AI service's limits", () => {
    const system = venueDraftSystemPrompt();
    expect(system.length).toBeLessThan(8_000); // MAX_SYSTEM in services/platform/ai/src/modules/ai/actions/api.action.ts
    expect(system).toContain("padel = Padel court, usual 20 x 10 m");
    expect(system).toContain("International Padel Federation");
    expect(kindsCatalogue().length).toBeGreaterThan(20);
    // Stable: no date, no id, no tenant data in the cached prefix.
    expect(system).toBe(venueDraftSystemPrompt());
    const schema = venueDraftToolSchema();
    expect(JSON.stringify(schema).length).toBeLessThan(16_000);
    const kinds = (
      schema as { properties: { spaces: { items: { properties: { kind: { enum: string[] } } } } } }
    ).properties.spaces.items.properties.kind.enum;
    expect(kinds).toEqual(expect.arrayContaining(["football", "pool-hall", "part", "canopy"]));
    // The description is the last line group (a test model reads the last line).
    expect(venueDraftPrompt("a pitch", { width: 60, depth: 40 }).split("\n").at(-1)).toBe(
      "a pitch",
    );
  });

  it("has two described lab venues with a paragraph each, inside the limit", () => {
    expect(DESCRIBED_VENUES.map((d) => d.key)).toEqual(["downtown", "marina"]);
    for (const d of DESCRIBED_VENUES) {
      expect(d.text.length).toBeLessThanOrEqual(2000);
      expect(d.text).not.toContain("\n");
    }
  });
});

describe("POST /facilities/venues/:venueId/draft-from-text (E5)", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld("venuedraft");
  });
  afterEach(() => overrideEngine(null));

  const draft = (text: string, who = w.owner, plotHint?: { width: number; depth: number }) =>
    facilities.draftVenueFromText(
      {
        idempotencyKey: idem(),
        venueId: w.resources.venue,
        text,
        ...(plotHint ? { plotHint } : {}),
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

  it("is refused while the academy's AI is off, for non-managers, and for a text outside 1 to 2000 characters", async () => {
    expect(await code(draft("A padel court"))).toBe("failed_precondition");
    expect(await code(draft("A padel court", w.guardian))).not.toBe("ok");
    expect(await code(draft("   "))).toBe("invalid_argument");
    expect(await code(draft("x".repeat(2001)))).toBe("invalid_argument");
    expect(await code(draft("A padel court", w.owner, { width: 3, depth: 3 }))).toBe(
      "invalid_argument",
    );
  });

  it("returns the plan as a model with the guesses marked and the checks run, and never saves", async () => {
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
    const r = await draft("One padel court and a futsal pitch, gate on the south side.");

    expect(r.aiGenerated).toBe(true);
    expect(r.repaired).toBe(false);
    const m = r.model as VenueModel;
    expect(parseVenueModel(m).ok).toBe(true);
    expect(m.schema).toBe(1);
    expect(m.spaces.map((s) => s.kind)).toEqual(["padel", "futsal", "part"]);
    // The venue keeps its own name; shapes are not linked to the schedule yet.
    expect(m.spaces.every((s) => s.resourceId === null)).toBe(true);
    expect(r.guessed).toEqual([
      expect.objectContaining({ spaceId: "futsal", field: "width" }),
      expect.objectContaining({ spaceId: "plot", field: "size" }),
    ]);
    expect(r.checks.some((c) => c.topic === "size" && c.spaceId === "padel-1")).toBe(true);
    expect(r.checks.every((c) => c.level !== "fail")).toBe(true);

    // What the model saw: the tool, the kinds, the description last. Never a name of a person.
    expect(seen).toHaveLength(1);
    expect(seen[0]!.tools![0]!.name).toBe(VENUE_DRAFT_TOOL);
    expect(seen[0]!.system).toContain("padel = Padel court");
    expect(seen[0]!.prompt.trim().split("\n").at(-1)).toBe(
      "One padel court and a futsal pitch, gate on the south side.",
    );

    // Nothing was written: no draft, no version.
    expect(await rows()).toEqual(before);
    const live = await facilities.venueModel({ venueId: w.resources.venue }, { authData: w.owner });
    expect(live.status).toBe("not_set_up");
    expect(live.model).toBeNull();
  });

  it("makes one repair round with the problems listed, then answers", async () => {
    const seen = script([{ plot: { width: 50, depth: 50 }, spaces: "none" }, PLAN]);
    const r = await draft("A padel court");
    expect(r.repaired).toBe(true);
    expect(seen).toHaveLength(2);
    expect(seen[1]!.prompt).toContain("Your previous answer could not be used");
    expect(seen[1]!.prompt).toContain("spaces");
    expect((r.model as VenueModel).spaces).toHaveLength(3);
  });

  it("answers a coded error when the second answer is unusable too, and writes nothing", async () => {
    const before = await rows();
    const seen = script(["not json", { still: "wrong" }]);
    expect(await code(draft("Something odd"))).toBe("failed_precondition");
    expect(seen).toHaveLength(2); // one repair round, no more
    expect(await rows()).toEqual(before);
  });

  it("marks a size the model drew wrong as a failing check but still returns it", async () => {
    script([
      {
        ...PLAN,
        spaces: [{ id: "padel-1", kind: "padel", name: "Padel 1", rect: [5, 5, 18, 9] }],
        guessed: [],
      },
    ]);
    const r = await draft("A small padel court");
    const size = r.checks.find((c) => c.topic === "size" && c.spaceId === "padel-1");
    expect(size?.level).toBe("fail");
  });
});
