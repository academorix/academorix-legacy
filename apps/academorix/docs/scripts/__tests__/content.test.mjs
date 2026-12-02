// `pnpm --filter @academorix/docs test`: the Help Centre's content stays whole.
//   - every article has a title and a description, and is listed in its folder's meta.json
//   - Arabic and Russian section files list the same pages as the English ones
//   - every internal link lands on an article (and a named heading, when it has an anchor)
//   - every in-app help id (services/platform/support/src/modules/support/functions/help-articles.function.ts) lands on an article
//   - translations.md lists every article with its real Arabic / Russian state
//   - every <Screenshot id> / <Video still> names a shot in src/constants/shots.catalogue.json, and every
//     capture the manifest lists has its file in public/shots (en and ar, light and dark)
//   - the assistant's help corpus is current with these articles (single source, see README)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ARTICLE_IDS } from "../../src/functions/article-ids.function.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const root = resolve(app, "../../..");
const content = join(app, "src", "content", "docs");

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

const all = files(content);
const english = all.filter((f) => /^(?:[^.]+\/)*[^.]+\.mdx$/.test(f));
/** `/start/privacy/ai` for `start/privacy/ai.mdx`; `/` for `index.mdx`. */
const pathOf = (file) => {
  const p = `/${file.replace(/\.mdx$/, "").replace(/(^|\/)index$/, "")}`;
  return p === "/" ? "/" : p.replace(/\/$/, "");
};
const paths = new Set(english.map(pathOf));
const frontmatter = (src) =>
  Object.fromEntries(
    (/^---\n([\s\S]*?)\n---/.exec(src)?.[1] ?? "")
      .split("\n")
      .map((l) => /^(\w+):\s*(.*)$/.exec(l))
      .filter(Boolean)
      .map((m) => [m[1], m[2].trim()]),
  );
/** Heading anchors as Fumadocs writes them (github-slugger rules for plain words). */
const anchors = (src) =>
  [...src.matchAll(/^#{2,6}\s+(.*)$/gm)].map((m) =>
    m[1]
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .trim()
      .replace(/\s/g, "-"),
  );

test("there are articles in every section", () => {
  assert.ok(english.length >= 30, `only ${english.length} articles`);
});

// ACA-2682 (docs plan section 5): every article is at `/<product>/<section>/<page>`, three levels
// after the language; slugs are English, lowercase, hyphenated and four words at most.
test("every article lives at /<product>/<section>/<page> with short English slugs", () => {
  const { pages: products } = JSON.parse(readFileSync(join(content, "meta.json"), "utf8"));
  for (const path of paths) {
    if (path === "/") continue;
    const slugs = path.split("/").slice(1);
    assert.equal(slugs.length, 3, `${path}: not /<product>/<section>/<page>`);
    assert.ok(products.includes(slugs[0]), `${path}: ${slugs[0]} is not a product in meta.json`);
    for (const slug of slugs) {
      assert.match(slug, /^[a-z]+(?:-[a-z]+){0,3}$/, `${path}: "${slug}" breaks the slug rules`);
    }
  }
});

test("every article has a title and a description, in plain YAML", () => {
  for (const f of all.filter((n) => n.endsWith(".mdx"))) {
    const fm = frontmatter(readFileSync(join(content, f), "utf8"));
    assert.ok(fm.title, `${f}: no title`);
    assert.ok(fm.description, `${f}: no description`);
    // An unquoted ": " or a value that only starts with a quote breaks the YAML (and the build).
    for (const [k, v] of Object.entries(fm))
      assert.ok(
        /^"[^"]*"$/.test(v) || (!v.includes(": ") && !/^["'#&*!|>%@`]/.test(v)),
        `${f}: quote the ${k} (it holds ": " or starts with a quote)`,
      );
  }
});

/**
 * A sidebar link entry, Fumadocs' `[words](/<lang>/<path>#<id>)` (the Developers introduction's
 * headings): its language and where it points, or null for a page or folder name.
 */
function metaLink(entry) {
  const m = /^\[[^\]]+\]\(\/(en|ar|ru)(\/[a-z0-9/-]+)(#[a-z0-9-]+)?\)$/.exec(entry);
  return m ? { lang: m[1], path: m[2], hash: m[3] ?? "" } : null;
}

test("every article is listed in its folder's meta.json, and every listed page exists", () => {
  for (const meta of all.filter((f) => /(^|\/)meta\.json$/.test(f))) {
    const dir = dirname(join(content, meta));
    const { pages = [] } = JSON.parse(readFileSync(join(content, meta), "utf8"));
    for (const p of pages) {
      const link = metaLink(p);
      if (link) {
        assert.equal(link.lang, "en", `${meta}: "${p}" leaves English`);
        assert.ok(
          existsSync(join(content, `${link.path}.mdx`)),
          `${meta}: "${p}" lands on no article`,
        );
        continue;
      }
      assert.ok(
        existsSync(join(dir, `${p}.mdx`)) || existsSync(join(dir, p, "meta.json")),
        `${meta}: lists "${p}", which does not exist`,
      );
    }
    const here = readdirSync(dir)
      .filter((n) => /^[^.]+\.mdx$/.test(n) && n !== "index.mdx")
      .map((n) => n.replace(/\.mdx$/, ""));
    for (const n of here) assert.ok(pages.includes(n), `${meta}: does not list "${n}"`);
  }
});

test("Arabic and Russian section files list the same pages as the English ones", () => {
  for (const meta of all.filter((f) => /meta\.(ar|ru)\.json$/.test(f))) {
    const lang = /meta\.(ar|ru)\.json$/.exec(meta)?.[1];
    const en = meta.replace(/\.(ar|ru)\.json$/, ".json");
    // A link entry has words in its language and its language's address: compare where it points.
    const places = (file, want) =>
      (JSON.parse(readFileSync(join(content, file), "utf8")).pages ?? []).map((p) => {
        const link = metaLink(p);
        if (!link) return p;
        assert.equal(link.lang, want, `${file}: "${p}" is not in its own language`);
        return `link:${link.path}${link.hash}`;
      });
    assert.deepEqual(
      places(meta, lang),
      places(en, "en"),
      `${meta} and ${en} list different pages`,
    );
  }
});

test("every internal link lands on an article and, with an anchor, on one of its headings", () => {
  for (const f of all.filter((n) => n.endsWith(".mdx"))) {
    const src = readFileSync(join(content, f), "utf8");
    const links = [
      ...[...src.matchAll(/\]\((\/[^)\s]*)\)/g)].map((m) => m[1]),
      ...[...src.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]),
    ];
    for (const link of links) {
      const [path, hash] = link.split("#");
      assert.ok(paths.has(path), `${f}: link to ${link}, which is not an article`);
      if (hash) {
        const target = english.find((e) => pathOf(e) === path);
        assert.ok(
          anchors(readFileSync(join(content, target), "utf8")).includes(hash),
          `${f}: ${link} names no heading`,
        );
      }
    }
  }
});

test("every in-app help id lands on an article (and its heading)", () => {
  const ids = [
    ...readFileSync(
      join(
        root,
        "services/platform/support/src/modules/support/functions/help-articles.function.ts",
      ),
      "utf8",
    ).matchAll(/a\("([a-z0-9-]+)"/g),
  ].map((m) => m[1]);
  assert.ok(ids.length > 5);
  for (const id of ids) assert.ok(ARTICLE_IDS[id], `help id "${id}" has no article`);
  for (const [id, link] of Object.entries(ARTICLE_IDS)) {
    const [path, hash] = link.split("#");
    assert.ok(paths.has(path), `help id "${id}" → ${path}, which is not an article`);
    if (hash) {
      const target = english.find((e) => pathOf(e) === path);
      assert.ok(anchors(readFileSync(join(content, target), "utf8")).includes(hash), link);
    }
  }
});

test("translations.md lists every article with its real Arabic and Russian state", () => {
  const doc = readFileSync(join(app, "translations.md"), "utf8");
  for (const f of english) {
    const row = doc.split("\n").find((l) => l.includes(`\`${f}\``));
    assert.ok(row, `translations.md has no row for ${f}`);
    const cells = row.split("|").map((c) => c.trim());
    for (const [lang, cell] of [
      ["ar", cells[3]],
      ["ru", cells[4]],
    ]) {
      const translated = existsSync(join(content, f.replace(/\.mdx$/, `.${lang}.mdx`)));
      assert.equal(
        cell?.startsWith("translated"),
        translated,
        `translations.md: ${f} ${lang} says "${cell}" but the file ${translated ? "exists" : "does not exist"}`,
      );
    }
  }
});

test("the assistant's help corpus is current with these articles", () => {
  // services/scripts/help-corpus-gen.ts --check: the same comparison as the backend's
  // help-corpus.test.ts, here so a Help Centre change that forgets `help-corpus:gen` fails in this
  // package's own tests too.
  const services = join(root, "services");
  const r = spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--experimental-transform-types",
      "--import",
      relative(
        services,
        join(root, "packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs"),
      ),
      "scripts/help-corpus-gen.ts",
      "--check",
    ],
    { cwd: services, encoding: "utf8" },
  );
  assert.equal(r.status, 0, `${r.stderr}${r.stdout}`);
});

// ACA-2265: the home steps down one heading level at a time, and the language button's accessible
// name starts with its visible text.
test("help home has a section heading and the language button names itself with its visible text", () => {
  const copy = readFileSync(join(app, "src", "constants", "copy.constant.ts"), "utf8");
  assert.equal(
    (copy.match(/^\s+chooseLanguage: "[^"]+",$/gm) ?? []).length,
    3,
    "chooseLanguage in en, ar and ru",
  );
  const page = readFileSync(join(app, "src", "app", "[lang]", "[[...slug]]", "page.tsx"), "utf8");
  // The v2 home names itself with a visible h1 and labels each section by its own heading.
  assert.match(page, /<HelpHome lang=\{lang\} \/>/);
  const home = readFileSync(join(app, "src", "components", "help-home", "help-home.tsx"), "utf8");
  assert.match(home, /<h1 className="help-display-title help-home-title" id="help-home-title">/);
  assert.match(home, /aria-labelledby="help-home-title"/);
  const select = readFileSync(
    join(app, "src", "components", "language-select", "language-select.tsx"),
    "utf8",
  );
  assert.match(select, /`\$\{current\}: \$\{choose\}`/, "label = visible name first");
  const prefs = readFileSync(
    join(app, "src", "components", "preferences", "preferences.tsx"),
    "utf8",
  );
  assert.match(
    prefs,
    /aria-label=\{languageButtonLabel\(current, COPY\[lang\]\.chooseLanguage\)\}/,
  );
  const layout = readFileSync(join(app, "src", "app", "[lang]", "layout.tsx"), "utf8");
  assert.match(layout, /languageSelect: false/, "the spec's language list, not Fumadocs' select");
});

// ACA-2350: the sidebar switchers are quiet field controls of one height (40 px, 44 px on touch), and
// the theme switch is our own labelled radio group in the sidebar foot, not Fumadocs' icon row.
test("theme switch is a labelled radiogroup with words in en/ar/ru and no Fumadocs wrapper", () => {
  const sw = readFileSync(
    join(app, "src", "components", "theme-switch", "theme-switch.tsx"),
    "utf8",
  );
  assert.match(sw, /role="radiogroup"/);
  assert.match(sw, /aria-label=\{copy\.label\}/);
  assert.match(sw, /role="radio"/);
  assert.match(sw, /aria-checked=\{on\}/);
  assert.match(sw, /\{copy\[id\]\}/, "a visible word on every choice");
  assert.match(sw, /from "@gravity-ui\/icons"/, "the site's icons, not lucide");
  assert.doesNotMatch(sw, /fumadocs-ui/, "not Fumadocs' ThemeSwitch");
  const copy = readFileSync(join(app, "src", "constants", "copy.constant.ts"), "utf8");
  const words = [
    ...copy.matchAll(
      /^\s+theme: \{ label: "([^"]+)", light: "([^"]+)", dark: "([^"]+)", system: "([^"]+)" \},$/gm,
    ),
  ];
  assert.equal(words.length, 3, "theme words in en, ar and ru");
  assert.equal(new Set(words.map((m) => m[2])).size, 3, "each language has its own words");
  const layout = readFileSync(join(app, "src", "app", "[lang]", "layout.tsx"), "utf8");
  assert.match(layout, /themeSwitch: false/, "Fumadocs' bordered row stays empty and hidden");
  // Help Centre style v2: the theme's one home is the footer, beside the language (header too).
  assert.match(layout, /<HelpFooter lang=\{lang\} \/>/, "the footer is drawn after the layout");
  assert.doesNotMatch(layout, /SidebarFoot/, "no switchers in the sidebar foot");
  const foot = readFileSync(
    join(app, "src", "components", "brand-illustration", "help-footer.tsx"),
    "utf8",
  );
  assert.match(
    foot,
    /<LanguageSwitch lang=\{lang\} variant="quiet" \/>\n\s+<HelpThemeSwitch lang=\{lang\} \/>/,
  );
  const prefs = readFileSync(
    join(app, "src", "components", "preferences", "preferences.tsx"),
    "utf8",
  );
  const style = readFileSync(
    join(app, "src", "components", "switcher-style", "switcher-style.ts"),
    "utf8",
  );
  assert.match(style, /CONTROL_HEIGHT = "h-11 md:h-10"/, "44 px touch, 40 px from md");
  assert.match(style, /SEGMENT_GROUP = `\$\{CONTROL_HEIGHT\}/);
  assert.match(style, /LANGUAGE_BUTTON = \[\n\s+CONTROL_HEIGHT,/);
  assert.match(
    style,
    /shadow-\[inset_0_0_0_1px_var\(--help-segment-edge\)\]/,
    "chosen has its edge",
  );
  assert.match(style, /SEGMENT_ON =\s+"[^"]*font-semibold/, "chosen is bold, not colour alone");
  assert.match(prefs, /LANGUAGE_BUTTON/, "the language trigger is the same quiet field");
  const css = readFileSync(join(app, "src", "styles", "globals.css"), "utf8");
  assert.doesNotMatch(css, /\[data-theme-toggle\]/, "no unlayered rule outranks the utilities");
  assert.match(css, /--help-segment-edge: var\(--segment-edge, oklch\(/);
});

// ACA-2351 (first piece): every home section card carries a guide frame; one is a video placeholder.
test("help home cards each carry a guide frame, with one video placeholder", () => {
  const home = readFileSync(join(content, "index.mdx"), "utf8");
  const cards = (home.match(/<Card\n/g) ?? []).length;
  assert.equal((home.match(/<GuideFrame name="/g) ?? []).length, cards, "a frame in every card");
  assert.equal((home.match(/<GuideFrame [^>]*\bvideo\b/g) ?? []).length, 1);
  const frame = readFileSync(
    join(app, "src", "components", "guide-frame", "guide-frame.tsx"),
    "utf8",
  );
  assert.match(frame, /help-frame/);
  assert.match(
    readFileSync(join(app, "src", "styles", "globals.css"), "utf8"),
    /\.help-frame \{[^}]*aspect-ratio: 16 \/ 9/,
  );
  assert.doesNotMatch(frame, /<text/, "no words drawn in the picture");
  assert.match(
    readFileSync(join(app, "src", "components", "mdx", "mdx.tsx"), "utf8"),
    /GuideFrame,/,
  );
});

// ACA-2351: the visual list (src/functions/guides.function.ts) names real guides and real brand illustrations; the home's
// Popular and New lists and the search results carry its frames. (The help centre's own section pages,
// article parts and screenshots are the ones above; the guide frame does not replace them.)
test("the guide visual list names real guides and drawings, and the lists and search show frames", () => {
  const guides = readFileSync(join(app, "src", "functions", "guides.function.ts"), "utf8");
  const listed = [...guides.matchAll(/"(\/[a-z-]+\/[a-z-]+\/[a-z-]+)"/g)].map((m) => m[1]);
  assert.ok(listed.length > 20, "the list names guides");
  for (const path of listed)
    assert.ok(paths.has(path), `src/functions/guides.function.ts names ${path}, not an article`);
  const art = readFileSync(
    join(root, "packages", "academorix", "brand", "src", "core", "illustrations.ts"),
    "utf8",
  );
  for (const [, name] of guides.matchAll(/picture: "([a-z-]+)"/g))
    assert.match(art, new RegExp(`^  "?${name}"?: `, "m"), `${name} is not a brand illustration`);
  // The Developers tab is the API reference, not guides: it has its own home and no guide cards.
  const sections = readdirSync(content).filter(
    (n) => statSync(join(content, n)).isDirectory() && n !== "developers",
  );
  for (const s of sections)
    assert.match(guides, new RegExp(`"?${s}"?: \\{ picture`), `${s} has a picture`);
  const page = readFileSync(join(app, "src", "app", "[lang]", "[[...slug]]", "page.tsx"), "utf8");
  assert.match(page, /<HelpHome lang=\{lang\} \/>/);
  assert.match(
    readFileSync(join(app, "src", "components", "help-home", "help-home.tsx"), "utf8"),
    /POPULAR[\s\S]*newGuides/,
  );
  for (const f of ["search-dialog/search-dialog.tsx", "search-page/search-page.tsx"])
    assert.match(readFileSync(join(app, "src", "components", f), "utf8"), /size="thumb"/, f);
  const copy = readFileSync(join(app, "src", "constants", "copy.constant.ts"), "utf8");
  assert.equal((copy.match(/popular: "/g) ?? []).length, 3, "Popular in en, ar and ru");
});

test("the guide frame's play icon and browser bar never mirror in right to left", () => {
  const frame = readFileSync(
    join(app, "src", "components", "guide-frame", "guide-frame.tsx"),
    "utf8",
  );
  const play = frame.match(/<PlayIcon[^>]*>/)?.[0] ?? "";
  assert.ok(play, "guide-frame.tsx renders a PlayIcon");
  assert.doesNotMatch(play, /rtl:|scale-x/, "play is non-directional (ui.md 5g.1)");
  assert.match(frame, /className="help-frame-bar" dir="ltr"/, "the frame bar stays left to right");
  const css = readFileSync(join(app, "src", "styles", "globals.css"), "utf8");
  assert.match(css, /\.help-frame-bar \{[^}]*direction: ltr;/, "the frame bar CSS keeps ltr");
});

test("screenshots and stills name catalogue shots, and the manifest matches the files", () => {
  const catalogue = JSON.parse(
    readFileSync(join(app, "src", "constants", "shots.catalogue.json"), "utf8"),
  );
  const manifest = JSON.parse(
    readFileSync(join(app, "src", "constants", "shots.generated.json"), "utf8"),
  );
  for (const file of all.filter((f) => f.endsWith(".mdx"))) {
    const src = readFileSync(join(content, file), "utf8");
    for (const [, id] of src.matchAll(/<Screenshot[^>]*\bid="([^"]+)"/g)) {
      assert.ok(
        catalogue[id],
        `${file}: <Screenshot id="${id}"> is not in src/constants/shots.catalogue.json`,
      );
    }
    for (const [, id] of src.matchAll(/<Figure[^>]*\bshot="([^"]+)"/g)) {
      assert.ok(catalogue[id], `${file}: <Figure shot="${id}"> is not in lib/shots.catalogue.json`);
    }
    for (const [, id] of src.matchAll(/<Video[^>]*\bstill="([^"]+)"/g)) {
      assert.ok(
        catalogue[id],
        `${file}: <Video still="${id}"> is not in src/constants/shots.catalogue.json`,
      );
    }
  }
  for (const key of Object.keys(manifest)) {
    const [lang, mode, id] = key.split("/");
    assert.ok(catalogue[id], `shots.generated.json lists ${key}, which is not in the catalogue`);
    assert.ok(
      existsSync(join(app, "public", "shots", lang, mode, `${id}.png`)),
      `shots.generated.json lists ${key}, but its file is missing`,
    );
  }
});

// ACA-1021: the help site takes the theme layer (roles.css) after the theme, and keeps no copy of its
// font stacks, field corner or cursor block.
test("the help site imports the theme layer after the theme and keeps no private copy", () => {
  const css = readFileSync(join(app, "src", "styles", "globals.css"), "utf8");
  const theme = css.indexOf('@import "@academorix/theming/theme.css";');
  const roles = css.indexOf('@import "@academorix/theming/roles.css";');
  assert.ok(theme > 0 && roles > theme, "roles.css comes after theme.css");
  assert.doesNotMatch(css, /--field-radius:/, "the field corner is the theme layer's");
  assert.doesNotMatch(css, /--font-(sans|display|mono):/, "the font stacks are the theme layer's");
  assert.doesNotMatch(css, /cursor: pointer/, "the cursor block is the theme layer's");
});
