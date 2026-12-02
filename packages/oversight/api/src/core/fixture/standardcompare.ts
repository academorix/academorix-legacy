import type {
  PillarVersionRow,
  StandardCompareApi,
  StandardPackComparison,
  StandardVersionField,
  StandardVersionRow,
  VersionPair,
} from "../../contracts/standardcompare";
import type { PackStandardRow, StandardPackView } from "../../contracts/standards";
import { ApiError } from "../errors";
import { DRAFT, PACK_IN_FORCE_ID } from "./standards-data";
import { graceIn, measureOf, packView } from "./standards";
import type { FixtureRuntime } from "./runtime";

/*
 * COMPARE VERSIONS on sample data (STANDARDS domain, board CcStandards): the version in force and
 * the draft of the next, side by side, built from the same two pack views the Standards page
 * shows, so what differs here is exactly what the draft changed (and what a saved change of a
 * standard's gate adds). Nothing here is a figure about children.
 */

const pair = <T>(from: T | null, to: T | null): VersionPair<T> => ({ from, to });
const differs = <T>(p: VersionPair<T>) => JSON.stringify(p.from) !== JSON.stringify(p.to);
const sum = (rows: readonly (number | null)[]) => rows.reduce<number>((n, x) => n + (x ?? 0), 0);

function standardsOf(view: StandardPackView): Map<string, PackStandardRow & { pillar: string }> {
  const out = new Map<string, PackStandardRow & { pillar: string }>();
  for (const group of view.groups)
    for (const row of group.standards) out.set(row.key, { ...row, pillar: group.pillar ?? "" });
  return out;
}

export function standardCompareFixture(rt: FixtureRuntime): StandardCompareApi {
  return {
    compareStandardPacks: (query = {}) =>
      rt.read("compareStandardPacks", (): StandardPackComparison => {
        const caller = rt.caller("standards");
        const fromId = query.from ?? PACK_IN_FORCE_ID;
        const toId = query.to ?? DRAFT.id;
        // `packView` answers `not_found` for an id that is no pack of this authority.
        const from = packView(caller, rt.state, fromId);
        const to = packView(caller, rt.state, toId);
        if (fromId === toId)
          throw new ApiError("invalid_argument", "Choose two different versions.", [
            { field: "to", message: "Choose another version." },
          ]);
        if (from.pack.status === "foreign" || to.pack.status === "foreign")
          throw new ApiError(
            "invalid_argument",
            "Another authority's pack has no pillars or points here to compare.",
            [{ field: "to", message: "Choose a version of this authority's pack." }],
          );
        const before = standardsOf(from);
        const after = standardsOf(to);
        const keys = [...new Set([...before.keys(), ...after.keys()])];
        const rows = keys.map((key): StandardVersionRow => {
          const a = before.get(key) ?? null;
          const b = after.get(key) ?? null;
          const weight = pair(a?.weight ?? null, b?.weight ?? null);
          const gate = pair(a ? a.gate : null, b ? b.gate : null);
          const renewal = pair(a?.renewal ?? null, b?.renewal ?? null);
          const grace = pair(
            a ? graceIn(rt.state, key, from.pack.id) : null,
            b ? graceIn(rt.state, key, to.pack.id) : null,
          );
          const measure = pair(a ? measureOf(key) : null, b ? measureOf(key) : null);
          const verifiers = pair(a?.verifiers ?? null, b?.verifiers ?? null);
          const fields: readonly (readonly [StandardVersionField, VersionPair<unknown>])[] = [
            ["weight", weight],
            ["gate", gate],
            ["renewal", renewal],
            ["grace", grace],
            ["measure", measure],
            ["verifiers", verifiers],
          ];
          const differing = fields.filter(([, p]) => differs(p)).map(([f]) => f);
          return {
            standardId: (b ?? a)!.id,
            key,
            titleKey: (b ?? a)!.titleKey,
            pillar: (b ?? a)!.pillar as StandardVersionRow["pillar"],
            weight,
            gate,
            renewal,
            grace,
            measure,
            verifiers,
            differs: differing,
            changed: differing.length > 0,
          };
        });
        const pillars = [...new Set(rows.map((r) => r.pillar))].map((pillar): PillarVersionRow => {
          const fa = from.groups.find((g) => g.pillar === pillar);
          const fb = to.groups.find((g) => g.pillar === pillar);
          const weight = pair(fa?.weight ?? null, fb?.weight ?? null);
          const gates = pair(fa ? fa.gates : null, fb ? fb.gates : null);
          return { pillar, weight, gates, changed: differs(weight) || differs(gates) };
        });
        // Changed standards first; the pack's own order otherwise.
        const ordered = [...rows.filter((r) => r.changed), ...rows.filter((r) => !r.changed)];
        const changed = rows.filter((r) => r.changed).length;
        return {
          workedOutAt: caller.world.workedOutAt,
          from: from.pack,
          to: to.pack,
          totals: {
            standards: pair(before.size, after.size),
            gates: pair(
              [...before.values()].filter((r) => r.gate).length,
              [...after.values()].filter((r) => r.gate).length,
            ),
            points: pair(
              sum(from.groups.map((g) => g.weight)),
              sum(to.groups.map((g) => g.weight)),
            ),
          },
          pillars,
          rows: ordered,
          changed,
          unchanged: rows.length - changed,
        };
      }),
  };
}
