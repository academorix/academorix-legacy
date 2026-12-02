/**
 * Guardrail for the proof tool `scripts/html-snapshot.mjs`: against a small local server (no
 * network beyond it) the tool must pass two runs of the same pages even when the volatile parts
 * differ (a random `__next_r`, chunk hashes, a nonce), and must fail when a text node changes.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  diffSnapshots,
  localizedPath,
  normalizeHtml,
  routeName,
  snapshot,
  visibleText,
} from "../html-snapshot.mjs";

const TOOL = resolve(dirname(fileURLToPath(import.meta.url)), "..", "html-snapshot.mjs");

let heading = "Plans for every academy";
let hits = 0;
let server;
let base;
let work;

/** A page whose volatile parts change on every response, like the real server's. */
const page = (lang) => {
  hits++;
  const rand = Math.random().toString(36).slice(2);
  return `<!DOCTYPE html><html lang="${lang}"><head><title>Pricing</title>
<link rel="stylesheet" href="/_next/static/chunks/${rand}._.css"/>
<script nonce="${rand}" src="/_next/static/chunks/app_${rand}._.js?dpl=dpl_${rand}" async=""></script>
<script id="_R_">self.__next_r="${rand}";var __nextHmrInitialVersion="${hits}";</script></head>
<body><main id="main"><h1 data-nextjs-x="${rand}">${heading}</h1><p>Two &amp; three</p><script>var a=1</script></main></body></html>`;
};

before(async () => {
  server = createServer((req, res) => {
    if (req.url === "/old") {
      res.writeHead(308, { location: "/new" }).end();
      return;
    }
    const lang = req.url.startsWith("/ar") ? "ar" : "en";
    res.writeHead(200, { "content-type": "text/html" }).end(page(lang));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${server.address().port}`;
  work = mkdtempSync(join(tmpdir(), "html-snapshot-"));
});

after(() => {
  server.close();
  rmSync(work, { recursive: true, force: true });
});

describe("html-snapshot helpers", () => {
  it("names routes and prefixes languages", () => {
    assert.equal(routeName("/"), "index");
    assert.equal(routeName("/a/b"), "a__b");
    assert.equal(localizedPath("/pricing", "en"), "/pricing");
    assert.equal(localizedPath("/pricing", "ar"), "/ar/pricing");
    assert.equal(localizedPath("/", "ar"), "/ar");
  });

  it("normalizes only the volatile parts", () => {
    const a = normalizeHtml(
      '<script nonce="x1" src="/_next/static/chunks/abc._.js?dpl=1"></script><p>Hi</p>',
    );
    const b = normalizeHtml(
      '<script nonce="y2" src="/_next/static/chunks/zzz._.js?dpl=2"></script><p>Hi</p>',
    );
    assert.equal(a, b);
    assert.notEqual(normalizeHtml("<p>Hi</p>"), normalizeHtml("<p>Hello</p>"));
    assert.match(
      normalizeHtml('<link href="/_next/static/chunks/abc._.css"/>'),
      /static\/chunks\/#\.css/,
    );
  });

  it("extracts the visible text without scripts", () => {
    const text = visibleText(page("en"));
    assert.match(text, /Plans for every academy/);
    assert.match(text, /Two & three/);
    assert.doesNotMatch(text, /var a=1/);
  });
});

describe("html-snapshot against a local server", () => {
  const routes = ["/", "/pricing", "/old"];
  const run = (name) => snapshot({ base, out: join(work, name), routes, langs: ["en", "ar"] });

  it("two runs of the same pages diff empty, although every response has new random ids", async () => {
    await run("a");
    await run("b");
    const { lines, different } = diffSnapshots(join(work, "a"), join(work, "b"));
    assert.equal(different, 0, lines.join("\n"));
    assert.ok(lines.every((l) => l.startsWith("identical")));
    const index = JSON.parse(readFileSync(join(work, "a", "index.json"), "utf8")).files;
    assert.equal(index["en__old.html"].status, 308);
    assert.equal(index["en__old.html"].location, "/new");
    assert.match(index["ar__pricing.html"].sha256, /^[0-9a-f]{64}$/);
  });

  it("the CLI exits 0 on identical snapshots", () => {
    const r = spawnSync(process.execPath, [TOOL, "--diff", join(work, "a"), join(work, "b")], {
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /No difference/);
  });

  it("a changed text node fails the diff and names the first differing line", async () => {
    heading = "Plans for every club";
    try {
      await run("c");
    } finally {
      heading = "Plans for every academy";
    }
    const { lines, different } = diffSnapshots(join(work, "a"), join(work, "c"));
    assert.ok(different > 0);
    assert.ok(
      lines.some(
        (l) => l.startsWith("different  en__pricing.html") && /first differing line/.test(l),
      ),
    );
    assert.ok(lines.some((l) => l.startsWith("identical  en__old.html")));
    const r = spawnSync(process.execPath, [TOOL, "--diff", join(work, "a"), join(work, "c")], {
      encoding: "utf8",
    });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /club/);
  });

  it("a route missing from one side fails the diff", async () => {
    await snapshot({ base, out: join(work, "d"), routes: ["/"], langs: ["en"] });
    const { different } = diffSnapshots(join(work, "a"), join(work, "d"));
    assert.ok(different > 0);
  });
});
