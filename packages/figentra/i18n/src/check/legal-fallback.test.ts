import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "../../definitions";
import { createI18n } from "../core/i18n";
import {
  allLegalFallbackKeys,
  APPROVED_LEGAL_LOCALES,
  LEGAL_FALLBACK_APPROVED_LINE,
  legalFallbackKeys,
  legalFallbackKeysIn,
  parseLegalFallbackKeys,
  parseLegalReview,
  presentLegalFallbackKeys,
  renderLegalFallbackKeys,
  unclearedLegalTranslations,
} from "./legal-detector";

/*
 * ACA-2987 (main hotfix #5, CTO fail-closed ruling of 29 Nov 2026): the legal and consent keys the
 * legal detector flags are listed in legal-fallback.keys and absent from every catalogue that is
 * not approved (anything but English and Arabic), so a reader of Hindi, Russian, French … sees the
 * approved English through the translator's fallback. This test regenerates the list and compares,
 * checks each catalogue, runs scripts/check.mjs red on a re-added key and renders the fallback.
 * The desktop app's own catalogue (apps/console/src/desktop-strings, check.config.json
 * legalNamespaces) is scanned the same way: its flagged keys are listed as `desktop:<key>`.
 */

const PKG = fileURLToPath(new URL("../../", import.meta.url));
const read = (rel: string): string => readFileSync(join(PKG, rel), "utf8");
const readJson = (rel: string): unknown => JSON.parse(read(rel));
const catalog = (rel: string): Record<string, string> => readJson(rel) as Record<string, string>;

const en = catalog("locales/en.json");
const review = parseLegalReview(readJson("legal-detector.json"));
const fileText = read("legal-fallback.keys");
const file = parseLegalFallbackKeys(fileText);
const mainKeys = legalFallbackKeysIn(file.keys);
const desktopKeys = legalFallbackKeysIn(file.keys, "desktop");
const desktop = (code: string) => catalog(`../../../apps/console/src/desktop-strings/${code}.json`);
const desktopEn = desktop("en");
const approved: readonly string[] = APPROVED_LEGAL_LOCALES;
const unapproved = ACADEMORIX_LOCALES.list()
  .filter((l) => !l.qa && !approved.includes(l.code))
  .map((l) => l.code);

/** Keys the 1 Dec triage (legal-detector-triage.md) named on main: consent banner, Consent Centre, agreements. */
const NAMED_ON_MAIN = [
  "consent.title",
  "consent.acceptAll",
  "mobile.consent.heading",
  "mobile.cardPhoto.agree",
  "mobile.cardPhoto.withdrawBody",
  "mobile.safety.consentKind.photo.label",
  "mobile.safety.consents.intro",
  "console.trialVideo.consent.textVersion",
  "setting.legal.foundingAgreement.version",
  "console.assistant.notice.accept",
  "mobile.footbar.connect.agreeTitle",
  "console.signup.terms",
  "console.signup.academy.dpa",
];

describe("legal-fallback.keys", () => {
  it("is exactly the legal detector's output (regenerated here and compared)", () => {
    const comments = fileText
      .split("\n")
      .slice(1)
      .filter((l) => l.startsWith("#"))
      .map((l) => l.replace(/^# ?/, ""));
    const generated = allLegalFallbackKeys(en, { desktop: desktopEn }, review);
    expect(fileText).toBe(renderLegalFallbackKeys(generated, comments));
    expect(file.keys).toEqual(generated);
    expect(mainKeys).toEqual(legalFallbackKeys(en, review));
    expect(desktopKeys).toEqual(legalFallbackKeys(desktopEn, review));
  });

  it("check.config.json names the desktop catalogue as the desktop namespace", () => {
    const config = readJson("check.config.json") as {
      legalNamespaces?: Record<string, { dir: string }>;
    };
    expect(Object.keys(config.legalNamespaces ?? {})).toEqual(["desktop"]);
    expect(config.legalNamespaces?.desktop?.dir).toBe("apps/console/src/desktop-strings");
  });

  it("starts with the approved line, names its generator and lists one sorted key per line", () => {
    expect(fileText.split("\n").find((l) => l.trim() !== "")).toBe("# approved: en ar");
    expect(LEGAL_FALLBACK_APPROVED_LINE).toBe("# approved: en ar");
    expect(file.approved).toEqual(["en", "ar"]);
    expect(fileText).toContain(
      "# Generator: node packages/figentra/i18n/scripts/legal-fallback-keys.mjs --write",
    );
    expect(file.keys).toEqual([...new Set(file.keys)].sort());
    for (const key of mainKeys) expect(key in en, `${key} is not in en.json`).toBe(true);
    for (const key of desktopKeys)
      expect(key in desktopEn, `${key} is not in desktop-strings/en.json`).toBe(true);
    // Every line is a main key or a desktop: key; no other namespace.
    expect(mainKeys.length + desktopKeys.length).toBe(file.keys.length);
  });

  it("holds the 226 keys main showed machine-translated, among them the triage's named ones", () => {
    expect(mainKeys).toHaveLength(226);
    for (const key of NAMED_ON_MAIN) expect(mainKeys, key).toContain(key);
  });

  it("holds the desktop app's first-run privacy choice and its Privacy / Terms menu items", () => {
    expect(desktopKeys).toHaveLength(16);
    expect(
      desktopKeys.filter((k) => k.startsWith("console.desktop.welcome.privacy.")),
    ).toHaveLength(14);
    expect(file.keys).toContain("desktop:console.desktop.menu.privacy");
    expect(file.keys).toContain("desktop:console.desktop.menu.terms");
    expect(file.keys).toContain("desktop:console.desktop.welcome.privacy.title");
  });

  it("English and Arabic keep every listed key in their own approved words", () => {
    const ar = catalog("locales/ar.json");
    expect(presentLegalFallbackKeys(mainKeys, en)).toEqual(mainKeys);
    expect(presentLegalFallbackKeys(mainKeys, ar)).toEqual(mainKeys);
    expect(presentLegalFallbackKeys(desktopKeys, desktopEn)).toEqual(desktopKeys);
    expect(presentLegalFallbackKeys(desktopKeys, desktop("ar"))).toEqual(desktopKeys);
  });

  for (const code of unapproved)
    it(`${code}: carries none of the listed keys (the reader sees the approved English)`, () => {
      expect(presentLegalFallbackKeys(mainKeys, catalog(`locales/${code}.json`))).toEqual([]);
    });

  it("desktop ru: carries none of the desktop keys (the desktop reader sees the approved English)", () => {
    expect(presentLegalFallbackKeys(desktopKeys, desktop("ru"))).toEqual([]);
  });

  it("runs on the 13 catalogues that are not approved", () => {
    expect(unapproved).toHaveLength(13);
  });

  it("goes red when one listed key is re-added to a catalogue that is not approved", () => {
    const hi = { ...catalog("locales/hi.json"), "consent.title": "आपकी गोपनीयता" };
    expect(presentLegalFallbackKeys(file.keys, hi)).toEqual(["consent.title"]);
    expect(unclearedLegalTranslations(en, hi, "hi", review)).toEqual(["consent.title"]);
  });
});

describe("the fallback a reader sees", () => {
  const t = (locale: string) =>
    createI18n({ locales: ACADEMORIX_LOCALES, catalogs: ACADEMORIX_CATALOGS, locale }).t as (
      key: string,
      values?: Record<string, unknown>,
    ) => string;

  it("a flagged consent key in Hindi, Russian and French renders the approved English", () => {
    for (const locale of ["hi", "ru", "fr"])
      for (const key of ["consent.title", "mobile.consent.heading", "console.signup.terms"])
        expect(t(locale)(key), `${locale} ${key}`).toBe(t("en")(key));
  });

  it("Arabic keeps its approved wording", () => {
    const ar = catalog("locales/ar.json");
    expect(ar["consent.title"]).not.toBe(en["consent.title"]);
    expect(t("ar")("consent.title")).toBe(ar["consent.title"]);
  });

  it("an ordinary key keeps its translation", () => {
    const hi = catalog("locales/hi.json");
    const key = Object.keys(hi).find(
      (k) => !mainKeys.includes(k) && hi[k] !== en[k] && !/[{}]/.test(en[k] ?? ""),
    );
    expect(key).toBeDefined();
    expect(t("hi")(key ?? "")).toBe(hi[key ?? ""]);
  });
});

/*
 * The desktop app (apps/console/src/lib/desktop-i18n.ts useDesktopT) builds its translator the same
 * way: createI18n over ACADEMORIX_LOCALES with English always loaded and the locale's own file
 * (ar, ru) once fetched. A key Russian lacks falls back to the English, never the raw key.
 */
describe("the fallback a desktop reader sees", () => {
  const catalogs = { en: desktopEn, ar: desktop("ar"), ru: desktop("ru") };
  const dt = (locale: string) =>
    createI18n({ locales: ACADEMORIX_LOCALES, catalogs, locale }).t as (
      key: string,
      values?: Record<string, unknown>,
    ) => string;

  it("the desktop privacy choice and the Privacy menu item render the approved English in Russian", () => {
    expect(ACADEMORIX_LOCALES.get("ru").catalog).toBe("ru");
    for (const key of [
      "console.desktop.welcome.privacy.title",
      "console.desktop.welcome.privacy.improveBody",
      "console.desktop.menu.privacy",
    ]) {
      expect(dt("ru")(key), key).toBe(desktopEn[key]);
      expect(dt("ru")(key), key).not.toBe(key);
    }
    for (const key of desktopKeys) expect(dt("ru")(key), key).toBe(dt("en")(key));
  });

  it("Arabic keeps its approved desktop wording and an ordinary Russian key keeps its translation", () => {
    const ar = desktop("ar");
    const ru = desktop("ru");
    expect(ar["console.desktop.welcome.privacy.title"]).not.toBe(
      desktopEn["console.desktop.welcome.privacy.title"],
    );
    expect(dt("ar")("console.desktop.welcome.privacy.title")).toBe(
      ar["console.desktop.welcome.privacy.title"],
    );
    const key = Object.keys(ru).find((k) => ru[k] !== desktopEn[k] && !/[{}]/.test(ru[k] ?? ""));
    expect(key).toBeDefined();
    expect(dt("ru")(key ?? "")).toBe(ru[key ?? ""]);
  });
});

/*
 * The command itself: scripts/check.mjs exits 1 when a listed key is in a catalogue that is not
 * approved, or when legal-fallback.keys is not the detector's output. It runs in a copy of the
 * package (as in check-cli.test.ts): the scripts, the check modules, a small config, tiny
 * catalogues; the real node_modules are linked in.
 */
describe("scripts/check.mjs and legal-fallback.keys", () => {
  const tmp = mkdtempSync(join(tmpdir(), "i18n-legal-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  const fake = join(tmp, "a", "b", "pkg");
  for (const dir of ["scripts", "src/check", "locales"])
    mkdirSync(join(fake, dir), { recursive: true });
  copyFileSync(join(PKG, "scripts", "check.mjs"), join(fake, "scripts", "check.mjs"));
  copyFileSync(
    join(PKG, "scripts", "legal-fallback-keys.mjs"),
    join(fake, "scripts", "legal-fallback-keys.mjs"),
  );
  for (const f of ["check.ts", "legal-detector.ts"])
    copyFileSync(join(PKG, "src", "check", f), join(fake, "src", "check", f));
  symlinkSync(join(PKG, "node_modules"), join(fake, "node_modules"));
  writeFileSync(
    join(fake, "check.config.json"),
    JSON.stringify({
      source: "locales/en.json",
      targets: ["locales/ar.json", "locales/ru.json"],
      partialTargets: ["locales/hi.json"],
      allowIdentical: [],
      allow: [],
      shellDirs: [],
      shellFiles: [],
    }),
  );
  writeFileSync(
    join(fake, "legal-detector.json"),
    JSON.stringify({ reviewed: {}, allow: [], except: {} }),
  );
  const enFake = { "x.title": "Title", "x.consent": "I agree to the rules" };
  writeFileSync(join(fake, "locales", "en.json"), JSON.stringify(enFake));
  writeFileSync(
    join(fake, "locales", "ar.json"),
    JSON.stringify({ "x.title": "العنوان", "x.consent": "أوافق على القواعد" }),
  );
  const gen = (...args: string[]) =>
    spawnSync(process.execPath, [join(fake, "scripts", "legal-fallback-keys.mjs"), ...args], {
      encoding: "utf8",
    });
  const check = (ru: Record<string, string>, hi: Record<string, string>) => {
    writeFileSync(join(fake, "locales", "ru.json"), JSON.stringify(ru));
    writeFileSync(join(fake, "locales", "hi.json"), JSON.stringify(hi));
    return spawnSync(process.execPath, [join(fake, "scripts", "check.mjs")], { encoding: "utf8" });
  };

  it("the generator writes the flagged key and its --check then passes", () => {
    expect(gen("--write").status).toBe(0);
    const keys = parseLegalFallbackKeys(readFileSync(join(fake, "legal-fallback.keys"), "utf8"));
    expect(keys).toEqual({ approved: ["en", "ar"], keys: ["x.consent"] });
    expect(gen().status).toBe(0);
  });

  it("exits 0 when the machine catalogues leave the listed key to English", () => {
    const r = check({ "x.title": "Заголовок" }, { "x.title": "शीर्षक" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("exits 1 and names the key when a listed key is re-added to a full or a partial target", () => {
    const ru = check({ "x.title": "Заголовок", "x.consent": "Я согласен" }, { "x.title": "शीर्षक" });
    expect(ru.status).toBe(1);
    expect(ru.stderr).toContain('locales/ru.json: carries the legal or consent text "x.consent"');
    const hi = check({ "x.title": "Заголовок" }, { "x.title": "शीर्षक", "x.consent": "मैं सहमत हूँ" });
    expect(hi.status).toBe(1);
    expect(hi.stderr).toContain('locales/hi.json: carries the legal or consent text "x.consent"');
  });

  it("exits 1 when legal-fallback.keys is not the detector's output", () => {
    writeFileSync(join(fake, "legal-fallback.keys"), `${LEGAL_FALLBACK_APPROVED_LINE}\n`);
    expect(gen().status).toBe(1);
    const r = check({ "x.title": "Заголовок" }, { "x.title": "शीर्षक" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("legal-fallback.keys is not the legal detector's output");
    expect(gen("--write").status).toBe(0);
  });
});

/*
 * Rule 5 covers the desktop app's catalogue too: with `legalNamespaces` naming a desktop-strings
 * directory, the generator lists its flagged keys as `desktop:<key>` and scripts/check.mjs exits 1
 * when a locale file there that is not approved carries one, or when that directory has no en.json.
 */
describe("scripts/check.mjs and the desktop namespace", () => {
  const tmp = mkdtempSync(join(tmpdir(), "i18n-legal-desktop-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  const fake = join(tmp, "a", "b", "pkg");
  const desk = join(tmp, "desk");
  for (const dir of ["scripts", "src/check", "locales"])
    mkdirSync(join(fake, dir), { recursive: true });
  mkdirSync(desk);
  copyFileSync(join(PKG, "scripts", "check.mjs"), join(fake, "scripts", "check.mjs"));
  copyFileSync(
    join(PKG, "scripts", "legal-fallback-keys.mjs"),
    join(fake, "scripts", "legal-fallback-keys.mjs"),
  );
  for (const f of ["check.ts", "legal-detector.ts"])
    copyFileSync(join(PKG, "src", "check", f), join(fake, "src", "check", f));
  symlinkSync(join(PKG, "node_modules"), join(fake, "node_modules"));
  const config = (dir: string) =>
    writeFileSync(
      join(fake, "check.config.json"),
      JSON.stringify({
        source: "locales/en.json",
        targets: ["locales/ar.json", "locales/ru.json"],
        allowIdentical: [],
        allow: [],
        shellDirs: [],
        shellFiles: [],
        legalNamespaces: { desktop: { dir } },
      }),
    );
  config("desk");
  writeFileSync(
    join(fake, "legal-detector.json"),
    JSON.stringify({ reviewed: {}, allow: [], except: {} }),
  );
  writeFileSync(join(fake, "locales", "en.json"), JSON.stringify({ "x.title": "Title" }));
  writeFileSync(join(fake, "locales", "ar.json"), JSON.stringify({ "x.title": "العنوان" }));
  writeFileSync(join(fake, "locales", "ru.json"), JSON.stringify({ "x.title": "Заголовок" }));
  writeFileSync(
    join(desk, "en.json"),
    JSON.stringify({ "d.menu.quit": "Quit", "d.welcome.privacy.title": "Your privacy" }),
  );
  writeFileSync(
    join(desk, "ar.json"),
    JSON.stringify({ "d.menu.quit": "إنهاء", "d.welcome.privacy.title": "خصوصيتك" }),
  );
  const gen = (...args: string[]) =>
    spawnSync(process.execPath, [join(fake, "scripts", "legal-fallback-keys.mjs"), ...args], {
      encoding: "utf8",
    });
  const check = (ru: Record<string, string>) => {
    writeFileSync(join(desk, "ru.json"), JSON.stringify(ru));
    return spawnSync(process.execPath, [join(fake, "scripts", "check.mjs")], { encoding: "utf8" });
  };

  it("the generator lists the flagged desktop key with the desktop: prefix", () => {
    expect(gen("--write").status).toBe(0);
    const keys = parseLegalFallbackKeys(readFileSync(join(fake, "legal-fallback.keys"), "utf8"));
    expect(keys).toEqual({ approved: ["en", "ar"], keys: ["desktop:d.welcome.privacy.title"] });
    expect(gen().status).toBe(0);
  });

  it("exits 0 when the desktop ru.json leaves the listed key to English", () => {
    const r = check({ "d.menu.quit": "Выход" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("exits 1 and names the key when the desktop ru.json carries it again", () => {
    const r = check({
      "d.menu.quit": "Выход",
      "d.welcome.privacy.title": "Ваша конфиденциальность",
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(
      'desk/ru.json: carries the legal or consent text "desktop:d.welcome.privacy.title"',
    );
  });

  it("exits 1 when the named desktop directory has no en.json", () => {
    config("nowhere");
    const r = check({ "d.menu.quit": "Выход" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("legalNamespaces.desktop: nowhere/en.json not found");
    expect(gen().status).not.toBe(0);
    config("desk");
  });
});
