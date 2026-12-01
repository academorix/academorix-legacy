/**
 * ACA-683: community's escaped array literal (the post_versions tagged-athletes insert). Pure
 * round-trip: what `pgArrayLiteral` writes, read back with Postgres's own array input rules,
 * gives back exactly the list that went in, whatever characters a stored tag holds.
 */
import { describe, expect, it } from "vitest";

import { pgArrayLiteral } from "../modules/feed/services/pg-array-literal";

/**
 * Read a one-dimensional Postgres text[] literal the way Postgres's array input does: `{}` is
 * empty; a quoted element ends at an unescaped `"` and `\x` stands for `x`; an unquoted element
 * runs to the next `,` or `}`, trimmed. Anything else is refused, as Postgres would (22P02).
 */
function readPgArray(literal: string): string[] {
  if (!literal.startsWith("{") || !literal.endsWith("}")) throw new Error("22P02");
  const body = literal.slice(1, -1);
  if (body === "") return [];
  const out: string[] = [];
  let i = 0;
  for (;;) {
    let el = "";
    if (body[i] === '"') {
      i++;
      while (i < body.length && body[i] !== '"') {
        if (body[i] === "\\") i++;
        if (i >= body.length) throw new Error("22P02");
        el += body[i++];
      }
      if (body[i] !== '"') throw new Error("22P02");
      i++;
    } else {
      while (i < body.length && body[i] !== ",") {
        if ('{}"\\'.includes(body[i]!)) throw new Error("22P02");
        el += body[i++];
      }
      el = el.trim();
    }
    out.push(el);
    if (i === body.length) return out;
    if (body[i] !== ",") throw new Error("22P02");
    i++;
  }
}

/** The builder this replaced: quoted but not escaped. */
const quotedOnly = (xs: readonly string[]) => `{${xs.map((t) => `"${t}"`).join(",")}}`;

const PLANTED = 'ath_a"b,c}d\\e f';

describe("community pgArrayLiteral (post_versions.tagged_athlete_ids)", () => {
  it('a tag holding " , } \\ and a space round-trips intact', () => {
    const tags = ["ath_01jq7k2m3n4p5q6r7s8t9v0w1x", PLANTED, " ", ""];
    expect(readPgArray(pgArrayLiteral(tags))).toEqual(tags);
  });

  it("escapes each character the way Postgres reads it back", () => {
    expect(pgArrayLiteral([PLANTED])).toBe('{"ath_a\\"b,c}d\\\\e f"}');
    expect(pgArrayLiteral(['"', "\\", ",", "}", " "])).toBe('{"\\"","\\\\",",","}"," "}');
  });

  it("writes the empty list as {} and one tag as one quoted element", () => {
    expect(pgArrayLiteral([])).toBe("{}");
    expect(readPgArray(pgArrayLiteral([]))).toEqual([]);
    expect(pgArrayLiteral(["ath_x"])).toBe('{"ath_x"}');
  });

  it("the quoted-only builder it replaced breaks on the same tag", () => {
    expect(() => readPgArray(quotedOnly([PLANTED]))).toThrow("22P02");
    // A tag that closes its own quote smuggles in a second element.
    expect(readPgArray(quotedOnly(['ath_a","ath_forged']))).toEqual(["ath_a", "ath_forged"]);
    expect(readPgArray(pgArrayLiteral(['ath_a","ath_forged']))).toEqual(['ath_a","ath_forged']);
  });
});
