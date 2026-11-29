import { errorCodeOf } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { marketing, support, tenancy } from "~encore/clients";

import { opsWorld } from "../../../../../../academy/scheduling/src/__tests__/test-world";
import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import { asOperator } from "../../../../../../platform/settings/src/__tests__/test-fixtures";
import { resetNativeReads } from "../actions/site-language-reads";
import { publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * The native reader's record per language (Ops → Website → Words → Languages) and the Beta rule at
 * publish (owner, 16 Nov 2026): a site that turns on a Beta language needs the academy's one
 * confirmation, or a native reader's record, before it goes live.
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

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

describe("Ops: the native reader's record", () => {
  let lina: AuthData;
  let outsider: AuthData;
  let admin: AuthData;

  beforeAll(async () => {
    lina = asOperator(authAs({ tenantID: null, name: "Lina Haddad" }));
    outsider = asOperator(authAs({ tenantID: null, name: "Sami Support" }));
    admin = asOperator(authAs({ tenantID: null, name: "Rana Roster" }));
    await support.devAddOperator({ userId: lina.userID, capabilities: ["website_content"] });
    await support.devAddOperator({ userId: outsider.userID, capabilities: ["support"] });
    await support.devAddOperator({
      userId: admin.userID,
      capabilities: ["website_content", "roster"],
    });
    resetNativeReads();
  });
  afterEach(() => resetNativeReads());

  const read = (a: AuthData, over: Record<string, string> = {}) =>
    marketing.opsRecordLanguageRead(
      {
        idempotencyKey: idem(),
        locale: "hi",
        readerName: "Anjali Verma",
        readOn: daysAgo(2),
        ...over,
      },
      { authData: a },
    );
  const clear = (a: AuthData, locale = "hi") =>
    marketing.opsClearLanguageRead({ idempotencyKey: idem(), locale }, { authData: a });

  it("without the website capability the routes do not exist", async () => {
    for (const as of [outsider, authAs({ tenantID: null, name: "A member" })]) {
      expect(await code(marketing.opsSiteWordLanguages({ authData: as }))).toBe(
        "marketing_site_not_found",
      );
      expect(await code(read(as))).toBe("marketing_site_not_found");
      expect(await code(clear(as))).toBe("marketing_site_not_found");
    }
  });

  it("lists the fifteen languages in the owner's order, none read at first", async () => {
    await clear(lina);
    const { languages } = await marketing.opsSiteWordLanguages({ authData: lina });
    expect(languages.map((l) => l.locale)).toEqual([
      "en",
      "ar",
      "hi",
      "ur",
      "bn",
      "ml",
      "fil",
      "fa",
      "ru",
      "zh-Hans",
      "fr",
      "es",
      "pt-BR",
      "de",
      "tr",
    ]);
    expect(languages.filter((l) => l.beta)).toHaveLength(12);
    expect(languages.find((l) => l.locale === "ru")).toMatchObject({ beta: false, read: null });
    expect(languages.find((l) => l.locale === "hi")).toMatchObject({ beta: true, read: null });
  });

  it("records a read with who, the day and which operator; a new read replaces it; clearing takes it back", async () => {
    const one = await read(lina, { readOn: daysAgo(3) });
    expect(one.language).toMatchObject({
      locale: "hi",
      beta: true,
      read: { readerName: "Anjali Verma", readOn: daysAgo(3), recordedBy: "Lina Haddad" },
    });
    expect(new Date(one.language.read!.recordedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
    const two = await read(admin, { readerName: "  Ravi Menon  ", readOn: today() });
    expect(two.language.read).toMatchObject({
      readerName: "Ravi Menon",
      readOn: today(),
      recordedBy: "Rana Roster",
    });
    const listed = await marketing.opsSiteWordLanguages({ authData: lina });
    expect(listed.languages.filter((l) => l.read !== null).map((l) => l.locale)).toEqual(["hi"]);
    expect((await clear(lina)).language).toMatchObject({ locale: "hi", read: null });
    // Taking back a record that is not there is not an error.
    expect((await clear(lina)).language.read).toBeNull();
  });

  it("refuses a language that ships, an unknown one, a bad name and a bad or future day", async () => {
    expect(await code(read(lina, { locale: "en" }))).toBe("marketing_words_language_not_beta");
    expect(await code(read(lina, { locale: "ru" }))).toBe("marketing_words_language_not_beta");
    expect(await code(read(lina, { locale: "xx" }))).toBe("marketing_words_phrase_not_found");
    expect(await code(read(lina, { readerName: "A" }))).toBe("marketing_words_reader_invalid");
    expect(await code(read(lina, { readerName: "x".repeat(81) }))).toBe(
      "marketing_words_reader_invalid",
    );
    expect(await code(read(lina, { readOn: "2026-02-30" }))).toBe(
      "marketing_words_read_date_invalid",
    );
    expect(await code(read(lina, { readOn: "11/10/2026" }))).toBe(
      "marketing_words_read_date_invalid",
    );
    expect(await code(read(lina, { readOn: "2999-01-01" }))).toBe(
      "marketing_words_read_date_future",
    );
    expect(await code(clear(lina, "xx"))).toBe("marketing_words_phrase_not_found");
    // None of the refusals wrote anything.
    const { languages } = await marketing.opsSiteWordLanguages({ authData: lina });
    expect(languages.every((l) => l.read === null)).toBe(true);
  });

  it("a repeat with the same idempotency key is one write", async () => {
    const key = idem();
    const body = { idempotencyKey: key, locale: "bn", readerName: "Tania Rahman", readOn: today() };
    const a = await marketing.opsRecordLanguageRead(body, { authData: lina });
    const b = await marketing.opsRecordLanguageRead(body, { authData: lina });
    expect(b).toEqual(a);
    await clear(lina, "bn");
  });

  it("is in the operator trail with the language code only, never the reader's name", async () => {
    await read(lina, { locale: "ml", readerName: "Sreeja Nair" });
    await clear(lina, "ml");
    const { entries } = await support.operatorTrail({ limit: 100 }, { authData: admin });
    const mine = entries.filter((e) => e.action.startsWith("site_words.language_read"));
    expect(mine.map((e) => e.action)).toEqual(
      expect.arrayContaining(["site_words.language_read", "site_words.language_read_cleared"]),
    );
    expect(mine.some((e) => e.body.includes("ml"))).toBe(true);
    for (const e of mine) {
      expect(e.body).not.toMatch(/Anjali|Ravi|Sreeja|Tania/);
      expect(e.tenantId).toBeNull();
    }
  });
});

describe("the Beta rule at publish", () => {
  let owner: AuthData;
  let lina: AuthData;

  const draft = (locales: string[], betaConfirmed?: string[]) => ({
    schema: 2 as const,
    defaultLocale: "en" as const,
    locales: locales as never,
    ...(betaConfirmed ? { betaConfirmed: betaConfirmed as never } : {}),
    design: { preset: "bold" as const, mode: "system" as const },
    announcement: null,
    header: { links: [], button: null },
    footer: { links: [] },
    pages: [{ id: "home", path: "/", title: { en: "Home" }, sections: [] }],
    seo: {},
  });

  const publish = async (locales: string[], betaConfirmed?: string[]) => {
    const v = await marketing.siteEditorV2({ authData: owner });
    const saved = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: draft(locales, betaConfirmed) },
      { authData: owner },
    );
    return publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: owner });
  };

  beforeAll(async () => {
    const w = await opsWorld("betar");
    owner = w.owner;
    await tenancy.academyProfile({ tenantId: w.tenantId });
    lina = asOperator(authAs({ tenantID: null, name: "Lina Betar" }));
    await support.devAddOperator({ userId: lina.userID, capabilities: ["website_content"] });
    for (const l of ["hi", "ur"])
      await marketing.opsClearLanguageRead(
        { idempotencyKey: idem(), locale: l },
        { authData: lina },
      );
    resetNativeReads();
  });
  afterEach(() => resetNativeReads());

  it("a site in English and Arabic publishes with no confirmation", async () => {
    const out = await publish(["en", "ar"]);
    expect(out.result.site).toBe("ok");
  });

  it("a site that turns on a Beta language without the confirmation is refused with a clear code", async () => {
    let err: { code?: string; message?: string; details?: unknown } = {};
    try {
      await publish(["en", "hi"]);
    } catch (e) {
      err = e as typeof err;
    }
    expect(err.code).toBe("failed_precondition");
    expect(errorCodeOf(err.details)).toBe("marketing_site_beta_language_not_confirmed");
    expect(err.message).toMatch(/Hindi is a Beta language/);
    expect((err.details as { betaLanguages: string[] }).betaLanguages).toEqual(["hi"]);
    // More than one is named together.
    expect(await code(publish(["en", "hi", "ur"]))).toBe(
      "marketing_site_beta_language_not_confirmed",
    );
  });

  it("the academy's one confirmation lets it publish; confirming one language does not cover another", async () => {
    expect((await publish(["en", "hi"], ["hi"])).result.site).toBe("ok");
    expect(await code(publish(["en", "hi", "ur"], ["hi"]))).toBe(
      "marketing_site_beta_language_not_confirmed",
    );
    expect((await publish(["en", "hi", "ur"], ["hi", "ur"])).result.site).toBe("ok");
  });

  it("a native reader's record stands in for the confirmation, until it is taken back", async () => {
    await marketing.opsRecordLanguageRead(
      { idempotencyKey: idem(), locale: "ur", readerName: "Imran Qureshi", readOn: today() },
      { authData: lina },
    );
    const view = await marketing.siteEditorV2({ authData: owner });
    expect(view.languages).toBeDefined();
    expect((await publish(["en", "ur"])).result.site).toBe("ok");
    // The editor view no longer calls it Beta once a reader has read it.
    const after = await marketing.siteEditorV2({ authData: owner });
    expect(after.languages.find((l) => l.locale === "ur")).toMatchObject({
      beta: false,
      betaConfirmed: true,
    });
    await marketing.opsClearLanguageRead(
      { idempotencyKey: idem(), locale: "ur" },
      { authData: lina },
    );
    expect(await code(publish(["en", "ur"]))).toBe("marketing_site_beta_language_not_confirmed");
  });
});
