#!/usr/bin/env node
// Purpose: shoots every Academorix launch-reel clip (console + mobile, EN + AR) from the brand-kit mocks
// filled with the fictional demo academy, and writes public/captures/manifest.json.
// Usage: node apps/reels/capture/capture.mjs [clip-id-substring ...] [--live | --mobile | --manifest-only]
//   --mobile shoots the live mobile clips first (capture/mobile/take-all.sh, iOS simulator).
// Scope: apps/reels. Owner: marketing. Secrets: forbidden.

import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  copyFileSync,
  statSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium, record, KIT } from "./engine.mjs";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "captures");
const T = (S, en, ar) => (S.lang === "en" ? en : ar);
const aed = (S, v) =>
  S.lang === "en" ? `AED ${v.toLocaleString("en-US")}` : `${v.toLocaleString("en-US")} د.إ`;
const oklch = (a, b, t) => `oklch(${a.map((v, i) => v + (b[i] - v) * t).join(" ")})`;

// Brand colours the branding clip moves through: [volt/accent, mark, band].
const BRANDS = [
  [
    [0.92, 0.209, 130],
    [0.55, 0.15, 135],
    [0.16, 0.01, 130],
  ],
  [
    [0.82, 0.14, 195],
    [0.55, 0.12, 205],
    [0.24, 0.06, 255],
  ],
  [
    [0.76, 0.16, 40],
    [0.58, 0.17, 35],
    [0.22, 0.04, 30],
  ],
];
const setBrand = (S, a, b, t) =>
  S.page.evaluate(
    ([v, m, band]) => {
      const r = document.documentElement.style;
      r.setProperty("--volt", v);
      r.setProperty("--accent", v);
      r.setProperty("--mark", m);
      r.setProperty("--keyline", m);
      r.setProperty("--band", band);
      r.setProperty("--band-rule", v);
    },
    [0, 1, 2].map((i) => oklch(a[i], b[i], t)),
  );

// Extra fictional athletes so a filtered table is not two lonely rows.
const MORE = {
  en: [
    ["Hamad Al Ketbi", "Mohammed Al Ketbi"],
    ["Mariam Yousef", "Aisha Yousef"],
    ["Ali Hassan", "Hassan Ali"],
    ["Jana Fares", "Hadi Fares"],
    ["Rashid Omar", "Fatima Omar"],
    ["Dana Saeed", "Huda Saeed"],
    ["Khalifa Nasser", "Sara Nasser"],
    ["Salma Haddad", "Omar Haddad"],
  ],
  ar: [
    ["حمد الكتبي", "محمد الكتبي"],
    ["مريم يوسف", "عائشة يوسف"],
    ["علي حسن", "حسن علي"],
    ["جنى فارس", "هادي فارس"],
    ["راشد عمر", "فاطمة عمر"],
    ["دانة سعيد", "هدى سعيد"],
    ["خليفة ناصر", "سارة ناصر"],
    ["سلمى حداد", "عمر حداد"],
  ],
};
const moreRows = (S) =>
  S.page.evaluate(
    ([more, lang]) => {
      const body = document.querySelector(".tbl tbody");
      [...body.rows].forEach((tr, i) => {
        const c = tr.cloneNode(true);
        const who = c.querySelector(".who > span:last-child");
        who.firstChild.textContent = more[i][0];
        who.querySelector("small").textContent = more[i][1];
        const p = more[i][0].split(" ");
        c.querySelector(".av").textContent = lang === "en" ? p[0][0] + p.at(-1)[0] : p[0][0];
        body.insertBefore(c, body.rows[2 * i + 1] ?? null);
      });
    },
    [MORE[S.lang], S.lang],
  );

/** Filters the athletes table to one programme class (null = all) and updates the count heading. */
const filterRows = (S, cls, n) =>
  S.page.evaluate(
    ([cls, n]) => {
      for (const tr of document.querySelectorAll(".tbl tbody tr"))
        tr.style.display = !cls || tr.querySelector(`.tag.${cls}`) ? "" : "none";
      const h = document.getElementById("ath-h");
      h.textContent = h.textContent.replace(/\d+/, n);
      const shown = [...document.querySelectorAll(".tbl tbody tr")].filter(
        (r) => r.style.display !== "none",
      ).length;
      const w = document.createTreeWalker(h.closest("section"), NodeFilter.SHOW_TEXT);
      for (let t; (t = w.nextNode());)
        if (/\d+\D+\d+/.test(t.nodeValue) && !t.parentElement.closest("table, #ath-h"))
          t.nodeValue = t.nodeValue.replace(/(\d+)(\D+)(\d+)/, `${shown}$2${n}`);
    },
    [cls, n],
  );

const chip = (i) => `.filters .chip:nth-of-type(${i})`;

const CLIPS = [
  {
    id: "console-overview",
    surface: "console",
    page: "dashboard",
    features: ["f01", "f02"],
    themes: ["light", "dark"],
    async script(S) {
      await S.page.evaluate(() =>
        document
          .querySelectorAll(".bars .bar")
          .forEach((b) => ((b.dataset.h = b.style.height), (b.style.height = "0%"))),
      );
      await S.hold(500);
      await S.move(".kpis .kpi:nth-child(1)", 900);
      await S.hold(350);
      await S.move(".kpis .kpi:nth-child(3)", 800);
      await S.hold(450);
      await S.move(".cols .sheet:nth-child(1) .list li:nth-child(1)", 900, 120);
      await S.hold(300);
      await S.move(".cols .sheet:nth-child(1) .list li:nth-child(2)", 500, 120);
      await S.hold(300);
      await S.move(".cols .sheet:nth-child(2) .list li:nth-child(1)", 800);
      await S.hold(500);
      const bars = (on) =>
        S.page.evaluate(
          (on) =>
            document
              .querySelectorAll(".bars .bar")
              .forEach((b) => (b.style.height = on ? b.dataset.h : "0%")),
          on,
        );
      await bars(true);
      await S.hero();
      await bars(false);
      await S.scroll(260, 1100);
      await S.tween(1000, (t) =>
        S.page.evaluate(
          (t) =>
            document
              .querySelectorAll(".bars .bar")
              .forEach((b) => (b.style.height = `${parseFloat(b.dataset.h) * t}%`)),
          t,
        ),
      );
      await S.move(".bars .bar:nth-child(2)", 800);
      await S.hold(1200);
    },
  },
  {
    id: "console-structure",
    surface: "console",
    page: "athletes",
    features: ["f01", "f02"],
    async script(S) {
      await moreRows(S);
      await filterRows(S, null, 40);
      await S.hold(500);
      for (const r of [1, 2, 3]) {
        await S.move(`.tbl tbody tr:nth-child(${r}) td:nth-child(4)`, r === 1 ? 1000 : 450);
        await S.hold(250);
      }
      await S.move(".side-band", 1000);
      await S.hold(250);
      await S.click(async () => {
        await S.page.evaluate(
          (b) => {
            document.querySelector(".side-band small").textContent = b;
            const c = document.querySelector(".crumb");
            c.textContent = c.textContent.split(" · ")[0] + " · " + b;
          },
          T(S, "Marina Aquatics Centre", "مركز مارينا للرياضات المائية"),
        );
        await S.page.evaluate(() => {
          document
            .querySelectorAll(".filters .chip")
            .forEach((c, i) => c.setAttribute("aria-pressed", String(i === 2)));
        });
        await filterRows(S, "p-aquatic", 14);
      });
      await S.hold(400);
      await S.move(".tbl tbody tr:nth-child(1) td:nth-child(4)", 900);
      await S.hold(300);
      await S.hero();
      await S.move(".tbl tbody tr:has(.p-aquatic) >> nth=3 >> td:nth-child(4)", 600);
      await S.hold(1300);
    },
  },
  {
    id: "console-sports",
    surface: "console",
    page: "athletes",
    features: ["f09"],
    async script(S) {
      await moreRows(S);
      await filterRows(S, null, 40);
      const pick = async (i, cls, n) => {
        await S.move(chip(i), 750);
        await S.hold(150);
        await S.click(async () => {
          await S.page.evaluate(
            (i) =>
              document
                .querySelectorAll(".filters .chip")
                .forEach((c, k) => c.setAttribute("aria-pressed", String(k === i - 1))),
            i,
          );
          await filterRows(S, cls, n);
        });
        await S.hold(650);
      };
      await S.hold(500);
      await pick(2, "p-team", 12);
      await pick(3, "p-aquatic", 14);
      await S.hero();
      await pick(5, "p-combat", 6);
      await pick(1, null, 40);
      await S.move(".tbl tbody tr:nth-child(4) .tag", 800);
      await S.hold(900);
    },
  },
  {
    id: "console-schedule",
    surface: "console",
    page: "schedule",
    features: ["f01", "f03", "f11"],
    // Dark matches f11's live console beats.
    themes: ["light", "dark"],
    async script(S) {
      const panel = (o) =>
        S.page.evaluate((o) => {
          const d = document.querySelector("aside.detail");
          d.style.opacity = o;
          d.style.transform = `translateY(${(1 - o) * 12}px)`;
        }, o);
      await panel(0);
      await S.hold(500);
      await S.move(".cal-c >> nth=0 >> .ev >> nth=0", 900);
      await S.hold(300);
      await S.move(".cal-c >> nth=0 >> .ev >> nth=1", 500);
      await S.hold(250);
      await S.move(".cal-c >> nth=1 >> .ev >> nth=1", 700);
      await S.hold(300);
      await S.move(".cal-c.today .ev.p-aquatic", 700);
      await S.hold(200);
      await S.click(() => panel(0));
      await S.tween(350, (t) => panel(t));
      await S.hold(500);
      await S.move("aside.detail .btn-key", 900);
      await S.hold(300);
      await S.hero();
      await S.hold(1300);
    },
  },
  {
    id: "console-fees",
    surface: "console",
    page: "payments",
    features: ["f07"],
    async script(S) {
      const row2 = "tbody tr:nth-child(2)";
      await S.page.addStyleTag({ content: ".tbl td.num,.tbl td:nth-child(4){white-space:nowrap}" });
      await S.hold(500);
      await S.move(".kpis .kpi:nth-child(3)", 900);
      await S.hold(400);
      await S.move(`${row2} td:nth-child(2)`, 800);
      await S.hold(300);
      await S.move(`${row2} a`, 700);
      await S.click(() =>
        S.page.evaluate(
          (txt) => {
            const a = document.querySelector("tbody tr:nth-child(2) a");
            a.outerHTML = `<span class="muted" style="font-size:14px">${txt}</span>`;
          },
          T(S, "✓ Sent", "✓ أُرسل"),
        ),
      );
      await S.hold(400);
      await S.move("form .field:nth-of-type(2) .input", 900);
      await S.click();
      await S.type("950.00", 80);
      await S.hold(250);
      await S.move("form .btn-key", 700);
      await S.click(() =>
        S.page.evaluate(
          ([amt, n]) => {
            const r1 = document.querySelector("tbody tr:nth-child(1) .st");
            const st = document.querySelector("tbody tr:nth-child(2) .st");
            st.className = r1.className;
            st.innerHTML = r1.innerHTML;
            const k = document.querySelector(".kpis .kpi:nth-child(3)");
            k.querySelector(".kpi-v").textContent = amt;
            const d = k.querySelector(".kpi-d");
            d.textContent = d.textContent.replace(/\d+/, n);
            document.querySelector("form .field:nth-of-type(2) .input").value = "";
          },
          [aed(S, 1900), 2],
        ),
      );
      await S.hold(300);
      await S.move(`${row2} .st`, 800);
      await S.hold(300);
      await S.hero();
      await S.hold(1200);
    },
  },
  {
    id: "console-safety",
    surface: "console",
    page: "dashboard",
    features: ["f08"],
    note: "Mock: the dashboard's decision list rewritten as staff credential flags; the brand kit has no credentials screen.",
    async script(S) {
      await S.page.evaluate(
        (x) => {
          const items = document.querySelectorAll(".cols .sheet:nth-child(2) .list li");
          const bad = items[0].querySelector(".st").outerHTML;
          const set = (li, stHtml, label, title) => {
            li.querySelector(".st").outerHTML = stHtml;
            li.querySelector(".st").lastChild.textContent = label;
            li.querySelector("b").textContent = title;
            li.querySelector("a").textContent = x.review;
          };
          set(items[1], bad, x.expired, x.t1);
          set(items[2], items[2].querySelector(".st").outerHTML, x.soon, x.t2);
        },
        S.lang === "en"
          ? {
              expired: "Expired",
              soon: "Expires soon",
              review: "Review",
              t1: "Lina Park's first-aid certificate has expired",
              t2: "Daniel Costa's safeguarding check expires in 9 days",
            }
          : {
              expired: "منتهية",
              soon: "تنتهي قريبًا",
              review: "مراجعة",
              t1: "انتهت شهادة الإسعافات الأولية للمدربة لينا بارك",
              t2: "فحص الحماية للمدرب دانيال كوستا ينتهي خلال 9 أيام",
            },
      );
      await S.hold(500);
      await S.move("#dec-h", 1000);
      await S.hold(300);
      await S.move(".cols .sheet:nth-child(2) .list li:nth-child(2) b", 700);
      await S.hold(500);
      await S.hero();
      await S.move(".cols .sheet:nth-child(2) .list li:nth-child(3) b", 600);
      await S.hold(400);
      await S.move(".cols .sheet:nth-child(2) .list li:nth-child(2) a", 700);
      await S.hold(1400);
    },
  },
  {
    id: "console-branding",
    surface: "console",
    page: "dashboard",
    features: ["f06"],
    async script(S) {
      await S.hold(500);
      await S.move(".side-band .crest-slot", 1000);
      await S.hold(300);
      await S.click();
      await S.tween(1300, (t) => setBrand(S, ...BRANDS.slice(0, 2), t));
      await S.hold(300);
      await S.move(".pagehead .btn-key", 1000);
      await S.hold(300);
      await S.hero();
      await S.move(".side-band .crest-slot", 1000);
      await S.click();
      await S.tween(1300, (t) => setBrand(S, ...BRANDS.slice(1, 3), t));
      await S.move(".nav a[aria-current]", 800);
      await S.hold(1200);
    },
  },
  {
    id: "console-language-switch",
    surface: "console",
    page: "dashboard",
    features: ["f10"],
    async script(S) {
      const globe = "header.top .iconbtn:nth-of-type(2)";
      await S.hold(700);
      await S.move(globe, 1000);
      await S.hold(250);
      await S.click();
      await S.cut("dashboard", { lang: S.lang === "en" ? "ar" : "en", ms: 500 });
      await S.move(globe, 700);
      await S.hold(300);
      await S.move(".kpis .kpi:nth-child(1)", 1000);
      await S.hold(300);
      await S.hero();
      await S.move(".cols .sheet:nth-child(1) .list li:nth-child(1)", 800);
      await S.hold(1300);
    },
  },
  {
    id: "console-onboarding",
    surface: "console",
    page: "sign-in",
    features: ["f11", "f12"],
    note: "Mock: sign-in to first dashboard; the brand kit has no sign-up wizard.",
    async script(S) {
      await S.hold(600);
      await S.move("input[type=email]", 1000);
      await S.click();
      await S.type("farah@elite.academy", 55);
      await S.move("input[type=password]", 600);
      await S.click();
      await S.type("demo-academy", 45);
      await S.move("form .btn-key", 700);
      await S.hold(150);
      await S.click();
      await S.cut("dashboard", { ms: 500 });
      await S.move(".kpis .kpi:nth-child(1)", 1000);
      await S.hold(400);
      await S.hero();
      await S.move(".cols .sheet:nth-child(1) .list li:nth-child(1)", 900);
      await S.hold(1200);
    },
  },
  {
    id: "mobile-family-home",
    surface: "mobile",
    page: "m-home",
    features: ["f04"],
    themes: ["light", "dark"],
    async script(S) {
      const kid = (i) =>
        S.page.evaluate(
          (i) =>
            document.querySelectorAll(".kids .btn").forEach((b, k) => {
              b.setAttribute("aria-pressed", String(k === i));
              b.classList.toggle("btn-key", k === i);
              b.classList.toggle("btn-ghost", k !== i);
            }),
          i,
        );
      await S.hold(700);
      await S.hero();
      await S.move(".kids .btn:nth-child(2)", 800);
      await S.click(() => kid(1));
      await S.hold(700);
      await S.move(".kids .btn:nth-child(1)", 600);
      await S.click(() => kid(0));
      await S.hold(500);
      await S.scroll(300, 1400);
      await S.hold(300);
      await S.move("section:nth-of-type(3) .btn-key", 800);
      await S.click();
      await S.hold(1000);
    },
  },
  {
    id: "mobile-coach-today",
    surface: "mobile",
    page: "m-check-in",
    features: ["f03"],
    async script(S) {
      await S.hold(900);
      await S.hero();
      await S.scroll(420, 2200);
      await S.hold(700);
      await S.scroll(-420, 1800);
      await S.hold(900);
    },
  },
  {
    id: "mobile-coach-register",
    surface: "mobile",
    page: "m-check-in",
    features: ["f03"],
    async script(S) {
      const recount = () =>
        S.page.evaluate(() => {
          const c = { p: 7, l: 0, a: 0 };
          for (const r of document.querySelectorAll(".roster input:checked")) c[r.value]++;
          document
            .querySelectorAll(".counts b")
            .forEach((b, i) => (b.textContent = String([c.p, c.l, c.a][i])));
        });
      const save = ".phone > .btn-key, button.btn-lg.btn-key";
      await recount();
      await S.hold(700);
      await S.scroll(240, 1000); // lift the roster clear of the docked Save button
      await S.move(".roster li:nth-child(3) .seg label:first-of-type", 900);
      await S.click(recount);
      await S.hold(500);
      await S.move(".roster li:nth-child(4) .seg label:first-of-type", 600);
      await S.click(recount);
      await S.hold(400);
      await S.move(save, 800);
      await S.click(() =>
        S.page.evaluate(
          (t) => (document.querySelector("button.btn-lg.btn-key").textContent = t),
          T(S, "✓ Attendance saved", "✓ تم حفظ الحضور"),
        ),
      );
      await S.hold(300);
      await S.hero();
      await S.hold(1300);
    },
  },
  {
    id: "mobile-family-rsvp-pickup",
    surface: "mobile",
    page: "m-schedule",
    features: ["f04"],
    note: "Mock: family weekly schedule; the brand kit has no RSVP or pickup screen.",
    async script(S) {
      const day = (i) =>
        S.page.evaluate(
          (i) =>
            document
              .querySelectorAll(".week .day")
              .forEach((d, k) =>
                k === i
                  ? d.setAttribute("aria-current", "date")
                  : d.removeAttribute("aria-current"),
              ),
          i,
        );
      await S.hold(700);
      await S.move(".week .day:nth-child(4)", 800);
      await S.click(() => day(3));
      await S.hold(500);
      await S.move(".week .day:nth-child(3)", 500);
      await S.click(() => day(2));
      await S.hold(400);
      await S.hero();
      await S.move("section.p-team a", 900);
      await S.click();
      await S.hold(1200);
    },
  },
];

// Real-app stills (as-built screenshots, EN, dark) — copied as images, plus a slow push-in clip of one.
const ASBUILT = [
  ["mobile-athlete-card", "iphone-card-tier-gold.png", ["f05"]],
  ["mobile-athlete-card-elite", "iphone-card-tier-elite-sheen.png", ["f05"]],
  ["mobile-athlete-card-silver", "iphone-card-tier-silver.png", ["f05"]],
  ["mobile-athlete-card-player-of-match", "iphone-special-card-player-of-match.png", ["f05"]],
  ["mobile-athlete-card-junior", "iphone-family-junior-hidden-numbers.png", ["f05", "f08"]],
];

// Live-app clips (`--live`): the real console on vite :3200 against the local backend with the demo
// world (Elite Sports Academy, fictional people). Sign-in uses ACADEMORIX_DEMO_PASSWORD from the
// shell (the Keychain item `academorix-local-demo`); the session stays in memory.
const CONSOLE = process.env.CONSOLE_URL ?? "http://localhost:3200";
const LOCALE_KEY = "academorix.console.locale";

/** Settle a live page: the right route, no first-run tour, no internal module chips. */
const settle = (path) => async (page) => {
  if (!page.url().endsWith(path)) await page.goto(CONSOLE + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  // Hold the sign-up carousel on its first slide (the trial): the founding offer is not in ads yet.
  const pause = page.getByRole("button", { name: /^(Pause the slides|إيقاف الشرائح)/ });
  for (const b of await pause.all()) if (await b.isVisible()) await b.click();
  const skip = page.getByRole("button", { name: /Skip tour|تخطي الجولة|تخطّي/ });
  if (await skip.count()) await skip.first().click();
  // "M11+ · Live" is the product team's module marker, not something an academy reads.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll("span, div"))
      if (/^M\d+\+? · /.test(el.textContent.trim()) && el.children.length <= 1)
        el.closest("[data-slot=chip], .chip, span")?.style.setProperty("display", "none");
  });
  await page.waitForTimeout(600);
};

const LIVE_CLIPS = [
  {
    id: "console-live-access-log",
    path: "/health/access-log",
    features: ["f08"],
    async script(S) {
      await S.hold(700);
      await S.move("table tbody tr:nth-child(1) td:nth-child(2)", 1000);
      await S.hold(400);
      for (const r of [1, 2, 3]) {
        await S.move(`table tbody tr:nth-child(${r}) td:last-child`, r === 1 ? 900 : 550);
        await S.hold(500);
      }
      await S.hero();
      await S.move("table tbody tr:nth-child(2) td:nth-child(3)", 900);
      await S.hold(1400);
    },
  },
  {
    id: "console-live-credentials",
    path: "/health/credentials",
    features: ["f08"],
    async script(S) {
      await S.hold(700);
      await S.move("table tbody tr:nth-child(1) td:nth-child(1)", 1000);
      await S.hold(400);
      await S.move("table tbody tr:nth-child(1) td:nth-child(4)", 900);
      await S.hold(500);
      await S.move("table tbody tr:nth-child(1) td:nth-child(5)", 600);
      await S.hold(500);
      await S.hero();
      await S.move("table tbody tr:nth-child(2) td:nth-child(2)", 900);
      await S.hold(1400);
    },
  },
  {
    id: "console-live-import",
    path: "/people/athletes/import",
    features: ["f11"],
    async script(S) {
      await S.hold(600);
      await S.move("textarea", 1000);
      await S.click();
      await S.type(
        "first_name,last_name,date_of_birth,gender,team\nHamad,Al Ketbi,2015-04-12,male,U10 Boys\n",
        28,
      );
      await S.hold(500);
      await S.hero();
      const next = S.page.getByRole("button", { name: /^(Next|التالي)$/ }).last();
      const b = await next.boundingBox();
      if (b) {
        await S.move({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, 900);
        await S.click(() => S.page.waitForTimeout(900));
      }
      await S.hold(1600);
    },
  },
  {
    id: "console-live-onboarding",
    path: "/onboarding/academy",
    features: ["f11"],
    async script(S) {
      await S.hold(700);
      await S.move("input", 900);
      await S.hold(400);
      for (const re of [/^(51.200|200.51)$/, /^(6.20|20.6)$/]) {
        const b = await S.page.getByText(re).first().boundingBox();
        if (!b) throw new Error("onboarding: no size chip");
        await S.move({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, 900);
        await S.click(() => S.page.waitForTimeout(300));
        await S.hold(500);
      }
      await S.move(
        "form button[type=submit], button:has-text('Continue'), button:has-text('متابعة')",
        900,
      );
      await S.hold(500);
      await S.hero();
      await S.hold(1400);
    },
  },
  {
    id: "console-live-sign-up",
    path: "/sign-up",
    features: ["f11"],
    signedOut: true,
    async script(S) {
      await S.hold(700);
      const fields = S.page.locator("form input:not([type=hidden])");
      const fill = async (i, text) => {
        await S.move(`form input:not([type=hidden]) >> nth=${i}`, 700);
        await S.click();
        await fields.nth(i).focus();
        await S.type(text, 45);
      };
      await fill(0, T(S, "Hamad", "حمد"));
      await fill(1, T(S, "Al Ketbi", "الكتبي"));
      await fill(2, "hamad@falcons.example");
      await S.hold(500);
      await S.hero();
      await S.hold(1200);
    },
  },
];

/** Signs the console owner in once; returns the in-memory session. */
async function consoleSession(browser) {
  if (!process.env.ACADEMORIX_DEMO_PASSWORD)
    throw new Error(
      "--live needs ACADEMORIX_DEMO_PASSWORD in the shell (Keychain academorix-local-demo)",
    );
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(`${CONSOLE}/sign-in`, { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Reject all" }).click();
  await p.getByRole("button", { name: /Reem Aziz/ }).click();
  const pwd = p.locator("input[type=password]");
  await pwd.fill(process.env.ACADEMORIX_DEMO_PASSWORD);
  await pwd.press("Enter");
  await p.waitForURL(`${CONSOLE}/`, { timeout: 60000 });
  // Dismiss each page's first-run tour once (the account remembers it).
  for (const c of LIVE_CLIPS.filter((x) => !x.signedOut)) await settle(c.path)(p);
  const state = await ctx.storageState();
  await ctx.close();
  const consent = state.origins
    .flatMap((o) => o.localStorage)
    .filter((x) => x.name === "academorix.console.consent");
  return {
    state,
    signedOut: { cookies: [], origins: [{ origin: CONSOLE, localStorage: consent }] },
  };
}

// Live mobile clips (iOS simulator + Maestro, capture/mobile/take-all.sh): id → features. The
// Arabic athlete takes are left out on purpose (README, Mobile captures).
const MOBILE_LIVE_CLIPS = [
  ["mobile-live-athlete-home", ["f05"]],
  ["mobile-live-athlete-card", ["f05"]],
  ["mobile-live-family-pickup", ["f08"]],
  ["mobile-live-family-access-log", ["f08"]],
  ["mobile-live-language-switch", ["f10"]],
];
const MOBILE_SRC = {
  source: "live-app",
  note: "Real mobile app (iOS simulator), local backend, demo academy.",
};

const onlyManifest = process.argv.includes("--manifest-only");
const want = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const pick = (id) => !want.length || want.some((w) => id.includes(w));
const manifestPath = join(OUT, "manifest.json");
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : [];
const put = (e) => {
  const i = manifest.findIndex((m) => m.file === e.file);
  if (i < 0) manifest.push(e);
  else manifest[i] = e;
};

if (process.argv.includes("--mobile") && !onlyManifest)
  execFileSync(join(dirname(fileURLToPath(import.meta.url)), "mobile", "take-all.sh"), {
    stdio: "inherit",
  });

const browser = await chromium.launch();
const liveMode = process.argv.includes("--live");
const jobs = [];
if (liveMode && !onlyManifest) {
  const session = await consoleSession(browser);
  for (const c of LIVE_CLIPS)
    for (const lang of ["en", "ar"]) {
      if (!pick(c.id)) continue;
      const out = join(OUT, lang);
      mkdirSync(out, { recursive: true });
      const r = await record(browser, {
        ...c,
        lang,
        theme: "dark",
        surface: "console",
        url: CONSOLE + c.path,
        out,
        live: {
          storageState: c.signedOut ? session.signedOut : session.state,
          localStorage: { [LOCALE_KEY]: lang },
          prepare: settle(c.path),
        },
      });
      const base = {
        surface: "console",
        lang,
        theme: "dark",
        w: r.w,
        h: r.h,
        features: c.features,
      };
      const src = { source: "live-app", note: "Real console, local backend, demo academy." };
      put({
        id: c.id,
        file: `${lang}/${c.id}.mp4`,
        kind: "video",
        durationMs: r.durationMs,
        ...base,
        ...src,
      });
      put({ id: c.id, file: `${lang}/${c.id}.png`, kind: "image", ...base, ...src });
      process.stdout.write(
        `${lang}/${c.id}: ${r.durationMs} ms, ${(r.bytes / 1e6).toFixed(1)} MB\n`,
      );
    }
}
for (const c of liveMode ? [] : CLIPS)
  for (const lang of ["en", "ar"])
    for (const theme of c.themes ?? ["light"]) {
      const id = theme === "light" ? c.id : `${c.id}-dark`;
      if (pick(id) && !onlyManifest) jobs.push({ ...c, id, lang, theme, out: join(OUT, lang) });
    }

// Three contexts in flight: screenshots dominate, so this roughly triples throughput.
const run = async (j) => {
  mkdirSync(j.out, { recursive: true });
  const r = await record(browser, j);
  const base = {
    surface: j.surface,
    lang: j.lang,
    theme: j.theme,
    w: r.w,
    h: r.h,
    features: j.features,
    source: "brand-kit-mock",
    ...(j.note && { note: j.note }),
  };
  put({
    id: j.id,
    file: `${j.lang}/${j.id}.mp4`,
    kind: "video",
    durationMs: r.durationMs,
    ...base,
  });
  put({ id: j.id, file: `${j.lang}/${j.id}.png`, kind: "image", ...base });
  process.stdout.write(`${j.lang}/${j.id}: ${r.durationMs} ms, ${(r.bytes / 1e6).toFixed(1)} MB\n`);
};
const queue = [...jobs];
const failed = [];
await Promise.all(
  [0, 1, 2].map(async () => {
    for (let j; (j = queue.shift());)
      await run(j).catch(
        (e) => (
          failed.push(`${j.lang}/${j.id}`),
          console.error(`FAILED ${j.lang}/${j.id}: ${e.message}`)
        ),
      );
  }),
);

if (!liveMode && pick("mobile-athlete-card") && !onlyManifest) {
  mkdirSync(join(OUT, "en"), { recursive: true });
  for (const [id, f, features] of ASBUILT) {
    copyFileSync(join(KIT, "as-built", f), join(OUT, "en", `${id}.png`));
    put({
      id,
      file: `en/${id}.png`,
      kind: "image",
      surface: "mobile",
      lang: "en",
      theme: "dark",
      w: 1206,
      h: 2622,
      features,
      source: "as-built-app",
    });
  }
  const img = readFileSync(join(KIT, "as-built", ASBUILT[0][1])).toString("base64");
  const r = await record(browser, {
    id: "mobile-athlete-card",
    surface: "mobile",
    lang: "en",
    theme: "dark",
    out: join(OUT, "en"),
    html: `<body style="margin:0;background:#0b0c0a;overflow:hidden"><img id="i" src="data:image/png;base64,${img}" style="width:390px;display:block;transform-origin:50% 88%"></body>`,
    async script(S) {
      await S.hold(500);
      await S.tween(9000, (t) =>
        S.page.evaluate(
          (t) => (document.getElementById("i").style.transform = `scale(${1 + 0.28 * t})`),
          t,
        ),
      );
      await S.hold(500);
    },
  });
  put({
    id: "mobile-athlete-card",
    file: "en/mobile-athlete-card.mp4",
    kind: "video",
    surface: "mobile",
    lang: "en",
    theme: "dark",
    w: r.w,
    h: r.h,
    durationMs: r.durationMs,
    features: ["f05"],
    source: "as-built-app",
    note: "Slow push-in over a real-app screenshot (demo data).",
  });
  process.stdout.write(
    `en/mobile-athlete-card: ${r.durationMs} ms, ${(r.bytes / 1e6).toFixed(1)} MB\n`,
  );
}
await browser.close();

// Backfill entries for clips shot by earlier (partial) runs, so the manifest always matches the disk.
const probe = (f) =>
  Math.round(
    1000 *
      Number(
        execFileSync(process.env.FFPROBE ?? "/opt/homebrew/bin/ffprobe", [
          "-v",
          "error",
          "-show_entries",
          "format=duration",
          "-of",
          "csv=p=0",
          f,
        ])
          .toString()
          .trim(),
      ),
  );
for (const c of CLIPS)
  for (const lang of ["en", "ar"])
    for (const theme of c.themes ?? ["light"]) {
      const id = theme === "light" ? c.id : `${c.id}-dark`;
      const [w, h] = c.surface === "console" ? [2880, 1800] : [1170, 2532];
      const base = {
        surface: c.surface,
        lang,
        theme,
        w,
        h,
        features: c.features,
        source: "brand-kit-mock",
        ...(c.note && { note: c.note }),
      };
      const mp4 = join(OUT, lang, `${id}.mp4`);
      if (existsSync(mp4) && !manifest.some((m) => m.file === `${lang}/${id}.mp4`))
        put({ id, file: `${lang}/${id}.mp4`, kind: "video", durationMs: probe(mp4), ...base });
      if (
        existsSync(join(OUT, lang, `${id}.png`)) &&
        !manifest.some((m) => m.file === `${lang}/${id}.png`)
      )
        put({ id, file: `${lang}/${id}.png`, kind: "image", ...base });
    }
for (const [id, features] of MOBILE_LIVE_CLIPS)
  for (const lang of ["en", "ar"]) {
    const mp4 = join(OUT, lang, `${id}.mp4`);
    if (!existsSync(mp4)) continue;
    const [w, h] = execFileSync(process.env.FFPROBE ?? "/opt/homebrew/bin/ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v",
      "-show_entries",
      "stream=width,height",
      "-of",
      "csv=p=0",
      mp4,
    ])
      .toString()
      .trim()
      .split(",")
      .map(Number);
    const base = { surface: "mobile", lang, theme: "dark", w, h, features, ...MOBILE_SRC };
    put({ id, file: `${lang}/${id}.mp4`, kind: "video", durationMs: probe(mp4), ...base });
    if (existsSync(join(OUT, lang, `${id}.png`)))
      put({ id, file: `${lang}/${id}.png`, kind: "image", ...base });
  }
manifest.sort((a, b) => a.file.localeCompare(b.file));
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
process.stdout.write(`manifest: ${manifest.length} entries\n`);
if (failed.length) {
  console.error(`failed: ${failed.join(", ")}`);
  process.exitCode = 1;
}
