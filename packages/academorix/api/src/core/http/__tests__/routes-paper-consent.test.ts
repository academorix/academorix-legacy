import { describe, expect, it, vi } from "vitest";

import type { AcademorixClient } from "../../client";
import type { HttpRoute, HttpRoutes, RouteContext } from "../routes";
import { OPS_ROUTES } from "../routes-ops";

/*
 * ACA-2584 (CTO ruling, FIG-88): staff put a guardian's signed paper form on file; it is never the
 * guardian's consent. Each route reaches its safety endpoint with the path ids, the idempotency key
 * and its fields only: never a tenant, a scope, a name or a "given by" guardian.
 */

/** A route of the table, or a failed test when it isn't mapped (no non-null assertion). */
function route<K extends keyof AcademorixClient>(table: HttpRoutes, key: K): HttpRoute<K> {
  const r = table[key];
  if (!r) throw new Error(`route ${String(key)} is not mapped`);
  return r;
}

/** The fake context carries only the services these routes call: checked, not cast. */
function isRouteContext(v: unknown): v is RouteContext {
  return typeof v === "object" && v !== null && "enc" in v;
}

function ctx() {
  const safety = {
    recordPaperConsentForm: vi.fn(async () => ({ athleteId: "ath_1", kind: "photo" })),
    paperFormFileUrl: vi.fn(async () => ({ url: "https://scan", expiresAt: "x" })),
  };
  const c: unknown = { enc: { safety }, now: () => 0, tenancyChanged: () => undefined };
  if (!isRouteContext(c)) throw new Error("not a route context");
  return { s: safety, c };
}

describe("paper consent form routes", () => {
  it("put a paper form on file with the scan, the form version and the attestation only", async () => {
    const { s, c } = ctx();
    await route(OPS_ROUTES, "recordPaperConsentForm").impl(c)({
      idempotencyKey: "k1",
      athleteId: "ath_1",
      kind: "photo",
      fileId: "fil_1",
      formTemplateId: "dtp_1",
      formVersion: 3,
      attest: true,
      attestationVersion: "2026-11-28.1",
    });
    expect(s.recordPaperConsentForm).toHaveBeenCalledWith("ath_1", {
      idempotencyKey: "k1",
      kind: "photo",
      fileId: "fil_1",
      formTemplateId: "dtp_1",
      formVersion: 3,
      attest: true,
      attestationVersion: "2026-11-28.1",
    });
  });

  it("sign a scan through safety, by the athlete and the paper form ids", async () => {
    const { s, c } = ctx();
    const out = await route(OPS_ROUTES, "paperFormFileUrl").impl(c)({
      athleteId: "ath_1",
      paperFormId: "cpf_1",
    });
    expect(out.url).toBe("https://scan");
    expect(s.paperFormFileUrl).toHaveBeenCalledWith("ath_1", "cpf_1");
  });

  it("are safety endpoints", () => {
    expect(route(OPS_ROUTES, "recordPaperConsentForm").service).toBe("safety");
    expect(route(OPS_ROUTES, "paperFormFileUrl").service).toBe("safety");
  });
});
