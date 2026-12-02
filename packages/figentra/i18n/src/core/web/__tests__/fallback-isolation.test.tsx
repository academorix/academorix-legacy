/**
 * @file fallback-isolation.test.tsx
 * @description ACA-3020 (CTO, 1 Dec 2026): on the web, a key `legal-fallback.keys` lists is drawn in
 * Urdu and Persian as `<bdi lang="en" dir="ltr">` around the approved English, through the same
 * path every screen uses (`<T>`, `useTn`, `useMarkFallback` with the console's and Ops's
 * `markFallbackWeb`), while a string the language translates stays as it is.
 *   - Auto-coverage: every key of the file, read at test time.
 *   - One block per web screen family (console consent and legal settings, sign-up, privacy choices
 *     and the cookie banner, trial and match video): the listed keys its screens name, and that
 *     those screens draw none of them with a plain t() outside `fallback-isolation.json`.
 *   - A key the list gains is marked with no code change: only the catalogue loses it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "../../definitions";
import { createTranslator, type Catalog } from "../../translator";
import {
  listedKeyLiterals,
  parseFallbackIsolation,
  plainListedCalls,
} from "../../check/fallback-isolation";
import { parseLegalFallbackKeys, splitLegalFallbackKey } from "../../check/legal-detector";
import { createI18n } from "../../i18n";
import {
  I18nProvider,
  markFallback,
  T,
  useI18n,
  useMarkFallback,
  useTn,
} from "../../react/context";
import { markFallbackWeb } from "../fallback";

const PKG = fileURLToPath(new URL("../../../../", import.meta.url));
const ROOT = join(PKG, "..", "..", "..");
const read = (rel: string): string => readFileSync(join(PKG, rel), "utf8");
const legal = parseLegalFallbackKeys(read("legal-fallback.keys"));
const listed: ReadonlySet<string> = new Set(legal.keys);
const inventory = parseFallbackIsolation(JSON.parse(read("fallback-isolation.json")));
const en: Catalog = ACADEMORIX_CATALOGS.en ?? {};
/** The catalogues by locale code, indexable by any code (the generated type names each one). */
const CATALOGS: Readonly<Record<string, Catalog>> = ACADEMORIX_CATALOGS;
const english = createTranslator({ locale: "en", messages: en });
const RTL_UNAPPROVED = ["ur", "fa"] as const;
const BIDI_CONTROLS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
const OPEN = '<bdi lang="en" dir="ltr">';

/** HTML the server renderer writes for a text node. */
const escapeHtml = (s: string): string =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");

/** Draws each key as one `<p>` in `locale`, through T, useTn and useMarkFallback. */
function page(
  locale: string,
  keys: readonly string[],
  catalogs: Readonly<Record<string, Catalog>> = CATALOGS,
): string[][] {
  function Rows() {
    const { t } = useI18n();
    const tn = useTn();
    const mark = useMarkFallback();
    return (
      <>
        {keys.map((k) => (
          <div key={k}>
            <p>
              <T k={k} />
            </p>
            <p>{tn(k)}</p>
            <p>{mark(k, t(k))}</p>
          </div>
        ))}
      </>
    );
  }
  const html = renderToStaticMarkup(
    <I18nProvider
      catalogs={catalogs}
      locale={locale}
      locales={ACADEMORIX_LOCALES}
      renderFallback={markFallbackWeb}
    >
      <Rows />
    </I18nProvider>,
  );
  return [...html.matchAll(/<div>(.*?)<\/div>/gs)].map((m) =>
    [...(m[1] ?? "").matchAll(/<p>(.*?)<\/p>/gs)].map((p) => p[1] ?? ""),
  );
}

/** Every listed key a family's screens name, and the screens' plain calls outside the inventory. */
function family(files: readonly string[]) {
  const keys = new Set<string>();
  const stray: string[] = [];
  for (const file of files) {
    const src = readFileSync(join(ROOT, file), "utf8");
    for (const k of listedKeyLiterals(src, listed)) if (en[k] !== undefined) keys.add(k);
    for (const c of plainListedCalls(src, listed)) {
      const e = inventory.plainCalls.find((p) => p.file === file && p.key === c.key);
      if (!e) stray.push(`${file}:${c.line} ${c.key}`);
    }
  }
  return { keys: [...keys].sort(), stray };
}

/** A key the language translates, as plain text the renderer will not escape differently. */
function translatedIn(locale: string, candidates: readonly string[]): string {
  const cat = CATALOGS[locale] ?? {};
  return (
    candidates.find(
      (k) => cat[k] !== undefined && cat[k] !== en[k] && !/[{}&<>"']/.test(cat[k] ?? ""),
    ) ?? "common.cancel"
  );
}

describe("auto-coverage: every key of legal-fallback.keys, in Urdu and Persian (web)", () => {
  const keys = legal.keys.filter((k) => en[k] !== undefined);

  it("reads the list from the file", () => {
    expect(keys.length).toBeGreaterThan(300);
    for (const code of RTL_UNAPPROVED) {
      expect(ACADEMORIX_LOCALES.get(code).dir).toBe("rtl");
      expect(legal.approved).not.toContain(code);
    }
  });

  it.each(RTL_UNAPPROVED)(
    "%s: T, useTn and useMarkFallback draw each as <bdi lang=en dir=ltr>",
    (code) => {
      const rows = page(code, keys);
      expect(rows).toHaveLength(keys.length);
      rows.forEach((cells, i) => {
        const key = keys[i] ?? "";
        const want = `${OPEN}${escapeHtml(english(key))}</bdi>`;
        for (const cell of cells) {
          expect(cell, `${code} ${key}`).toBe(want);
          expect(cell, `${code} ${key}`).not.toMatch(BIDI_CONTROLS);
        }
      });
    },
  );

  it("English and Arabic (approved) draw the same keys unmarked", () => {
    for (const code of ["en", "ar"]) {
      const rows = page(code, keys.slice(0, 40));
      for (const cells of rows) for (const cell of cells) expect(cell).not.toContain("<bdi");
    }
  });
});

const FAMILIES: Record<string, readonly string[]> = {
  "console consent and legal settings": [
    "apps/academorix/console/src/components/dashboard/setup/accept-agreement-dialog.tsx",
    "apps/academorix/console/src/components/dashboard/setup/requirements-centre.tsx",
    "apps/academorix/console/src/components/dashboard/settings/ai-page.tsx",
    "apps/academorix/console/src/components/dashboard/settings/ai-video-outside-us-card.tsx",
    "apps/academorix/console/src/components/dashboard/settings/privacy-cards.tsx",
    "apps/academorix/console/src/components/dashboard/settings/specs.tsx",
    "apps/academorix/console/src/components/dashboard/settings/staff-photos-panel.tsx",
    "apps/academorix/console/src/components/dashboard/settings/organization-page.tsx",
    "apps/academorix/console/src/components/dashboard/staff/photo-notice.tsx",
    "apps/academorix/console/src/components/dashboard/staff/reuse-photo-step.tsx",
    "apps/academorix/console/src/components/family-consent/family-consent-step.tsx",
    "apps/academorix/console/src/components/dashboard/apps/apps-store.tsx",
  ],
  "sign-up": [
    "apps/academorix/console/src/components/signup/academy-step.tsx",
    "apps/academorix/console/src/components/signup/account-step.tsx",
    "apps/academorix/console/src/components/signup/region-choice.tsx",
    "apps/academorix/console/src/components/auth/sign-in/method-step.tsx",
  ],
  "privacy choices and the cookie banner": [
    "apps/academorix/console/src/components/platform/privacy-choices.tsx",
    "apps/academorix/console/src/components/analytics/analytics.tsx",
    "apps/academorix/console/src/components/platform/account-drawer.tsx",
    "apps/academorix/console/src/components/platform/settings-window/you-body.tsx",
  ],
  "trial and match video": [
    "apps/academorix/console/src/components/dashboard/trials/trial-video.tsx",
    "apps/academorix/console/src/components/dashboard/video/match-review.tsx",
    "apps/academorix/console/src/components/dashboard/video/highlight-queue.tsx",
    "apps/academorix/console/src/components/dashboard/video/skills.tsx",
  ],
};

describe.each(Object.entries(FAMILIES))("screen family: %s (web)", (_name, files) => {
  const { keys, stray } = family(files);

  it("its screens name listed keys and draw none with a plain t() outside fallback-isolation.json", () => {
    expect(keys.length).toBeGreaterThan(0);
    expect(stray).toEqual([]);
  });

  it.each(RTL_UNAPPROVED)(
    "%s: each listed key it shows gets lang=en dir=ltr; a translated string is unchanged",
    (code) => {
      for (const [i, cells] of page(code, keys).entries()) {
        const key = keys[i] ?? "";
        for (const cell of cells)
          expect(cell, `${code} ${key}`).toBe(`${OPEN}${escapeHtml(english(key))}</bdi>`);
      }
      const own = translatedIn(code, ["common.cancel", "common.save", "consent.cookies"]);
      const [cells] = page(code, [own]);
      for (const cell of cells ?? []) expect(cell).toBe(CATALOGS[code]?.[own]);
    },
  );
});

/**
 * Keys a screen builds at run time (`<prefix>${kind}`), which the plain-call scan cannot see: each
 * screen draws them through `useMarkFallback` (`mark(\`<prefix>${...}\`, text)`), so every listed key
 * under the prefix is marked in Urdu and Persian.
 */
const DYNAMIC: Record<string, { prefixes: readonly string[]; files: readonly string[] }> = {
  "console safety consents (consent names)": {
    prefixes: ["console.care.safety.kit.consentKind."],
    files: [
      "apps/academorix/console/src/components/dashboard/athletes/profile-guardians.tsx",
      "apps/academorix/console/src/components/dashboard/safety/consent-report-view.tsx",
    ],
  },
  "console agreements (names, what they unlock, the acceptance group)": {
    prefixes: [
      "console.setup.requirements.centre.key.",
      "console.setup.requirements.centre.unlocks.",
      "console.setup.requirements.centre.group.",
      "console.setup.requirements.centre.groupWho.",
    ],
    files: ["apps/academorix/console/src/components/dashboard/setup/requirements-centre.tsx"],
  },
  "console agreement dialog (what it unlocks)": {
    prefixes: ["console.setup.requirements.centre.unlocks."],
    files: ["apps/academorix/console/src/components/dashboard/setup/accept-agreement-dialog.tsx"],
  },
  "console settings groups (Legal)": {
    prefixes: ["settingGroup."],
    files: [
      "apps/academorix/console/src/components/dashboard/settings/framework/framework-page.tsx",
    ],
  },
  "console family consent report (where it was given)": {
    prefixes: ["familyConsent.given.channel."],
    files: ["apps/academorix/console/src/components/dashboard/safety/family-consent-report.tsx"],
  },
};

describe.each(Object.entries(DYNAMIC))("run-time keys: %s (web)", (_name, { prefixes, files }) => {
  const keys = legal.keys.filter(
    (k) => prefixes.some((p) => k.startsWith(p)) && en[k] !== undefined,
  );

  it("the list names keys under the prefix, and each screen marks the prefix where it draws it", () => {
    expect(keys.length).toBeGreaterThan(0);
    for (const file of files) {
      const src = readFileSync(join(ROOT, file), "utf8");
      const marked = prefixes.filter((p) =>
        new RegExp(`mark\\(\\s*\`${p.replaceAll(".", "\\.")}\\$\\{`).test(src),
      );
      expect(marked.length, file).toBeGreaterThan(0);
    }
  });

  it.each(RTL_UNAPPROVED)("%s: each listed key under the prefix gets lang=en dir=ltr", (code) => {
    for (const [i, cells] of page(code, keys).entries()) {
      const key = keys[i] ?? "";
      for (const cell of cells)
        expect(cell, `${code} ${key}`).toBe(`${OPEN}${escapeHtml(english(key))}</bdi>`);
    }
  });
});

describe("a key the list gains is marked with no code change", () => {
  // A string Urdu translates today, drawn by the same component a screen uses.
  const urdu: Catalog = CATALOGS.ur ?? {};
  const fresh =
    Object.keys(urdu).find(
      (k) => !listed.has(k) && urdu[k] !== en[k] && !/[{}&<>"']/.test(`${urdu[k]}${en[k] ?? ""}`),
    ) ?? "";

  it("before: translated, drawn as Urdu with no mark", () => {
    expect(fresh).not.toBe("");
    const [cells] = page("ur", [fresh]);
    for (const cell of cells ?? []) expect(cell).toBe(urdu[fresh]);
  });

  it("after listing it (the gate drops it from every unapproved catalogue): drawn <bdi lang=en dir=ltr>", () => {
    const relisted = new Set([...listed, fresh]);
    const dropped = Object.fromEntries(
      Object.entries(CATALOGS).map(([code, cat]) => [
        code,
        legal.approved.includes(code)
          ? cat
          : Object.fromEntries(Object.entries(cat).filter(([k]) => !relisted.has(k))),
      ]),
    );
    for (const code of RTL_UNAPPROVED) {
      const [cells] = page(code, [fresh], dropped);
      for (const cell of cells ?? [])
        expect(cell, code).toBe(`${OPEN}${escapeHtml(en[fresh] ?? "")}</bdi>`);
    }
  });
});

describe("the desktop app's own catalogue: its listed keys (desktop:<key>) on the welcome's privacy page", () => {
  // The welcome draws them through `useDesktopT().node` (apps/academorix/console/src/functions/desktop-i18n.function.ts):
  // createI18n over the desktop catalogues, then markFallback with the console's markFallbackWeb.
  const dir = join(ROOT, "apps/academorix/console/src/constants/desktop-strings");
  const desk = (code: string): Catalog =>
    JSON.parse(readFileSync(join(dir, `${code}.json`), "utf8"));
  const deskCatalogs: Record<string, Catalog> = { en: desk("en"), ar: desk("ar"), ru: desk("ru") };
  const keys = legal.keys
    .map(splitLegalFallbackKey)
    .filter((e) => e.ns === "desktop")
    .map((e) => e.key);
  const draw = (locale: string, key: string): string => {
    const i18n = createI18n({ locales: ACADEMORIX_LOCALES, catalogs: deskCatalogs, locale });
    return renderToStaticMarkup(<p>{markFallback(i18n.t, markFallbackWeb, key, i18n.t(key))}</p>);
  };

  it("the list names the welcome's privacy texts", () => {
    expect(keys).toContain("console.desktop.welcome.privacy.title");
    expect(keys.length).toBeGreaterThan(10);
  });

  it.each(["ru", "ur", "fa"])(
    "%s: each is <bdi lang=en dir=ltr> around the approved English",
    (code) => {
      for (const key of keys) {
        const html = draw(code, key);
        expect(html, `${code} ${key}`).toBe(
          `<p>${OPEN}${escapeHtml(deskCatalogs.en?.[key] ?? "")}</bdi></p>`,
        );
        expect(html).not.toMatch(BIDI_CONTROLS);
      }
    },
  );

  it("Arabic (approved) draws them unmarked", () => {
    for (const key of keys)
      expect(draw("ar", key)).toBe(`<p>${escapeHtml(deskCatalogs.ar?.[key] ?? "")}</p>`);
  });
});
