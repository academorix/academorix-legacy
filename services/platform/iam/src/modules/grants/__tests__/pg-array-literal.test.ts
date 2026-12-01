/**
 * ACA-683: iam's escaped array literal (the team_coach_sync previous-coaches list). Pure
 * round-trip: what `pgArrayLiteral` writes, read back with Postgres's own array input rules,
 * gives back exactly the list that went in, whatever characters a stored login holds.
 */
import { describe, expect, it } from "vitest";

import { pgArrayLiteral } from "../actions/pg-array-literal";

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

/** The builder this replaced: neither quoted nor escaped. */
const plain = (xs: readonly string[]) => `{${xs.join(",")}}`;

const PLANTED = 'usr_a"b,c}d\\e f';

describe("iam pgArrayLiteral (team_coach_sync.user_ids)", () => {
  it('a login holding " , } \\ and a space round-trips intact', () => {
    const ids = ["usr_01jq7k2m3n4p5q6r7s8t9v0w1x", PLANTED, " ", ""];
    expect(readPgArray(pgArrayLiteral(ids))).toEqual(ids);
  });

  it("escapes each character the way Postgres reads it back", () => {
    expect(pgArrayLiteral([PLANTED])).toBe('{"usr_a\\"b,c}d\\\\e f"}');
    expect(pgArrayLiteral(['"', "\\", ",", "}", " "])).toBe('{"\\"","\\\\",",","}"," "}');
  });

  it("writes the empty list (an archived team) as {} and one login as one quoted element", () => {
    expect(pgArrayLiteral([])).toBe("{}");
    expect(readPgArray(pgArrayLiteral([]))).toEqual([]);
    expect(pgArrayLiteral(["usr_x"])).toBe('{"usr_x"}');
  });

  it("the unquoted builder it replaced splits or refuses the same list", () => {
    expect(() => readPgArray(plain([PLANTED]))).toThrow("22P02");
    // A login holding a comma became two "previous coaches": the second could be anyone's id.
    expect(readPgArray(plain(["usr_a,usr_other"]))).toEqual(["usr_a", "usr_other"]);
    expect(readPgArray(pgArrayLiteral(["usr_a,usr_other"]))).toEqual(["usr_a,usr_other"]);
  });
});
