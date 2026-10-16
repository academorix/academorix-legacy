import { afterEach, describe, expect, it } from "vitest";

import { restoreAllFakes } from "../../lib/fakes";
import { calendarFetch } from "./config";
import { fakeCalendar } from "./fake-calendar";

describe("fakeCalendar", () => {
  afterEach(restoreAllFakes);

  it("records requests and answers from the recorded provider payloads", async () => {
    const calendar = fakeCalendar();
    const res = await calendarFetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: "x=1",
    });
    expect(((await res.json()) as { access_token: string }).access_token).toContain("fixture");
    calendar.assertSent({ method: "POST", url: "oauth2.googleapis.com" });
    calendar.assertNotSent({ url: "graph.microsoft.com" });
    calendar.assertSentCount(1);
  });

  it("failNext drops one call; fixtures.once scripts a one-shot answer", async () => {
    const calendar = fakeCalendar();
    calendar.failNext("ETIMEDOUT");
    await expect(calendarFetch("https://oauth2.googleapis.com/token")).rejects.toThrow(/ETIMEDOUT/);
    calendar.fixtures.once.push({
      match: "oauth2.googleapis.com",
      respond: () => new Response("{}", { status: 400 }),
    });
    expect((await calendarFetch("https://oauth2.googleapis.com/token")).status).toBe(400);
  });
});
