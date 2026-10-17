import { describe, expect, it } from "vitest";

import { customDomainFromLocation, workspaceFromLocation } from "./workspace-host";

/* Rows 20.15 / 20.27, ADR 0014: one-level workspace hosts and custom-domain hints. */

describe("workspaceFromLocation", () => {
  it("reads one label under the apex, never a reserved or nested one", () => {
    expect(workspaceFromLocation("kouta.academorix.com", "", "academorix.com")).toBe("kouta");
    expect(workspaceFromLocation("Kouta.academorix.com:443", "", "academorix.com")).toBe("kouta");
    for (const h of ["app.academorix.com", "auth.academorix.com", "a.b.academorix.com"])
      expect(workspaceFromLocation(h, "", "academorix.com")).toBeNull();
    expect(workspaceFromLocation("kouta-sandbox.academorix.com", "", "academorix.com")).toBeNull();
  });

  it("falls back to ?workspace=, and offers no hosts without an apex", () => {
    expect(workspaceFromLocation("localhost:3200", "?workspace=elite", "academorix.com")).toBe(
      "elite",
    );
    expect(workspaceFromLocation("kouta.academorix.com", "", "")).toBeNull();
    expect(workspaceFromLocation("x", "?workspace=admin", "")).toBeNull();
  });
});

describe("customDomainFromLocation", () => {
  it("is the host only when it isn't ours or local", () => {
    expect(customDomainFromLocation("Portal.EliteFC.ae")).toBe("portal.elitefc.ae");
    expect(customDomainFromLocation("academy.figentra.com:443")).toBe("academy.figentra.com");
    for (const h of [
      "app.academorix.com",
      "academorix.com",
      "staging.console.academorix.com",
      "academorix-console.x.workers.dev",
      "localhost:3200",
      "127.0.0.1:3200",
      "[::1]:3200",
    ])
      expect(customDomainFromLocation(h)).toBeNull();
  });
});
