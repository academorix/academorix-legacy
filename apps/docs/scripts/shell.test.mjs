// `pnpm --filter @academorix/docs test`: the Help Centre style v2 shell (ACA-2680, owner approved
// 29 Nov 2026), rendered to HTML or read from its source.
//   - reading progress: the share read and the minutes left, from the article's box
//   - the footer: legal links, System status, the privacy line, the language and the theme segment
//   - the header: Contact support goes to the Zoho Desk request page, no live chat; the Developers
//     chip comes from the products' one stage list, never hand-set
//   - the sidebar: each section carries its page count; the head names the product in one line
//   - the home: the map and the roles read from the menu, one lime key, no Operator card
//   - every shell word exists in en, ar and ru
import "./tsx-hooks.mjs";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const { readPercent, minutesLeft } = await import("../components/reading-progress.tsx");
const { HelpFooter } = await import("../components/help-footer.tsx");
const { SHELL, plural } = await import("../lib/shell-copy.ts");
const { SUPPORT_URL, PRIVACY_URL, TERMS_URL } = await import("../lib/site.ts");

const text = (markup) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

test("reading progress: the share of the article read and the minutes left", () => {
  // At the top, nothing read; scrolled past the whole travel, all of it.
  assert.equal(readPercent(0, 3000, 1000), 0);
  assert.equal(readPercent(-1000, 3000, 1000), 50);
  assert.equal(readPercent(-5000, 3000, 1000), 100);
  // An article shorter than the window is read once it is shown.
  assert.equal(readPercent(0, 600, 1000), 100);
  assert.equal(minutesLeft(5, 0), 5);
  assert.equal(minutesLeft(5, 58), 3);
  assert.equal(minutesLeft(5, 100), 0);
  assert.equal(plural(SHELL.en.progress.left, 3, "en"), "3 min left");
  assert.equal(plural(SHELL.ar.progress.left, 3, "ar"), "3 دقائق متبقية");
});

test("the footer: legal links, status, the privacy line, the language and the theme segment", () => {
  for (const lang of ["en", "ar", "ru"]) {
    const markup = renderToStaticMarkup(h(HelpFooter, { lang }));
    const words = SHELL[lang].footer;
    assert.match(markup, new RegExp(`href="${PRIVACY_URL}"`));
    assert.match(markup, new RegExp(`href="${TERMS_URL}"`));
    assert.match(markup, /href="https:\/\/status\.academorix\.com"/);
    assert.ok(text(markup).includes(words.noTracking), `${lang}: the privacy line`);
    assert.match(markup, /role="radiogroup"/, `${lang}: the theme segment`);
    assert.match(markup, /aria-haspopup="dialog"/, `${lang}: the language switcher`);
    assert.match(markup, /<bdi dir="ltr">© \d{4} Figentra<\/bdi>/);
  }
});

test("the header: support on Zoho Desk, the Assistant's deep link, the Developers chip from its stage", () => {
  assert.equal(SUPPORT_URL, "https://support.figentra.com");
  const layout = readFileSync(join(app, "app", "[lang]", "layout.tsx"), "utf8");
  assert.match(layout, /url: SUPPORT_URL/, "Contact support goes to the request page");
  assert.doesNotMatch(layout, /contact-support\/contact-support/, "not the help page as support");
  const header = readFileSync(join(app, "components", "help-header.tsx"), "utf8");
  assert.match(header, /href=\{ASSISTANT_URL\}/);
  assert.match(header, /<AiMark \/>/, "the Assistant is the mark and words");
  assert.match(
    header,
    /productBadge\("developers"\)/,
    "the Developers chip is read, never hand-set",
  );
  assert.doesNotMatch(header, /kind="beta"/);
  const all = readFileSync(join(app, "lib", "shell-copy.ts"), "utf8");
  assert.doesNotMatch(all, /live chat|Chat with support|answers in minutes/i, "no live chat");
});

test("the sidebar: sections carry their page count, the head names the product in one line", () => {
  const catalog = readFileSync(join(app, "lib", "catalog.ts"), "utf8");
  assert.match(catalog, /className: "help-count" \}, pageCount\(node\)/);
  const banner = readFileSync(join(app, "components", "sidebar-banner.tsx"), "utf8");
  assert.match(banner, /help-side-line/);
  assert.match(banner, /product === "developers"/, "the version picker only on Developers pages");
  assert.match(banner, /disabled=\{API_VERSIONS\.length < 2\}/);
});

test("the home: map and roles from the menu, one lime key to support, no Operator card", () => {
  const home = readFileSync(join(app, "components", "help-home.tsx"), "utf8");
  assert.match(home, /helpFolders\(lang\)/, "the map reads the menu's products");
  assert.match(home, /pageCount\(f\.folder\)/, "page counts are counted, never typed");
  assert.match(home, /productBadge\(p\.product\)/, "the stage chip comes from the stage list");
  assert.match(home, /helpFolder\("start\/choose-your-role", lang\)/, "roles are the role pages");
  assert.equal((home.match(/className="help-cta"/g) ?? []).length, 1, "one lime key");
  assert.match(home, /href=\{SUPPORT_URL\}/);
  assert.doesNotMatch(home, /operator|Ops handbook/i, "the Ops handbook stays internal");
  assert.doesNotMatch(home, /BrandIllustration|GuideFrame/, "no drawing stands in on the home");
  const css = readFileSync(join(app, "styles", "globals.css"), "utf8");
  assert.match(css, /\.help-night \{[^}]*background: var\(--night\)/, "the map is the Night stage");
  assert.match(css, /#nd-notebook-layout:has\(#nd-page\[data-help-home\]\) #nd-sidebar/);
});

test("every shell word is written in en, ar and ru", () => {
  const keys = (o, prefix = "") =>
    Object.entries(o).flatMap(([k, v]) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? keys(v, `${prefix}${k}.`)
        : [`${prefix}${k}`],
    );
  const en = keys(SHELL.en).filter((k) => !/\.(one|two|few|many|zero)$/.test(k));
  for (const lang of ["ar", "ru"]) {
    const other = new Set(keys(SHELL[lang]));
    for (const k of en) assert.ok(other.has(k), `${lang} has ${k}`);
  }
  assert.equal(SHELL.ar.step.replace("{n}", "1"), "الخطوة 1", "Latin digits in Arabic");
});
