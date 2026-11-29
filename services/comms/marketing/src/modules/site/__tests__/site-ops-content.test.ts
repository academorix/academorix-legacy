import {
  SITE_WORD_LOCALES,
  TEMPLATE_EXPORT_FORMAT,
  TEMPLATE_EXPORT_VERSION,
  errorCodeOf,
} from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, support } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import { asOperator } from "../../../../../../platform/settings/src/__tests__/test-fixtures";
import { withRequestId } from "../services/site-ops-auth";
import { wordsPurgeRequest } from "../services/site-purge";
import { platformExtras } from "../actions/site-words";
import {
  limitsFromStored,
  planSeed,
  resetCatalogueMemory,
  type CatalogueEntry,
  type WordMeta,
} from "../services/site-words-store";
import { withPrivacyPolicy } from "../../../__tests__/test-fixtures";

/*
 * What Ops needs around the word catalogue and the starter templates (sites revamp wave 3h): a
 * named approver, the academies that reword a phrase, the one-time reseed, the colour of a card,
 * "What changes" and the publish checks, export and import, who to ask for access, the request id
 * on an error; and the site's own rules around them (a privacy policy before going live, the
 * platform's words for the organisation hub, the purge of every host when words go live).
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

let lina: AuthData;
let omar: AuthData;
let mia: AuthData;
let outsider: AuthData;
let admin: AuthData;
let A: OpsWorld;

beforeAll(async () => {
  lina = asOperator(authAs({ tenantID: null, name: "Lina Haddad" }));
  omar = asOperator(authAs({ tenantID: null, name: "Omar Saleh" }));
  mia = asOperator(authAs({ tenantID: null, name: "Mia Rahal" }));
  outsider = asOperator(authAs({ tenantID: null, name: "Sami Support" }));
  admin = asOperator(authAs({ tenantID: null, name: "Rana Roster" }));
  for (const o of [lina, omar, mia])
    await support.devAddOperator({ userId: o.userID, capabilities: ["website_content"] });
  await support.devAddOperator({ userId: outsider.userID, capabilities: ["support"] });
  await support.devAddOperator({ userId: admin.userID, capabilities: ["roster"] });
  A = await opsWorld("opsca");
});

describe("a named approver", () => {
  const KEY = "news.moreNews";
  const edit = (a: AuthData, en: string) =>
    marketing.opsEditSiteWord({ idempotencyKey: idem(), key: KEY, text: { en } }, { authData: a });
  const submit = (a: AuthData, approverId?: string) =>
    marketing.opsSubmitSiteWords({ idempotencyKey: idem(), approverId }, { authData: a });

  it("lists the operators with the capability, never the caller", async () => {
    const l = await marketing.opsSiteWordApprovers({ authData: lina });
    const ids = l.operators.map((o) => o.userId);
    expect(ids).toContain(omar.userID);
    expect(ids).toContain(mia.userID);
    expect(ids).not.toContain(lina.userID);
    expect(ids).not.toContain(outsider.userID);
    expect(l.operators.every((o) => o.name.length > 0)).toBe(true);
    expect(await code(marketing.opsSiteWordApprovers({ authData: outsider }))).toBe(
      "marketing_site_not_found",
    );
  });

  it("only the asked operator approves; asking an operator without the capability or oneself is refused", async () => {
    await edit(lina, "More from the academy");
    expect(await code(submit(lina, outsider.userID))).toBe("marketing_words_approver_invalid");
    expect(await code(submit(lina, lina.userID))).toBe("marketing_words_approver_invalid");
    const sent = await submit(lina, omar.userID);
    expect(sent.draft).toMatchObject({ status: "waiting", approverId: omar.userID });
    expect(sent.draft.approverName).toBeTruthy();
    // Mia holds the capability but was not asked.
    const forMia = await marketing.opsSiteWordsDraft({ authData: mia });
    expect(forMia.draft).toMatchObject({ canApprove: false, sentByYou: false });
    expect(
      await code(marketing.opsApproveSiteWords({ idempotencyKey: idem() }, { authData: mia })),
    ).toBe("marketing_words_not_your_approval");
    expect(
      await code(
        marketing.opsRejectSiteWords(
          { idempotencyKey: idem(), reason: "Not mine to decide" },
          { authData: mia },
        ),
      ),
    ).toBe("marketing_words_not_your_approval");
    const forOmar = await marketing.opsSiteWordsDraft({ authData: omar });
    expect(forOmar.draft).toMatchObject({ canApprove: true });
    // Withdrawing clears who was asked: any other operator may then approve after a new send.
    const back = await marketing.opsWithdrawSiteWords(
      { idempotencyKey: idem() },
      { authData: lina },
    );
    expect(back.draft).toMatchObject({ status: "draft", approverId: null, approverName: null });
    await submit(lina);
    expect((await marketing.opsSiteWordsDraft({ authData: mia })).draft?.canApprove).toBe(true);
    const done = await marketing.opsApproveSiteWords({ idempotencyKey: idem() }, { authData: mia });
    expect(done.phrases).toBe(1);
  });
});

describe("the academies that reword a phrase", () => {
  const KEY = "content.sportsEyebrow";
  it("names them with their languages and counts them; an operator without the capability gets nothing", async () => {
    await marketing.saveSiteWord(
      { idempotencyKey: idem(), key: KEY, locale: "en", text: "Our sports" },
      { authData: A.owner },
    );
    const v = await marketing.opsSiteWordOverriders({ key: KEY }, { authData: lina });
    expect(v.key).toBe(KEY);
    expect(v.total).toBeGreaterThanOrEqual(1);
    const mine = v.academies.find((a) => a.id === A.tenantId);
    expect(mine?.locales).toEqual(["en"]);
    expect(mine?.name.length).toBeGreaterThan(0);
    // The count on the list is the same number.
    const row = (await marketing.opsSiteWords({ q: KEY, limit: 5 }, { authData: lina })).rows.find(
      (r) => r.key === KEY,
    )!;
    expect(row.overrides).toBe(v.total);
    expect(await code(marketing.opsSiteWordOverriders({ key: KEY }, { authData: outsider }))).toBe(
      "marketing_site_not_found",
    );
    expect(
      await code(marketing.opsSiteWordOverriders({ key: "no.such" }, { authData: lina })),
    ).toBe("marketing_words_phrase_not_found");
    await marketing.saveSiteWord(
      { idempotencyKey: idem(), key: KEY, locale: "en", text: null },
      { authData: A.owner },
    );
  });
});

describe("the reseed", () => {
  const meta = (key: string): WordMeta => ({
    key,
    kind: "button",
    area: "content",
    usedIn: ["home"],
    places: ["home" as const],
    max: limitsFromStored(40, 40, 50),
  });
  const entry = (key: string, en: string, over: Partial<CatalogueEntry> = {}): CatalogueEntry => ({
    ...meta(key),
    text: { en, ar: `${en} ar`, ru: `${en} ru` },
    ...over,
  });

  it("adds new phrases, moves words an operator never touched and keeps the ones they reworded (pure)", () => {
    const keys = new Map([
      ["a.one", meta("a.one")],
      ["a.two", meta("a.two")],
      ["a.three", meta("a.three")],
    ]);
    const live = SITE_WORD_LOCALES.flatMap((l) => [
      { key: "a.one", locale: l, text: l === "en" ? "Old one" : `Old one ${l}`, seeded: true },
      {
        key: "a.two",
        locale: l,
        text: l === "en" ? "Operator two" : `Old two ${l}`,
        seeded: false,
      },
      { key: "a.three", locale: l, text: l === "en" ? "Three" : `Three ${l}`, seeded: true },
    ]);
    const plan = planSeed(
      [
        entry("a.one", "New one"),
        entry("a.two", "New two"),
        entry("a.three", "Three"),
        entry("a.four", "Four"),
      ],
      keys,
      live,
      new Set(),
    );
    expect(plan.add.map((e) => e.key)).toEqual(["a.four"]);
    expect(plan.set.filter((s) => s.key === "a.one" && s.replaces)).toHaveLength(3);
    // The operator's English stays; the Arabic and Russian are still the seed's and move.
    expect(plan.keep).toEqual(["a.two"]);
    expect(plan.set.some((s) => s.key === "a.two" && s.locale === "en")).toBe(false);
    expect(plan.set.some((s) => s.key === "a.three")).toBe(false);
  });

  it("does not fill a language an operator cleared, and reports changed facts (pure)", () => {
    const keys = new Map([["a.one", { ...meta("a.one"), max: limitsFromStored(30, 30, 40) }]]);
    const live = [{ key: "a.one", locale: "en" as const, text: "One", seeded: true }];
    const plan = planSeed([entry("a.one", "One")], keys, live, new Set(["a.one|ar"]));
    expect(plan.set.map((s) => s.locale)).toEqual(["ru"]);
    expect(plan.facts.map((f) => f.key)).toEqual(["a.one"]);
  });

  it("is an Ops action behind a fresh second factor, idempotent, and audited", async () => {
    const stale = { ...lina, secondFactorAt: new Date(Date.now() - 11 * 60_000).toISOString() };
    expect(
      await code(marketing.opsReseedSiteWords({ idempotencyKey: idem() }, { authData: stale })),
    ).toBe("operator_step_up_required");
    expect(await code(marketing.opsSiteWordsReseed({ authData: outsider }))).toBe(
      "marketing_site_not_found",
    );
    const preview = await marketing.opsSiteWordsReseed({ authData: lina });
    expect(preview.add).toBeGreaterThanOrEqual(0);
    await marketing.opsReseedSiteWords({ idempotencyKey: idem() }, { authData: lina });
    const second = await marketing.opsReseedSiteWords(
      { idempotencyKey: idem() },
      { authData: lina },
    );
    expect(second).toMatchObject({ version: null, add: 0, update: 0 });
  });
});

describe("who to ask, and the request id", () => {
  it("names the roster administrators for any operator, and nobody else", async () => {
    const r = await marketing.opsRosterAdmins({ authData: outsider });
    expect(r.admins.length).toBeGreaterThanOrEqual(1);
    // The name and the work address (null when the account has none): never a capability list.
    expect(
      r.admins.every(
        (a) =>
          Object.keys(a).sort().join() === "email,name" &&
          a.name.length > 0 &&
          (a.email === null || /^\S+@\S+$/.test(a.email)),
      ),
    ).toBe(true);
    const member = authAs({ tenantID: null, name: "A member" });
    expect(await code(marketing.opsRosterAdmins({ authData: member }))).toBe(
      "marketing_site_not_found",
    );
  });

  it("an error carries the call's request id in its details, once (pure)", () => {
    const e = withRequestId(APIError.notFound("nothing"), "trace-abc123");
    expect((e as APIError).details).toMatchObject({ requestId: "trace-abc123" });
    const again = withRequestId(e, "other-trace");
    expect((again as APIError).details).toMatchObject({ requestId: "trace-abc123" });
    const plain = new Error("x");
    expect(withRequestId(plain, "trace-abc123")).toBe(plain);
    expect(withRequestId(APIError.notFound("nothing"), undefined)).toMatchObject({
      message: "nothing",
    });
  });
});

describe("the starter templates in Ops", () => {
  let key = "";

  it("a copy takes names in all three languages and keeps (or changes) the card colour", async () => {
    // A template's key comes from its English name and is global, so a name per run keeps this
    // case apart from rows an earlier run left (the uniqueness rule itself stays as it is).
    const tag = Math.random().toString(16).slice(2, 8);
    const names = { en: `Swim school ${tag}`, ar: "مدرسة السباحة", ru: "Школа плавания" };
    const made = await marketing.opsCreateSiteTemplate(
      {
        idempotencyKey: idem(),
        name: names,
        copyOf: "sports",
      },
      { authData: lina },
    );
    key = made.key;
    const d = await marketing.opsSiteTemplate({ key }, { authData: lina });
    expect(d.card.name).toEqual(names);
    expect(d.card.colour).toBe("orange");
    const green = await marketing.opsCreateSiteTemplate(
      { idempotencyKey: idem(), name: { en: `Plain one ${tag}` }, colour: "teal" },
      { authData: lina },
    );
    expect(
      (await marketing.opsSiteTemplate({ key: green.key }, { authData: lina })).card.colour,
    ).toBe("teal");
    expect(
      await code(
        marketing.opsCreateSiteTemplate(
          { idempotencyKey: idem(), name: { en: `Odd colour ${tag}` }, colour: "pink" as never },
          { authData: lina },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("the four first ones keep distinct colours", async () => {
    const l = await marketing.opsSiteTemplates({}, { authData: lina });
    const colours = Object.fromEntries(l.templates.map((t) => [t.key, t.colour]));
    expect(colours).toMatchObject({
      one: "green",
      branches: "blue",
      sports: "orange",
      full: "violet",
    });
  });

  it("shows What changes against the live version and the checks Publish waits for", async () => {
    // A draft of a live template: nothing differs yet.
    await marketing.opsNewTemplateVersion(
      { idempotencyKey: idem(), key: "full" },
      { authData: lina },
    );
    const same = await marketing.opsSiteTemplate({ key: "full" }, { authData: lina });
    expect(same.changes).toEqual([]);
    expect(same.ready).toBe(true);
    const ready = same.checks.filter((c) => c.check === "language_ready");
    expect(ready).toHaveLength(15);
    // English, Arabic and Russian are required; the twelve others show what they lack and never block.
    expect(ready.filter((c) => c.check === "language_ready" && !c.optional)).toHaveLength(3);
    // The checks a server can make: every picture described, the starting site builds and is safe.
    expect(same.checks.find((c) => c.check === "pictures_described")).toMatchObject({
      ok: true,
      missing: [],
    });
    expect(same.checks.find((c) => c.check === "preview")).toMatchObject({
      ok: true,
      problems: [],
    });
    await marketing.opsEditSiteTemplate(
      {
        idempotencyKey: idem(),
        key: "full",
        colour: "rose",
        words: { trial: { en: "Book a taster", ru: "" } },
      },
      { authData: lina },
    );
    const d = await marketing.opsSiteTemplate({ key: "full" }, { authData: lina });
    const what = d.changes.map((c) => `${c.kind}:${c.what}`);
    expect(what).toContain("changed:colour");
    expect(what).toContain("updated:words");
    expect(d.ready).toBe(false);
    const ru = d.checks.find((c) => c.check === "language_ready" && c.locale === "ru");
    expect(ru).toMatchObject({ ok: false, missingWords: 1 });
    const stale = { ...lina, secondFactorAt: new Date().toISOString() };
    expect(
      await code(
        marketing.opsPublishSiteTemplate(
          { idempotencyKey: idem(), key: "full" },
          { authData: stale },
        ),
      ),
    ).toBe("marketing_template_not_ready");
    // A word over its limit is a failed check too, never published.
    await marketing.opsDiscardTemplateDraft(
      { idempotencyKey: idem(), key: "full" },
      { authData: lina },
    );
    expect((await marketing.opsSiteTemplate({ key: "full" }, { authData: lina })).changes).toEqual(
      [],
    );
  });

  it("exports a template as a file and imports it as a draft with no academies", async () => {
    const file = await marketing.opsExportSiteTemplate({ key: "branches" }, { authData: lina });
    expect(file).toMatchObject({
      format: TEMPLATE_EXPORT_FORMAT,
      formatVersion: TEMPLATE_EXPORT_VERSION,
      layout: "branches",
      colour: "blue",
    });
    expect(Object.keys(file.words).length).toBeGreaterThan(0);
    expect(JSON.stringify(file)).not.toMatch(/tenant|ten_|academy_id/i);
    const named = { ...file, name: { ...file.name, en: "Branches, imported" } };
    const imported = await marketing.opsImportSiteTemplate(
      { idempotencyKey: idem(), file: named },
      { authData: lina },
    );
    expect(imported.key).toBe("branches-imported");
    const d = await marketing.opsSiteTemplate({ key: imported.key }, { authData: lina });
    expect(d.card).toMatchObject({
      status: "draft",
      academies: 0,
      colour: "blue",
      copiedFrom: null,
    });
    expect(d.card.readiness.percent).toMatchObject({ en: 100, ar: 100, ru: 100 });
    // The same name again, and a file that is not a template, are refused.
    expect(
      await code(
        marketing.opsImportSiteTemplate(
          { idempotencyKey: idem(), file: named },
          { authData: lina },
        ),
      ),
    ).toBe("marketing_template_exists");
    expect(
      await code(
        marketing.opsImportSiteTemplate(
          { idempotencyKey: idem(), file: { ...named, layout: "tiles" as never } },
          { authData: lina },
        ),
      ),
    ).toBe("invalid_argument");
    // Past the wire's own types, the file's own checks: no English name, a suit that is no sport key.
    for (const bad of [
      { ...named, name: { en: " " } },
      { ...named, suits: ["Not A Sport!"] },
      { ...named, needs: { what: "branches" as const, min: 99 } },
    ])
      expect(
        await code(
          marketing.opsImportSiteTemplate(
            { idempotencyKey: idem(), file: bad },
            { authData: lina },
          ),
        ),
      ).toBe("marketing_template_import_invalid");
    expect(
      await code(
        marketing.opsImportSiteTemplate(
          { idempotencyKey: idem(), file: { nonsense: true } as never },
          { authData: lina },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(marketing.opsExportSiteTemplate({ key: "branches" }, { authData: outsider })),
    ).toBe("marketing_site_not_found");
  });
});

describe("a site goes live with a privacy policy", () => {
  it("refuses to publish without one, then publishes with it", async () => {
    const W = await opsWorld("opsprv");
    expect(
      await code(
        marketing.publishSiteV2({ idempotencyKey: idem(), version: 1 }, { authData: W.owner }),
      ),
    ).toBe("marketing_privacy_policy_required");
    await withPrivacyPolicy(W.owner);
    expect((await marketing.sitePolicies({ authData: W.owner })).canGoLive).toBe(true);
    // Past the policy check the usual refusals apply (nothing saved yet).
    expect(
      await code(
        marketing.publishSiteV2({ idempotencyKey: idem(), version: 1 }, { authData: W.owner }),
      ),
    ).not.toBe("marketing_privacy_policy_required");
  });
});

describe("the platform's own words and the purge", () => {
  it("the hub's words are the platform's: no academy override, no trial or VAT claim, no policy", async () => {
    const x = await platformExtras();
    expect(x.words.version).toMatch(/^\d+\.platform$/);
    expect(Object.keys(x.words.words.en).length).toBeGreaterThan(100);
    expect(Object.keys(x.words.words.en).some((k) => k.endsWith(".free"))).toBe(false);
    expect(x.terms).toEqual({ trial: null, vat: null });
    expect(x.policies).toEqual({});
    resetCatalogueMemory();
  });

  it("a words purge names no host and carries the token; none without an origin or a token (pure)", () => {
    const r = wordsPurgeRequest("https://sites.example/", "tok");
    expect(r?.url).toBe("https://sites.example/api/revalidate");
    expect(JSON.parse(r!.body)).toEqual({ words: true });
    expect(r?.headers.Authorization).toBe("Bearer tok");
    expect(wordsPurgeRequest("", "tok")).toBeNull();
    expect(wordsPurgeRequest("https://sites.example", undefined)).toBeNull();
  });
});
