import { describe, expect, it } from "vitest";

import { threadMatches } from "../thread-search.function";

const t = { subject: "Kit order", members: [{ name: "Amal Haddad" }] } as never;

describe("threadMatches", () => {
  it("matches subject and member names, case-insensitively", () => {
    expect(threadMatches(t, "kit")).toBe(true);
    expect(threadMatches(t, "haddad")).toBe(true);
    expect(threadMatches(t, "zzz")).toBe(false);
  });
});
