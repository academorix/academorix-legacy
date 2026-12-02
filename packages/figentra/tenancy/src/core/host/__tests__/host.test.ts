import { describe, expect, it } from "vitest";

import { hostTenantHint, setHostAcademy } from "../tenant-hint";
import {
  movedWorkspaceUrl,
  PRODUCTION_WORKSPACE_APEX,
  resolveWorkspaceApex,
  workspaceAddress,
  workspaceAddressForms,
  workspaceFromLocation,
  workspaceHostOf,
} from "../workspace-host";

/* Rows 20.15 / 20.27 / 20.37, ADR 0014: one-level workspace hosts and the tab's academy hint (ACA-2653 R1). */

describe("workspaceFromLocation", () => {
  it("reads one label under the apex, never a reserved or nested one", () => {
    expect(workspaceFromLocation("kouta.academorix.com", "", "academorix.com")).toBe("kouta");
    expect(workspaceFromLocation("Kouta.academorix.com:443", "", "academorix.com")).toBe("kouta");
    for (const h of [
      "console.academorix.com",
      "app.academorix.com",
      "auth.academorix.com",
      "a.b.academorix.com",
    ])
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

describe("movedWorkspaceUrl", () => {
  it("moves an old workspace host or ?workspace= to the academy's current slug", () => {
    expect(
      movedWorkspaceUrl(
        "https://old-name.academorix.com/teams?tab=2",
        "new-name",
        "academorix.com",
      ),
    ).toBe("https://new-name.academorix.com/teams?tab=2");
    expect(
      movedWorkspaceUrl(
        "https://auth.academorix.com/sign-in?workspace=old-name&next=%2F",
        "new-name",
        "academorix.com",
      ),
    ).toBe("https://auth.academorix.com/sign-in?workspace=new-name&next=%2F");
  });

  it("stays put on the current slug, without a hint, or for an invalid answer", () => {
    expect(
      movedWorkspaceUrl("https://elite.academorix.com/", "elite", "academorix.com"),
    ).toBeNull();
    expect(
      movedWorkspaceUrl("https://console.academorix.com/", "elite", "academorix.com"),
    ).toBeNull();
    expect(movedWorkspaceUrl("https://portal.elitefc.ae/", "elite", "academorix.com")).toBeNull();
    expect(
      movedWorkspaceUrl("https://old-name.academorix.com/", "admin", "academorix.com"),
    ).toBeNull();
  });
});

describe("workspaceAddressForms (ACA-2155)", () => {
  it("is the production-style subdomain where the environment has workspace hosts", () => {
    const f = workspaceAddressForms("elite", "academorix.com", "https://console.academorix.com");
    expect(f.current).toEqual({
      url: "https://elite.academorix.com",
      label: "elite.academorix.com",
    });
    expect(f.subdomain).toBe(true);
    expect(f.production).toBe("elite.academorix.com");
  });

  it("uses this console with ?workspace= where it has none (staging), naming the production form", () => {
    const f = workspaceAddressForms("elite", "", "https://staging.console.academorix.com");
    expect(f.current).toEqual({
      url: "https://staging.console.academorix.com/?workspace=elite",
      label: "staging.console.academorix.com/?workspace=elite",
    });
    expect(f.subdomain).toBe(false);
    expect(f.production).toBe("elite.academorix.com");
  });

  it("has no workspace host without an apex", () => {
    expect(workspaceHostOf("elite", "academorix.com")).toBe("elite.academorix.com");
    expect(workspaceHostOf("elite", "")).toBeNull();
    expect(workspaceAddress("elite", "academorix.online", "https://x").label).toBe(
      "elite.academorix.online",
    );
  });
});

describe("resolveWorkspaceApex", () => {
  it("is the environment's apex, lower-cased, unless the build names its own", () => {
    expect(resolveWorkspaceApex(undefined)).toBe(PRODUCTION_WORKSPACE_APEX);
    expect(resolveWorkspaceApex({ VITE_APP_ENV: "production" })).toBe("academorix.com");
    expect(resolveWorkspaceApex({ VITE_APP_ENV: "staging" })).toBe("");
    expect(
      resolveWorkspaceApex({ VITE_APP_ENV: "staging", VITE_CONSOLE_APEX: " Academorix.Online " }),
    ).toBe("academorix.online");
  });

  it("treats a set but empty apex as no workspace hosts (workers.dev builds)", () => {
    expect(resolveWorkspaceApex({ VITE_APP_ENV: "production", VITE_CONSOLE_APEX: "" })).toBe("");
  });
});

describe("hostTenantHint", () => {
  it("holds this tab's academy until the Bootstrap Config names another", () => {
    expect(hostTenantHint()).toBeNull();
    setHostAcademy("ten_elite");
    expect(hostTenantHint()).toBe("ten_elite");
    setHostAcademy(null);
    expect(hostTenantHint()).toBeNull();
  });
});
