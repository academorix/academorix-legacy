import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The domain mail reports only the addresses a send really reached. The notifications endpoint
 * answers a status ("sent" | "failed" | "bounced" | "skipped") and does not throw for the last
 * three, so the callers' "none sent" guard (emailDomainSteps) and the live notice read this list.
 */

const sends: { to: string }[] = [];
const statusFor = new Map<string, "sent" | "failed" | "bounced" | "skipped" | "throws">();

vi.mock("~encore/clients", () => ({
  identity: { userDirectory: async () => ({ users: [] }) },
  iam: { permissionHolders: async () => ({ holders: [] }) },
  notifications: {
    sendTransactionalEmail: async (req: { to: string }) => {
      sends.push({ to: req.to });
      const s = statusFor.get(req.to) ?? "sent";
      if (s === "throws") throw new Error("rpc down");
      return { status: s };
    },
  },
}));
vi.mock("../../../database/orm", () => ({ getOrm: async () => ({}) }));
vi.mock("@academorix/db", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@academorix/db")),
  withGlobal: async () => null,
}));
vi.mock("@academorix/emails", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@academorix/emails")),
  renderEmail: async () => ({ subject: "s", html: "<p>h</p>", text: "t" }),
}));
vi.mock("../../../../../../lib/env-config", () => ({
  envConfig: () => ({ consoleUrl: "https://console.test" }),
}));

import { mailDomainNotice } from "../services/domain-notices";

const facts = {
  hostname: "club.example.org",
  purpose: "console" as const,
  records: [{ type: "TXT" as const, name: "_academorix.club.example.org", value: "v" }],
};

beforeEach(() => {
  sends.length = 0;
  statusFor.clear();
});

describe("domain mail delivery report", () => {
  it("lists an address the send reached", async () => {
    const sent = await mailDomainNotice(
      "steps",
      "ten_x",
      facts,
      { emails: ["a@example.org"] },
      "steps:1",
    );
    expect(sent).toEqual(["a@example.org"]);
  });

  it("does not list an address whose send answered failed or bounced", async () => {
    statusFor.set("failed@example.org", "failed");
    statusFor.set("bounced@example.org", "bounced");
    const sent = await mailDomainNotice(
      "live",
      "ten_x",
      facts,
      { emails: ["failed@example.org", "bounced@example.org"] },
      "live:1",
    );
    expect(sends).toHaveLength(2);
    expect(sent).toEqual([]);
  });

  it("lists an address whose send was skipped on purpose (demo address, no provider locally)", async () => {
    statusFor.set("skipped@example.org", "skipped");
    const sent = await mailDomainNotice(
      "live",
      "ten_x",
      facts,
      { emails: ["skipped@example.org"] },
      "live:2",
    );
    expect(sent).toEqual(["skipped@example.org"]);
  });

  it("lists only the addresses that went out when the answers differ, and never throws", async () => {
    statusFor.set("bad@example.org", "failed");
    statusFor.set("down@example.org", "throws");
    const sent = await mailDomainNotice(
      "attention",
      "ten_x",
      facts,
      { emails: ["good@example.org", "bad@example.org", "down@example.org"] },
      "attention:1:2026-11-19",
    );
    expect(sent).toEqual(["good@example.org"]);
  });
});
