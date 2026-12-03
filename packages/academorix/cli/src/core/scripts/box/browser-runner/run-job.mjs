// One browser-job run. Spec (JSON):
// {
//   "name": "aca-2794-hero",
//   "target": { "url": "https://staging.example" }                       // a staging URL, or
//          | { "serve": { "kind": "static"|"vite"|"next", "cwd": "/work/...", "dir": "dist" } },  // a BUILT bundle
//   "pages": ["/", "/ar"],                     // paths under the target (default ["/"])
//   "widths": [360, 768, 1280, 1920],          // viewport widths (height 900; default [1280])
//   "themes": ["light", "dark"],               // prefers-color-scheme (default ["light"])
//   "locales": ["en-US", "ar"],                // browser locale (default ["en-US"])
//   "actions": [ {"goto": "/path"}, {"click": "text=Sign in"}, {"fill": ["#email", "coach@seed.test"]},
//                {"press": ["#email", "Enter"]}, {"wait": 500}, {"waitFor": "text=Overview"} ],
//   "expect":  [ {"text": "Book a demo"}, {"selector": "h1"}, {"noText": "undefined"} ],
//   "fullPage": true
// }
// Only staging test accounts from the seed files go in actions; never a real account or a secret.
// The browser context is fresh per run (no profile on disk), so nothing survives the job.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { join, extname, resolve } from "node:path";

const [specPath, outDir, slot = "1"] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(specPath, "utf8"));
const id = outDir.split("/").pop();
mkdirSync(join(outDir, "shots"), { recursive: true });
const port = 9300 + Number(slot) * 10; // reserved range 9300-9399
const children = [];
let staticServer;

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
  ".txt": "text/plain",
};

async function startTarget() {
  if (spec.target?.url) return spec.target.url.replace(/\/$/, "");
  const s = spec.target?.serve;
  if (!s?.cwd || !s.cwd.startsWith("/work/"))
    throw new Error("serve.cwd must be a built tree under /work/");
  if (s.kind === "static") {
    const root = resolve(s.cwd, s.dir || "dist");
    if (!existsSync(join(root, "index.html"))) throw new Error(`no built index.html in ${root}`);
    staticServer = createServer((req, res) => {
      let p = resolve(root, "." + decodeURIComponent(new URL(req.url, "http://x").pathname));
      if (!p.startsWith(root)) {
        res.writeHead(403).end();
        return;
      }
      if (!existsSync(p) || !extname(p))
        p = existsSync(p + ".html") ? p + ".html" : join(root, "index.html");
      try {
        res
          .writeHead(200, { "content-type": MIME[extname(p)] || "application/octet-stream" })
          .end(readFileSync(p));
      } catch {
        res.writeHead(404).end();
      }
    });
    await new Promise((ok) => staticServer.listen(port, "127.0.0.1", ok));
  } else {
    const args =
      s.kind === "vite"
        ? [
            "vite",
            "preview",
            "--port",
            String(port),
            "--strictPort",
            "--host",
            "127.0.0.1",
            ...(s.dir ? ["--outDir", s.dir] : []),
          ]
        : s.kind === "next"
          ? ["next", "start", "-p", String(port), "-H", "127.0.0.1"]
          : (() => {
              throw new Error(`unknown serve.kind ${s.kind}`);
            })();
    const child = spawn("npx", ["--no-install", ...args], {
      cwd: s.cwd,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (d) => process.stdout.write(`[serve] ${d}`));
    child.stderr.on("data", (d) => process.stdout.write(`[serve] ${d}`));
    children.push(child);
  }
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(base);
      if (r.status < 500) return base;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("the built bundle did not answer within 60 s");
}

function stopTarget() {
  staticServer?.close();
  for (const c of children) {
    try {
      process.kill(-c.pid, "SIGTERM");
    } catch {}
  }
}

const verdict = {
  id,
  name: spec.name,
  started: new Date().toISOString(),
  runs: [],
  consoleErrors: 0,
  failures: [],
};
let browser;
try {
  const base = await startTarget();
  verdict.base = base;
  browser = await chromium.launch({ headless: true });
  const pages = spec.pages?.length ? spec.pages : ["/"];
  const consoleAll = [];
  for (const locale of spec.locales || ["en-US"])
    for (const theme of spec.themes || ["light"])
      for (const width of spec.widths || [1280]) {
        const ctx = await browser.newContext({
          viewport: { width, height: 900 },
          colorScheme: theme,
          locale,
        });
        await ctx.tracing.start({ screenshots: true, snapshots: true });
        const page = await ctx.newPage();
        const errs = [];
        page.on("console", (m) => {
          if (m.type() === "error") errs.push(m.text());
        });
        page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
        for (const path of pages) {
          const tag = `${locale}-${theme}-${width}-${path.replace(/[^a-z0-9]+/gi, "_") || "root"}`;
          const run = { path, width, theme, locale, ok: true, notes: [] };
          try {
            const resp = await page.goto(base + path, { waitUntil: "networkidle", timeout: 45000 });
            run.status = resp?.status();
            for (const a of spec.actions || []) {
              if (a.goto)
                await page.goto(base + a.goto, { waitUntil: "networkidle", timeout: 45000 });
              else if (a.click) await page.click(a.click, { timeout: 15000 });
              else if (a.fill) await page.fill(a.fill[0], a.fill[1], { timeout: 15000 });
              else if (a.press) await page.press(a.press[0], a.press[1], { timeout: 15000 });
              else if (a.wait) await page.waitForTimeout(Math.min(a.wait, 10000));
              else if (a.waitFor) await page.waitForSelector(a.waitFor, { timeout: 20000 });
            }
            const body = await page
              .locator("body")
              .innerText({ timeout: 10000 })
              .catch(() => "");
            for (const e of spec.expect || []) {
              if (e.text && !body.includes(e.text)) {
                run.ok = false;
                run.notes.push(`missing text: ${e.text}`);
              }
              if (e.noText && body.includes(e.noText)) {
                run.ok = false;
                run.notes.push(`unexpected text: ${e.noText}`);
              }
              if (e.selector && (await page.locator(e.selector).count()) === 0) {
                run.ok = false;
                run.notes.push(`missing selector: ${e.selector}`);
              }
            }
            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            );
            if (overflow > 1) run.notes.push(`horizontal overflow ${overflow}px`);
            run.shot = `shots/${tag}.png`;
            await page.screenshot({
              path: join(outDir, run.shot),
              fullPage: spec.fullPage !== false,
            });
          } catch (e) {
            run.ok = false;
            run.notes.push(String(e.message || e).slice(0, 400));
          }
          if (!run.ok) verdict.failures.push(`${tag}: ${run.notes.join("; ")}`);
          verdict.runs.push(run);
        }
        await ctx.tracing.stop({ path: join(outDir, `trace-${locale}-${theme}-${width}.zip`) });
        consoleAll.push({ locale, theme, width, errors: errs });
        verdict.consoleErrors += errs.length;
        await ctx.close(); // the context lives only in memory: nothing persists between jobs
      }
  writeFileSync(join(outDir, "console.json"), JSON.stringify(consoleAll, null, 2));
  verdict.verdict = verdict.failures.length ? "fail" : "pass";
} catch (e) {
  verdict.verdict = "error";
  verdict.reason = String(e.message || e).slice(0, 600);
} finally {
  await browser?.close().catch(() => {});
  stopTarget();
  verdict.finished = new Date().toISOString();
  writeFileSync(join(outDir, "verdict.json"), JSON.stringify(verdict, null, 2));
  console.log(`${id} ${verdict.verdict}`);
  process.exit(0);
}
