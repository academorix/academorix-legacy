import { describe, expect, it } from "vitest";
import { website } from "~encore/clients";

import { authAs } from "../../../../lib/testing";
import { outcome } from "./test-world";

/*
 * website's tables are global (no tenant), so the isolation that matters is access: nobody who is
 * not an operator on the roster reaches an operator endpoint, whatever academy they belong to or
 * own, and the public endpoints need no sign-in and carry nothing tied to an academy.
 */

describe("website access", () => {
  it("an academy owner or admin gets not_found on every operator endpoint", async () => {
    for (const role of ["owner", "admin"]) {
      const a = authAs({ tenantID: null, name: `An ${role}` });
      for (const call of [
        () => website.websitePromotions({}, { authData: a }),
        () => website.websiteStatuses({ authData: a }),
        () => website.websiteProviders({ authData: a }),
        () => website.websiteCatalogue({ authData: a }),
      ])
        expect(await outcome(call())).toBe("not_found/website_not_found");
    }
  });

  it("the public endpoints work signed out and hold no tenant or person data", async () => {
    const all = [
      await website.publicWebsiteCatalogue(),
      await website.publicWebsiteStatuses(),
      await website.publicWebsiteProviders(),
      await website.publicWebsitePromotions({ path: "/" }),
      await website.publicWebsitePrivacyLead(),
    ];
    for (const r of all)
      expect(JSON.stringify(r)).not.toMatch(/\b(tnt|usr|per|ath)_[0-9a-z]{20,}\b/);
  });

  it("ACA-2014: no Privacy Lead contact is seeded: nothing shows until an operator sets one", async () => {
    const r = await website.publicWebsitePrivacyLead();
    expect(r.contact).toBeNull();
    expect(r.cacheControl).toBe("public, max-age=60");
  });
});
