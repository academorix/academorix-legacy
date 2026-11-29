import { describe, expect, it } from "vitest";

import fixture from "../../zod-mini-parity.generated.json";
import { z } from "../zod";

import {
  studioAiToolInputSchema,
  StudioAiOpSchema,
  StudioAiProposalSchema,
} from "../../studio/ai-proposal";
import { DrillDraftSchema, Intensity } from "../../studio/drills";
import {
  ArrowSchema,
  BoardContentSchema,
  BoardFormationSchema,
  BoardPropRefSchema,
  EquipmentSchema,
  FramePatchSchema,
  FrameSchema,
  LayerSchema,
  NoteSchema,
  PointSchema,
  TokenSchema,
  ZoneSchema,
} from "../../studio/schema";
import {
  SessionDraftBlockSchema,
  sessionDraftToolInputSchema,
  SessionDraftToolSchema,
} from "../../studio/session-draft";
import { PlanBlockSchema, PlanContentSchema } from "../../studio/session-plan";
import { SwimBlockSchema, SwimPlanSchema, SwimSetSchema } from "../../studio/swim";
import { TechniqueSequenceSchema, TechniqueStepSchema } from "../../studio/techniques";
import {
  ComposeGuideInput,
  GuidePlanWire,
  GuideStepInput,
  GuideStepWire,
} from "../../onboarding/guide-plan";
import { UI_ACTIONS } from "../../ui/ui-actions";
import {
  VideoEventV1,
  VideoHeatmapV1,
  VideoPathV1,
  VideoPlayerMetricV1,
  VideoResultV1,
  VideoTrackV1,
} from "../../video/result-schema";
import { SkillResultV1 } from "../../video/skills";

/*
 * zod/mini parity (console bundle diet). These schemas moved from zod classic to zod/mini, which
 * has the same validation core without the method layer. zod-mini-parity.generated.json was written
 * once from the zod classic schemas at the commit before the move: for every schema, a base input
 * and a few hundred edits of it (each field missing, null, the wrong type, at and past every
 * length and number bound, an unknown key, every enum value), with what classic answered: accepted
 * (and a fingerprint of the parsed output) or refused (each issue's code, path and message). The
 * mini schemas must answer every case the same.
 */

const PathSchema = z.array(z.union([z.string(), z.number()]));
const OutcomeSchema = z.union([
  z.object({ ok: z.literal(true), h: z.number() }),
  z.object({ ok: z.literal(false), i: z.array(z.tuple([z.string(), z.string(), z.string()])) }),
]);
const GoldenSchema = z.object({
  jsonSchemas: z.record(z.string(), z.number()),
  schemas: z.record(
    z.string(),
    z.object({
      base: z.unknown(),
      cases: z.array(z.tuple([PathSchema, z.unknown(), OutcomeSchema])),
    }),
  ),
});
type Path = z.output<typeof PathSchema>;
type Outcome = z.output<typeof OutcomeSchema>;
type Parser = {
  safeParse: (v: unknown) => {
    success: boolean;
    data?: unknown;
    error?: { issues: { code: string; path: PropertyKey[]; message: string }[] };
  };
};

const golden = GoldenSchema.parse(fixture);

/** The fixture's JSON stand-ins for values JSON can't hold (undefined, NaN, sets, repeated arrays). */
function decode(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(decode);
  if (v === null || typeof v !== "object") return v;
  if ("$u" in v) return undefined;
  if ("$rep" in v && Array.isArray(v.$rep)) {
    const [n, el] = v.$rep;
    return Array.from({ length: Number(n) }, () => decode(el));
  }
  if ("$n" in v) return v.$n === "-0" ? -0 : Number(v.$n);
  if ("$set" in v && Array.isArray(v.$set)) return new Set(v.$set.map(decode));
  if ("$date" in v) return new Date(v.$date === "invalid" ? Number.NaN : String(v.$date));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
}

function encode(v: unknown): unknown {
  if (v === undefined) return { $u: 1 };
  if (typeof v === "number") {
    if (Number.isNaN(v)) return { $n: "NaN" };
    if (v === Infinity) return { $n: "Infinity" };
    if (v === -Infinity) return { $n: "-Infinity" };
    if (Object.is(v, -0)) return { $n: "-0" };
    return v;
  }
  if (typeof v === "bigint") return { $big: String(v) };
  if (typeof v === "function") return { $fn: 1 };
  if (v instanceof Set) return { $set: [...v].map(encode) };
  if (v instanceof Map) return { $map: [...v].map(([k, x]) => [encode(k), encode(x)]) };
  if (v instanceof Date) return { $date: Number.isNaN(v.getTime()) ? "invalid" : v.toISOString() };
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
  return v;
}

/** The first 48 bits of the SHA-1 of the encoded value, as the generator wrote them. */
async function fingerprint(v: unknown): Promise<number> {
  const bytes = new TextEncoder().encode(JSON.stringify(encode(v)));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  return digest.slice(0, 6).reduce((n, b) => n * 256 + b, 0);
}

function withEdit(base: unknown, path: Path, value: unknown): unknown {
  const v = decode(value);
  if (path.length === 0) return v;
  const input = structuredClone(decode(base));
  let node: unknown = input;
  for (const k of path.slice(0, -1)) {
    if (node === null || typeof node !== "object") return input;
    node = Reflect.get(node, k);
  }
  if (node === null || typeof node !== "object") return input;
  const last = path[path.length - 1];
  if (last === undefined) return input;
  if (v === undefined && !Array.isArray(node)) Reflect.deleteProperty(node, last);
  else Reflect.set(node, last, v);
  return input;
}

async function outcome(schema: Parser, input: unknown): Promise<Outcome> {
  const r = schema.safeParse(input);
  if (r.success) return { ok: true, h: await fingerprint(r.data) };
  return {
    ok: false,
    i: (r.error?.issues ?? []).map((x) => [x.code, x.path.map(String).join("."), x.message]),
  };
}

const SCHEMAS: Record<string, Parser> = {
  "studio/schema#LayerSchema": LayerSchema,
  "studio/schema#TokenSchema": TokenSchema,
  "studio/schema#ArrowSchema": ArrowSchema,
  "studio/schema#ZoneSchema": ZoneSchema,
  "studio/schema#BoardPropRefSchema": BoardPropRefSchema,
  "studio/schema#EquipmentSchema": EquipmentSchema,
  "studio/schema#NoteSchema": NoteSchema,
  "studio/schema#PointSchema": PointSchema,
  "studio/schema#FramePatchSchema": FramePatchSchema,
  "studio/schema#FrameSchema": FrameSchema,
  "studio/schema#BoardFormationSchema": BoardFormationSchema,
  "studio/schema#BoardContentSchema": BoardContentSchema,
  "studio/swim#SwimSetSchema": SwimSetSchema,
  "studio/swim#SwimBlockSchema": SwimBlockSchema,
  "studio/swim#SwimPlanSchema": SwimPlanSchema,
  "studio/session-plan#PlanBlockSchema": PlanBlockSchema,
  "studio/session-plan#PlanContentSchema": PlanContentSchema,
  "studio/ai-proposal#StudioAiOpSchema": StudioAiOpSchema,
  "studio/ai-proposal#StudioAiProposalSchema": StudioAiProposalSchema,
  "studio/session-draft#SessionDraftBlockSchema": SessionDraftBlockSchema,
  "studio/session-draft#SessionDraftToolSchema": SessionDraftToolSchema,
  "studio/techniques#TechniqueStepSchema": TechniqueStepSchema,
  "studio/techniques#TechniqueSequenceSchema": TechniqueSequenceSchema,
  "studio/drills#Intensity": Intensity,
  "studio/drills#DrillDraftSchema": DrillDraftSchema,
  "ui-actions#UI_ACTIONS.navigate.args": UI_ACTIONS.navigate.args,
  "ui-actions#UI_ACTIONS.open_drawer.args": UI_ACTIONS.open_drawer.args,
  "ui-actions#UI_ACTIONS.close_drawer.args": UI_ACTIONS.close_drawer.args,
  "ui-actions#UI_ACTIONS.open_record.args": UI_ACTIONS.open_record.args,
  "ui-actions#UI_ACTIONS.set_filter.args": UI_ACTIONS.set_filter.args,
  "ui-actions#UI_ACTIONS.set_search.args": UI_ACTIONS.set_search.args,
  "ui-actions#UI_ACTIONS.spotlight.args": UI_ACTIONS.spotlight.args,
  "ui-actions#UI_ACTIONS.open_create.args": UI_ACTIONS.open_create.args,
  "ui-actions#UI_ACTIONS.set_colour_mode.args": UI_ACTIONS.set_colour_mode.args,
  "ui-actions#UI_ACTIONS.set_density.args": UI_ACTIONS.set_density.args,
  "ui-actions#UI_ACTIONS.set_sidebar.args": UI_ACTIONS.set_sidebar.args,
  "ui-actions#UI_ACTIONS.set_language.args": UI_ACTIONS.set_language.args,
  "guide-plan#GuideStepInput": GuideStepInput,
  "guide-plan#ComposeGuideInput": ComposeGuideInput,
  "guide-plan#GuideStepWire": GuideStepWire,
  "guide-plan#GuidePlanWire": GuidePlanWire,
  "video/result-schema#VideoTrackV1": VideoTrackV1,
  "video/result-schema#VideoEventV1": VideoEventV1,
  "video/result-schema#VideoPlayerMetricV1": VideoPlayerMetricV1,
  "video/result-schema#VideoHeatmapV1": VideoHeatmapV1,
  "video/result-schema#VideoPathV1": VideoPathV1,
  "video/result-schema#VideoResultV1": VideoResultV1,
  "video/skills#SkillResultV1": SkillResultV1,
};

/** The AI tools' input JSON Schemas (z.toJSONSchema) are part of the contract with the model. */
const JSON_SCHEMAS: Record<string, () => unknown> = {
  "studio/ai-proposal#studioAiToolInputSchema": studioAiToolInputSchema,
  "studio/session-draft#sessionDraftToolInputSchema": sessionDraftToolInputSchema,
};

describe("the AI tool input JSON Schemas", () => {
  it.each(Object.entries(JSON_SCHEMAS))("%s", async (key, make) => {
    expect(await fingerprint(make())).toBe(golden.jsonSchemas[key]);
  });
});

describe("zod/mini answers every golden case as zod classic did", () => {
  it("covers every schema the fixture lists", () => {
    expect(Object.keys(SCHEMAS).sort()).toEqual(Object.keys(golden.schemas).sort());
  });
  it.each(Object.entries(golden.schemas))("%s", async (key, { base, cases }) => {
    const schema = SCHEMAS[key];
    expect(schema).toBeDefined();
    if (!schema) return;
    const got = await Promise.all(
      cases.map(([path, value]) => outcome(schema, withEdit(base, path, value))),
    );
    expect(got).toEqual(cases.map(([, , want]) => want));
  });
});
