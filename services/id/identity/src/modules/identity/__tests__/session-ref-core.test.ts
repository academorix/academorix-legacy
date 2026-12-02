import { describe, expect, it } from "vitest";

import { openSessionRefWith, sealSessionRefWith } from "../actions/session-ref-core";

/* ACA-2952 trace leak lane 1: AuthData carries the session as an opaque handle, never the row id. */
describe("the session handle", () => {
  const key = "a-test-secret-not-a-real-one";

  it("seals a session id into an opaque handle that is the same for every request of it", () => {
    const one = sealSessionRefWith(key, "ses_row_id_1");
    expect(one).toMatch(/^sr1\.[A-Za-z0-9_-]+$/);
    expect(one).not.toContain("ses_row_id_1");
    expect(sealSessionRefWith(key, "ses_row_id_1")).toBe(one);
    expect(sealSessionRefWith(key, "ses_row_id_2")).not.toBe(one);
  });

  it("opens back to the session id under the same secret only", () => {
    const ref = sealSessionRefWith(key, "ses_row_id_1");
    expect(openSessionRefWith(key, ref)).toBe("ses_row_id_1");
    expect(openSessionRefWith("another-secret-entirely", ref)).toBeNull();
  });

  it("no session, a made-up, tampered or foreign handle opens to nothing", () => {
    expect(sealSessionRefWith(key, null)).toBeNull();
    expect(sealSessionRefWith(key, "")).toBeNull();
    expect(openSessionRefWith(key, null)).toBeNull();
    expect(openSessionRefWith(key, "ses_row_id_1")).toBeNull();
    expect(openSessionRefWith(key, "sr1.AAAA")).toBeNull();
    const ref = sealSessionRefWith(key, "ses_row_id_1") as string;
    const flipped = ref.slice(0, -2) + (ref.endsWith("A") ? "BB" : "AA");
    expect(openSessionRefWith(key, flipped)).toBeNull();
  });
});
