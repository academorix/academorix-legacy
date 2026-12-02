import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  afterSignInUrl,
  consoleSignInUrl,
  customDomainFromLocation,
  movedWorkspaceUrl,
  workspaceAddressForms,
  workspaceFromLocation,
} from "../workspace-host.function";

/* Rows 20.15 / 20.27 / 20.37, ADR 0014: one-level workspace hosts and custom-domain hints. */

describe("workspaceFromLocation", () => {
  it("reads one label under the apex, never a reserved or nested one", () => {
    assert.equal(workspaceFromLocation("kouta.academorix.com", "", "academorix.com"), "kouta");
    assert.equal(workspaceFromLocation("Kouta.academorix.com:443", "", "academorix.com"), "kouta");
    for (const h of [
      "console.academorix.com",
      "app.academorix.com",
      "auth.academorix.com",
      "a.b.academorix.com",
    ])
      assert.equal(workspaceFromLocation(h, "", "academorix.com"), null);
    assert.equal(workspaceFromLocation("kouta-sandbox.academorix.com", "", "academorix.com"), null);
  });

  it("falls back to ?workspace=, and offers no hosts without an apex", () => {
    assert.equal(
      workspaceFromLocation("localhost:3200", "?workspace=elite", "academorix.com"),
      "elite",
    );
    assert.equal(workspaceFromLocation("kouta.academorix.com", "", ""), null);
    assert.equal(workspaceFromLocation("x", "?workspace=admin", ""), null);
  });
});

describe("consoleSignInUrl", () => {
  it("is the sign-in page on console.<apex>, or this host's own without workspace hosts", () => {
    assert.equal(consoleSignInUrl("academorix.com"), "https://console.academorix.com/sign-in");
    assert.equal(
      consoleSignInUrl("academorix.online"),
      "https://console.academorix.online/sign-in",
    );
    assert.equal(consoleSignInUrl(""), "/sign-in");
  });
});

describe("afterSignInUrl", () => {
  it("leaves the sign-in host for console. (or the hinted academy); elsewhere stays put", () => {
    assert.equal(
      afterSignInUrl("/teams", "auth.academorix.com"),
      "https://console.academorix.com/teams",
    );
    assert.equal(afterSignInUrl("/teams", "console.academorix.com"), null);
    assert.equal(afterSignInUrl("/", "localhost"), null);
  });

  it("stays on the sign-in host for the account page (ACA-2852)", () => {
    assert.equal(afterSignInUrl("/account", "auth.academorix.com"), null);
    assert.equal(afterSignInUrl("/account?uaepass=linked", "auth.academorix.com"), null);
  });

  it("stays on the sign-in host for a custom domain's hand-off", () => {
    assert.equal(
      afterSignInUrl("/custom-host?return=portal.example.com&state=s", "auth.academorix.com"),
      null,
    );
  });
});

describe("customDomainFromLocation", () => {
  it("is the host only when it isn't ours or local", () => {
    assert.equal(customDomainFromLocation("Portal.EliteFC.ae"), "portal.elitefc.ae");
    assert.equal(customDomainFromLocation("academy.figentra.com:443"), "academy.figentra.com");
    for (const h of [
      "console.academorix.com",
      "academorix.com",
      "staging.console.academorix.com",
      "academorix-console.x.workers.dev",
      "localhost:3200",
      "127.0.0.1:3200",
      "[::1]:3200",
    ])
      assert.equal(customDomainFromLocation(h), null);
  });
});

describe("movedWorkspaceUrl", () => {
  it("moves an old workspace host or ?workspace= to the academy's current slug", () => {
    assert.equal(
      movedWorkspaceUrl(
        "https://old-name.academorix.com/teams?tab=2",
        "new-name",
        "academorix.com",
      ),
      "https://new-name.academorix.com/teams?tab=2",
    );
    assert.equal(
      movedWorkspaceUrl(
        "https://auth.academorix.com/sign-in?workspace=old-name&next=%2F",
        "new-name",
        "academorix.com",
      ),
      "https://auth.academorix.com/sign-in?workspace=new-name&next=%2F",
    );
  });

  it("stays put on the current slug, without a hint, or for an invalid answer", () => {
    assert.equal(
      movedWorkspaceUrl("https://elite.academorix.com/", "elite", "academorix.com"),
      null,
    );
    assert.equal(
      movedWorkspaceUrl("https://console.academorix.com/", "elite", "academorix.com"),
      null,
    );
    assert.equal(movedWorkspaceUrl("https://portal.elitefc.ae/", "elite", "academorix.com"), null);
    assert.equal(
      movedWorkspaceUrl("https://old-name.academorix.com/", "admin", "academorix.com"),
      null,
    );
  });
});

describe("workspaceAddressForms (ACA-2155)", () => {
  it("is the production-style subdomain where the environment has workspace hosts", () => {
    const f = workspaceAddressForms("elite", "https://console.academorix.com", "academorix.com");
    assert.deepEqual(f.current, {
      url: "https://elite.academorix.com",
      label: "elite.academorix.com",
    });
    assert.equal(f.subdomain, true);
    assert.equal(f.production, "elite.academorix.com");
  });

  it("uses this console with ?workspace= where it has none (staging), naming the production form", () => {
    const f = workspaceAddressForms("elite", "https://staging.console.academorix.com", "");
    assert.deepEqual(f.current, {
      url: "https://staging.console.academorix.com/?workspace=elite",
      label: "staging.console.academorix.com/?workspace=elite",
    });
    assert.equal(f.subdomain, false);
    assert.equal(f.production, "elite.academorix.com");
  });

  it("follows a build's own apex (staging-aws on academorix.online)", () => {
    const f = workspaceAddressForms(
      "elite",
      "https://console.academorix.online",
      "academorix.online",
    );
    assert.equal(f.current.label, "elite.academorix.online");
    assert.equal(f.subdomain, true);
  });
});
