/*
 * next/font/google offline shim for local builds (`pnpm academorix ci local`; apps/academorix/docs/src/internal/runbooks/staging.md → "Local CI").
 * Real CI never uses it: GitHub's runners download the fonts normally.
 *
 * When this machine can't reach fonts.googleapis.com from Node / Turbopack (IPv4 or IPv6 timing
 * out while another path still gets through), `next build` dies on the faces in
 * apps/academorix/landing/src/components/site/fonts.ts. Next reads `NEXT_FONT_GOOGLE_MOCKED_RESPONSES` as a module
 * path and looks each stylesheet URL up in its export. Two Turbopack details shape this file:
 *   - it evaluates the module and JSON-serialises the export, so the export must be a plain
 *     object holding every URL the build asks for (a lazy Proxy serialises to `{}`);
 *   - it still fetches the font FILES named in the mocked CSS over HTTP (a disk path fails with
 *     "request should be cloneable"), so the files are served from a loopback port.
 *
 * What it does:
 *   1. reads the `next/font/google` calls in FONT_FILES (object-literal options only),
 *   2. turns each into the exact stylesheet URL with Next's own helpers
 *      (validateGoogleFontFunctionCall → getFontAxes → getGoogleFontsUrl),
 *   3. fetches each stylesheet and its font files once — curl (default family, -6, -4), then
 *     Node's fetch — into .cache/ci-local/google-fonts/ (gitignored; delete it to refetch).
 *
 * Usage:
 *   node packages/academorix/cli/bin/academorix.mjs ci google-fonts-mock --run -- pnpm --filter @academorix/landing build:cf
 *        serve the files on 127.0.0.1:<free port>, write the responses module, run the command
 *        with NEXT_FONT_GOOGLE_MOCKED_RESPONSES set, exit with its status (Turbopack, the default)
 *   NEXT_FONT_GOOGLE_MOCKED_RESPONSES=$PWD/packages/academorix/cli/src/core/scripts/ci/google-fonts-mock.script.cjs next build --webpack
 *        webpack reads a mocked font URL that starts with "/" from disk; no server needed
 *   node packages/academorix/cli/bin/academorix.mjs ci google-fonts-mock        prefetch and list the stylesheet URLs
 */
"use strict";

const { createHash } = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..", "..", "..", "..", "..", "..");
const web = path.join(root, "apps", "academorix", "landing");
const FONT_FILES = [path.join(web, "components", "site", "fonts.ts")];
const dir =
  process.env.CI_LOCAL_FONTS_CACHE || path.join(root, ".cache", "ci-local", "google-fonts");
const filesDir = path.join(dir, "files");
// Google picks the format by user agent; a current Chrome gets woff2 (what Next itself asks for).
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
// The cached CSS names each font file PLACEHOLDER/<sha1>.<ext>; buildResponses() says where it lives.
const PLACEHOLDER = "__CI_LOCAL_FONT_FILES__";

const sha1 = (s) => createHash("sha1").update(s).digest("hex");

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

// Node's fetch, run as a child so the download stays synchronous.
const NODE_FETCH = `
const [url, out, ua] = process.argv.slice(1);
fetch(url, { headers: { "user-agent": ua }, signal: AbortSignal.timeout(30000) })
  .then(async (r) => { if (!r.ok) process.exit(1); require("node:fs").writeFileSync(out, Buffer.from(await r.arrayBuffer())); })
  .catch(() => process.exit(1));`;

/** curl (default family, IPv6, IPv4), then Node's fetch; two rounds. */
function download(url, out) {
  const tmp = `${out}.${process.pid}.part`;
  const attempts = [
    ["curl", ["-fsSL", "--max-time", "20", "-A", UA, "-o", tmp, url]],
    ["curl", ["-fsSL", "--max-time", "20", "-6", "-A", UA, "-o", tmp, url]],
    ["curl", ["-fsSL", "--max-time", "20", "-4", "-A", UA, "-o", tmp, url]],
    [process.execPath, ["-e", NODE_FETCH, url, tmp, UA]],
  ];
  for (const [cmd, args] of [...attempts, ...attempts]) {
    const r = spawnSync(cmd, args, { stdio: ["ignore", "ignore", "pipe"] });
    if (r.status === 0 && fs.existsSync(tmp)) {
      fs.renameSync(tmp, out);
      return;
    }
  }
  fs.rmSync(tmp, { force: true });
  throw new Error(`[ci-local fonts] could not download ${url}`);
}

function cssFor(url) {
  fs.mkdirSync(filesDir, { recursive: true });
  const cssPath = path.join(dir, `${sha1(url)}.v2.css`);
  if (fs.existsSync(cssPath)) return fs.readFileSync(cssPath, "utf8");

  const rawPath = `${cssPath}.raw`;
  download(url, rawPath);
  const raw = fs.readFileSync(rawPath, "utf8");
  fs.rmSync(rawPath, { force: true });

  const css = raw.replace(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g, (_m, fontUrl) => {
    const ext = path.extname(new URL(fontUrl).pathname) || ".woff2";
    const name = `${sha1(fontUrl)}${ext}`;
    const file = path.join(filesDir, name);
    if (!fs.existsSync(file)) download(fontUrl, file);
    return `url(${PLACEHOLDER}/${name})`;
  });
  writeAtomic(cssPath, css);
  return css;
}

/** Next's own URL builder, resolved from apps/academorix/landing so the version matches the build. */
function nextFontHelpers() {
  const google = path.dirname(
    require.resolve("next/dist/compiled/@next/font/dist/google/loader.js", { paths: [web] }),
  );
  return {
    validate: require(path.join(google, "validate-google-font-function-call.js"))
      .validateGoogleFontFunctionCall,
    axes: require(path.join(google, "get-font-axes.js")).getFontAxes,
    url: require(path.join(google, "get-google-fonts-url.js")).getGoogleFontsUrl,
  };
}

/** Every `Family({ … })` call in the font files, with its options object parsed. */
function fontCalls() {
  const calls = [];
  for (const file of FONT_FILES) {
    // A listed file may be gone (apps/academorix/landing/src/components/site/fonts.ts was removed): skip it.
    if (!fs.existsSync(file)) continue;
    const src = fs.readFileSync(file, "utf8");
    const imported = /import\s*\{([^}]+)\}\s*from\s*["']next\/font\/google["']/.exec(src);
    if (!imported) continue;
    const names = imported[1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const re = new RegExp(`\\b(${names.join("|")})\\(\\s*(\\{[\\s\\S]*?\\})\\s*\\)`, "g");
    for (const m of src.matchAll(re)) {
      // next/font requires plain literals (strings, arrays, booleans): quote the keys, drop
      // trailing commas, and the options are JSON.
      const json = m[2]
        .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
        .replace(/,(\s*[}\]])/g, "$1");
      calls.push({ functionName: m[1], options: JSON.parse(json) });
    }
  }
  return calls;
}

/** { [stylesheet url]: css }, the font files at `base` (an http origin, or a folder on disk). */
function buildResponses(base = filesDir) {
  const h = nextFontHelpers();
  const out = {};
  for (const { functionName, options } of fontCalls()) {
    const v = h.validate(functionName, options);
    const axes = h.axes(v.fontFamily, v.weights, v.styles, v.selectedVariableAxes);
    const url = h.url(v.fontFamily, axes, v.display);
    out[url] = cssFor(url).replaceAll(PLACEHOLDER, base);
  }
  return out;
}

function runWithMock(cmd) {
  const server = http.createServer((req, res) => {
    const name = path.basename(decodeURIComponent((req.url || "").split("?")[0]));
    const file = path.join(filesDir, name);
    if (!/^[0-9a-f]{40}\.\w+$/.test(name) || !fs.existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "content-type": name.endsWith(".woff2") ? "font/woff2" : "application/octet-stream",
    });
    fs.createReadStream(file).pipe(res);
  });
  server.listen(0, "127.0.0.1", () => {
    const base = `http://127.0.0.1:${server.address().port}`;
    const responses = buildResponses(base);
    const target = path.join(dir, "responses.cjs");
    writeAtomic(target, `module.exports = ${JSON.stringify(responses, null, 1)};\n`);
    console.log(
      `[ci-local fonts] ${Object.keys(responses).length} stylesheets mocked; font files on ${base}`,
    );
    const child = spawn(cmd[0], cmd.slice(1), {
      stdio: "inherit",
      env: { ...process.env, NEXT_FONT_GOOGLE_MOCKED_RESPONSES: target },
    });
    const stop = (code) => {
      server.close();
      process.exit(code);
    };
    child.on("exit", (code, signal) => stop(code ?? (signal ? 1 : 0)));
    child.on("error", (err) => {
      console.error(`[ci-local fonts] ${cmd[0]}: ${err.message}`);
      stop(1);
    });
    for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
  });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const dash = args.indexOf("--");
  if (args[0] === "--run" && dash !== -1 && args.length > dash + 1)
    runWithMock(args.slice(dash + 1));
  else console.log(Object.keys(buildResponses()).join("\n"));
} else {
  // Required by Next itself (webpack): font files read from disk.
  module.exports = buildResponses();
}
