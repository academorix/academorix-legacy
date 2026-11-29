import { beforeAll, describe, expect, it } from "vitest";
import { website } from "~encore/clients";

import type { AuthData } from "../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../lib/testing";
import { outcome, websiteWorld, type WebsiteWorld } from "../test-world";

/*
 * ACA-2006: the website's exposed writes are Ops roster writes, listed under "operator" in
 * tools/scripts/data/write-permissions.json (operators hold no academy grant, so no academy
 * permission can name them). This pins the gate that entry relies on: every write answers
 * `not_found` to a member who is not an operator (an academy owner or admin included), and every
 * write but the redirect preview answers `not_found` to an operator without the `website`
 * capability. Operators holding `website` are still allowed: catalogue.test.ts, content.test.ts
 * and website.test.ts run each write as one. The gate runs before any validation, so the request
 * bodies here only need the right shape.
 */

type Call = (a: AuthData) => Promise<unknown>;

const WRITES: [string, Call][] = [
  [
    "approveWebsiteCatalogueVersion",
    (a) =>
      website.approveWebsiteCatalogueVersion(
        { idempotencyKey: idem(), version: 1, reason: "x" } as never,
        { authData: a },
      ),
  ],
  [
    "approveWebsitePromotion",
    (a) =>
      website.approveWebsitePromotion({ idempotencyKey: idem(), id: "x", reason: "x" } as never, {
        authData: a,
      }),
  ],
  [
    "cancelWebsiteCatalogueSchedule",
    (a) =>
      website.cancelWebsiteCatalogueSchedule(
        { idempotencyKey: idem(), version: 1, reason: "x" } as never,
        { authData: a },
      ),
  ],
  [
    "createWebsiteCatalogueVersion",
    (a) =>
      website.createWebsiteCatalogueVersion({ idempotencyKey: idem() } as never, { authData: a }),
  ],
  [
    "createWebsitePromotion",
    (a) =>
      website.createWebsitePromotion({ idempotencyKey: idem(), key: "x" } as never, {
        authData: a,
      }),
  ],
  [
    "createWebsiteRedirect",
    (a) =>
      website.createWebsiteRedirect({ idempotencyKey: idem(), from: "/x", to: "/y" } as never, {
        authData: a,
      }),
  ],
  [
    "deleteWebsiteRedirect",
    (a) =>
      website.deleteWebsiteRedirect({ idempotencyKey: idem(), id: "x" } as never, { authData: a }),
  ],
  [
    "discardWebsiteStructure",
    (a) => website.discardWebsiteStructure({ idempotencyKey: idem() } as never, { authData: a }),
  ],
  [
    "endWebsitePromotion",
    (a) =>
      website.endWebsitePromotion({ idempotencyKey: idem(), id: "x", reason: "x" } as never, {
        authData: a,
      }),
  ],
  [
    "importWebsiteCatalogue",
    (a) => website.importWebsiteCatalogue({ idempotencyKey: idem() } as never, { authData: a }),
  ],
  [
    "importWebsiteRedirects",
    (a) =>
      website.importWebsiteRedirects({ idempotencyKey: idem(), csv: "x" } as never, {
        authData: a,
      }),
  ],
  [
    "pauseWebsitePromotion",
    (a) =>
      website.pauseWebsitePromotion({ idempotencyKey: idem(), id: "x", reason: "x" } as never, {
        authData: a,
      }),
  ],
  [
    "publishWebsitePage",
    (a) =>
      website.publishWebsitePage({ idempotencyKey: idem(), docType: "x", slug: "x" } as never, {
        authData: a,
      }),
  ],
  [
    "publishWebsiteStructure",
    (a) => website.publishWebsiteStructure({ idempotencyKey: idem() } as never, { authData: a }),
  ],
  [
    "rejectWebsiteCatalogueVersion",
    (a) =>
      website.rejectWebsiteCatalogueVersion(
        { idempotencyKey: idem(), version: 1, reason: "x" } as never,
        { authData: a },
      ),
  ],
  [
    "rejectWebsitePromotion",
    (a) =>
      website.rejectWebsitePromotion({ idempotencyKey: idem(), id: "x", reason: "x" } as never, {
        authData: a,
      }),
  ],
  [
    "restoreWebsitePageVersion",
    (a) =>
      website.restoreWebsitePageVersion(
        {
          idempotencyKey: idem(),
          docType: "x",
          slug: "x",
          locale: "ar",
          revision: "x",
          reason: "x",
        } as never,
        { authData: a },
      ),
  ],
  [
    "resumeWebsitePromotion",
    (a) =>
      website.resumeWebsitePromotion({ idempotencyKey: idem(), id: "x", reason: "x" } as never, {
        authData: a,
      }),
  ],
  [
    "saveWebsiteStructure",
    (a) =>
      website.saveWebsiteStructure({ idempotencyKey: idem(), edits: [] } as never, { authData: a }),
  ],
  [
    "scheduleWebsiteCatalogueVersion",
    (a) =>
      website.scheduleWebsiteCatalogueVersion(
        {
          idempotencyKey: idem(),
          version: 1,
          effectiveAt: new Date(Date.now() + 86_400_000).toISOString(),
          reason: "x",
        } as never,
        { authData: a },
      ),
  ],
  [
    "scheduleWebsitePage",
    (a) =>
      website.scheduleWebsitePage(
        {
          idempotencyKey: idem(),
          docType: "x",
          slug: "x",
          at: new Date(Date.now() + 86_400_000).toISOString(),
        } as never,
        { authData: a },
      ),
  ],
  [
    "setWebsiteProvider",
    (a) =>
      website.setWebsiteProvider({ idempotencyKey: idem(), key: "x", reason: "x" } as never, {
        authData: a,
      }),
  ],
  [
    "setWebsiteStatus",
    (a) =>
      website.setWebsiteStatus(
        { idempotencyKey: idem(), key: "x", status: "x", reason: "x" } as never,
        { authData: a },
      ),
  ],
  [
    "submitWebsiteCatalogueVersion",
    (a) =>
      website.submitWebsiteCatalogueVersion({ idempotencyKey: idem(), version: 1 } as never, {
        authData: a,
      }),
  ],
  [
    "submitWebsitePromotion",
    (a) =>
      website.submitWebsitePromotion({ idempotencyKey: idem(), id: "x" } as never, { authData: a }),
  ],
  [
    "unscheduleWebsitePage",
    (a) =>
      website.unscheduleWebsitePage({ idempotencyKey: idem(), docType: "x", slug: "x" } as never, {
        authData: a,
      }),
  ],
  [
    "updateWebsiteCatalogueVersion",
    (a) =>
      website.updateWebsiteCatalogueVersion({ idempotencyKey: idem(), version: 1 } as never, {
        authData: a,
      }),
  ],
  [
    "updateWebsitePromotion",
    (a) =>
      website.updateWebsitePromotion({ idempotencyKey: idem(), id: "x" } as never, { authData: a }),
  ],
  [
    "updateWebsiteRedirect",
    (a) =>
      website.updateWebsiteRedirect({ idempotencyKey: idem(), id: "x" } as never, { authData: a }),
  ],
];

/** Reads only: any operator may run it (it changes nothing), so only non-operators are refused. */
const PREVIEW: Call = (a) =>
  website.previewWebsiteRedirectImport({ idempotencyKey: idem(), csv: "x" } as never, {
    authData: a,
  });

let W: WebsiteWorld;
beforeAll(async () => {
  W = await websiteWorld();
});

describe("website operator writes (ACA-2006)", () => {
  it("answer not_found to an academy owner or admin who is not an operator", async () => {
    for (const role of ["owner", "admin"]) {
      // The gate never reads the tenant: an academy grant alone, with no operator flag, is refused.
      const root = testSlug("web");
      const a = authAs({ tenantID: root, grants: [grant(role, root)], name: `An ${role}` });
      for (const [name, call] of [...WRITES, ["previewWebsiteRedirectImport", PREVIEW] as const])
        expect(`${name}: ${await outcome(call(a))}`).toBe(`${name}: not_found/website_not_found`);
    }
  });

  it("answer not_found to an operator without the website capability", async () => {
    for (const [name, call] of WRITES)
      expect(`${name}: ${await outcome(call(W.reader))}`).toBe(
        `${name}: not_found/website_not_found`,
      );
  });

  it("let an operator without website preview a redirect import (it writes nothing)", async () => {
    expect(await outcome(PREVIEW(W.reader))).not.toBe("not_found/website_not_found");
  });
});
