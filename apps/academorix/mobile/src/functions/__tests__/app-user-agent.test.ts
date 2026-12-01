import { describe, expect, it, vi } from "vitest";

import { coarseDeviceName } from "@/src/components/security/device-name";

import { appUserAgent, withUserAgent } from "../app-user-agent.function";

describe("appUserAgent (F15)", () => {
  it("builds the name the server reads as the phone app and the list shows", () => {
    const ua = appUserAgent({
      appVersion: "1.4.0",
      modelName: "iPhone 15",
      osName: "iOS",
      osVersion: "17.4",
    });
    expect(ua).toBe("Academorix/1.4.0 (iPhone 15; iOS 17.4)");
    expect(coarseDeviceName(ua)).toBe("Academorix app on iPhone 15");
  });

  it("leaves out what the device did not tell, and never breaks", () => {
    expect(appUserAgent({})).toBe("Academorix/0");
    expect(appUserAgent({ appVersion: "2.0.0", osName: "Android", osVersion: 14 })).toBe(
      "Academorix/2.0.0 (Android 14)",
    );
    expect(coarseDeviceName(appUserAgent({ appVersion: "2.0.0" }))).toBe("Academorix app");
  });

  it("strips anything that could break a header or hold an identifier", () => {
    const ua = appUserAgent({
      appVersion: "1.0\r\nx-evil: 1",
      modelName: "Phone (A);\n<script>",
      osName: "iOS",
      osVersion: "17.4",
    });
    expect(ua).not.toMatch(/[\r\n<>:]/);
    expect(ua.length).toBeLessThan(100);
  });
});

describe("withUserAgent", () => {
  it("adds the user agent, keeps other headers and respects one already set", async () => {
    const base = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("{}"),
    );
    const f = withUserAgent(base as unknown as typeof fetch, "Academorix/1 (Pixel 8; Android 14)");
    await f("https://api.example/auth/sign-in", { method: "POST", headers: { "x-a": "1" } });
    const sent = new Headers(base.mock.calls[0]?.[1]?.headers);
    expect(sent.get("user-agent")).toBe("Academorix/1 (Pixel 8; Android 14)");
    expect(sent.get("x-a")).toBe("1");
    expect(base.mock.calls[0]?.[1]?.method).toBe("POST");

    await f("https://api.example/x", { headers: { "user-agent": "custom" } });
    expect(new Headers(base.mock.calls[1]?.[1]?.headers).get("user-agent")).toBe("custom");
  });
});
