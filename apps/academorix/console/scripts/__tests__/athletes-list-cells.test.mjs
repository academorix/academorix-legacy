#!/usr/bin/env node
/*
 * Owner screenshot of /people/athletes (27 Nov 2026), rendered with React DOM server through Vite's
 * SSR module runner (as in assistant-docked-render.test.mjs):
 *
 * - Every athlete avatar read "RH," / "AM,": the lettered tile drew the brand's leaning slash right
 *   after the initials. Round 3 (CTO, 27 Nov): a person never gets an initials tile at all. An
 *   athlete with no library pick is `PersonAvatar`, their default cast character from their public
 *   id (`@academorix/ui/person`), named by them; letters (the shared `initialsOf`, letters only,
 *   never a separator, never the Arabic article "ال") stay for things that are not one person.
 * - The Balance column wrapped "Nothing due" onto two lines: the cell is now one line
 *   (`whitespace-nowrap`, a column minimum sized from the active locale's wording and from the
 *   widest amount formatted in that locale, so grouped mode never clips "Nada pendiente de pago" or
 *   Hindi's "AED 8,88,888.88") and uses the Money screens' zero wording, "Nothing owed".
 *
 *   node --test scripts/__tests__/athletes-list-cells.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(ROOT, "src");
const LOCALES = fileURLToPath(
  new URL("../../../../../packages/figentra/i18n/assets/lang/", import.meta.url),
);

let server;
let React;
let renderToStaticMarkup;
let RoleAvatar;
let initialsOf;
let defaultCastId;
let BalanceCell;
let balanceMinWidth;
let balanceAmountSample;

before(async () => {
  server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: {
      conditions: ["academorix-source", ...defaultServerConditions],
      alias: { "@": SRC },
      dedupe: ["react", "react-dom", "@tanstack/react-query", "@heroui/react", "react-router"],
    },
    ssr: {
      noExternal: [/^@academorix\//],
      resolve: {
        conditions: ["academorix-source", ...defaultServerConditions],
        externalConditions: ["academorix-source"],
      },
    },
  });
  const load = (id) => server.ssrLoadModule(id);
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ RoleAvatar } = await load("/src/components/dashboard/role-avatar.tsx"));
  ({ initialsOf } = await load("@academorix/ui/names"));
  ({ defaultCastId } = await load("@academorix/ui/person"));
  ({ BalanceCell, balanceMinWidth, balanceAmountSample } = await load(
    "/src/components/dashboard/athletes/balance-cell.tsx",
  ));
});

after(async () => {
  await server?.close();
});

const h = (...a) => React.createElement(...a);

/** The avatar as the athletes list draws it: an athlete with no library character. */
function tile(name, extra = {}) {
  return renderToStaticMarkup(
    h(RoleAvatar, {
      name,
      role: "athlete",
      seed: "ath_000001",
      sportKey: "football",
      className: "size-8",
      ...extra,
    }),
  );
}

describe("athlete avatar: a person, never an initials tile (CTO, 27 Nov)", () => {
  test("letters stay the shared initialsOf, for things that are not one person", () => {
    assert.equal(initialsOf("Rami Hassan"), "RH");
    assert.equal(initialsOf("Hassan, Rami"), "HR");
    assert.equal(initialsOf("Ana Maria da Silva"), "AS");
    assert.equal(initialsOf("  amir  "), "A");
    assert.equal(initialsOf("O'Brien, Sean"), "OS");
    assert.equal(initialsOf("— , ;"), "?");
    assert.equal(initialsOf("عمر المري"), "عم");
    assert.equal(initialsOf("المري، عمر"), "مع");
  });

  test("no pick: the default cast head from the public id, named by the person, no letters", () => {
    for (const name of ["Rami Hassan", "Hassan, Rami", "Adam Ali Mansour", "Yara", "عمر المري"]) {
      for (const shape of ["squircle", "circle"]) {
        const html = tile(name, { shape });
        assert.match(html, /class="person-avatar[^"]*"/, `${name} (${shape}): not PersonAvatar`);
        assert.ok(
          html.includes(`src="/cast/${defaultCastId("ath_000001")}.webp"`),
          `${name}: not the default cast head`,
        );
        assert.ok(html.includes(`alt="${name.replaceAll("'", "&#x27;")}"`), `${name}: not named`);
        assert.doesNotMatch(html, /<text\b|<polygon\b/, `${name}: a lettered tile is back`);
      }
    }
  });

  test("the same athlete is the same face; another athlete may differ", () => {
    const a = tile("Rami Hassan", { seed: "ath_000123" });
    assert.equal(
      tile("R. Hassan", { seed: "ath_000123" }).match(/src="([^"]+)"/)[1],
      a.match(/src="([^"]+)"/)[1],
    );
    const faces = new Set(
      Array.from(
        { length: 40 },
        (_, i) =>
          tile("Same Name", { seed: `ath_${String(i).padStart(6, "0")}` }).match(
            /src="([^"]+)"/,
          )[1],
      ),
    );
    assert.ok(faces.size > 1, "one face for every athlete");
  });

  test("a decorative avatar is hidden, with an empty alt", () => {
    const html = tile("Rami Hassan", { decorative: true });
    assert.match(html, /aria-hidden="true"/);
    assert.match(html, /alt=""/);
  });

  // ACA-3346 (CTO ruling): a list shows the character, never a real photo, consented or not.
  test("the athletes list draws PersonAvatar with the pick and the public id, never a photo", () => {
    const view = readFileSync(join(SRC, "components", "dashboard", "athletes-view.tsx"), "utf8");
    const photo = view.slice(view.indexOf("function Photo("), view.indexOf("/** Columns:"));
    assert.match(photo, /<PersonAvatar\b/);
    assert.match(photo, /publicId=\{row\.athlete\.id\}/);
    assert.doesNotMatch(photo, /photoUrl=/);
    assert.match(photo, /pickedFace\(row\.athlete\.avatar/);
    assert.doesNotMatch(view, /RoleAvatar|initialsOf/);
  });
});

const CONSOLE_LOCALES = [
  "en",
  "ar",
  "ru",
  "fr",
  "de",
  "es",
  "hi",
  "ur",
  "tr",
  "bn",
  "fa",
  "fil",
  "pt-BR",
];

describe("athletes list Balance cell", () => {
  const t = (key, vars) => (vars ? `${key}:${JSON.stringify(vars)}` : key);

  test("zero balance: the Money screens' wording, muted, on one line", () => {
    for (const balance of [null, undefined]) {
      const html = renderToStaticMarkup(h(BalanceCell, { balance, t }));
      assert.match(html, /console\.athletes\.families\.nothingOwed/);
      assert.match(html, /class="[^"]*\bwhitespace-nowrap\b[^"]*"/);
      assert.match(html, /\btext-muted\b/);
      assert.doesNotMatch(html, /billing\.nothingDue/);
    }
  });

  test("an amount owed: formatted money, tabular, on one line", () => {
    const html = renderToStaticMarkup(
      h(BalanceCell, { balance: { amountMinor: 1234500, currency: "AED" }, t }),
    );
    assert.match(html, /AED\s?12,345/);
    assert.match(html, /\bwhitespace-nowrap\b/);
    assert.match(html, /\btabular-nums\b/);
  });

  test("the column is sized from the active locale's words and the list uses the cell", () => {
    const view = readFileSync(join(SRC, "components", "dashboard", "athletes-view.tsx"), "utf8");
    const col = view.slice(view.indexOf('id: "balance"'), view.indexOf('id: "lastAttended"'));
    // Sized in the academy's own currency (the tenant's settings), never the default AED.
    assert.match(
      col,
      /minWidth: balanceMinWidth\(\s*t\("console\.athletes\.families\.nothingOwed"\),\s*boundMoneyLocaleTag\(\),\s*currency,\s*\)/,
    );
    assert.match(view, /const makeColumns = \(t: T, currency: string\)/);
    assert.match(view, /const \{ currency \} = useAcademyDefaults\(\);/);
    assert.match(view, /makeColumns\(t, currency\)/);
    assert.match(col, /<BalanceCell balance=\{r\.balance\} t=\{t\} \/>/);
    // The widest amount in the locale is the floor, so a short wording never narrows the column:
    // in English "AED 888,888.88" is 14 characters at 8 px, plus the 32 px of padding.
    assert.match(balanceAmountSample("en"), /^AED\s888,888\.88$/u);
    assert.equal(balanceMinWidth("Borç yok", "en"), 14 * 8 + 32);
  });

  test("the amount floor is the widest amount formatted in the locale: hi, ar, fa", () => {
    // Over 1ch at 14 px a character, marks (RLM / LRM) taking no room, plus the cell's padding.
    const fits = (s) => Math.ceil([...s.replace(/\p{Cf}/gu, "")].length * 7.7) + 24;
    const en = balanceMinWidth("", "en");
    for (const locale of ["hi", "ar", "fa"]) {
      const sample = balanceAmountSample(locale);
      // The locale's own grouping, digits and symbol, from formatMoney: never the English string.
      assert.notEqual(sample, balanceAmountSample("en"), locale);
      assert.match(sample, /[8٨۸]{3}/u, `${locale}: six eights in the locale's digits`);
      assert.ok(balanceMinWidth("", locale) >= fits(sample), `${locale}: "${sample}" clips`);
    }
    // Hindi groups in lakhs ("8,88,888.88"): one separator more, so a wider floor than English.
    assert.match(balanceAmountSample("hi"), /8,88,888/);
    assert.ok(balanceMinWidth("", "hi") > en, "hi: the lakh grouping clipped");
    // Arabic writes the symbol after, with direction marks that take no room.
    assert.match(balanceAmountSample("ar"), /د\.إ/u);
    // Persian writes its own digits.
    assert.match(balanceAmountSample("fa"), /[۰-۹]/u);
    // A longer wording still wins over the amount.
    assert.ok(balanceMinWidth("Nada pendiente de pago", "fa") > balanceMinWidth("", "fa"));
  });

  test("the floor follows the academy's currency: three decimals are a digit wider", () => {
    // KWD, BHD and OMR have three minor digits: "KWD 888,888.888" is one character longer.
    for (const currency of ["KWD", "BHD", "OMR"]) {
      const sample = balanceAmountSample("en", currency);
      assert.match(sample, /888,888\.888/u, `${currency}: three minor digits`);
      assert.match(sample, new RegExp(currency), `${currency}: its own code`);
      assert.equal(balanceMinWidth("", "en", currency), [...sample].length * 8 + 32, currency);
      for (const locale of ["en", "ar", "hi"])
        assert.ok(
          balanceMinWidth("", locale, currency) > balanceMinWidth("", locale, "AED"),
          `${locale} ${currency}: no wider than AED`,
        );
    }
    // A zero-decimal currency is never wider than the two-decimal default.
    assert.ok(balanceMinWidth("", "en", "JPY") < balanceMinWidth("", "en", "AED"));
  });

  test("every locale's zero wording fits on one line, the longest (Spanish) included", () => {
    // Grouped mode fixes the column at this minimum (crud/resource-table), so it must hold the
    // whole wording: at least 7.7 px a character (over 1ch at 14 px) plus the cell's padding.
    const fits = (label) => Math.ceil([...label].length * 7.7) + 24;
    let longest = "";
    for (const locale of CONSOLE_LOCALES) {
      const catalog = JSON.parse(readFileSync(join(LOCALES, `${locale}.json`), "utf8"));
      const v = catalog["console.athletes.families.nothingOwed"];
      assert.ok(
        balanceMinWidth(v, locale) >= fits(v),
        `${locale}: "${v}" clips at ${balanceMinWidth(v, locale)}px`,
      );
      if ([...v].length > [...longest].length) longest = v;
    }
    assert.equal(longest, "Nada pendiente de pago");
    assert.ok(
      balanceMinWidth(longest, "es") > balanceMinWidth("", "es"),
      "the amount-sized width clipped Spanish",
    );
  });

  test("the zero wording has the same key in every console locale", () => {
    for (const locale of CONSOLE_LOCALES) {
      const catalog = JSON.parse(readFileSync(join(LOCALES, `${locale}.json`), "utf8"));
      const v = catalog["console.athletes.families.nothingOwed"];
      assert.equal(
        typeof v,
        "string",
        `${locale}: console.athletes.families.nothingOwed is missing`,
      );
      assert.ok(v.trim().length > 0, `${locale}: empty wording`);
    }
  });
});
