import { withTenant } from "@academorix/db";
import { errorCodeOf, type SitePolicyContent } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, support } from "~encore/clients";

import { opsWorld, type OpsWorld } from "../../../../../../operations/scheduling/src/__tests__/test-world";
import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import { asOperator } from "../../../../../../../platform/settings/src/__tests__/test-fixtures";
import { getOrm } from "../../../database/orm";
import {
  cleanPolicy,
  deleteDraftRow,
  requirePrivacyPolicy,
  writeDraftContent,
} from "../actions/site-policies.action";
import {
  POLICY_TEMPLATE_SEED,
  policySeedContent,
  withPolicyLanguages,
} from "../functions/site-policy-seed.function";
import { tid } from "../../campaigns/services/tenant-sql.service";
import { dropWordsExtras } from "../functions/site-words-cache.function";
import { siteExtrasFor } from "../actions/site-words.action";

/*
 * The academy's policies (sites revamp wave 3g, board SitePolicies): each starts from the platform
 * template, is written and published by the academy with every publish kept, shows "review needed"
 * when the template moves, and a site needs a published privacy policy. The platform's templates are
 * published by operators with the website capability.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return errorCodeOf(err.details) ?? err.code ?? String(e);
  }
};

let A: OpsWorld;
let B: OpsWorld;
let op: AuthData;
let outsider: AuthData;

beforeAll(async () => {
  A = await opsWorld("polsa");
  B = await opsWorld("polsb");
  op = asOperator(authAs({ tenantID: null, name: "Lina Haddad" }));
  outsider = asOperator(authAs({ tenantID: null, name: "Sami Support" }));
  await support.devAddOperator({ userId: op.userID, capabilities: ["website_content"] });
  await support.devAddOperator({ userId: outsider.userID, capabilities: ["support"] });
});

const start = (w: OpsWorld, kind: "privacy" | "refunds" | "terms", from?: "template" | "live") =>
  marketing.startSitePolicy({ idempotencyKey: idem(), kind, from }, { authData: w.owner });
const publish = (w: OpsWorld, kind: "privacy" | "refunds" | "terms") =>
  marketing.publishSitePolicy({ idempotencyKey: idem(), kind }, { authData: w.owner });
const detail = (w: OpsWorld, kind: "privacy" | "refunds" | "terms") =>
  marketing.sitePolicyDetail({ kind }, { authData: w.owner });
const summary = async (w: OpsWorld, kind: "privacy" | "refunds" | "terms") =>
  (await marketing.sitePolicies({ authData: w.owner })).policies.find((p) => p.kind === kind)!;

describe("cleaning a policy body (pure)", () => {
  it("keeps only the fifteen languages as trimmed strings, and refuses what is no policy", () => {
    expect(cleanPolicy(null)).toBeNull();
    expect(cleanPolicy({ sections: "x" })).toBeNull();
    expect(cleanPolicy({ sections: [null] })).toBeNull();
    const c = cleanPolicy({
      title: { en: " Privacy ", fr: "x", ar: 4 },
      sections: [
        { id: "keep", heading: { en: " Keep " }, paragraphs: { en: [" a ", "", 3], xx: ["b"] } },
      ],
    })!;
    // `fr` is one of the fifteen; `xx` and a number are not text in a language.
    expect(c.title).toEqual({ en: "Privacy", fr: "x" });
    expect(c.sections[0]).toEqual({
      id: "keep",
      heading: { en: "Keep" },
      paragraphs: { en: ["a"] },
    });
  });
});

describe("the twelve other languages of the platform templates (pure)", () => {
  const extra = {
    title: { hi: "गोपनीयता नीति", en: "ignored" },
    sections: {
      collect: {
        heading: { hi: "हम क्या एकत्र करते हैं" },
        paragraphs: { hi: ["{academy} आपका विवरण रखती है।"] },
      },
    },
  };

  it("adds a language the template lacks, never over one it has, and never a section it does not have", () => {
    const { content, changed } = withPolicyLanguages(POLICY_TEMPLATE_SEED.privacy, {
      ...extra,
      sections: {
        ...extra.sections,
        invented: { heading: { hi: "x" }, paragraphs: { hi: ["y"] } },
      },
    });
    expect(changed).toBe(true);
    expect(content.title.hi).toBe("गोपनीयता नीति");
    expect(content.title.en).toBe(POLICY_TEMPLATE_SEED.privacy.title.en);
    const collect = content.sections.find((s) => s.id === "collect")!;
    expect(collect.heading.hi).toBe("हम क्या एकत्र करते हैं");
    expect(collect.paragraphs.hi).toEqual(["{academy} आपका विवरण रखती है।"]);
    expect(content.sections.some((s) => s.id === "invented")).toBe(false);
    // The second pass over the result adds nothing.
    expect(withPolicyLanguages(content, extra).changed).toBe(false);
  });

  it("changes nothing when the file has no entry, so version 1 is the code's three languages", () => {
    expect(withPolicyLanguages(POLICY_TEMPLATE_SEED.terms, undefined).changed).toBe(false);
    for (const kind of ["privacy", "refunds", "terms"] as const)
      expect(policySeedContent(kind).title.en).toBe(POLICY_TEMPLATE_SEED[kind].title.en);
  });
});

describe("policies", () => {
  it("start as drafts of the platform template; nothing shows until published", async () => {
    const before = await marketing.sitePolicies({ authData: A.owner });
    expect(before.policies.map((p) => p.kind)).toEqual(["privacy", "refunds", "terms"]);
    expect(before.policies.every((p) => p.state === "draft" && p.live === null)).toBe(true);
    expect(before.canGoLive).toBe(false);
    expect(await code(requirePrivacyPolicy({ ...A.owner, tenantID: A.tenantId }))).toBe(
      "marketing_privacy_policy_required",
    );
    const s = await start(A, "privacy");
    expect(s.version).toBe(1);
    // Starting again returns the same draft.
    expect((await start(A, "privacy")).version).toBe(1);
    const d = await detail(A, "privacy");
    expect(d.draft?.content.sections.length).toBeGreaterThan(2);
    expect(d.live).toBeNull();
    expect(d.template.version).toBeGreaterThanOrEqual(1);
    expect(d.locales).toEqual(["en"]);
    // Not published yet: the site has no privacy page from records.
    dropWordsExtras(A.tenantId);
    expect((await siteExtrasFor(A.tenantId, new Date())).policies).toEqual({});
  });

  it("an unfinished draft cannot be published; a finished one can, and the site reads it with the academy's name", async () => {
    const d = await detail(A, "privacy");
    const broken: SitePolicyContent = {
      ...d.draft!.content,
      sections: [{ ...d.draft!.content.sections[0]!, paragraphs: { en: [] } }],
    };
    await marketing.saveSitePolicy(
      { idempotencyKey: idem(), kind: "privacy", content: broken },
      { authData: A.owner },
    );
    expect(await code(publish(A, "privacy"))).toBe("marketing_policy_invalid");
    // Structure that can never be shown is refused even as a draft.
    expect(
      await code(
        marketing.saveSitePolicy(
          {
            idempotencyKey: idem(),
            kind: "privacy",
            content: { ...broken, sections: [{ ...broken.sections[0]!, id: "Not valid!" }] },
          },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_policy_invalid");
    // A link that is not https, mailto, tel or a page of the site is never stored, even as a draft;
    // headings, bold, lists and good links are saved, and an unclosed bold waits for the publish.
    const withText = (p: string) => ({
      ...d.draft!.content,
      sections: [
        {
          ...d.draft!.content.sections[0]!,
          paragraphs: { en: [p], ar: [p], ru: [p] },
        },
        ...d.draft!.content.sections.slice(1),
      ],
    });
    const save = (p: string) =>
      marketing.saveSitePolicy(
        { idempotencyKey: idem(), kind: "privacy", content: withText(p) },
        { authData: A.owner },
      );
    expect(await code(save("Click [here](javascript:alert(1))"))).toBe("marketing_policy_invalid");
    expect(await code(save("Click [here](http://academy.example)"))).toBe(
      "marketing_policy_invalid",
    );
    await save(
      "### Your rights\n- ask\n- delete\nWrite to [us](mailto:hello@academy.example), see [refunds](/refunds), **always**.",
    );
    await save("An unfinished **bold");
    expect(await code(publish(A, "privacy"))).toBe("marketing_policy_invalid");
    await marketing.saveSitePolicy(
      { idempotencyKey: idem(), kind: "privacy", content: d.draft!.content },
      { authData: A.owner },
    );
    expect((await publish(A, "privacy")).version).toBe(1);
    expect((await summary(A, "privacy")).state).toBe("published");
    expect((await marketing.sitePolicies({ authData: A.owner })).canGoLive).toBe(true);
    await requirePrivacyPolicy({ ...A.owner, tenantID: A.tenantId });
    dropWordsExtras(A.tenantId);
    const served = (await siteExtrasFor(A.tenantId, new Date())).policies.privacy!;
    expect(served).toMatchObject({ kind: "privacy", version: 1 });
    expect(JSON.stringify(served)).not.toContain("{academy}");
    // The academy's name is filled in (the world's own name).
    expect(JSON.stringify(served.sections)).toContain("polsa");
  });

  it("another academy sees none of it, and a coach cannot write policies (isolation)", async () => {
    const b = await marketing.sitePolicies({ authData: B.owner });
    expect(b.policies.every((p) => p.live === null)).toBe(true);
    expect(b.canGoLive).toBe(false);
    dropWordsExtras(B.tenantId);
    expect((await siteExtrasFor(B.tenantId, new Date())).policies).toEqual({});
    const coach = authAs({ tenantID: A.tenantId, grants: [] });
    expect(await code(marketing.sitePolicies({ authData: coach }))).toBe("missing_permission");
    expect(
      await code(
        marketing.startSitePolicy({ idempotencyKey: idem(), kind: "terms" }, { authData: coach }),
      ),
    ).toBe("missing_permission");
    expect(
      await code(marketing.sitePolicyDetail({ kind: "nope" as never }, { authData: A.owner })),
    ).toBe("marketing_policy_kind_unknown");
  });

  it("every publish is kept; editing live text is a new draft; restore makes a new draft", async () => {
    const s = await start(A, "privacy", "live");
    expect(s.version).toBe(2);
    const live = (await detail(A, "privacy")).live!;
    const edited: SitePolicyContent = {
      ...live.content,
      sections: live.content.sections.map((x, i) =>
        i === 0 ? { ...x, paragraphs: { ...x.paragraphs, en: ["Our own first paragraph."] } } : x,
      ),
    };
    await marketing.saveSitePolicy(
      { idempotencyKey: idem(), kind: "privacy", content: edited },
      { authData: A.owner },
    );
    expect((await summary(A, "privacy")).state).toBe("editing");
    expect((await publish(A, "privacy")).version).toBe(2);
    const d = await detail(A, "privacy");
    expect(d.versions.map((v) => `${v.version}:${v.status}`)).toEqual([
      "2:published",
      "1:superseded",
    ]);
    const r = await marketing.restoreSitePolicy(
      { idempotencyKey: idem(), kind: "privacy", version: 1 },
      { authData: A.owner },
    );
    expect(r.version).toBe(3);
    expect((await detail(A, "privacy")).versions[0]).toMatchObject({
      status: "draft",
      restoredFrom: 1,
    });
    expect(
      await code(
        marketing.restoreSitePolicy(
          { idempotencyKey: idem(), kind: "privacy", version: 99 },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_policy_version_not_found");
    await marketing.discardSitePolicyDraft(
      { idempotencyKey: idem(), kind: "privacy" },
      { authData: A.owner },
    );
    expect((await detail(A, "privacy")).draft).toBeNull();
  });

  it("an operator's new template version shows 'review needed'; the review keeps mine or takes the new wording", async () => {
    // The academy's published refunds policy is a copy of the template as it stands.
    await start(A, "refunds");
    await publish(A, "refunds");
    expect((await summary(A, "refunds")).state).toBe("published");
    const tpl = (await marketing.opsPolicyTemplates({ authData: op })).templates.find(
      (t) => t.kind === "refunds",
    )!;
    // Operators without the capability never see the routes.
    expect(await code(marketing.opsPolicyTemplates({ authData: outsider }))).toBe(
      "marketing_site_not_found",
    );
    const content: SitePolicyContent = {
      ...tpl.content,
      sections: tpl.content.sections.map((x) =>
        x.id === "cancel"
          ? {
              ...x,
              paragraphs: {
                en: ["Tell {academy} at least 48 hours before a session starts."],
                ar: ["أخبر {academy} قبل بدء الحصة بـ 48 ساعة على الأقل."],
                ru: ["Сообщите {academy} не позднее чем за 48 часов до начала занятия."],
              },
            }
          : x,
      ),
    };
    const stale = { ...op, secondFactorAt: new Date(Date.now() - 11 * 60_000).toISOString() };
    expect(
      await code(
        marketing.opsPublishPolicyTemplate(
          { idempotencyKey: idem(), kind: "refunds", content },
          { authData: stale },
        ),
      ),
    ).toBe("operator_step_up_required");
    // A template is written in English, Arabic and Russian...
    expect(
      await code(
        marketing.opsPublishPolicyTemplate(
          {
            idempotencyKey: idem(),
            kind: "refunds",
            content: { ...content, title: { en: "Refunds" } },
          },
          { authData: op },
        ),
      ),
    ).toBe("marketing_policy_invalid");
    // ... and any other language it starts is finished: a half-written Hindi never goes out.
    const halfHindi: SitePolicyContent = { ...content, title: { ...content.title, hi: "वापसी" } };
    expect(
      await code(
        marketing.opsPublishPolicyTemplate(
          { idempotencyKey: idem(), kind: "refunds", content: halfHindi },
          { authData: op },
        ),
      ),
    ).toBe("marketing_policy_invalid");
    // A link that is not safe is refused in every language, a language with no policy text or not.
    const unsafe: SitePolicyContent = {
      ...content,
      sections: content.sections.map((x, i) =>
        i === 0 ? { ...x, paragraphs: { ...x.paragraphs, tr: ["[bak](javascript:alert(1))"] } } : x,
      ),
    };
    expect(
      await code(
        marketing.saveSitePolicy(
          { idempotencyKey: idem(), kind: "refunds", content: unsafe },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_policy_invalid");
    const pub = await marketing.opsPublishPolicyTemplate(
      { idempotencyKey: idem(), kind: "refunds", content, note: "48 hours" },
      { authData: op },
    );
    expect(pub.version).toBe(tpl.version + 1);

    const s = await summary(A, "refunds");
    expect(s).toMatchObject({ state: "review", differing: 1 });
    expect(s.template.version).toBe(pub.version);
    const d = await detail(A, "refunds");
    expect(d.review).toEqual([{ id: "cancel", state: "template_only" }]);
    const kept = await marketing.reviewSitePolicy(
      { idempotencyKey: idem(), kind: "refunds", choices: [{ id: "cancel", use: "template" }] },
      { authData: A.owner },
    );
    const draft = (await detail(A, "refunds")).draft!;
    expect(kept.version).toBe(draft.version);
    expect(draft.content.sections.find((x) => x.id === "cancel")!.paragraphs.en![0]).toContain(
      "48 hours",
    );
    // The live version stays live until the draft is published.
    expect((await detail(A, "refunds")).live!.content.sections[0]!.paragraphs.en![0]).toContain(
      "24 hours",
    );
    await publish(A, "refunds");
    expect((await summary(A, "refunds")).state).toBe("published");
    expect((await detail(A, "refunds")).review).toEqual([]);
  });
});

describe("a draft write that a publish overtook", () => {
  /*
   * Save, discard, restore and review read the draft and write it by version later; a publish that
   * commits in between turns that version into the live policy. Each write must then find no draft and
   * fail (a reload), never rewrite or delete the live policy. The writes are run here against a version
   * that has just been published: the state a publish leaves behind between the read and the write.
   */
  const rowStatus = async (version: number) =>
    withTenant(await getOrm(), { tenantID: B.tenantId }, async (em) => {
      const rows = await em.execute<{ status: string; content: SitePolicyContent }[]>(
        `SELECT status, content FROM site_policy_versions
          WHERE tenant_id = ?::uuid AND kind = 'terms' AND version = ?`,
        [tid(em), version],
      );
      return rows[0] ?? null;
    });
  const writeAgainst = async <T>(fn: (em: Parameters<typeof deleteDraftRow>[0]) => Promise<T>) =>
    withTenant(await getOrm(), { tenantID: B.tenantId }, fn);

  it("neither rewrites nor deletes the policy that is now live, and says to reload", async () => {
    const { version } = await start(B, "terms");
    const before = (await rowStatus(version))!;
    expect(before.status).toBe("draft");
    await publish(B, "terms");
    const live = (await rowStatus(version))!;
    expect(live.status).toBe("published");

    const edited: SitePolicyContent = { ...live.content, title: { en: "Rewritten after publish" } };
    expect(await code(writeAgainst((em) => writeDraftContent(em, "terms", version, edited)))).toBe(
      "marketing_website_changed_reload_and_try_again",
    );
    expect(await code(writeAgainst((em) => deleteDraftRow(em, "terms", version)))).toBe(
      "marketing_website_changed_reload_and_try_again",
    );

    // The live policy is the one published: same text, still published, and it still shows.
    const after = (await rowStatus(version))!;
    expect(after.status).toBe("published");
    expect(after.content).toEqual(live.content);
    expect((await summary(B, "terms")).state).toBe("published");
  });

  it("still writes and deletes a draft that is a draft", async () => {
    const { version } = await marketing.startSitePolicy(
      { idempotencyKey: idem(), kind: "terms", from: "live" },
      { authData: B.owner },
    );
    const content: SitePolicyContent = {
      ...(await rowStatus(version))!.content,
      title: { en: "Terms, second draft" },
    };
    await writeAgainst((em) => writeDraftContent(em, "terms", version, content));
    expect((await rowStatus(version))!.content.title.en).toBe("Terms, second draft");
    await writeAgainst((em) => deleteDraftRow(em, "terms", version));
    expect(await rowStatus(version)).toBeNull();
    // A draft that is already gone is the same reload, not a silent success.
    expect(await code(writeAgainst((em) => deleteDraftRow(em, "terms", version)))).toBe(
      "marketing_website_changed_reload_and_try_again",
    );
  });
});
