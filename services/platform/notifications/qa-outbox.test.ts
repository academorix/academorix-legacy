import { describe, expect, it } from "vitest";

import { sendEmail } from "./channels";
import { getOrm } from "./orm";
import { isQaAddress, isStoreOnlyAddress, linksOf, outboxAllowed, qaOutbox } from "./qa-outbox";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("staging QA outbox", () => {
  it("knows the QA addresses and never runs in production", () => {
    expect(isQaAddress("Sara@QA.academorix.test")).toBe(true);
    expect(isQaAddress("delivered@resend.dev")).toBe(true);
    expect(isQaAddress("reem@elite.academy")).toBe(false);
    expect(isQaAddress("x@notqa.academorix.test")).toBe(false);
    expect(isStoreOnlyAddress("a@qa.academorix.test")).toBe(true);
    expect(isStoreOnlyAddress("delivered@resend.dev")).toBe(false);
    expect(outboxAllowed({ name: "prod", type: "production", cloud: "gcp" })).toBe(false);
    expect(outboxAllowed({ name: "staging", type: "production", cloud: "gcp" })).toBe(true);
  });

  it("collects every link of the HTML body once, entities decoded", () => {
    expect(
      linksOf(
        `<a href="https://auth.x/verify?token=1&amp;cb=2">v</a> <a href='https://x/a'>a</a>` +
          `<a href="https://x/a">again</a><a href="mailto:hi@x">m</a>`,
      ),
    ).toEqual(["https://auth.x/verify?token=1&cb=2", "https://x/a"]);
  });

  it("stores a QA email instead of sending it, and the endpoint needs the seed key", async () => {
    const to = `qa-${Date.now()}@qa.academorix.test`;
    const r = await sendEmail({
      to,
      subject: "Verify your email",
      html: `<a href="https://auth.academorix.test/verify?t=abc">Verify</a>`,
      text: "Verify: https://auth.academorix.test/verify?t=abc",
      idempotencyKey: `k-${to}`,
    });
    expect(r).toEqual({ status: "skipped", error: "qa outbox address" });
    const rows = await (
      await getOrm()
    ).em
      .fork()
      .getConnection()
      .execute<{ links: string[] }[]>(`SELECT links FROM qa_outbox WHERE recipient = ?`, [to]);
    expect(rows.map((x) => x.links)).toEqual([["https://auth.academorix.test/verify?t=abc"]]);
    // No SeedKey under `encore test`: refused as if the path did not exist.
    expect(await code(qaOutbox({ email: to }))).toBe("not_found");
    expect(await code(qaOutbox({ email: to, seedKey: "x".repeat(40) }))).toBe("not_found");
  });
});
