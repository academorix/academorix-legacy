import { describe, expect, it } from "vitest";

import type { SendOutcome } from "./channels";
import { withFallback } from "./core";

/* Backlog 13.2: WhatsApp → SMS → email, transactional only, first success ends the chain. */
const now = new Date("2026-10-15T10:00:00Z");
const sent: SendOutcome = { status: "sent", providerRef: "p1" };
const bounced: SendOutcome = { status: "bounced", error: "no whatsapp" };

async function run(channel: string, category: string, results: Record<string, SendOutcome>) {
  const dl = { channel, attempts: [] as { at: string; status: string; error?: string }[] };
  const tried: string[] = [];
  const out = await withFallback(dl as never, category, now, async (c) => {
    tried.push(c);
    return results[c] ?? sent;
  });
  return { out, tried, dl };
}

describe("withFallback", () => {
  it("whatsapp bounce falls back to sms, logging the failed hop once", async () => {
    const r = await run("whatsapp", "attendance", { whatsapp: bounced });
    expect(r.tried).toEqual(["whatsapp", "sms"]);
    expect(r.out).toEqual(sent);
    expect(r.dl.attempts).toHaveLength(1);
    expect(r.dl.attempts[0]).toMatchObject({ status: "bounced", error: "whatsapp: no whatsapp" });
  });

  it("sms failing or unconfigured falls through to email", async () => {
    const r = await run("whatsapp", "attendance", {
      whatsapp: { status: "failed", error: "x" },
      sms: { status: "skipped", error: "sms is not set up" },
    });
    expect(r.tried).toEqual(["whatsapp", "sms", "email"]);
    expect(r.dl.attempts).toHaveLength(2);
  });

  it("no fallback for marketing, other channels, or a skipped whatsapp", async () => {
    expect((await run("whatsapp", "marketing", { whatsapp: bounced })).tried).toEqual(["whatsapp"]);
    expect((await run("sms", "attendance", { sms: bounced })).tried).toEqual(["sms"]);
    const skipped: SendOutcome = { status: "skipped", error: "off" };
    expect((await run("whatsapp", "attendance", { whatsapp: skipped })).tried).toEqual([
      "whatsapp",
    ]);
  });
});
