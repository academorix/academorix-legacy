import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { LOCALES as CONTENT_LOCALES } from "../../content/functions/content-rule.function";
import { LOCALE_PREFIX, SITE_LOCALES, SITE_LOCALE_IDS } from "../functions/locales.function";
import { asLocale, normalizePath } from "../../promotions/functions/promotion-rule.function";

/*
 * The site's fifteen languages live in three places that cannot import each other: the api package
 * (`WEBSITE_LOCALES`), this service (`locales.ts`) and the landing (`apps/academorix/landing/src/functions/i18n/locale.function.ts`, which
 * also marks Beta). The tests read the SOURCE of the other two and fail on any difference.
 */
const root = resolve(__dirname, "../../../../../../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

const apiList = (): { id: string; beta: boolean }[] => {
  const src = read("packages/academorix/api/src/core/comms/website.ts");
  const body = src.slice(src.indexOf("export const WEBSITE_LOCALES"));
  const end = body.indexOf("];");
  return [...body.slice(0, end).matchAll(/\{ id: "([a-z-]+)", beta: (true|false) \}/g)].map(
    (m) => ({
      id: m[1]!,
      beta: m[2] === "true",
    }),
  );
};

const apiUnion = (): string[] => {
  const src = read("packages/academorix/api/src/core/comms/website.ts");
  const at = src.indexOf("export type WebsiteContentLocale");
  const end = src.indexOf(";", at);
  return [...src.slice(at, end).matchAll(/"([a-z-]+)"/g)].map((m) => m[1]!);
};

const wireUnion = (): string[] => {
  const src = read("services/sites/website/src/modules/website/functions/content-wire.function.ts");
  const at = src.indexOf("export type ContentLocale");
  const end = src.indexOf(";", at);
  return [...src.slice(at, end).matchAll(/"([a-z-]+)"/g)].map((m) => m[1]!);
};

const landing = (): { id: string; beta: boolean }[] => {
  const src = read("apps/academorix/landing/src/functions/i18n/locale.function.ts");
  const list = src.slice(src.indexOf("export const LOCALES = ["), src.indexOf("] as const;"));
  const ids = [...list.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]!);
  const meta = src.slice(src.indexOf("export const LOCALE_META"));
  return ids.map((id) => {
    const key = id.includes("-") ? `"${id}"` : id;
    const at = meta.search(new RegExp(`\\n  ${key}: \\{`));
    const beta = /beta:\s*(true|false)/.exec(meta.slice(at))?.[1];
    return { id, beta: beta === "true" };
  });
};

describe("the site languages", () => {
  it("are fifteen, English first, every one but English and Arabic Beta", () => {
    expect(SITE_LOCALES).toHaveLength(15);
    expect(SITE_LOCALES[0]).toEqual({ id: "en", beta: false });
    expect(SITE_LOCALES.filter((l) => !l.beta).map((l) => l.id)).toEqual(["en", "ar"]);
    expect(new Set(SITE_LOCALE_IDS).size).toBe(15);
    expect(CONTENT_LOCALES).toEqual(SITE_LOCALE_IDS);
  });

  it("the api package's list is identical (ids, order, Beta flags)", () => {
    expect(apiList()).toEqual([...SITE_LOCALES]);
    expect(apiUnion()).toEqual([...SITE_LOCALE_IDS]);
  });

  it("the wire union of this service is identical", () => {
    expect(wireUnion()).toEqual([...SITE_LOCALE_IDS]);
  });

  it("the landing's list is identical (ids, order, Beta flags)", () => {
    expect(landing()).toEqual([...SITE_LOCALES]);
  });
});

describe("page paths and wording fall back across all fifteen ids", () => {
  it("a language prefix is dropped from a page path, any language", () => {
    for (const id of SITE_LOCALE_IDS) {
      expect(normalizePath(`/${id}/pricing`)).toBe("/pricing");
      expect(normalizePath(`/${id}`)).toBe("/");
    }
    expect(normalizePath("/zh-hans/product/schedule?x=1#y")).toBe("/product/schedule");
    expect(normalizePath("/pricing")).toBe("/pricing");
    // not a prefix: a page whose name merely starts like a language id
    expect(normalizePath("/deals")).toBe("/deals");
    expect(normalizePath("/french")).toBe("/french");
    expect(LOCALE_PREFIX.test("/pt-br/x")).toBe(true);
  });

  it("wording is en, ar or ru; every other language reads English and never throws", () => {
    expect(asLocale("ar")).toBe("ar");
    expect(asLocale("ru")).toBe("ru");
    for (const id of SITE_LOCALE_IDS.filter((l) => l !== "ar" && l !== "ru"))
      expect(asLocale(id)).toBe("en");
    for (const odd of [undefined, null, "", "xx", "EN", 5, {}]) expect(asLocale(odd)).toBe("en");
  });
});
