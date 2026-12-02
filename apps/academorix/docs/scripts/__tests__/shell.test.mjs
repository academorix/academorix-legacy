// `pnpm --filter @academorix/docs test`: the Help Centre style v2 shell (ACA-2680, owner approved
// 29 Nov 2026), rendered to HTML or read from its source.
//   - reading progress: the share read and the minutes left, from the article's box
//   - the footer: legal links, System status, the privacy line, the language and the theme segment
//   - the header: Contact support goes to the Zoho Desk request page, no live chat; the Developers
//     chip comes from the products' one stage list, never hand-set
//   - the sidebar: each section carries its page count; the head names the product in one line
//   - the home: the map and the roles read from the menu, one lime key, no Operator card
//   - the home asks nothing (CTO 29 Nov, Item 5): no ask wording, AI note or AI card in en, ar or ru;
//     the header keeps "Ask the Assistant", the console's deep link
//   - the phone: the folded "On this page" card, the tab row in view, safe areas, figures that
//     fold behind "Show the picture", code that scrolls, the full-screen search with "Cancel"
//   - every shell word exists in en, ar and ru
import "../tsx-hooks.mjs";

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const app = join(dirname(fileURLToPath(import.meta.url)), "../..");
const { readPercent, minutesLeft, tocCardFace } =
  await import("../../src/components/brand-illustration/reading-progress.tsx");
const { CHROME } = await import("../../src/functions/chrome-copy.ts");
const { COPY } = await import("../../src/constants/copy.constant.ts");
const { HelpFooter } = await import("../../src/components/brand-illustration/help-footer.tsx");
const { SHELL, plural } = await import("../../src/functions/shell-copy.ts");
const { SUPPORT_URL, PRIVACY_URL, TERMS_URL } =
  await import("../../src/functions/site.function.ts");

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
  const layout = readFileSync(join(app, "src", "app", "[lang]", "layout.tsx"), "utf8");
  assert.match(layout, /url: SUPPORT_URL/, "Contact support goes to the request page");
  assert.doesNotMatch(layout, /contact-support\/contact-support/, "not the help page as support");
  const header = readFileSync(
    join(app, "src", "components", "brand-illustration", "help-header.tsx"),
    "utf8",
  );
  assert.match(header, /href=\{ASSISTANT_URL\}/);
  assert.match(header, /<AiMark \/>/, "the Assistant is the mark and words");
  assert.match(
    header,
    /productBadge\("developers"\)/,
    "the Developers chip is read, never hand-set",
  );
  assert.doesNotMatch(header, /kind="beta"/);
  const all = readFileSync(join(app, "src", "functions", "shell-copy.ts"), "utf8");
  assert.doesNotMatch(all, /live chat|Chat with support|answers in minutes/i, "no live chat");
});

test("the sidebar: sections carry their page count, the head names the product in one line", () => {
  const catalog = readFileSync(join(app, "src", "constants", "catalog.constant.ts"), "utf8");
  assert.match(catalog, /className: "help-count" \}, pageCount\(node\)/);
  const banner = readFileSync(
    join(app, "src", "components", "brand-illustration", "sidebar-banner.tsx"),
    "utf8",
  );
  assert.match(banner, /help-side-line/);
  assert.match(banner, /product === "developers"/, "the version picker only on Developers pages");
  assert.match(banner, /disabled=\{API_VERSIONS\.length < 2\}/);
});

test("the home: map and roles from the menu, one lime key to support, no Operator card", () => {
  const home = readFileSync(join(app, "src", "components", "help-home", "help-home.tsx"), "utf8");
  assert.match(home, /helpFolders\(lang\)/, "the map reads the menu's products");
  assert.match(home, /pageCount\(f\.folder\)/, "page counts are counted, never typed");
  assert.match(home, /productBadge\(p\.product\)/, "the stage chip comes from the stage list");
  assert.match(home, /helpFolder\("start\/choose-your-role", lang\)/, "roles are the role pages");
  assert.equal((home.match(/className="help-cta"/g) ?? []).length, 1, "one lime key");
  assert.match(home, /href=\{SUPPORT_URL\}/);
  assert.doesNotMatch(home, /operator|Ops handbook/i, "the Ops handbook stays internal");
  assert.doesNotMatch(home, /BrandIllustration|GuideFrame/, "no drawing stands in on the home");
  const css = readFileSync(join(app, "src", "styles", "globals.css"), "utf8");
  assert.match(css, /\.help-night \{[^}]*background: var\(--night\)/, "the map is the Night stage");
  assert.match(css, /#nd-notebook-layout:has\(#nd-page\[data-help-home\]\) #nd-sidebar/);
});

test("the ten role paths: each lists 5 to 8 articles in order, and each step is an article", async () => {
  const { rolePaths } = await import("../../src/functions/role-path-facts.mjs");
  const roles = join(app, "src", "content", "docs", "start", "choose-your-role");
  const paths = rolePaths(roles);
  // Docs plan section 5: owner, admin, front desk, finance, coach, medical, parent, athlete,
  // operator and authority, each "Start here" page listing 5 to 8 pages (ACA-2696).
  const ten = [
    "owner",
    "admin",
    "front-desk",
    "finance",
    "coach",
    "medical",
    "parent",
    "athlete",
    "operator",
    "authority",
  ];
  const menu = JSON.parse(readFileSync(join(roles, "meta.json"), "utf8")).pages;
  assert.deepEqual(
    menu.slice(0, 10),
    ten,
    "the menu lists the ten roles first, in the plan's order",
  );
  for (const role of ten) {
    const steps = paths[role] ?? [];
    assert.ok(steps.length >= 5 && steps.length <= 8, `${role}: ${steps.length} pages`);
    assert.equal(new Set(steps.map((s) => s.href)).size, steps.length, `${role}: a page twice`);
    for (const { href, minutes } of steps) {
      assert.ok(minutes >= 1 && minutes <= 15, `${role}: ${href} takes ${minutes} min`);
      // A step to a missing page would drop out of the path silently (components/mdx.tsx).
      assert.ok(
        existsSync(join(app, "src", "content", "docs", `${href.slice(1)}.mdx`)),
        `${role}: ${href} is no article`,
      );
    }
  }
});

test("the home's people, role feet and section links follow the HelpV2Home board", async () => {
  const { rolePathSteps, rolePaths } = await import("../../src/functions/role-path-facts.mjs");
  const { parseRolePaths, rolePathFor } = await import("../../src/functions/role-paths.ts");
  const home = readFileSync(join(app, "src", "components", "help-home", "help-home.tsx"), "utf8");
  // The faces live in one table (lib/role-photos.ts) the home's tiles and the 404's pills share.
  const photos = readFileSync(join(app, "src", "functions", "role-photos.ts"), "utf8");
  const picture = readFileSync(
    join(app, "src", "components", "brand-illustration", "role-picture.tsx"),
    "utf8",
  );
  assert.match(home, /<RolePicture slug=\{slug\} \/>/);
  // Staff roles show an official photo, the athlete the 3D head, the parent the pictogram only.
  const roles = join(app, "src", "content", "docs", "start", "choose-your-role");
  for (const slug of ["owner", "admin", "staff", "front-desk", "finance", "coach", "medical"]) {
    const photo = new RegExp(`"?${slug}"?: "/people/(staff-[a-z]+\\.webp)"`).exec(photos);
    assert.ok(photo, `${slug} has a staff photo`);
    assert.ok(existsSync(join(app, "public", "people", photo[1])), `${photo[1]} is shipped`);
    assert.ok(existsSync(join(roles, `${slug}.mdx`)), `${slug} is a role page`);
  }
  assert.match(photos, /athlete: "\/people\/athlete-layla-head\.webp"/);
  assert.doesNotMatch(photos, /parent: "\/people\//, "no realistic guardian photo (CTO 29 Nov)");
  assert.match(picture, /<Pictogram name=\{ROLE_PICTOGRAMS\[slug\] \?\? "guardian"\} \/>/);
  assert.match(photos, /parent: "guardian"/, "the parent keeps the guardian pictogram");
  // The authority has no face in the cast: the report pictogram. The operator is Academorix staff.
  assert.match(photos, /authority: "report"/);
  assert.match(photos, /operator: "\/people\/support-qossai\.webp"/);
  // The support person: the official photo, "<name>, official photo", the verified mark.
  assert.ok(existsSync(join(app, "public", "people", "support-qossai.webp")));
  assert.match(home, /alt=\{words\.supportPhoto\}/);
  assert.match(home, /<CircleCheckFill aria-hidden className="help-verified" \/>/);
  assert.equal(SHELL.en.home.supportPhoto, "Qossai, official photo");
  // A role tile's foot comes from the role page's own path: the coach's seven pages, 30 minutes.
  const coach = readFileSync(join(roles, "coach.mdx"), "utf8");
  const steps = rolePathSteps(coach);
  assert.equal(steps.length, 7);
  assert.equal(
    steps.reduce((sum, st) => sum + st.minutes, 0),
    30,
  );
  assert.deepEqual(rolePathSteps("No path here."), []);
  // next.config.mjs hands every role page's path to the build; the home reads it, never a file.
  const paths = parseRolePaths(JSON.stringify(rolePaths(roles)));
  assert.equal(rolePathFor(paths, "coach", "en").length, 7);
  // The Arabic page's own path (coach.ar.mdx), never the English one standing in.
  const coachAr = rolePathSteps(readFileSync(join(roles, "coach.ar.mdx"), "utf8"));
  assert.equal(coachAr.length, 7, "the Arabic coach page carries the seven-step path (ACA-2699)");
  assert.deepEqual(
    rolePathFor(paths, "coach", "ar").map((st) => st.href),
    coachAr.map((st) => st.href),
    "the Arabic page's own path",
  );
  assert.deepEqual(rolePathFor(paths, "staff", "en"), [], "no path, no foot");
  assert.equal(parseRolePaths("not json").size, 0);
  assert.equal(parseRolePaths('{"coach":[{"href":1}]}').size, 0, "malformed steps are dropped");
  assert.doesNotMatch(home, /getText\(|readFileSync/, "the Worker reads no content file");
  const next = readFileSync(join(app, "next.config.mjs"), "utf8");
  assert.match(next, /HELP_ROLE_PATHS: JSON\.stringify\(/);
  assert.equal(
    `${plural(SHELL.en.home.pages, 6, "en")} · ${plural(SHELL.en.home.aboutMinutes, 26, "en")}`,
    "6 pages · about 26 min",
  );
  assert.equal(plural(SHELL.ar.home.aboutMinutes, 2, "ar"), "نحو دقيقتين");
  assert.equal(plural(SHELL.ar.home.aboutMinutes, 5, "ar"), "نحو 5 دقائق");
  assert.equal(plural(SHELL.ar.home.aboutMinutes, 26, "ar"), "نحو 26 دقيقة");
  // The section links land on pages that exist.
  assert.match(home, /langPath\("\/academorix\/settings-and-roles\/roles", lang\)/);
  assert.ok(
    existsSync(
      join(app, "src", "content", "docs", "academorix", "settings-and-roles", "roles.mdx"),
    ),
  );
  assert.match(
    home,
    /link=\{\{ href: langPath\("\/search", lang\), label: words\.popularLink \}\}/,
  );
  const css = readFileSync(join(app, "src", "styles", "globals.css"), "utf8");
  assert.match(
    css,
    /\.help-verified \{[^}]*color: var\(--success\)/,
    "the mark is success, on a ring",
  );
  assert.match(css, /\.help-home-action \{[^}]*text-decoration: none/, "a quiet action link");
});

test("the home asks nothing: no ask wording, AI note or AI card in en, ar and ru (Item 5)", () => {
  // Every shell word but the header's link to the console Assistant, by language.
  const words = (o, prefix = "") =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === "string"
        ? [[`${prefix}${k}`, v]]
        : Array.isArray(v)
          ? v.map((s, i) => [`${prefix}${k}.${i}`, s])
          : words(v, `${prefix}${k}.`),
    );
  const asking = {
    en: /\bask\b|\bquestion|\bAI\b|assistant|child's name/i,
    ar: /اسأل|سؤال|الذكاء الاصطناعي|اسم طفل/,
    ru: /спрашива|задать вопрос|(^|[^А-Яа-яЁё])ИИ([^А-Яа-яЁё]|$)|ассистент|имя ребёнка/i,
  };
  const search = { en: "Search guides", ar: "ابحث في الأدلة", ru: "Искать в руководствах" };
  for (const lang of ["en", "ar", "ru"]) {
    const home = SHELL[lang].home;
    assert.ok(!Object.hasOwn(home, "ask"), `${lang}: no ask placeholder`);
    assert.ok(!Object.hasOwn(home, "note"), `${lang}: no AI note`);
    assert.equal(home.search, search[lang], `${lang}: the field only searches`);
    for (const [key, value] of words(SHELL[lang]).filter(([k]) => k !== "header.ask"))
      assert.doesNotMatch(value, asking[lang], `${lang} ${key}: "${value}" asks`);
    // The header keeps the Assistant: its words, in every language.
    assert.ok(SHELL[lang].header.ask.length > 0, `${lang}: "Ask the Assistant" stays`);
  }
  assert.equal(SHELL.en.header.ask, "Ask the Assistant");
  const header = readFileSync(
    join(app, "src", "components", "brand-illustration", "help-header.tsx"),
    "utf8",
  );
  assert.match(header, /href=\{ASSISTANT_URL\}>\s*<AiMark \/>\s*\{shell\.ask\}/);

  // The home draws no AI mark, note or card: hero, map, roles, popular and new, then support.
  const home = readFileSync(join(app, "src", "components", "help-home", "help-home.tsx"), "utf8");
  assert.doesNotMatch(home, /AiMark|help-note|words\.(ask|note)\b|AgentHandoff|CopyButton/);
  assert.doesNotMatch(home, /with your AI|MCP|ChatGPT|Claude|Cursor/i, "no connect-your-AI card");
  assert.match(home, /<HeroSearch label=\{words\.search\} \/>/);
  assert.deepEqual(
    [...home.matchAll(/aria-labelledby="([a-z-]+)"/g)].map((m) => m[1]),
    [
      "help-home-title",
      "help-map-title",
      "help-roles-title",
      "help-popular-title",
      "help-still-title",
    ],
    "the home's sections, in the HelpV2Home board's order",
  );
  // "Still need help?" follows What's new directly: no card and no empty slot between them.
  assert.match(home, /\) : null\}\s*<\/div>\s*<section aria-labelledby="help-still-title"/);
  const css = readFileSync(join(app, "src", "styles", "globals.css"), "utf8");
  assert.doesNotMatch(css, /\.help-note\b/, "no style left for the note");
  assert.doesNotMatch(css, /search-and-ask/);

  // No copy of the removed words anywhere in the Help Centre's code, in any of the three languages.
  const gone =
    /Do it with your AI|Search, ask|or ask a question|Answers come from the Help Centre|اطرح سؤال|أو اسأل|تأتي الإجابات من مركز المساعدة|задать вопрос|спрашивайте|Ответы берутся из Центра помощи/;
  for (const dir of ["src/app", "src/components", "src/functions", "src/constants"]) {
    // A route folder may carry a file's name (src/app/openapi.json/route.ts): read files only.
    const files = readdirSync(join(app, dir), { recursive: true }).filter(
      (f) => /\.(tsx?|mjs|json)$/.test(String(f)) && statSync(join(app, dir, String(f))).isFile(),
    );
    for (const f of files)
      assert.doesNotMatch(readFileSync(join(app, dir, String(f)), "utf8"), gone, `${dir}/${f}`);
  }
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

test("the phone: the folded card, the tab row, safe areas, folding figures, code and search", () => {
  // The card's label line: "On this page · n of m", Latin digits, never 0 and never past the end.
  const en = SHELL.en.progress;
  assert.equal(tocCardFace(en.title, en.of, 3, 9), "On this page · 4 of 9");
  assert.equal(tocCardFace(en.title, en.of, -1, 9), "On this page · 1 of 9");
  assert.equal(tocCardFace(en.title, en.of, 12, 9), "On this page · 9 of 9");
  const ar = SHELL.ar.progress;
  assert.equal(tocCardFace(ar.title, ar.of, 1, 6), "في هذه الصفحة · 2 من 6");
  const progress = readFileSync(
    join(app, "src", "components", "brand-illustration", "reading-progress.tsx"),
    "utf8",
  );
  assert.match(progress, /\[data-toc-popover-trigger\]/, "the stock trigger is the card");
  assert.match(progress, /dataset\.helpFace = face/);
  const css = readFileSync(join(app, "src", "styles", "globals.css"), "utf8");
  assert.match(css, /content: attr\(data-help-face\)/);
  assert.match(css, /\[data-toc-popover-trigger\]::after \{[^}]*height: 3px/, "a 3 px line");
  // The tab row scrolls sideways and the current tab is brought into view.
  const header = readFileSync(
    join(app, "src", "components", "brand-illustration", "help-header.tsx"),
    "utf8",
  );
  assert.match(header, /scrollIntoView\(\{ block: "nearest", inline: "nearest" \}\)/);
  assert.match(css, /\.help-tabs \{[^}]*overflow-x: auto/);
  // Edge to edge, clear of the notch and the home indicator.
  const layout = readFileSync(join(app, "src", "app", "[lang]", "layout.tsx"), "utf8");
  assert.match(layout, /viewportFit: "cover"/);
  assert.match(css, /padding-block-end: max\(20px, env\(safe-area-inset-bottom\)\)/);
  // A figure outside the Console / App segment folds; inside the segment it stays open.
  assert.match(css, /\.help-figure:not\(\[data-open\]\):not\(\[role="tabpanel"\] \*\)/);
  // Code never wraps: it scrolls inside its panel.
  assert.match(css, /#nd-page figure\.shiki pre \{\s*white-space: pre;/);
  // Search: "Cancel" in place of esc, full screen, no highlighted row on touch.
  const dialog = readFileSync(
    join(app, "src", "components", "search-dialog", "search-dialog.tsx"),
    "utf8",
  );
  assert.match(dialog, /help-close-cancel">\{words\.cancel\}/);
  assert.match(css, /\.help-search \{[^}]*height: 100dvh/);
  assert.match(css, /@media \(hover: none\) \{\s*\.help-search \.help-row\[aria-selected="true"\]/);
  for (const lang of ["en", "ar", "ru"]) {
    assert.ok(CHROME[lang].search.cancel, `${lang}: Cancel`);
    assert.ok(COPY[lang].parts.showPicture, `${lang}: Show the picture`);
  }
  assert.equal(CHROME.ar.search.cancel, "إلغاء");
  assert.equal(COPY.ar.parts.showPicture, "اعرض الصورة");
});
