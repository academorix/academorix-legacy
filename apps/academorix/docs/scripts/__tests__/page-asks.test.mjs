// `pnpm --filter @academorix/docs test`: no page asks the Assistant (CTO ruling 29 Nov 2026, ACA-2680).
//   - no article in English, Arabic or Russian uses the Agent hand-off (`<AgentHandoff>`), and the
//     MDX map, the component and its catalogue words are gone
//   - the page rail has no "Explain this page" in any language; it keeps "View as Markdown" (the
//     page's own `.md`) and "Copy page link"
//   - the header's "Ask the Assistant", the console's deep link, is the help centre's only AI entry
//     point, with its words in en, ar and ru
import "../tsx-hooks.mjs";

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const app = join(dirname(fileURLToPath(import.meta.url)), "../..");
const { CHROME } = await import("../../src/functions/chrome-copy.ts");
const { SHELL } = await import("../../src/functions/shell-copy.ts");
const { ASSISTANT_URL } = await import("../../src/functions/site.function.ts");
const { PageRail } = await import("../../src/components/brand-illustration/page-rail.tsx");

const LANGS = ["en", "ar", "ru"];

/** The words the removed asks used, in every language (so a copy back in any of them is caught). */
const ASKS = [
  "Explain this page",
  "اشرح هذه الصفحة",
  "Объяснить эту страницу",
  "Hand off to your Assistant",
  "سلّم المهمة إلى المساعد",
  "Передайте задачу Ассистенту",
];

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

/** The language an article is written in: `x.ar.mdx`, `x.ru.mdx`, or English. */
const langOf = (file) => file.match(/\.(ar|ru)\.mdx$/)?.[1] ?? "en";

/** Every string in a catalogue, as `[path, value]`. */
function strings(node, path = "") {
  if (typeof node === "string") return [[path, node]];
  if (node && typeof node === "object")
    return Object.entries(node).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}

test("no article in en, ar or ru hands off to the Assistant or offers to explain the page", () => {
  const content = join(app, "src", "content", "docs");
  const articles = files(content).filter((f) => f.endsWith(".mdx"));
  const seen = { en: 0, ar: 0, ru: 0 };
  for (const file of articles) {
    const source = readFileSync(join(content, file), "utf8");
    seen[langOf(file)]++;
    assert.doesNotMatch(source, /<AgentHandoff\b/, `${file}: an Agent hand-off`);
    for (const words of ASKS) assert.ok(!source.includes(words), `${file}: "${words}"`);
  }
  // Russian articles may be few (an untranslated page serves the English one), but every language
  // must have been read, so the check above is never empty.
  for (const lang of LANGS) assert.ok(seen[lang] > 0, `${lang}: articles read`);
});

test("the Agent hand-off is gone: no component, no MDX part, no catalogue words", () => {
  assert.equal(
    existsSync(join(app, "src", "components", "brand-illustration", "agent-handoff.tsx")),
    false,
  );
  const mdx = readFileSync(join(app, "src", "components", "mdx", "mdx.tsx"), "utf8");
  assert.doesNotMatch(mdx, /AgentHandoff|agent-handoff/);
  const css = readFileSync(join(app, "src", "styles", "globals.css"), "utf8");
  assert.doesNotMatch(css, /\.help-handoff/, "no hand-off styles left");
  // The prompt box stays: the developer pages' MCP prompts use it.
  assert.match(css, /\.help-prompt \{/);
  for (const lang of LANGS) {
    const chrome = CHROME[lang];
    assert.ok(!Object.hasOwn(chrome, "handoff"), `${lang}: no hand-off words`);
    assert.ok(!Object.hasOwn(chrome.rail, "explain"), `${lang}: no "Explain this page" key`);
    for (const [key, value] of strings(chrome))
      for (const words of ASKS) assert.ok(!value.includes(words), `${lang} ${key}: "${value}"`);
  }
});

test("the rail in en, ar and ru: View as Markdown and Copy page link, no AI ask", () => {
  const page = "/en/academorix/attendance/registers";
  for (const lang of LANGS) {
    const markup = renderToStaticMarkup(
      h(PageRail, {
        lang,
        facts: {
          page,
          address: `https://help.academorix.com${page}`,
          updated: "2026-11-27",
          checked: "2026-11-29",
          minutes: 3,
        },
      }),
    );
    const words = markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const rail = CHROME[lang].rail;
    assert.match(markup, new RegExp(`href="${page}\\.md"`), `${lang}: the page's own .md`);
    assert.ok(words.includes(rail.markdown), `${lang}: "${rail.markdown}"`);
    assert.ok(words.includes(rail.copyLink), `${lang}: "${rail.copyLink}"`);
    assert.doesNotMatch(markup, /assistant=open/, `${lang}: no link to the Assistant`);
    assert.doesNotMatch(markup, /class="help-ai"/, `${lang}: no AI mark on the rail`);
    for (const ask of ASKS) assert.ok(!words.includes(ask), `${lang}: "${ask}"`);
  }
  assert.equal(CHROME.en.rail.markdown, "View as Markdown");
  assert.equal(CHROME.en.rail.copyLink, "Copy page link");
  assert.equal(CHROME.ar.rail.markdown, "عرض بصيغة Markdown");
  assert.equal(CHROME.ar.rail.copyLink, "نسخ رابط الصفحة");
  assert.equal(CHROME.ru.rail.markdown, "Открыть как Markdown");
  assert.equal(CHROME.ru.rail.copyLink, "Скопировать ссылку");
});

test('the header keeps "Ask the Assistant", the console\'s deep link, in every language', () => {
  assert.match(ASSISTANT_URL, /^https:\/\/[^/]+\/\?assistant=open$/);
  const header = readFileSync(
    join(app, "src", "components", "brand-illustration", "help-header.tsx"),
    "utf8",
  );
  assert.match(header, /href=\{ASSISTANT_URL\}>\s*<AiMark \/>\s*\{shell\.ask\}/);
  for (const lang of LANGS) assert.ok(SHELL[lang].header.ask.length > 0, `${lang}: its words`);
  assert.equal(SHELL.en.header.ask, "Ask the Assistant");
  // Only the header links to the Assistant: no other part of the site does.
  for (const dir of ["src/components", "src/app"]) {
    for (const file of files(join(app, dir)).filter((f) => /\.tsx?$/.test(f))) {
      if (dir === "src/components" && file.endsWith("help-header.tsx")) continue;
      const source = readFileSync(join(app, dir, file), "utf8");
      assert.doesNotMatch(source, /ASSISTANT_URL|assistant=open/, `${dir}/${file}`);
    }
  }
});
