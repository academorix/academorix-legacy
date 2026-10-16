// Purpose: frame-by-frame capture engine — loads a brand-kit mock, fills it with demo data, drives an
// eased cursor/touch indicator and writes 60 fps H.264 + a hero PNG. Never a real academy's data.
// Scope: apps/reels capture scripts. Owner: marketing. Secrets: forbidden.

import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, copyFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { names, sequences } from "./demo-data.mjs";

const require = createRequire(import.meta.url);
// The worktree has no node_modules of its own; fall back to the main checkout's pnpm store.
const PW =
  process.env.PLAYWRIGHT_PATH ??
  "/Users/akouta/Projects/academorix/node_modules/.pnpm/playwright@1.63.0/node_modules/playwright";
export const { chromium } = require(PW);

export const KIT = process.env.BRAND_KIT ?? "/Users/akouta/Projects/.old/brand-kits/academorix";
const FFMPEG = process.env.FFMPEG ?? "/opt/homebrew/bin/ffmpeg";
const FPS = 60;

export const SURFACES = {
  console: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  mobile: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  },
};

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** In-page: swap every placeholder for demo data; throws if any bracketed placeholder survives. */
function fillPage({ map, seq, lang }) {
  const months = {
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    ar: [
      "يناير",
      "فبراير",
      "مارس",
      "أبريل",
      "مايو",
      "يونيو",
      "يوليو",
      "أغسطس",
      "سبتمبر",
      "أكتوبر",
      "نوفمبر",
      "ديسمبر",
    ],
  }[lang];
  const kinds = {
    N: "n",
    عدد: "n",
    نسبة: "n",
    "0000": "n",
    Amount: "amt",
    المبلغ: "amt",
    date: "date",
    التاريخ: "date",
    delta: "d",
    الفرق: "d",
  };
  let i = 0;
  const next = (kind) => {
    const v = seq[i++];
    if (v === undefined) throw new Error("sequence too short");
    if (kind === "amt")
      return lang === "en"
        ? `AED ${v.toLocaleString("en-US")}`
        : `${v.toLocaleString("en-US")} د.إ`;
    if (kind === "date") return `${v[0]} ${months[v[1]]}`;
    if (kind === "d") return v + (lang === "en" ? "%" : "٪");
    return String(v);
  };
  const tok = /\[([^\]\n]{1,40})\]/g;
  const sub = (s) => s.replace(tok, (m, k) => (m in map ? map[m] : kinds[k] ? next(kinds[k]) : m));
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) if (n.nodeValue.includes("[")) n.nodeValue = sub(n.nodeValue);
  for (const el of document.querySelectorAll("input")) {
    if (el.value.includes("[")) el.value = sub(el.value);
    if (el.placeholder === "0.000") el.placeholder = "0.00";
  }
  for (const el of document.querySelectorAll("[aria-label]"))
    el.setAttribute("aria-label", sub(el.getAttribute("aria-label")));
  document.title = sub(document.title);
  // Avatar initials follow the filled name next to them.
  for (const av of document.querySelectorAll(".who .av")) {
    const sib = av.nextSibling;
    const name = sib.nodeType === 3 ? sib.textContent : sib.firstChild.textContent;
    const parts = name.trim().split(/\s+/);
    av.textContent = lang === "en" ? (parts[0][0] + parts.at(-1)[0]).toUpperCase() : parts[0][0];
  }
  // Demo crest in place of the "your crest here" slot.
  for (const c of document.querySelectorAll(".crest-slot")) {
    c.style.border = "0";
    c.style.padding = "0";
    c.innerHTML = `<svg viewBox="0 0 40 45" style="width:var(--cs);height:calc(var(--cs)*1.125)"><path d="M20 1 38 7v15c0 11-8 18-18 22C10 40 2 33 2 22V7Z" fill="var(--volt)"/><path d="M20 5 34 9.6V22c0 8.6-6 14.4-14 17.7C12 36.4 6 30.6 6 22V9.6Z" fill="var(--night,#0b0c0a)"/><text x="20" y="30" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="900" font-style="italic" font-size="21" fill="var(--volt)">E</text></svg>`;
  }
  // Kit annotations that are not product UI.
  for (const el of document.querySelectorAll(".caption"))
    if (/sample|عيّنة|عينة|شكل/i.test(el.textContent)) el.remove();
  const left = document.body.innerText.match(tok);
  if (left) throw new Error("placeholders left: " + left.join(", "));
  if (i !== seq.length) throw new Error(`sequence length ${seq.length}, used ${i}`);
}

/** In-page: cursor (console) or touch dot (mobile) overlay; transitions off so frames are deterministic. */
function installOverlay(kind) {
  const st = document.createElement("style");
  st.textContent = `*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}
  html{scrollbar-width:none} ::-webkit-scrollbar{display:none}
  #__cur{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;will-change:transform}
  #__fade{position:fixed;inset:0;z-index:2147483646;pointer-events:none;width:100vw;height:100vh}`;
  document.head.append(st);
  // Mock links/forms must not navigate or jump to the top mid-take.
  document.addEventListener("submit", (e) => e.preventDefault(), true);
  document.addEventListener(
    "click",
    (e) => e.target.closest?.('a[href="#"]') && e.preventDefault(),
    true,
  );
  const c = document.createElement("div");
  c.id = "__cur";
  c.innerHTML =
    kind === "console"
      ? `<svg width="26" height="26" viewBox="0 0 26 26" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))"><path d="M3 2v19l5-4.6 3.4 7.6 3.3-1.5-3.3-7.4H18Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><span id="__ring" style="position:absolute;left:3px;top:2px;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:2px solid #b5ff56;opacity:0"></span>`
      : `<span id="__dot" style="position:absolute;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;background:rgba(40,40,40,.28);border:2px solid rgba(255,255,255,.85);box-shadow:0 2px 8px rgba(0,0,0,.25)"></span>`;
  document.body.append(c);
}

/** Records one clip: `script(S)` drives the page through the helpers below. */
export async function record(
  browser,
  { id, surface, lang, theme = "light", page: pageKey, html, url, live, script, out },
) {
  const ctx = await browser.newContext({
    ...SURFACES[surface],
    locale: lang === "ar" ? "ar-AE" : "en-GB",
    colorScheme: theme,
    // A live app: the signed-in session, kept in memory only (never written to disk).
    ...(live?.storageState && { storageState: live.storageState }),
  });
  if (live?.localStorage)
    await ctx.addInitScript((kv) => {
      for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
    }, live.localStorage);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const frames = join(out, ".frames", `${lang}-${id}-${theme}`);
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const { width: W, height: H } = SURFACES[surface].viewport;
  let n = 0;
  const pos = {
    x: W * (lang === "ar" ? 0.35 : 0.65),
    y: H * 0.7,
    o: surface === "mobile" ? 0 : 1,
    ring: 0,
    scale: 1,
  };

  const load = async (key, th = theme, lg = lang) => {
    await page.goto(`file://${KIT}/web-ui/${lg}/${th}/${key}.html`, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    await page.evaluate(fillPage, { map: names(lg), seq: sequences[key], lang: lg });
    await page.evaluate(installOverlay, surface);
    await page.evaluate(() => document.fonts.ready);
    await draw();
  };
  const draw = () =>
    page.evaluate((p) => {
      const c = document.getElementById("__cur");
      c.style.transform = `translate(${p.x}px,${p.y}px) scale(${p.scale})`;
      c.style.opacity = p.o;
      const r = document.getElementById("__ring");
      if (r) {
        r.style.opacity = p.ring ? 1 - p.ring : 0;
        r.style.transform = `scale(${0.4 + p.ring})`;
      }
    }, pos);
  const snap = async () => {
    const path = join(frames, `${String(n++).padStart(5, "0")}.jpg`);
    // Retry: under load a DSF-3 screenshot can time out once.
    for (let k = 0; ; k++)
      try {
        return await page.screenshot({ path, type: "jpeg", quality: 93, timeout: 60000 });
      } catch (e) {
        if (k === 2) throw e;
      }
  };
  const frame = async () => {
    await draw();
    await page.mouse.move(pos.x, pos.y);
    await snap();
  };
  const count = (ms) => Math.max(1, Math.round((ms * FPS) / 1000));
  const center = async (sel) => {
    const b = await page.locator(sel).first().boundingBox();
    if (!b) throw new Error(`${id}: no box for ${sel}`);
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };

  const S = {
    page,
    W,
    H,
    lang,
    load,
    /** Still frames: one screenshot, copied. */
    async hold(ms) {
      await frame();
      const src = join(frames, `${String(n - 1).padStart(5, "0")}.jpg`);
      for (let k = 1; k < count(ms); k++)
        copyFileSync(src, join(frames, `${String(n++).padStart(5, "0")}.jpg`));
    },
    /** Per-frame tween; fn(eased t) mutates the page. */
    async tween(ms, fn, { e = ease } = {}) {
      const c = count(ms);
      for (let k = 1; k <= c; k++) {
        await fn(e(k / c), k / c);
        await frame();
      }
    },
    /** Eased, slightly arced move to a selector centre (or {x,y}). */
    async move(target, ms = 900, dx = 0, dy = 0) {
      const to = typeof target === "string" ? await center(target) : target;
      to.x += dx;
      to.y += dy;
      const from = { ...pos };
      const bend = Math.min(60, Math.hypot(to.x - from.x, to.y - from.y) * 0.08);
      await S.tween(ms, (t) => {
        pos.x = from.x + (to.x - from.x) * t + Math.sin(Math.PI * t) * bend * 0.6;
        pos.y = from.y + (to.y - from.y) * t - Math.sin(Math.PI * t) * bend;
        if (surface === "mobile") pos.o = Math.max(from.o, Math.min(1, t * 3));
      });
    },
    /** Press feedback then a real click at the indicator. */
    async click(after) {
      await S.tween(120, (t) => void (pos.scale = 1 - 0.18 * t));
      await page.mouse.click(pos.x, pos.y);
      if (after) await after();
      await S.tween(300, (t) => {
        pos.scale = 0.82 + 0.18 * t;
        pos.ring = t;
      });
      pos.ring = 0;
      if (surface === "mobile") await S.tween(260, (t) => void (pos.o = 1 - t));
    },
    async scroll(dy, ms = 1200, sel) {
      const y0 = await page.evaluate(
        (s) => (s ? document.querySelector(s).scrollTop : scrollY),
        sel,
      );
      await S.tween(ms, (t) =>
        page.evaluate(
          ([y, s]) => (s ? (document.querySelector(s).scrollTop = y) : scrollTo(0, y)),
          [y0 + dy * t, sel],
        ),
      );
    },
    async type(text, perChar = 70) {
      for (const ch of text) {
        await page.keyboard.type(ch);
        await S.hold(perChar);
      }
    },
    /** Crossfade to another mock page (language switch, sign-in → console). */
    async cut(key, { theme: th = theme, lang: lg = lang, ms = 450 } = {}) {
      const shot = (await page.screenshot({ type: "jpeg", quality: 95 })).toString("base64");
      await load(key, th, lg);
      await page.evaluate((b) => {
        const i = document.createElement("img");
        i.id = "__fade";
        i.src = "data:image/jpeg;base64," + b;
        document.body.append(i);
        return i.decode();
      }, shot);
      await S.tween(ms, (t) =>
        page.evaluate((o) => (document.getElementById("__fade").style.opacity = o), 1 - t),
      );
      await page.evaluate(() => document.getElementById("__fade").remove());
    },
    /** Hero still at this moment, without the indicator. */
    async hero() {
      await page.evaluate(() => (document.getElementById("__cur").style.visibility = "hidden"));
      await page.screenshot({ path: join(out, `${id}.png`) });
      await page.evaluate(() => (document.getElementById("__cur").style.visibility = ""));
    },
    pos,
  };

  if (url) {
    await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
    if (live?.prepare) await live.prepare(page);
    await page.evaluate(installOverlay, surface);
    await page.evaluate(() => document.fonts.ready);
    await draw();
  } else if (html) {
    await page.setContent(html);
    await page.evaluate(installOverlay, surface);
    await draw();
  } else await load(pageKey);
  await script(S);
  await ctx.close();
  if (errors.length) throw new Error(`${id}/${lang}: page errors: ${errors.join("; ")}`);

  const mp4 = join(out, `${id}.mp4`);
  execFileSync(FFMPEG, [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    String(FPS),
    "-i",
    join(frames, "%05d.jpg"),
    "-vf",
    "crop=trunc(iw/2)*2:trunc(ih/2)*2",
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    mp4,
  ]);
  rmSync(frames, { recursive: true, force: true });
  const { width, height } = {
    width: W * SURFACES[surface].deviceScaleFactor,
    height: H * SURFACES[surface].deviceScaleFactor,
  };
  return {
    durationMs: Math.round((n / FPS) * 1000),
    w: width,
    h: height,
    bytes: statSync(mp4).size,
  };
}
