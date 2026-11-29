import { checkValue } from "@academorix/settings";
import { beforeAll, describe, expect, it } from "vitest";
import { settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import identitySettings from "../functions/settings";

/*
 * LANG-L01d (ACA-2070): a member's language (`appearance.locale`, user scope) offers the fifteen
 * languages of LANGUAGES-15.md. The phone saves it through the Settings Service
 * (`useSaveSetting` → `settings.putValue`, scope "user"); a value outside the fifteen is refused.
 */

const FIFTEEN = [
  "en",
  "ar",
  "ru",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
] as const;

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

type Auth = ReturnType<typeof authAs>;
let member: Auth;

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "locale group",
    slug: testSlug("loc"),
    name: "locale academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  member = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
});

const save = (value: unknown) =>
  settings.putValue(
    { idempotencyKey: idem(), scope: "user", key: "appearance.locale", value },
    { authData: member },
  );

const current = async () =>
  (await settings.effective({ scope: "user" }, { authData: member })).entries.find(
    (e) => e.key === "appearance.locale",
  )!;

describe("appearance.locale offers the fifteen languages (LANG-L01d)", () => {
  it("the registry lists exactly the fifteen, English first", () => {
    const def = identitySettings["appearance.locale"];
    expect(def.default).toBe("en");
    expect(def.scopes).toEqual(["user"]);
    const options = def.ui?.options ?? [];
    expect(options.map((o) => o.id)).toEqual([...FIFTEEN]);
    for (const o of options) expect(o.i18n).toBe(`setting.option.locale.${o.id}`);
    for (const locale of FIFTEEN) expect(checkValue(def, locale)).toBeNull();
    expect(checkValue(def, "xx")).not.toBeNull();
  });

  it("a phone saves each of the fifteen and reads it back", async () => {
    for (const locale of FIFTEEN) {
      expect(await code(save(locale))).toBe("ok");
      expect(await current()).toMatchObject({ value: locale, source: "user" });
    }
  });

  it("refuses a language outside the fifteen", async () => {
    for (const bad of ["xx", "zh", "pt", "EN"])
      expect(await code(save(bad))).toBe("invalid_argument");
  });
});
