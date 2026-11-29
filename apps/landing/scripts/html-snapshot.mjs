#!/usr/bin/env node
/**
 * HTML snapshot and diff: the proof that a refactor moved nothing in the rendered pages.
 *
 *   node scripts/html-snapshot.mjs --base http://localhost:4081 --out <dir> \
 *        [--routes /a,/b | --file routes.txt] [--langs en,ar]
 *   node scripts/html-snapshot.mjs --diff <dirA> <dirB>
 *
 * Snapshot: fetches the server-rendered HTML of every route in every language (English is served
 * unprefixed, every other language under its prefix: `/ar/pricing`), normalizes the volatile parts
 * and writes, per route and language, `<lang>__<name>.html` (normalized HTML, one tag run per line
 * so a diff points at a line) and `<lang>__<name>.txt` (the visible text), plus `index.json` with a
 * sha256 per file. Redirects are not followed: the status and the `location` are recorded.
 * Diff: prints identical / different per route with the first differing line, exits 1 on any
 * difference (a route missing from one side counts).
 *
 * What is normalized (found by fetching the same pages twice and diffing, nothing else):
 *   - `self.__next_r="..."` (a random id drawn per response) and `__nextHmrInitialVersion="N"`
 *     (the dev server's compile counter);
 *   - every `/_next/static/<dir>/<file>` file name (content hashes of chunks, fonts and css; the
 *     directory and the extension stay) and the build id directory of the manifests;
 *   - `dpl=` deployment ids, `nonce="..."` attributes, `data-nextjs-*` attributes and the dev
 *     overlay portal.
 * Not normalized on purpose: dates and ids that are the same on every run (React `useId` values
 * are stable, a date in the content is content). The first compile of a route on a dev server also
 * orders preloads and chunk scripts differently, so a route is fetched until two answers in a row
 * are equal after normalization (at most 4 tries); a route that never settles is an error, not a
 * snapshot. Everything else the server sends is part of the proof.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const MAX_TRIES = 4;
const BUILD_DIRS = new Set(["chunks", "media", "css", "development"]);

/** Replaces the volatile parts of a rendered document (see the file header for the list). */
export function normalizeHtml(html) {
  let out = html;
  out = out.replace(/(__next_r=)(\\?["'])[^"'\\]*\2/g, "$1$2#$2");
  out = out.replace(/(__nextHmrInitialVersion=)(\\?["'])[^"'\\]*\2/g, "$1$2#$2");
  out = out.replace(/\/_next\/static\/([^"'\\\s?)<>]+)/g, (_, rest) => {
    const parts = rest.split("/");
    const file = parts[parts.length - 1];
    const ext = /\.[A-Za-z0-9]+$/.exec(file)?.[0] ?? "";
    if (parts.length === 1) return `/_next/static/#${ext}`;
    const dir = BUILD_DIRS.has(parts[0]) ? parts[0] : "#";
    const middle = parts.slice(1, -1);
    return `/_next/static/${[dir, ...middle, `#${ext}`].join("/")}`;
  });
  out = out.replace(/([?&;]|&amp;)dpl=[^&"'\\\s<>]*/g, "$1dpl=#");
  out = out.replace(/(\sdata-dpl-id=)"[^"]*"/g, '$1"#"');
  out = out.replace(/(\snonce=)"[^"]*"/g, '$1"#"');
  out = out.replace(/\sdata-nextjs[\w-]*(="[^"]*")?/g, "");
  out = out.replace(/<nextjs-portal[\s\S]*?<\/nextjs-portal>/g, "");
  // One tag run per line, so a diff names a line. Text between tags is kept as it is.
  return out.replace(/></g, ">\n<").replace(/\r\n/g, "\n").trimEnd() + "\n";
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** The visible text of a document: body only, no scripts, styles or templates, one block per line. */
export function visibleText(html) {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  let body = /<body[\s\S]*<\/body>/i.exec(html)?.[0] ?? html;
  body = body
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|template|noscript)[\s\S]*?<\/\1>/gi, "")
    .replace(
      /<\/?(p|div|section|article|header|footer|main|nav|aside|ul|ol|li|h[1-6]|tr|td|th|table|form|fieldset|figure|figcaption|blockquote|pre|details|summary|br|hr|button|label|select|option)\b[^>]*>/gi,
      "\n",
    )
    .replace(/<[^>]+>/g, "");
  const decode = (s) =>
    s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === "#") {
        const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
  const lines = decode(body)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return [...(title ? [`# ${decode(title).trim()}`] : []), ...lines].join("\n") + "\n";
}

const sha = (s) => createHash("sha256").update(s).digest("hex");

/** `/` -> `index`, `/a/b` -> `a__b`. */
export const routeName = (route) =>
  route === "/" ? "index" : route.replace(/^\/+|\/+$/g, "").replace(/[^\w.-]+/g, "__") || "index";

/** English is unprefixed, every other language under its prefix. */
export const localizedPath = (route, lang) =>
  lang === "en" ? route : `/${lang}${route === "/" ? "" : route}`;

async function fetchOnce(url) {
  const res = await fetch(url, { redirect: "manual", headers: { accept: "text/html" } });
  const body = res.status >= 300 && res.status < 400 ? "" : await res.text();
  return { status: res.status, location: res.headers.get("location"), html: normalizeHtml(body) };
}

/** Fetches until two answers in a row are equal after normalization. */
async function fetchStable(url) {
  let prev = await fetchOnce(url);
  for (let i = 1; i < MAX_TRIES; i++) {
    const next = await fetchOnce(url);
    if (next.status === prev.status && next.html === prev.html && next.location === prev.location)
      return next;
    prev = next;
  }
  throw new Error(
    `${url}: the answer kept changing between ${MAX_TRIES} fetches (not deterministic)`,
  );
}

export async function snapshot({ base, out, routes, langs }) {
  mkdirSync(out, { recursive: true });
  for (const f of readdirSync(out)) {
    if (/\.(html|txt)$/.test(f) || f === "index.json") rmSync(join(out, f));
  }
  const files = {};
  for (const lang of langs) {
    for (const route of routes) {
      const path = localizedPath(route, lang);
      const { status, location, html } = await fetchStable(base.replace(/\/$/, "") + path);
      const name = `${lang}__${routeName(route)}`;
      const text = visibleText(html);
      writeFileSync(join(out, `${name}.html`), html);
      writeFileSync(join(out, `${name}.txt`), text);
      files[`${name}.html`] = { route, lang, path, status, location, sha256: sha(html) };
      files[`${name}.txt`] = { route, lang, path, status, location, sha256: sha(text) };
    }
  }
  writeFileSync(join(out, "index.json"), JSON.stringify({ files }, null, 2) + "\n");
  return files;
}

function firstDifference(a, b) {
  const la = a.split("\n");
  const lb = b.split("\n");
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if (la[i] === lb[i]) continue;
    const x = la[i] ?? "(no line)";
    const y = lb[i] ?? "(no line)";
    let k = 0;
    while (k < x.length && k < y.length && x[k] === y[k]) k++;
    const cut = (s) => JSON.stringify(s.slice(Math.max(0, k - 40), k + 100));
    return { line: i + 1, a: cut(x), b: cut(y) };
  }
  return null;
}

/** Compares two snapshot folders. Returns `{ lines, different }`; never prints. */
export function diffSnapshots(dirA, dirB) {
  const read = (d) => JSON.parse(readFileSync(join(d, "index.json"), "utf8")).files;
  const A = read(dirA);
  const B = read(dirB);
  const lines = [];
  let different = 0;
  for (const file of [...new Set([...Object.keys(A), ...Object.keys(B)])].sort()) {
    if (!A[file] || !B[file]) {
      different++;
      lines.push(`different  ${file}: only in ${A[file] ? dirA : dirB}`);
      continue;
    }
    if (
      A[file].sha256 === B[file].sha256 &&
      A[file].status === B[file].status &&
      A[file].location === B[file].location
    ) {
      lines.push(`identical  ${file}`);
      continue;
    }
    different++;
    const d = firstDifference(
      readFileSync(join(dirA, file), "utf8"),
      readFileSync(join(dirB, file), "utf8"),
    );
    const why = d
      ? `first differing line ${d.line}:\n    A ${d.a}\n    B ${d.b}`
      : `status ${A[file].status} ${A[file].location ?? ""} vs ${B[file].status} ${B[file].location ?? ""}`;
    lines.push(`different  ${file}: ${why}`);
  }
  return { lines, different };
}

function parseArgs(argv) {
  const o = { langs: ["en"], routes: null };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--base") o.base = argv[++i];
    else if (a === "--out") o.out = argv[++i];
    else if (a === "--routes")
      o.routes = argv[++i]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    else if (a === "--file")
      o.routes = readFileSync(argv[++i], "utf8")
        .split("\n")
        .map((l) => l.replace(/#.*$/, "").trim())
        .filter(Boolean);
    else if (a === "--langs")
      o.langs = argv[++i]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    else if (a === "--diff") o.diff = true;
    else rest.push(a);
  }
  o.rest = rest;
  return o;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.diff) {
    if (o.rest.length !== 2) throw new Error("usage: html-snapshot.mjs --diff <dirA> <dirB>");
    const { lines, different } = diffSnapshots(o.rest[0], o.rest[1]);
    console.log(lines.join("\n"));
    console.log(different === 0 ? "\nNo difference." : `\n${different} file(s) differ.`);
    process.exit(different === 0 ? 0 : 1);
  }
  if (!o.base || !o.out) {
    throw new Error(
      "usage: html-snapshot.mjs --base <url> --out <dir> [--routes /a,/b | --file routes.txt] [--langs en,ar]\n" +
        "       html-snapshot.mjs --diff <dirA> <dirB>",
    );
  }
  const routes = o.routes ?? ["/", "/pricing", "/contact", "/careers", "/oversight"];
  const files = await snapshot({ base: o.base, out: o.out, routes, langs: o.langs });
  console.log(
    `Wrote ${Object.keys(files).length} files for ${routes.length} route(s) x ${o.langs.length} language(s) to ${o.out}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(2);
  });
}
