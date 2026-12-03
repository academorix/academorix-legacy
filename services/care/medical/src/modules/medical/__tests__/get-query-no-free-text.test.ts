import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readReasonOutcome } from "../functions/read-reason.function";

/*
 * ACA-4042 (CTO ruling, 3 Dec): no free-text reason ever travels in a GET query string. A URL is
 * kept in proxy, CDN and browser logs, so a medical read's query carries ids and the listed
 * `reasonKind` only; free text (a note, a comment) goes in a POST body. This pins it for every GET
 * endpoint the medical service declares, so a new `reason?: Query<string>` fails here, not in
 * a log.
 */

const ACTIONS = join(import.meta.dirname, "../actions");

/** The only query fields a medical GET may take: ids, a search word and the listed read reason. */
const ALLOWED_QUERY_FIELDS = new Set(["eventId", "reasonKind", "q", "teamId"]);

/** Every `api(...)` declaration in a source file, as its options and request text. */
function endpoints(source: string): { name: string; method: string; text: string }[] {
  const starts = [...source.matchAll(/export const (\w+) = api(?:\.\w+)?\(/g)];
  return starts.map((m, i) => {
    const text = source.slice(m.index, starts[i + 1]?.index ?? source.length);
    const method = /method:\s*"([A-Z]+)"/.exec(text)?.[1] ?? "";
    return { name: m[1]!, method, text };
  });
}

/** The names of the `Query<...>` fields in an endpoint's request type. */
function queryFields(text: string): string[] {
  return [...text.matchAll(/(\w+)\??:\s*Query</g)].map((m) => m[1]!);
}

const getEndpoints = readdirSync(ACTIONS)
  .filter((f) => f.endsWith(".action.ts"))
  .flatMap((f) =>
    endpoints(readFileSync(join(ACTIONS, f), "utf8"))
      .filter((e) => e.method === "GET")
      .map((e) => ({ ...e, file: f })),
  );

describe("medical GET queries carry no free text (ACA-4042)", () => {
  it("finds the medical reads (the scan is not empty)", () => {
    const names = getEndpoints.map((e) => e.name);
    expect(names).toContain("medicalProfile");
    expect(names).toContain("medicalCard");
  });

  it("takes only ids, a search word and the listed reason kind in every GET query", () => {
    const strays = getEndpoints.flatMap((e) =>
      queryFields(e.text)
        .filter((field) => !ALLOWED_QUERY_FIELDS.has(field))
        .map((field) => `${e.file} ${e.name}: ${field}`),
    );
    expect(strays).toEqual([]);
  });

  it("names the picked reason reasonKind on both reads, never reasonCode or a note", () => {
    for (const name of ["medicalProfile", "medicalCard"]) {
      const e = getEndpoints.find((x) => x.name === name)!;
      const fields = queryFields(e.text);
      expect(fields).toContain("reasonKind");
      expect(fields).not.toContain("reasonCode");
      expect(fields).not.toContain("reason");
      expect(fields).not.toContain("note");
    }
  });

  it("refuses free text sent as the reason kind (only a listed kind is a reason)", async () => {
    const never = async () => {
      throw new Error("the flag is not asked for an unknown kind");
    };
    expect(await readReasonOutcome("Court order, see email", true, never)).toEqual({
      ok: false,
      refusal: "unknown",
    });
    expect(await readReasonOutcome("Court order, see email", false, never)).toEqual({
      ok: false,
      refusal: "unknown",
    });
  });
});
