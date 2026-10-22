import { describe, expect, it } from "vitest";

import { uaePassLogoutUrl } from "./uae-pass";

describe("uaePassLogoutUrl", () => {
  it("uses the environment's host and encodes the return address", () => {
    expect(uaePassLogoutUrl(true, "https://console.test/sign-in?x=1")).toBe(
      "https://id.uaepass.ae/idshub/logout?redirect_uri=https%3A%2F%2Fconsole.test%2Fsign-in%3Fx%3D1",
    );
    expect(uaePassLogoutUrl(false, "https://c.test/")).toMatch(/^https:\/\/stg-id\.uaepass\.ae\//);
  });
});
