import { describe, expect, it } from "vitest";

import { scrubEvent } from "./error-reporting";

describe("scrubEvent", () => {
  it("removes user, cookies, headers, body and the query string", () => {
    const e = scrubEvent({
      type: undefined,
      user: { email: "a@b.c", ip_address: "1.2.3.4" },
      request: {
        url: "https://console.example/athletes/ath_1?name=Sam#x",
        cookies: { s: "1" },
        headers: { cookie: "s=1" },
        data: "{}",
        query_string: "name=Sam",
      },
    });
    expect(e.user).toBeUndefined();
    expect(e.request).toEqual({ url: "https://console.example/athletes/ath_1" });
  });
});
