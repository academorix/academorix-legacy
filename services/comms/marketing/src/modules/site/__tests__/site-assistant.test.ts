import { withGlobal } from "@academorix/db";
import { AI_NOTICE_VERSION, type SiteDocumentV2, type SiteSectionV2 } from "@academorix/domain";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ai, marketing } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { fakeAi } from "../../../../../../platform/ai/src/__tests__/fake-ai";
import { getOrm } from "../../../database/orm";
import {
  madeFromOf,
  readTranslation,
  sectionFacts,
  textsToTranslate,
  tidyDraft,
} from "../actions/site-assistant";

/*
 * The Assistant in the Website editor (canvas EditorAssistant, decision 06-K): a section draft
 * and a translation draft are written from the saved website's own public words, kept as drafts
 * (open → placed → approved, or discarded), never published by themselves. Only website editors,
 * only while the academy's AI is on; another academy sees none of it (endpoints and RLS). The test
 * engine calls the tool with the prompt's last line when it is JSON, so these script the model.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const sections: SiteSectionV2[] = [
  { id: "hero", kind: "hero", title: { en: "Swimming for every age" } },
  {
    id: "intro",
    kind: "text",
    title: { en: "Learn to swim" },
    body: { en: "Groups of six with a coach in the water." },
  },
  { id: "faq", kind: "faq", items: [{ question: { en: "When?" }, answer: { en: "Daily" } }] },
];

const doc = (): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [{ id: "swim", path: "/swimming", title: { en: "Swimming", ar: "السباحة" }, sections }],
  seo: {},
});

async function save(w: OpsWorld, d: SiteDocumentV2) {
  const v = await marketing.siteEditorV2({ authData: w.owner });
  return marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: d },
    { authData: w.owner },
  );
}

async function aiOn(w: OpsWorld) {
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );
}

const draftSection = (w: OpsWorld, ask: string, who = w.owner) =>
  marketing.draftSiteSection(
    { idempotencyKey: idem(), pageId: "swim", sectionId: "intro", locale: "en", ask },
    { authData: who },
  );

let A: OpsWorld;
let B: OpsWorld;
let llm: ReturnType<typeof fakeAi>;
beforeEach(() => {
  llm = fakeAi();
});
afterEach(() => llm.restore());

beforeAll(async () => {
  A = await opsWorld("saa");
  B = await opsWorld("sab");
  await save(A, doc());
  await save(B, doc());
});

describe("Draft this section", () => {
  it("is refused while the academy's AI is off, and for someone who can't edit the website", async () => {
    expect(await code(draftSection(B, "Write an intro"))).toBe("failed_precondition");
    expect(await code(draftSection(A, "Write an intro", A.headCoach))).toBe("permission_denied");
  });

  it("writes a draft from the website's own words, tidied to the copy rules, and lists it", async () => {
    await aiOn(A);
    const d = await draftSection(
      A,
      JSON.stringify({ text: "Learning to swim should feel safe — from the first lesson!" }),
    );
    expect(d.kind).toBe("section");
    expect(d.status).toBe("open");
    expect(d.field).toBe("body");
    expect(d.text).toBe("Learning to swim should feel safe, from the first lesson.");
    expect(d.madeFrom).toEqual({ page: "Swimming", programmes: 0, places: [] });
    expect(d.createdById).toBe(A.owner.userID);
    // The model saw the page's public words and nothing about a person.
    llm.assertSent({ prompt: "Groups of six with a coach in the water." });
    const sent = llm.sent().at(-1)!;
    expect(sent.prompt).not.toContain(A.owner.userID);
    expect(sent.prompt).not.toContain(A.tenantId);
    const list = await marketing.siteAssistantDrafts({ authData: A.owner });
    expect(list.drafts.map((x) => x.id)).toContain(d.id);
  });

  it("place, then approve; a used draft can't be moved again", async () => {
    await aiOn(A);
    const d = await draftSection(A, JSON.stringify({ text: "Two short paragraphs." }));
    const placed = await marketing.placeSiteDraft(
      { idempotencyKey: idem(), id: d.id },
      { authData: A.owner },
    );
    expect(placed.status).toBe("placed");
    const ok = await marketing.approveSiteDraft(
      { idempotencyKey: idem(), id: d.id, readerLocale: "en" },
      { authData: A.owner },
    );
    expect(ok.status).toBe("approved");
    expect(ok.approvedAt).not.toBeNull();
    expect(
      await code(
        marketing.placeSiteDraft({ idempotencyKey: idem(), id: d.id }, { authData: A.owner }),
      ),
    ).toBe("failed_precondition");
    const list = await marketing.siteAssistantDrafts({ authData: A.owner });
    expect(list.drafts.map((x) => x.id)).not.toContain(d.id);
  });

  it("checks what is asked", async () => {
    await aiOn(A);
    expect(await code(draftSection(A, "  "))).toBe("invalid_argument");
    expect(await code(draftSection(A, "x".repeat(501)))).toBe("invalid_argument");
    // The model gave nothing usable.
    expect(await code(draftSection(A, "Write an intro"))).toBe("failed_precondition");
    expect(
      await code(
        marketing.draftSiteSection(
          { idempotencyKey: idem(), pageId: "swim", sectionId: "faq", locale: "en", ask: "Hi" },
          { authData: A.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("Draft a translation", () => {
  it("drafts the page's texts that have no Arabic yet; approving in Arabic records the native read", async () => {
    await aiOn(A);
    const d = await marketing.draftSiteTranslation(
      { idempotencyKey: idem(), pageId: "swim", locale: "ar" },
      { authData: A.owner },
    );
    expect(d.kind).toBe("translation");
    expect(d.sectionId).toBeNull();
    expect(d.items.map((i) => `${i.sectionId}:${i.path}`)).toEqual([
      "hero:title",
      "intro:title",
      "intro:body",
      "faq:items.0.question",
      "faq:items.0.answer",
    ]);
    expect(d.nativeReadAt).toBeNull();
    const ok = await marketing.approveSiteDraft(
      { idempotencyKey: idem(), id: d.id, readerLocale: "ar" },
      { authData: A.owner },
    );
    expect(ok.status).toBe("approved");
    expect(ok.nativeReadAt).not.toBeNull();
  });

  it("refuses the main language and a language the site doesn't have", async () => {
    await aiOn(A);
    for (const locale of ["en", "ru"])
      expect(
        await code(
          marketing.draftSiteTranslation(
            { idempotencyKey: idem(), pageId: "swim", locale },
            { authData: A.owner },
          ),
        ),
      ).toBe("invalid_argument");
  });

  it("a discarded draft is gone from the list", async () => {
    await aiOn(A);
    const d = await marketing.draftSiteTranslation(
      { idempotencyKey: idem(), pageId: "swim", locale: "ar" },
      { authData: A.owner },
    );
    const gone = await marketing.discardSiteDraft(
      { idempotencyKey: idem(), id: d.id },
      { authData: A.owner },
    );
    expect(gone.status).toBe("discarded");
    const list = await marketing.siteAssistantDrafts({ authData: A.owner });
    expect(list.drafts.map((x) => x.id)).not.toContain(d.id);
  });
});

describe("tenant isolation", () => {
  it("B sees none of A's drafts and can't move them", async () => {
    await aiOn(A);
    const d = await draftSection(A, JSON.stringify({ text: "Ours." }));
    expect((await marketing.siteAssistantDrafts({ authData: B.owner })).drafts).toEqual([]);
    for (const call of [
      () => marketing.placeSiteDraft({ idempotencyKey: idem(), id: d.id }, { authData: B.owner }),
      () => marketing.approveSiteDraft({ idempotencyKey: idem(), id: d.id }, { authData: B.owner }),
      () => marketing.discardSiteDraft({ idempotencyKey: idem(), id: d.id }, { authData: B.owner }),
    ])
      expect(await code(call())).toBe("not_found");
    // A's draft is untouched.
    const mine = await marketing.siteAssistantDrafts({ authData: A.owner });
    expect(mine.drafts.find((x) => x.id === d.id)?.status).toBe("open");
  });

  it("RLS is fail-closed: a query outside withTenant sees no drafts", async () => {
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM site_assistant_drafts`),
    );
    expect(rows[0]!.n).toBe(0);
  });
});

describe("pure parts", () => {
  it("facts carry the page's public words only", () => {
    const f = sectionFacts(doc(), "swim", "intro", "en");
    expect(f).toMatchObject({
      page: { title: "Swimming", path: "/swimming" },
      section: { kind: "text", field: "body", current: "Groups of six with a coach in the water." },
    });
    expect(madeFromOf(doc(), "swim", "ar").page).toBe("السباحة");
  });

  it("redrafts a text whose source changed since the earlier draft", () => {
    const d = doc();
    const earlier = [
      {
        sectionId: "intro",
        path: "body",
        source: "Groups of six with a coach beside the pool.",
        draft: "قديم",
        previousSource: null,
        previousDraft: null,
      },
    ];
    // Every text has Arabic except the body, whose source changed.
    const withAr: SiteDocumentV2 = {
      ...d,
      pages: [
        {
          ...d.pages[0]!,
          sections: [
            { id: "hero", kind: "hero", title: { en: "Swimming for every age", ar: "سباحة" } },
            {
              id: "intro",
              kind: "text",
              body: { en: "Groups of six with a coach in the water.", ar: "قديم" },
            },
          ],
        },
      ],
    };
    const t = textsToTranslate(withAr, "swim", "ar", earlier);
    expect(t).toHaveLength(1);
    expect(t[0]!.previous?.draft).toBe("قديم");
  });

  it("tidies and reads the model's answers leniently", () => {
    expect(tidyDraft("Great!!\n\n\n\nNext — step", 100)).toBe("Great.\n\nNext, step");
    expect([...readTranslation('{"items":[{"n":1,"text":"مرحبا"},{"n":"x"}]}')]).toEqual([
      [1, "مرحبا"],
    ]);
    expect(readTranslation("nope").size).toBe(0);
  });
});
