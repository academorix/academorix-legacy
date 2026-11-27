#!/usr/bin/env node
/*
 * Owner screenshot of /people/athletes (27 Nov 2026), rendered with React DOM server through Vite's
 * SSR module runner (as in assistant-docked-render.test.mjs):
 *
 * - Every athlete avatar read "RH," / "AM,": the lettered tile drew the brand's leaning slash right
 *   after the initials, at the baseline, where at 32 px it is a comma. The tile now draws the ground,
 *   the sport's lines and the letters only, and the letters come from the shared `initialsOf`
 *   (letters only, never a separator; the Arabic article "ال" never one).
 * - The Balance column wrapped "Nothing due" onto two lines: the cell is now one line
 *   (`whitespace-nowrap`, a column minimum sized from the active locale's wording, so grouped mode
 *   never clips "Nada pendiente de pago") and uses the Money screens' zero wording, "Nothing owed".
 *
 *   node --test scripts/athletes-list-cells.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SRC = join(ROOT, "src");
const LOCALES = fileURLToPath(new URL("../../../packages/figentra/i18n/locales/", import.meta.url));

let server;
let React;
let renderToStaticMarkup;
let RoleAvatar;
let initialsOf;
let BalanceCell;
let balanceMinWidth;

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
  ({ BalanceCell, balanceMinWidth } = await load(
    "/src/components/dashboard/athletes/balance-cell.tsx",
  ));
});

after(async () => {
  await server?.close();
});

const h = (...a) => React.createElement(...a);

/** The tile as the athletes list draws it: an athlete with no library character. */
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

/** The text a sighted person reads inside the tile (the `<text>` element), entities decoded. */
function tileText(html) {
  const m = html.match(/<text\b[^>]*>([^<]*)<\/text>/);
  assert.ok(m, `no lettered tile in ${html.slice(0, 200)}`);
  return m[1].replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
}

describe("athlete avatar initials (no stray mark)", () => {
  test("initials: the shared initialsOf, first and last word, letters only, never a separator", () => {
    assert.equal(initialsOf("Rami Hassan"), "RH");
    assert.equal(initialsOf("Hassan, Rami"), "HR");
    assert.equal(initialsOf("Ana Maria da Silva"), "AS");
    assert.equal(initialsOf("  amir  "), "A");
    assert.equal(initialsOf("O'Brien, Sean"), "OS");
    assert.equal(initialsOf("— , ;"), "?");
  });

  test("Arabic: a letter is a letter, and the article is never an initial", () => {
    assert.equal(initialsOf("عمر المري"), "عم");
    assert.equal(initialsOf("المري، عمر"), "مع");
    assert.equal(initialsOf("يوسف"), "ي");
  });

  test("the tile draws the letters and nothing after them: no slash, no separator", () => {
    for (const [name, want] of [
      ["Rami Hassan", "RH"],
      ["Hassan, Rami", "HR"],
      ["Adam Ali Mansour", "AM"],
      ["Yara", "Y"],
      ["عمر المري", "عم"],
    ]) {
      for (const shape of ["squircle", "circle"]) {
        const html = tile(name, { shape });
        assert.equal(tileText(html), want, `${name} (${shape})`);
        assert.doesNotMatch(html, /<polygon\b/, `${name} (${shape}): the leaning slash is back`);
        assert.doesNotMatch(tileText(html), /[,،;.'’`]/, `${name}: separator in the letters`);
        // The person is the image's name; the letters are not a second label.
        assert.ok(html.includes(`aria-label="${name}"`), `${name}: not named by the person`);
      }
    }
  });

  test("the tile still reads in RTL (no mirrored mark left behind)", () => {
    const html = renderToStaticMarkup(
      h(
        "div",
        { dir: "rtl" },
        h(RoleAvatar, { name: "عمر المري", role: "athlete", seed: "ath_000002" }),
      ),
    );
    assert.equal(tileText(html), "عم");
    assert.doesNotMatch(html, /<polygon\b|rtl:inline/);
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
    assert.match(
      col,
      /minWidth: balanceMinWidth\(t\("console\.athletes\.families\.nothingOwed"\)\)/,
    );
    assert.match(col, /<BalanceCell balance=\{r\.balance\} t=\{t\} \/>/);
    // "AED 12,345.00" is the floor: a short wording never narrows the column below an amount.
    assert.equal(balanceMinWidth("Borç yok"), 136);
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
        balanceMinWidth(v) >= fits(v),
        `${locale}: "${v}" clips at ${balanceMinWidth(v)}px`,
      );
      if ([...v].length > [...longest].length) longest = v;
    }
    assert.equal(longest, "Nada pendiente de pago");
    assert.ok(balanceMinWidth(longest) > 136, "the English-sized width clipped Spanish");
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
