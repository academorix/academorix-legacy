import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { BootstrapConfig, MemberConfig } from "@academorix/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { serveBootstrap, serveMember } from "../actions/api.action";
import {
  configAcademy,
  idem,
  operatorAuth,
  servicesDir,
  type ConfigAcademy,
} from "../../../__tests__/test-world";

/*
 * The two endpoints' contract: validation, cache headers (5.3), ETag / 304 (5.1, 5.2), no
 * credentials on the public one (1.2), release policy and maintenance flowing through (1.3–1.5),
 * the member payload for a real academy (2.1, 2.4).
 */

const q = (extra: Record<string, string> = {}) =>
  new URLSearchParams({ platform: "ios", version: "1.4.0", ...extra });
const addr = { address: "203.0.113.50" };

describe("GET /config/bootstrap", () => {
  const op = operatorAuth();

  afterAll(async () => {
    // Leave the global rows permissive / operational for the rest of the suite.
    await config.setReleasePolicy(
      {
        idempotencyKey: idem(),
        reason: "config test: release policy",
        platform: "ios",
        minimumVersion: "0.0.0",
        forceUpdateBelow: "0.0.0",
        updateUrl: null,
      },
      { authData: op },
    );
    await config.setPlatformStatus(
      {
        idempotencyKey: idem(),
        reason: "config test: status change",
        state: "operational",
        message: null,
        until: null,
      },
      { authData: op },
    );
  });

  it("refuses a bad platform or version with invalid_argument", async () => {
    for (const bad of [{ platform: "desktop" }, { version: "latest" }] as Record<
      string,
      string
    >[]) {
      const r = await serveBootstrap(q(bad), addr);
      expect(r.status).toBe(400);
      expect(JSON.parse(r.body!).code).toBe("invalid_argument");
    }
  });

  it("is publicly cacheable for 60 s, carries an ETag and answers 304 on a match", async () => {
    const r = await serveBootstrap(q(), addr);
    expect(r.status).toBe(200);
    expect(r.headers["Cache-Control"]).toBe("public, max-age=60");
    const etag = r.headers["ETag"]!;
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    const body = JSON.parse(r.body!) as BootstrapConfig;
    expect(body.status.state).toBe("operational");
    expect(body.releases.map((x) => x.platform)).toEqual(["ios", "android", "web"]);
    expect(body.locales).toEqual({ codes: ["en", "ar", "ru"], default: "en" });
    expect(body.updateDecision).toBe("none");
    const again = await serveBootstrap(q(), { ...addr, ifNoneMatch: etag });
    expect(again).toMatchObject({ status: 304, body: null });
    expect(again.headers["ETag"]).toBe(etag);
  });

  it("never reads a credential: the handler has no auth input (1.2)", () => {
    const src = readFileSync(
      join(
        servicesDir(),
        "platform",
        "config",
        "src",
        "modules",
        "config",
        "actions",
        "api.action.ts",
      ),
      "utf8",
    );
    const handler = src.slice(
      src.indexOf("export const bootstrap"),
      src.indexOf("export const myConfig"),
    );
    expect(handler).not.toMatch(/getAuthData|authorization|cookie/i);
    expect(handler).toMatch(/auth: false/);
  });

  it("release policy drives the update decision per build (1.4, 1.5)", async () => {
    await config.setReleasePolicy(
      {
        idempotencyKey: idem(),
        reason: "config test: release policy",
        platform: "ios",
        minimumVersion: "1.5.0",
        forceUpdateBelow: "1.2.0",
        updateUrl: "https://apps.apple.com/app/academorix",
      },
      { authData: op },
    );
    const decide = async (version: string) =>
      (JSON.parse((await serveBootstrap(q({ version }), addr)).body!) as BootstrapConfig)
        .updateDecision;
    expect(await decide("1.1.9")).toBe("force");
    expect(await decide("1.4.0")).toBe("notice");
    expect(await decide("1.5.0")).toBe("none");
    const web = JSON.parse(
      (await serveBootstrap(q({ platform: "web" }), addr)).body!,
    ) as BootstrapConfig;
    expect(web.updateDecision).toBe("none");
  });

  it("maintenance flows through with its message (1.3)", async () => {
    const before = await serveBootstrap(q(), addr);
    await config.setPlatformStatus(
      {
        idempotencyKey: idem(),
        reason: "config test: status change",
        state: "maintenance",
        message: "Back at 06:00",
        until: "2026-10-05T06:00:00Z",
      },
      { authData: op },
    );
    const r = await serveBootstrap(q(), { ...addr, ifNoneMatch: before.headers["ETag"] });
    expect(r.status).toBe(200);
    expect((JSON.parse(r.body!) as BootstrapConfig).status).toEqual({
      state: "maintenance",
      message: "Back at 06:00",
      until: "2026-10-05T06:00:00.000Z",
    });
  });

  it("operator endpoints validate input", async () => {
    await expect(
      config.setReleasePolicy(
        {
          idempotencyKey: idem(),
          reason: "config test: release policy",
          platform: "ios",
          minimumVersion: "x",
          forceUpdateBelow: "1",
          updateUrl: null,
        },
        { authData: op },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      config.setPlatformStatus(
        {
          idempotencyKey: idem(),
          reason: "config test: status change",
          state: "operational",
          message: null,
          until: "soon",
        },
        { authData: op },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("GET /me/config", () => {
  let A: ConfigAcademy;
  beforeAll(async () => {
    A = await configAcademy("cfme");
  });

  it("is private, not cacheable by intermediaries, and ETag-validated (5.3)", async () => {
    const r = await serveMember(A.parent, undefined);
    expect(r.status).toBe(200);
    expect(r.headers["Cache-Control"]).toBe("private, no-store");
    expect((await serveMember(A.parent, r.headers["ETag"])).status).toBe(304);
  });

  it("composes the academy from its owners for any member (2.1)", async () => {
    const m = JSON.parse((await serveMember(A.parent, undefined)).body!) as MemberConfig;
    expect(m.academy).toMatchObject({ status: "ok", id: A.tenantId, branding: { slug: A.slug } });
    expect(m.plan).toMatchObject({
      status: "ok",
      plan: "pro",
      planStatus: "trialing",
      readOnly: false,
    });
    expect(m.payments).toMatchObject({ status: "ok", connect: "none", currencies: ["AED"] });
    expect(m.payments.methods).toEqual(expect.arrayContaining(["desk", "wallet"]));
    expect(m.locale).toMatchObject({ status: "ok", default: "ar" });
    expect(m.modules.status).toBe("ok");
    expect(m.modules.capabilities).toContain("academyBranding");
  });
});
