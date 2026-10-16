import assert from "node:assert/strict";
import { describe, it } from "node:test";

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
    assert.equal(e.user, undefined);
    assert.deepEqual(e.request, { url: "https://console.example/athletes/ath_1" });
  });
});
