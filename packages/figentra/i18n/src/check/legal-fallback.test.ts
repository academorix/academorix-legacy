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
  APPROVED_LEGAL_LOCALES,
  LEGAL_FALLBACK_APPROVED_LINE,
  legalFallbackKeys,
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
 */

const PKG = fileURLToPath(new URL("../../", import.meta.url));
const read = (rel: string): string => readFileSync(join(PKG, rel), "utf8");
const readJson = (rel: string): unknown => JSON.parse(read(rel));
const catalog = (rel: string): Record<string, string> => readJson(rel) as Record<string, string>;

const en = catalog("locales/en.json");
const review = parseLegalReview(readJson("legal-detector.json"));
const fileText = read("legal-fallback.keys");
const file = parseLegalFallbackKeys(fileText);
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
    expect(fileText).toBe(renderLegalFallbackKeys(legalFallbackKeys(en, review), comments));
    expect(file.keys).toEqual(legalFallbackKeys(en, review));
  });

  it("starts with the approved line, names its generator and lists one sorted key per line", () => {
    expect(fileText.split("\n").find((l) => l.trim() !== "")).toBe("# approved: en ar");
    expect(LEGAL_FALLBACK_APPROVED_LINE).toBe("# approved: en ar");
    expect(file.approved).toEqual(["en", "ar"]);
    expect(fileText).toContain(
      "# Generator: node packages/figentra/i18n/scripts/legal-fallback-keys.mjs --write",
    );
    expect(file.keys).toEqual([...new Set(file.keys)].sort());
    for (const key of file.keys) expect(key in en, `${key} is not in en.json`).toBe(true);
  });

  it("holds the 226 keys main showed machine-translated, among them the triage's named ones", () => {
    expect(file.keys).toHaveLength(226);
    for (const key of NAMED_ON_MAIN) expect(file.keys, key).toContain(key);
  });

  it("English and Arabic keep every listed key in their own approved words", () => {
    const ar = catalog("locales/ar.json");
    expect(presentLegalFallbackKeys(file.keys, en)).toEqual(file.keys);
    expect(presentLegalFallbackKeys(file.keys, ar)).toEqual(file.keys);
  });

  for (const code of unapproved)
    it(`${code}: carries none of the listed keys (the reader sees the approved English)`, () => {
      expect(presentLegalFallbackKeys(file.keys, catalog(`locales/${code}.json`))).toEqual([]);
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
      (k) => !file.keys.includes(k) && hi[k] !== en[k] && !/[{}]/.test(en[k] ?? ""),
    );
    expect(key).toBeDefined();
    expect(t("hi")(key ?? "")).toBe(hi[key ?? ""]);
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
