// Move the Help Centre's articles to `content/docs/<product>/<section>/<page>` (docs plan
// section 5, owner decision 10, ACA-2682) by the table in lib/url-map.mjs. No article text
// changes: only where each file lives, the links between articles, the folders' meta files and
// TRANSLATIONS.md.
//
//   node scripts/move-to-product-urls.mjs           move (a second run finds nothing to do and
//                                                    writes nothing)
//   node scripts/move-to-product-urls.mjs --check   exit 1 when a file still waits to move
//
// For each article it moves the English file and its `.ar.mdx` / `.ru.mdx` siblings, writes a
// meta.json / meta.ar.json / meta.ru.json for every product and section folder (titles below; the
// order follows the docs plan's sidebars), points every internal link at the new address, removes
// the old section folders once empty and rewrites TRANSLATIONS.md's paths. Plain file moves: stage
// `apps/academorix/docs/src/content` afterwards and git records them as renames.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { MOVED_ARTICLES, movedPath } from "../src/functions/url-map.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const content = join(app, "src", "content", "docs");
const LANGS = ["en", "ar", "ru"];

/**
 * The new folders: product, then its sections in sidebar order, then each section's pages in
 * order. Titles in en / ar / ru: the product words stay in Latin letters (brand rule) except
 * Start here, App and Competitions; section words are the console catalogue's where it has them
 * (packages/figentra/i18n/assets/lang), and TRANSLATIONS.md lists them for the native review.
 */
export const FOLDERS = [
  {
    slug: "start",
    title: ["Start here", "ابدأ من هنا", "С чего начать"],
    sections: [
      {
        slug: "choose-your-role",
        title: ["Choose your role", "اختر دورك", "Выберите свою роль"],
        pages: [
          "owner",
          "staff",
          "admin",
          "front-desk",
          "finance",
          "medical",
          "coach",
          "parent",
          "athlete",
        ],
      },
      {
        slug: "sign-in",
        title: ["Sign in", "تسجيل الدخول", "Вход"],
        pages: ["sign-in-and-security"],
      },
      {
        slug: "privacy",
        title: ["Privacy and data", "الخصوصية والبيانات", "Данные и приватность"],
        pages: ["where-data-is-stored", "ai", "your-data", "cookies-and-analytics"],
      },
      {
        slug: "troubleshooting",
        title: ["Troubleshooting", "حل المشكلات", "Решение проблем"],
        pages: ["signing-in", "messages-not-arriving", "missing-pages-or-data"],
      },
      {
        slug: "contact-support",
        title: ["Contact support", "التواصل مع الدعم", "Написать в поддержку"],
        pages: ["support-access", "contact-support"],
      },
    ],
  },
  {
    slug: "academorix",
    title: ["Academorix", "Academorix", "Academorix"],
    sections: [
      {
        slug: "set-up",
        title: ["Academy setup", "إعداد الأكاديمية", "Настройка академии"],
        pages: ["structure", "seasons-and-teams", "sports-and-terminology", "facilities-and-hires"],
      },
      {
        slug: "people",
        title: ["People", "الأشخاص", "Люди"],
        pages: ["athletes", "families", "staff-and-credentials"],
      },
      {
        slug: "enrolment",
        title: ["Enrolment", "التسجيل", "Набор"],
        pages: ["registrations"],
      },
      {
        slug: "schedule",
        title: ["Schedule", "الجدول", "Расписание"],
        pages: ["sessions", "bookings-and-credits"],
      },
      {
        slug: "attendance",
        title: ["Attendance", "الحضور", "Посещаемость"],
        pages: ["registers"],
      },
      {
        slug: "development",
        title: ["Development", "التطوير", "Развитие"],
        pages: ["progress-goals-and-awards"],
      },
      {
        slug: "communication",
        title: ["Communication", "التواصل", "Коммуникации"],
        pages: ["announcements-and-messages"],
      },
      {
        slug: "marketing",
        title: ["Marketing", "التسويق", "Маркетинг"],
        pages: ["leads-and-marketing"],
      },
      {
        slug: "reports",
        title: ["Reports", "التقارير", "Отчёты"],
        pages: ["reports-and-exports"],
      },
      {
        slug: "settings-and-roles",
        title: ["Settings and roles", "الإعدادات والأدوار", "Настройки и роли"],
        pages: ["settings", "roles"],
      },
    ],
  },
  {
    slug: "app",
    title: ["App", "التطبيق", "Приложение"],
    sections: [
      {
        slug: "get-the-app",
        title: ["Get the app", "حمّل التطبيق", "Скачайте приложение"],
        pages: ["getting-the-app"],
      },
      { slug: "family", title: ["Family", "العائلة", "Семья"], pages: ["families"] },
      { slug: "athlete", title: ["Athlete", "الرياضي", "Спортсмен"], pages: ["athletes"] },
      { slug: "coach", title: ["Coach", "المدرّب", "Тренер"], pages: ["coaches"] },
      {
        slug: "notifications",
        title: ["Notifications", "الإشعارات", "Уведомления"],
        pages: ["notifications"],
      },
      {
        slug: "troubleshooting",
        title: ["Troubleshooting", "حل المشكلات", "Решение проблем"],
        pages: ["app-problems"],
      },
    ],
  },
  {
    slug: "pay",
    title: ["Pay", "Pay", "Pay"],
    sections: [
      { slug: "invoices", title: ["Invoices", "الفواتير", "Счета"], pages: ["invoices"] },
      {
        slug: "taking-payments",
        title: ["Taking payments", "قبول المدفوعات", "Приём платежей"],
        pages: ["taking-payments"],
      },
      {
        slug: "memberships",
        title: ["Memberships", "العضويات", "Абонементы"],
        pages: ["memberships-and-pricing"],
      },
      { slug: "refunds", title: ["Refunds", "المبالغ المستردة", "Возвраты"], pages: ["refunds"] },
    ],
  },
  {
    slug: "shop",
    title: ["Shop", "Shop", "Shop"],
    sections: [
      {
        slug: "orders",
        title: ["Orders", "الطلبات", "Заказы"],
        pages: ["orders-discounts-and-returns"],
      },
    ],
  },
  {
    slug: "studio",
    title: ["Studio", "Studio", "Studio"],
    sections: [
      {
        slug: "boards",
        title: ["Boards", "اللوحات", "Доски"],
        pages: ["boards-drills-and-curricula"],
      },
    ],
  },
  {
    slug: "desk",
    title: ["Desk", "Desk", "Desk"],
    sections: [
      {
        slug: "reception",
        title: ["Reception", "الاستقبال", "Ресепшен"],
        pages: ["check-in-and-pickup"],
      },
    ],
  },
  {
    slug: "care",
    title: ["Care", "Care", "Care"],
    sections: [
      { slug: "overview", title: ["Overview", "نظرة عامة", "Обзор"], pages: ["who-can-see-what"] },
      {
        slug: "incidents",
        title: ["Incidents", "الحوادث", "Происшествия"],
        pages: ["incidents-and-emergencies"],
      },
      {
        slug: "safeguarding",
        title: ["Safeguarding", "الحماية", "Защита детей"],
        pages: ["raising-a-concern"],
      },
      {
        slug: "consents",
        title: ["Consents", "الموافقات", "Согласия"],
        pages: ["consents-and-access-log"],
      },
    ],
  },
  {
    slug: "competitions",
    title: ["Competitions", "المسابقات", "Соревнования"],
    sections: [
      {
        slug: "fixtures",
        title: ["Fixtures", "المباريات", "Матчи"],
        pages: ["competitions-and-matches"],
      },
    ],
  },
  {
    slug: "community",
    title: ["Community", "Community", "Community"],
    sections: [{ slug: "feed", title: ["Feed", "الخلاصة", "Лента"], pages: ["community"] }],
  },
];

/** The root meta files keep their titles; only the list of folders changes. */
const ROOT_TITLES = ["Help Centre", "مركز المساعدة", "Справочный центр"];

/** `meta.json` for English, `meta.<lang>.json` for the others. */
const metaName = (lang) => (lang === "en" ? "meta.json" : `meta.${lang}.json`);

/**
 * A folder's meta file as the repo's formatter (oxfmt, print width 100) writes it: the page list on
 * one line when it fits, else one page per line.
 */
export function metaJson(title, pages, root = false) {
  const line = `  "pages": [${pages.map((p) => JSON.stringify(p)).join(", ")}]`;
  const list =
    line.length <= 100
      ? line
      : `  "pages": [\n${pages.map((p) => `    ${JSON.stringify(p)}`).join(",\n")}\n  ]`;
  // A product folder is a Fumadocs root folder: one tab of the notebook layout (Help canvas v3).
  return `{\n  "title": ${JSON.stringify(title)},\n${root ? '  "root": true,\n' : ""}${list}\n}\n`;
}

/** Every new article path the folders describe, in order. */
export function folderPaths() {
  return FOLDERS.flatMap((p) =>
    p.sections.flatMap((s) => s.pages.map((page) => `/${p.slug}/${s.slug}/${page}`)),
  );
}

/** Problems with the folder table against the URL map (empty = they agree). */
export function folderProblems() {
  const out = [];
  const listed = folderPaths();
  const targets = Object.values(MOVED_ARTICLES);
  for (const t of targets) if (!listed.includes(t)) out.push(`${t} is in no folder`);
  for (const p of listed) if (!targets.includes(p)) out.push(`${p} is no article's new path`);
  if (new Set(listed).size !== listed.length) out.push("a page is listed twice");
  return out;
}

/** The article files (with `.ar` / `.ru` siblings) that still sit at their old path. */
function pending() {
  return Object.keys(MOVED_ARTICLES).flatMap((from) =>
    ["", ".ar", ".ru"]
      .map((suffix) => join(content, `${from}${suffix}.mdx`))
      .filter((file) => existsSync(file)),
  );
}

/** Every file under `dir`, absolute. */
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

/** An internal link's new address: `/old/path#hash` → `/new/path#hash`; anything else unchanged. */
const relink = (src) =>
  src
    .replace(/\]\((\/[^)\s]*)\)/g, (_, link) => `](${movedPath(link)})`)
    .replace(/href="(\/[^"]*)"/g, (_, link) => `href="${movedPath(link)}"`);

function move() {
  const problems = folderProblems();
  if (problems.length) throw new Error(`url-map and FOLDERS disagree:\n${problems.join("\n")}`);
  let moved = 0;
  for (const [from, to] of Object.entries(MOVED_ARTICLES)) {
    for (const suffix of ["", ".ar", ".ru"]) {
      const src = join(content, `${from}${suffix}.mdx`);
      const dest = join(content, `${to}${suffix}.mdx`);
      if (!existsSync(src)) continue;
      if (existsSync(dest)) throw new Error(`${dest} exists and ${src} still waits to move`);
      mkdirSync(dirname(dest), { recursive: true });
      renameSync(src, dest);
      moved += 1;
    }
  }
  if (moved === 0) {
    process.stdout.write("nothing to move\n");
    return;
  }
  // Folder meta files: the root lists the products; a product its sections; a section its pages.
  LANGS.forEach((lang, i) => {
    const write = (dir, title, pages, root = false) =>
      writeFileSync(join(content, dir, metaName(lang)), metaJson(title, pages, root));
    write(
      ".",
      ROOT_TITLES[i],
      FOLDERS.map((p) => p.slug),
    );
    for (const p of FOLDERS) {
      write(
        p.slug,
        p.title[i],
        p.sections.map((s) => s.slug),
        true,
      );
      for (const s of p.sections) write(join(p.slug, s.slug), s.title[i], s.pages);
    }
  });
  // The old section folders: their meta files go, then the folders once empty.
  for (const from of new Set(Object.keys(MOVED_ARTICLES).map((p) => p.split("/")[1]))) {
    const dir = join(content, from);
    if (!existsSync(dir)) continue;
    for (const lang of LANGS) {
      const meta = join(dir, metaName(lang));
      if (existsSync(meta)) unlinkSync(meta);
    }
    if (readdirSync(dir).length === 0) rmdirSync(dir);
    else throw new Error(`${dir} still holds ${readdirSync(dir).join(", ")}`);
  }
  // Links between articles (Markdown links and JSX hrefs), in every language.
  let relinked = 0;
  for (const file of walk(content).filter((f) => f.endsWith(".mdx"))) {
    const src = readFileSync(file, "utf8");
    const next = relink(src);
    if (next !== src) {
      writeFileSync(file, next);
      relinked += 1;
    }
  }
  // TRANSLATIONS.md: each row's file path, and its first cell's product and section.
  const doc = join(app, "translations.md");
  const titles = new Map(
    FOLDERS.flatMap((p) =>
      p.sections.map((s) => [`${p.slug}/${s.slug}`, `${p.title[0]} / ${s.title[0]}`]),
    ),
  );
  const rows = readFileSync(doc, "utf8")
    .split("\n")
    .map((line) => {
      const m = /^\| ([^|]*?): ([^|]*) \| `([^`]+)\.mdx` \|(.*)$/.exec(line);
      if (!m) return line;
      const [, , title, file, rest] = m;
      const to = MOVED_ARTICLES[`/${file}`];
      if (!to) return line;
      const where = titles.get(to.split("/").slice(1, 3).join("/"));
      return `| ${where}: ${title} | \`${to.slice(1)}.mdx\` |${rest}`;
    });
  writeFileSync(doc, rows.join("\n"));
  process.stdout.write(`moved ${moved} files, relinked ${relinked} articles\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    const left = pending();
    const problems = folderProblems();
    for (const p of [...left.map((f) => `${f} waits to move`), ...problems])
      process.stderr.write(`${p}\n`);
    process.exit(left.length || problems.length ? 1 : 0);
  }
  move();
}
