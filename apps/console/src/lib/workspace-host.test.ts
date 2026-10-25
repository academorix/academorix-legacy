import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  afterSignInUrl,
  customDomainFromLocation,
  movedWorkspaceUrl,
  workspaceFromLocation,
} from "./workspace-host";

/* Rows 20.15 / 20.27 / 20.37, ADR 0014: one-level workspace hosts and custom-domain hints. */

describe("workspaceFromLocation", () => {
  it("reads one label under the apex, never a reserved or nested one", () => {
    assert.equal(workspaceFromLocation("kouta.academorix.com", "", "academorix.com"), "kouta");
    assert.equal(workspaceFromLocation("Kouta.academorix.com:443", "", "academorix.com"), "kouta");
    for (const h of ["app.academorix.com", "auth.academorix.com", "a.b.academorix.com"])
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

  it("hints a well-formed 3-character slug (staging's `ace`), but not 2 or a reserved one", () => {
    assert.equal(workspaceFromLocation("localhost", "?workspace=ace", "academorix.com"), "ace");
    assert.equal(workspaceFromLocation("localhost", "?workspace=ab", "academorix.com"), null);
    assert.equal(workspaceFromLocation("localhost", "?workspace=api", "academorix.com"), null);
  });
});

describe("afterSignInUrl", () => {
  it("leaves the sign-in host for app. (or the hinted academy); elsewhere stays put", () => {
    assert.equal(
      afterSignInUrl("/teams", "auth.academorix.com"),
      "https://app.academorix.com/teams",
    );
    assert.equal(afterSignInUrl("/teams", "app.academorix.com"), null);
    assert.equal(afterSignInUrl("/", "localhost"), null);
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
      "app.academorix.com",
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
    assert.equal(movedWorkspaceUrl("https://app.academorix.com/", "elite", "academorix.com"), null);
    assert.equal(movedWorkspaceUrl("https://portal.elitefc.ae/", "elite", "academorix.com"), null);
    assert.equal(
      movedWorkspaceUrl("https://old-name.academorix.com/", "admin", "academorix.com"),
      null,
    );
  });
});
