import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { takeUaePassLogout } from "../uae-pass-session.function";

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
}

describe("takeUaePassLogout", () => {
  it("is null for a session UAE PASS didn't start", () => {
    assert.equal(takeUaePassLogout(true, "https://c.test/sign-in", memory()), null);
  });

  it("answers the logout URL once, then forgets the mark", () => {
    const s = memory();
    s.setItem("academorix.uaepass.session", "1");
    assert.equal(
      takeUaePassLogout(false, "https://c.test/sign-in", s),
      "https://stg-id.uaepass.ae/idshub/logout?redirect_uri=https%3A%2F%2Fc.test%2Fsign-in",
    );
    assert.equal(takeUaePassLogout(false, "https://c.test/sign-in", s), null);
  });
});
