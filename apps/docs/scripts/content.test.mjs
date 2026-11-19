// `pnpm --filter @academorix/docs test`: the Help Centre's content stays whole.
//   - every article has a title and a description, and is listed in its folder's meta.json
//   - Arabic and Russian section files list the same pages as the English ones
//   - every internal link lands on an article (and a named heading, when it has an anchor)
//   - every in-app help id (services/platform/support/help-articles.ts) lands on an article
//   - TRANSLATIONS.md lists every article with its real Arabic / Russian state
//   - every <Screenshot id> / <Video still> names a shot in lib/shots.catalogue.json, and every
//     capture the manifest lists has its file in public/shots (en and ar, light and dark)
//   - the assistant's help corpus is current with these articles (single source, see README)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ARTICLE_IDS } from "../lib/article-ids.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../..");
const content = join(app, "content", "docs");

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

const all = files(content);
const english = all.filter((f) => /^(?:[^.]+\/)*[^.]+\.mdx$/.test(f));
/** `/getting-started/owners` for `getting-started/owners.mdx`; `/` for `index.mdx`. */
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

test("every article is listed in its folder's meta.json, and every listed page exists", () => {
  for (const meta of all.filter((f) => /(^|\/)meta\.json$/.test(f))) {
    const dir = dirname(join(content, meta));
    const { pages = [] } = JSON.parse(readFileSync(join(content, meta), "utf8"));
    for (const p of pages)
      assert.ok(
        existsSync(join(dir, `${p}.mdx`)) || existsSync(join(dir, p, "meta.json")),
        `${meta}: lists "${p}", which does not exist`,
      );
    const here = readdirSync(dir)
      .filter((n) => /^[^.]+\.mdx$/.test(n) && n !== "index.mdx")
      .map((n) => n.replace(/\.mdx$/, ""));
    for (const n of here) assert.ok(pages.includes(n), `${meta}: does not list "${n}"`);
  }
});

test("Arabic and Russian section files list the same pages as the English ones", () => {
  for (const meta of all.filter((f) => /meta\.(ar|ru)\.json$/.test(f))) {
    const en = meta.replace(/\.(ar|ru)\.json$/, ".json");
    assert.deepEqual(
      JSON.parse(readFileSync(join(content, meta), "utf8")).pages,
      JSON.parse(readFileSync(join(content, en), "utf8")).pages,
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
    ...readFileSync(join(root, "services/platform/support/help-articles.ts"), "utf8").matchAll(
      /a\("([a-z0-9-]+)"/g,
    ),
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

test("TRANSLATIONS.md lists every article with its real Arabic and Russian state", () => {
  const doc = readFileSync(join(app, "TRANSLATIONS.md"), "utf8");
  for (const f of english) {
    const row = doc.split("\n").find((l) => l.includes(`\`${f}\``));
    assert.ok(row, `TRANSLATIONS.md has no row for ${f}`);
    const cells = row.split("|").map((c) => c.trim());
    for (const [lang, cell] of [
      ["ar", cells[3]],
      ["ru", cells[4]],
    ]) {
      const translated = existsSync(join(content, f.replace(/\.mdx$/, `.${lang}.mdx`)));
      assert.equal(
        cell?.startsWith("translated"),
        translated,
        `TRANSLATIONS.md: ${f} ${lang} says "${cell}" but the file ${translated ? "exists" : "does not exist"}`,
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
      relative(services, join(root, "tools/scripts/ts-resolve.mjs")),
      "scripts/help-corpus-gen.ts",
      "--check",
    ],
    { cwd: services, encoding: "utf8" },
  );
  assert.equal(r.status, 0, `${r.stderr}${r.stdout}`);
});

test("screenshots and stills name catalogue shots, and the manifest matches the files", () => {
  const catalogue = JSON.parse(readFileSync(join(app, "lib", "shots.catalogue.json"), "utf8"));
  const manifest = JSON.parse(readFileSync(join(app, "lib", "shots.generated.json"), "utf8"));
  for (const file of all.filter((f) => f.endsWith(".mdx"))) {
    const src = readFileSync(join(content, file), "utf8");
    for (const [, id] of src.matchAll(/<Screenshot[^>]*\bid="([^"]+)"/g)) {
      assert.ok(
        catalogue[id],
        `${file}: <Screenshot id="${id}"> is not in lib/shots.catalogue.json`,
      );
    }
    for (const [, id] of src.matchAll(/<Video[^>]*\bstill="([^"]+)"/g)) {
      assert.ok(catalogue[id], `${file}: <Video still="${id}"> is not in lib/shots.catalogue.json`);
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
