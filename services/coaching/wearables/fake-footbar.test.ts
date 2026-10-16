import { afterEach, describe, expect, it } from "vitest";

import { restoreAllFakes } from "../../lib/fakes";
import { footbarFetch } from "./config";
import { fakeFootbarProvider } from "./fake-footbar";

describe("fakeFootbarProvider", () => {
  afterEach(restoreAllFakes);

  it("records requests and answers from the recorded fixtures", async () => {
    const footbar = fakeFootbarProvider();
    const res = await footbarFetch("https://footbar.example/v1/session/list/");
    expect(res.status).toBe(200);
    footbar.assertSent({ method: "GET", url: "/v1/session/list/" });
    footbar.assertNotSent({ url: "/v1/session/detail/" });
    footbar.assertSentCount(1);
  });

  it("failNext drops the next connection, once", async () => {
    const footbar = fakeFootbarProvider();
    footbar.failNext("ECONNRESET", { url: "/oauth/token/" });
    await expect(footbarFetch("https://footbar.example/oauth/token/")).rejects.toThrow(
      /ECONNRESET/,
    );
    const ok = await footbarFetch("https://footbar.example/oauth/token/", {
      method: "POST",
      body: "grant_type=authorization_code",
    });
    expect(ok.status).toBe(200);
  });

  it("restoreAllFakes clears the fetch override", async () => {
    fakeFootbarProvider();
    restoreAllFakes();
    // No override and not a preview: the real fetch is used — a URL that cannot resolve rejects.
    await expect(footbarFetch("http://localhost:1/never")).rejects.toThrow();
  });
});
