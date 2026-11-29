import { errorCodeOf, type SiteDocumentV2 } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { iam, identity, marketing, settings, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { getOrm } from "../../../database/orm";
import { onAccountErasedSiteAsks } from "../listeners/site-asks-erasure";
import { coachesLive, SHOW_ME_KEY } from "../services/site-coaches";
import { publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * The staff declaration (finding 49): the person in charge confirms that only adult staff appear on
 * the public page. The server records who (the session) and when (its own clock) as an audit event
 * and as the academy's latest confirmation; the client sends no words; one confirmation per academy
 * per day; the name is read now and is null once the account is erased; another academy never reads
 * it; nothing of it reaches the site document.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const as = (a: AuthData) => ({ authData: a });

let A: OpsWorld;
let B: OpsWorld;

beforeAll(async () => {
  A = await opsWorld("sdecl");
  B = await opsWorld("sdeclb");
});

afterEach(() => {
  vi.restoreAllMocks();
});

const named = (_a: AuthData, name: string) =>
  vi.spyOn(identity, "contacts").mockImplementation((async (req: { userIds: string[] }) => ({
    contacts: req.userIds.map((userId) => ({ userId, name })),
  })) as never);

describe("confirm the staff declaration", () => {
  it("is not confirmed before anyone confirmed", async () => {
    expect(await marketing.staffDeclarationStatus(as(A.owner))).toEqual({
      confirmed: false,
      confirmedAt: null,
      confirmedByName: null,
    });
  });

  it("records who and when from the session, audits it once a day, and shows the name after", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    named(A.owner, "Olivia Owner");
    const before = Date.now();
    const first = await marketing.confirmStaffDeclaration({ idempotencyKey: idem() }, as(A.owner));
    expect(Date.parse(first.confirmedAt)).toBeGreaterThanOrEqual(before - 5_000);
    expect(Object.keys(first)).toEqual(["confirmedAt"]);

    const declared = audits.mock.calls
      .map((c) => c[0])
      .filter((m) => m.action === "site.staff_declaration_confirmed");
    expect(declared).toHaveLength(1);
    expect(declared[0]).toMatchObject({
      tenantId: A.tenantId,
      actor: { userId: A.owner.userID },
      target: { type: "site", id: "website" },
    });

    expect(await marketing.staffDeclarationStatus(as(A.owner))).toEqual({
      confirmed: true,
      confirmedAt: first.confirmedAt,
      confirmedByName: "Olivia Owner",
    });

    // The same academy, the same day, another request: the first time stands, nothing more is audited.
    const again = await marketing.confirmStaffDeclaration({ idempotencyKey: idem() }, as(A.owner));
    expect(again.confirmedAt).toBe(first.confirmedAt);
    expect(
      audits.mock.calls.filter((c) => c[0].action === "site.staff_declaration_confirmed"),
    ).toHaveLength(1);
    // The same key replays the same answer.
    const key = idem();
    const one = await marketing.confirmStaffDeclaration({ idempotencyKey: key }, as(A.owner));
    const two = await marketing.confirmStaffDeclaration({ idempotencyKey: key }, as(A.owner));
    expect(two).toEqual(one);
  });

  it("a next day's confirmation records again, by whoever confirms", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    const orm = await getOrm();
    // Yesterday's confirmation, as the table would hold it.
    await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE site_staff_declarations SET confirmed_at = now() - interval '2 days'
          WHERE tenant_id = ?::uuid`,
        [fromPublicId("tenant", A.tenantId)],
      ),
    );
    const next = await marketing.confirmStaffDeclaration({ idempotencyKey: idem() }, as(A.owner));
    expect(Date.now() - Date.parse(next.confirmedAt)).toBeLessThan(60_000);
    expect(
      audits.mock.calls.filter((c) => c[0].action === "site.staff_declaration_confirmed"),
    ).toHaveLength(1);
  });

  it("answers permission_denied to a member who may not edit the site, and records nothing", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    expect(
      await code(marketing.confirmStaffDeclaration({ idempotencyKey: idem() }, as(A.coach))),
    ).toBe("permission_denied");
    expect(await code(marketing.staffDeclarationStatus(as(A.coach)))).toBe("permission_denied");
    expect(audits).not.toHaveBeenCalled();
  });

  it("another academy never reads or shares it", async () => {
    expect(await marketing.staffDeclarationStatus(as(B.owner))).toMatchObject({
      confirmed: false,
      confirmedAt: null,
    });
    const b = await marketing.confirmStaffDeclaration({ idempotencyKey: idem() }, as(B.owner));
    const a = await marketing.staffDeclarationStatus(as(A.owner));
    expect(a.confirmedAt).not.toBe(b.confirmedAt);
    expect(await marketing.staffDeclarationStatus(as(B.owner))).toMatchObject({
      confirmed: true,
      confirmedAt: b.confirmedAt,
    });
  });

  it("an erased account is no longer named; the confirmation stands", async () => {
    named(A.owner, "Olivia Owner");
    expect((await marketing.staffDeclarationStatus(as(A.owner))).confirmedByName).toBe(
      "Olivia Owner",
    );
    await onAccountErasedSiteAsks({ version: 1, userId: A.owner.userID });
    const after = await marketing.staffDeclarationStatus(as(A.owner));
    expect(after.confirmed).toBe(true);
    expect(after.confirmedByName).toBeNull();
    // At-least-once delivery: again changes nothing.
    await onAccountErasedSiteAsks({ version: 1, userId: A.owner.userID });
    expect((await marketing.staffDeclarationStatus(as(A.owner))).confirmed).toBe(true);
  });
});

/*
 * The server enforces the declaration (no client trust): a publish that would list staff is refused
 * without a confirmation, the public read shows nobody without one, and both open on the confirm.
 */
describe("the declaration is enforced on the server", () => {
  const REF = "stf_declCoach0001";
  let C: OpsWorld;

  const site = (items: { ref: string; label: Record<string, string> }[], hidden = false) =>
    ({
      schema: 2,
      defaultLocale: "en",
      locales: ["en"],
      design: { preset: "bold", mode: "system" },
      announcement: null,
      header: { links: [], button: null },
      footer: { links: [] },
      pages: [
        {
          id: "home",
          path: "/",
          title: { en: "Home" },
          sections: [
            { id: "hero", kind: "hero", title: { en: "Train with us" }, background: "pattern" },
            {
              id: "team",
              kind: "coaches",
              title: { en: "Coaches" },
              items,
              ...(hidden ? { hidden: true } : {}),
            },
          ],
        },
      ],
      seo: {},
    }) as unknown as SiteDocumentV2;

  async function save(w: OpsWorld, draft: SiteDocumentV2) {
    const v = await marketing.siteEditorV2({ authData: w.owner });
    return marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft },
      { authData: w.owner },
    );
  }

  const refusal = async (p: Promise<unknown>) => {
    try {
      await p;
      return null;
    } catch (e) {
      const err = e as { code?: string; message?: string; details?: unknown };
      return { code: err.code, stable: errorCodeOf(err.details), message: err.message };
    }
  };

  beforeAll(async () => {
    C = await opsWorld("sdeclc");
  });

  /** tenancy, settings and iam as they answer for one coach who said yes. */
  function coachWorld(): void {
    vi.spyOn(tenancy, "siteStaffChoicesAllowed").mockResolvedValue({ allowed: [REF] } as never);
    vi.spyOn(tenancy, "siteStaff").mockResolvedValue({
      staff: [{ ref: REF, userId: "usr_declCoach0001", firstName: "Hana", sports: ["football"] }],
    } as never);
    vi.spyOn(tenancy, "siteStaffPhotos").mockResolvedValue({ staffIds: [] } as never);
    vi.spyOn(settings, "effectiveInternal").mockResolvedValue({
      entries: [{ key: SHOW_ME_KEY, value: true }],
    } as never);
    vi.spyOn(iam, "activeStaff").mockImplementation((async (req: { userIds: string[] }) => ({
      userIds: req.userIds,
    })) as never);
  }

  it("publish is refused while a visible Coaches section lists staff and nobody confirmed; the message names the section", async () => {
    coachWorld();
    const saved = await save(C, site([{ ref: REF, label: { en: "Hana" } }]));
    const no = await refusal(
      publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: C.owner }),
    );
    expect(no).toMatchObject({
      code: "failed_precondition",
      stable: "marketing_staff_declaration_required",
    });
    expect(no?.message).toBe(
      "pages[0].sections[1]: confirm that only staff aged 18 or over are shown",
    );
    // Nothing went live.
    expect((await marketing.siteEditorV2({ authData: C.owner })).published).toBeFalsy();
  });

  it("a section that lists nobody, or is hidden, publishes without a confirmation", async () => {
    coachWorld();
    // A Coaches section that chooses nobody is refused by the page's own completeness check ("add an
    // item"), never by the declaration: it names no one, so there is nothing to confirm.
    const empty = await save(C, site([]));
    const incomplete = await refusal(
      publishSiteV2({ idempotencyKey: idem(), version: empty.version }, { authData: C.owner }),
    );
    expect(incomplete?.message).toBe("pages[0].sections[1].items: add an item");
    expect(incomplete?.stable).not.toBe("marketing_staff_declaration_required");
    // A page that lists nobody at all (no Coaches section) publishes without a confirmation.
    const plain = site([]);
    plain.pages[0]!.sections.pop();
    const nobody = await save(C, plain);
    const first = await publishSiteV2(
      { idempotencyKey: idem(), version: nobody.version },
      { authData: C.owner },
    );
    expect(first.result.site).toBe("ok");
    const hidden = await save(C, site([{ ref: REF, label: { en: "Hana" } }], true));
    const second = await publishSiteV2(
      { idempotencyKey: idem(), version: hidden.version },
      { authData: C.owner },
    );
    expect(second.result.site).toBe("ok");
  });

  it("a schedule for a site that lists staff is refused the same way", async () => {
    coachWorld();
    const saved = await save(C, site([{ ref: REF, label: { en: "Hana" } }]));
    const no = await refusal(
      marketing.setSiteSchedule(
        {
          idempotencyKey: idem(),
          version: saved.version,
          runAt: new Date(Math.ceil((Date.now() + 600_000) / 60_000) * 60_000).toISOString(),
        },
        { authData: C.owner },
      ),
    );
    expect(no?.stable).toBe("marketing_staff_declaration_required");
  });

  it("the public read shows nobody before the confirmation, however the coach answered, and the coach after it", async () => {
    coachWorld();
    expect(await coachesLive(C.tenantId, [{ ref: REF, label: { en: "Hana" } }], "salt")).toEqual(
      [],
    );
    await marketing.confirmStaffDeclaration({ idempotencyKey: idem() }, as(C.owner));
    const shown = await coachesLive(C.tenantId, [{ ref: REF, label: { en: "Hana" } }], "salt");
    expect(shown.map((c) => c.label)).toEqual([{ en: "Hana" }]);
  });

  it("after the confirmation the publish goes through, and another academy's confirmation does not count", async () => {
    coachWorld();
    const saved = await save(C, site([{ ref: REF, label: { en: "Hana" } }]));
    const out = await publishSiteV2(
      { idempotencyKey: idem(), version: saved.version },
      { authData: C.owner },
    );
    expect(out.result.site).toBe("ok");
    // B confirmed in an earlier test; a third academy that never did is still refused.
    const D = await opsWorld("sdecld");
    const draft = await save(D, site([{ ref: REF, label: { en: "Hana" } }]));
    expect(
      (
        await refusal(
          publishSiteV2({ idempotencyKey: idem(), version: draft.version }, { authData: D.owner }),
        )
      )?.stable,
    ).toBe("marketing_staff_declaration_required");
    expect(await coachesLive(D.tenantId, [{ ref: REF, label: {} }], "salt")).toEqual([]);
  });
});
