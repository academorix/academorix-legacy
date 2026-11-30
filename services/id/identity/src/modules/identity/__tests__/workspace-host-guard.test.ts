import { describe, expect, it } from "vitest";

import {
  hostNeed,
  workspaceHostRefusal,
  workspaceHostRulesFor,
} from "../services/workspace-host-guard.service";

/*
 * ACA-952 (PL-2): the positive rule. A host the wildcard trusted origins admit may be an Origin or a
 * return address of sign-in only when it is one of the environment's own hosts or a slug tenancy
 * confirms; a reserved word never asks.
 */

const PRODUCTION = workspaceHostRulesFor(
  [
    "https://*.academorix.com",
    "https://console.academorix.com",
    "https://*.console.academorix.com",
    "https://ops.academorix.com",
  ],
  ["auth.academorix.com", "api.academorix.com", "academorix.com"],
);

const heldBy =
  (...slugs: string[]) =>
  async (slug: string) =>
    slugs.includes(slug);

describe("workspace host guard (ACA-952)", () => {
  it("own hosts and hosts outside every wildcard are not judged", () => {
    for (const h of [
      "console.academorix.com",
      "auth.academorix.com",
      "ops.academorix.com",
      "academorix.com",
      "localhost",
      "academorix-console-dev.example.workers.dev",
    ])
      expect(hostNeed(h, PRODUCTION)).toEqual({ kind: "free" });
  });

  it("reserved hosts and deeper labels are refused without a lookup", () => {
    for (const h of [
      "send.academorix.com",
      "bounce.academorix.com",
      "preview.academorix.com",
      "staging.academorix.com",
      "turbo.academorix.com",
      "a.b.academorix.com",
      "falcons.sites.academorix.com",
    ])
      expect(hostNeed(h, PRODUCTION)).toEqual({ kind: "refuse" });
  });

  it("one label under a wildcard is a slug to confirm, under the longest suffix", () => {
    expect(hostNeed("elite.academorix.com", PRODUCTION)).toEqual({ kind: "slug", slug: "elite" });
    expect(hostNeed("Elite.Console.Academorix.com:443", PRODUCTION)).toEqual({
      kind: "slug",
      slug: "elite",
    });
  });

  it("an Origin or return address on an unheld slug is refused; a held one passes", async () => {
    const held = heldBy("elite");
    expect(
      await workspaceHostRefusal({ origin: "https://elite.academorix.com" }, PRODUCTION, held),
    ).toBeNull();
    expect(
      await workspaceHostRefusal({ origin: "https://nobody.academorix.com" }, PRODUCTION, held),
    ).toBe("origin");
    expect(
      await workspaceHostRefusal({ origin: "https://send.academorix.com" }, PRODUCTION, held),
    ).toBe("origin");
    expect(
      await workspaceHostRefusal(
        {
          origin: "https://console.academorix.com",
          body: { nested: { callbackURL: "https://nobody.academorix.com/after" } },
        },
        PRODUCTION,
        held,
      ),
    ).toBe("callback");
    expect(
      await workspaceHostRefusal(
        { origin: "null", query: { callbackURL: "//bounce.academorix.com/x" } },
        PRODUCTION,
        held,
      ),
    ).toBe("callback");
    expect(
      await workspaceHostRefusal(
        { body: { callbackURL: "/dashboard", image: "https://nobody.academorix.com/a.png" } },
        PRODUCTION,
        held,
      ),
    ).toBeNull();
    expect(
      await workspaceHostRefusal(
        { body: { callbackURL: "academorix://magic-link" } },
        PRODUCTION,
        held,
      ),
    ).toBeNull();
  });

  it("tenancy failing to answer refuses (fail closed)", async () => {
    const failing = async () => false;
    expect(
      await workspaceHostRefusal({ origin: "https://elite.academorix.com" }, PRODUCTION, failing),
    ).toBe("origin");
  });
});
