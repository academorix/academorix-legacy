import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SAME_ORIGIN_API_PREFIX } from "@academorix/api/http/web";

import { API_PREFIX } from "../../worker/custom-host";
import {
  afterSignInUrl,
  CONSOLE_APEX,
  consoleSignInUrl,
  customDomainFromLocation,
  movedWorkspaceUrl,
  workspaceAddressForms,
  workspaceFromLocation,
} from "../workspace-host.function";

/* Rows 20.15 / 20.27 / 20.37, ADR 0014: one-level workspace hosts and custom-domain hints. */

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

/*
 * The host rules themselves moved to @academorix/tenancy (ACA-2653 R1) with their tests; the console's
 * wrappers bind this build's apex (a node test has no Vite env, so the production apex) and must agree
 * with the Worker on the same-origin API prefix.
 */
describe("the console's bindings of the shared host rules", () => {
  it("read the host under this build's apex", () => {
    // The build's apex is "" where the environment has no workspace hosts (staging, workers.dev).
    const kouta = CONSOLE_APEX ? "kouta" : null;
    assert.equal(workspaceFromLocation(`kouta.${CONSOLE_APEX}`, ""), kouta);
    assert.equal(
      movedWorkspaceUrl(`https://old-name.${CONSOLE_APEX}/teams`, "new-name"),
      CONSOLE_APEX ? `https://new-name.${CONSOLE_APEX}/teams` : null,
    );
    assert.equal(workspaceAddressForms("elite").production, "elite.academorix.com");
  });

  it("calls the API under the prefix the Worker proxies", () => {
    assert.equal(API_PREFIX, SAME_ORIGIN_API_PREFIX);
  });
});
