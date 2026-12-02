// `pnpm --filter @academorix/docs test`: the URL move (ACA-2682, docs plan section 5) keeps every
// old address working. The redirect list Next.js serves (lib/redirects.mjs, returned whole by
// next.config.mjs) is followed here the way Next.js tries it, rule by rule in order, for:
//   - every article address from before the move, in en, ar, ru and without a language
//   - every old section page, and every in-app help id (`/<lang>/articles/<id>`)
// Each must land in one hop on a live page (an article, or a product or section page), and no live
// page may itself be redirected. The move's folder table must agree with the URL map, nothing may
// still wait at an old path, and the landing's product bar must link straight to articles.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ARTICLE_IDS } from "../../src/functions/article-ids.function.mjs";
import { helpRedirects, UNPREFIXED } from "../../src/functions/redirects.mjs";
import { MOVED_ARTICLES, MOVED_SECTIONS, movedPath } from "../../src/functions/url-map.mjs";
import { FOLDERS, folderPaths, folderProblems, metaJson } from "../move-to-product-urls.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const root = resolve(app, "../../..");
const content = join(app, "src", "content", "docs");
const LANGS = ["en", "ar", "ru"];
/** Tabs that arrived after the URL move: new addresses, so no redirect row (ACA-2680 item 4). */
const ADDED_AFTER_MOVE = ["developers", "sites"];
/**
 * Sections and articles written after the URL move inside a tab that moved (docs phase 1): new
 * addresses that never had an old one, so no redirect row. A section lists its folder; a page in a
 * moved section lists its own path (ACA-2696: Start here's Welcome and Your account, and the
 * Operator and Authority role pages; ACA-2697: the Academorix console essentials).
 */
const ADDED_SECTIONS = ["start/welcome", "start/your-account"];
const ADDED_ARTICLES = [
  "/start/choose-your-role/operator",
  "/start/choose-your-role/authority",
  "/academorix/set-up/go-live",
  "/academorix/set-up/requirements",
  "/academorix/set-up/create-a-team",
  "/academorix/people/register-an-athlete",
  "/academorix/people/import-athletes",
  "/academorix/people/change-athlete-status",
  "/academorix/people/link-a-guardian",
  "/academorix/people/invite-staff",
  "/academorix/schedule/create-sessions",
  "/academorix/schedule/move-or-cancel",
  "/academorix/schedule/calendar-sync",
  "/academorix/attendance/take-a-register",
  "/academorix/attendance/confirm-a-register",
  "/academorix/attendance/correct-a-mark",
  "/academorix/settings-and-roles/give-access",
  "/academorix/settings-and-roles/explain-access",
  "/academorix/settings-and-roles/custom-roles",
  "/academorix/settings-and-roles/audit-log",
  "/app/get-the-app/family-checklist",
  "/app/family/pay-an-invoice",
  "/app/family/payment-methods",
  "/app/family/ask-for-a-refund",
  "/app/family/pickup-people",
  "/app/family/live-tracker",
  "/app/family/medical-card",
  "/app/family/consents",
  "/app/family/who-viewed",
  "/app/family/documents",
  "/app/family/sign-off-an-incident",
  "/app/family/academorix-id",
  "/app/athlete/set-a-goal",
  "/app/coach/session-safety",
  "/app/coach/desk-in-the-app",
  "/app/coach/decide-in-the-app",
  "/app/coach/submit-an-expense",
  "/app/notifications/quiet-hours-and-digest",
  "/app/troubleshooting/payment-problems",
  "/desk/reception/check-in-at-reception",
  "/desk/reception/release-at-pickup",
  "/desk/reception/check-in-station",
  "/desk/reception/visitors-and-day-passes",
  "/desk/reception/desk-payments",
  "/desk/reception/approvals",
  "/desk/reception/desktop-app",
  "/care/overview/medical-profiles",
  "/care/overview/staff-credentials",
  "/care/overview/verify-documents",
  "/care/overview/collect-signatures",
  "/care/incidents/report-an-incident",
  "/care/incidents/return-to-play",
  "/care/incidents/injuries-and-clearances",
  "/care/incidents/emergency-alerts",
  "/care/safeguarding/work-a-case",
  "/care/consents/consent-report",
  "/care/consents/read-the-access-log",
  "/pay/invoices/issue-an-invoice",
  "/pay/invoices/remind-or-void",
  "/pay/invoices/payment-plans",
  "/pay/taking-payments/record-a-payment",
  "/pay/taking-payments/set-up-academorix-pay",
  "/pay/refunds/issue-a-refund",
  "/pay/refunds/approve-a-refund",
  "/pay/memberships/change-a-membership",
  "/shop/orders/create-an-order",
  "/shop/orders/work-an-order",
  "/shop/orders/shop-and-kit-window",
  "/shop/orders/handle-a-kit-return",
  "/shop/orders/answer-a-dispute",
  "/shop/orders/work-a-resolution-case",
  "/shop/orders/adjust-a-wallet",
  "/shop/orders/create-a-discount",
  "/shop/orders/families-and-orders",
  "/shop/orders/order-statuses",
  "/shop/orders/who-can-use-it",
  "/shop/orders/promo-code-not-working",
  "/studio/boards/coach-studio",
  "/studio/boards/draw-a-board",
  "/studio/boards/share-a-board",
  "/studio/boards/plan-a-session",
  "/studio/boards/pick-a-lineup",
  "/studio/boards/formations",
  "/studio/boards/season-plan",
  "/studio/boards/event-maps",
  "/competitions/fixtures/create-a-competition",
  "/competitions/fixtures/enter-a-result",
  "/competitions/fixtures/move-or-cancel",
  "/competitions/fixtures/read-the-standings",
  "/competitions/fixtures/run-a-ladder",
  "/competitions/fixtures/match-centre",
  "/community/feed/open-the-community",
  "/community/feed/post-to-the-community",
  "/community/feed/go-live",
  "/community/feed/story-drafts",
  "/community/feed/report-or-block",
  "/community/feed/moderate-the-community",
  "/community/feed/share-to-social",
];
/** Whether an article is one written after the move. */
const addedAfterMove = (path) =>
  ADDED_AFTER_MOVE.some((tab) => path.startsWith(`/${tab}/`)) ||
  ADDED_SECTIONS.some((section) => path.startsWith(`/${section}/`)) ||
  ADDED_ARTICLES.includes(path);

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

const english = files(content).filter((f) => /^(?:[^.]+\/)*[^.]+\.mdx$/.test(f));
/** Article paths (`/start/privacy/ai`), the home as `/`. */
const articles = new Set(
  english.map(
    (f) => `/${f.replace(/\.mdx$/, "").replace(/(^|\/)index$/, "")}`.replace(/\/$/, "") || "/",
  ),
);
/** Product and section folder paths (`/start`, `/start/privacy`): each has its own page. */
const folders = new Set(
  english
    .filter((f) => f !== "index.mdx")
    .flatMap((f) => {
      const [product, section] = f.split("/");
      return [`/${product}`, `/${product}/${section}`];
    }),
);
/** Whether `/<lang>/<path>` is a page the site serves. */
const live = (url) => {
  const m = /^\/(en|ar|ru)(\/.*)?$/.exec(url);
  if (!m) return false;
  const path = m[2] ?? "/";
  return articles.has(path) || folders.has(path);
};

const RULES = helpRedirects();

/** A rule's source as a matcher: exact text, or the one `:path(<regex>)` rule. */
function matcher(rule) {
  const param = /^\/:path\((.*)\)$/.exec(rule.source);
  if (!param) return (path) => (path === rule.source ? rule.destination : null);
  const re = new RegExp(`^/(${param[1]})$`);
  return (path) => {
    const m = re.exec(path);
    return m ? rule.destination.replace(":path", m[1]) : null;
  };
}
const MATCHERS = RULES.map(matcher);

/** The first rule that answers `path`, as Next.js picks it: its destination, or null. */
function redirect(path) {
  for (const m of MATCHERS) {
    const to = m(path);
    if (to !== null) return to;
  }
  return null;
}

/** Follow redirects from `path` (at most 5 hops): where it lands and how many hops it took. */
function follow(path) {
  let at = path;
  for (let hops = 0; hops <= 5; hops += 1) {
    const to = redirect(at);
    if (to === null) return { at, hops };
    at = to;
  }
  throw new Error(`${path}: more than 5 redirects`);
}

test("the redirect table moves the 55 articles and 9 section pages that existed before", () => {
  assert.equal(Object.keys(MOVED_ARTICLES).length, 55);
  assert.equal(Object.keys(MOVED_SECTIONS).length, 9);
  const targets = Object.values(MOVED_ARTICLES);
  assert.equal(new Set(targets).size, targets.length, "two old articles share one new address");
  for (const [from, to] of Object.entries(MOVED_ARTICLES)) {
    assert.ok(articles.has(to), `${from} → ${to}, which is not an article`);
    assert.ok(!articles.has(from), `${from} is still an article: the table says it moved`);
  }
  for (const [from, to] of Object.entries(MOVED_SECTIONS)) {
    assert.ok(folders.has(to), `${from} → ${to}, which has no page`);
  }
  // Every article now is the home, a moved one or one written after the move (listed above): so
  // the table still covers every address the site had before.
  for (const path of articles)
    assert.ok(
      path === "/" || targets.includes(path) || addedAfterMove(path),
      `${path} is in no row of the table`,
    );
  // A listed new article is a real one, and never an old address the table moves.
  for (const path of ADDED_ARTICLES) {
    assert.ok(articles.has(path), `${path} is listed as new but is no article`);
    assert.ok(!targets.includes(path), `${path} is a moved article, not a new one`);
  }
});

test("every old article address lands on its article in one hop, in every language", () => {
  for (const [from, to] of Object.entries(MOVED_ARTICLES)) {
    for (const lang of LANGS) {
      const { at, hops } = follow(`/${lang}${from}`);
      assert.equal(at, `/${lang}${to}`, `/${lang}${from}`);
      assert.equal(hops, 1, `/${lang}${from} took ${hops} hops`);
      assert.ok(live(at), `${at} is not a page`);
    }
    const bare = follow(from);
    assert.deepEqual(bare, { at: `/en${to}`, hops: 1 }, `${from} (no language)`);
  }
});

test("every old section page lands on a product or section page in one hop", () => {
  for (const [from, to] of Object.entries(MOVED_SECTIONS)) {
    for (const lang of LANGS) {
      assert.deepEqual(follow(`/${lang}${from}`), { at: `/${lang}${to}`, hops: 1 }, from);
      assert.ok(live(`/${lang}${to}`));
    }
  }
});

test("every in-app help id lands on a live article in one hop, in every language", () => {
  for (const [id, target] of Object.entries(ARTICLE_IDS)) {
    const path = target.split("#")[0];
    assert.ok(articles.has(path), `help id "${id}" → ${path}, not an article`);
    // The destination keeps the id's section anchor (`#suspend-reactivate-or-archive`).
    for (const lang of LANGS)
      assert.deepEqual(follow(`/${lang}/articles/${id}`), { at: `/${lang}${target}`, hops: 1 }, id);
    assert.deepEqual(follow(`/articles/${id}`), { at: `/en${target}`, hops: 1 }, id);
  }
});

test("no live page is redirected, and a new address without a language goes to English", () => {
  for (const path of [...articles, ...folders]) {
    for (const lang of LANGS) {
      const url = path === "/" ? `/${lang}` : `/${lang}${path}`;
      assert.equal(redirect(url), null, `${url} is a page but a rule redirects it`);
    }
    if (path !== "/") assert.deepEqual(follow(path), { at: `/en${path}`, hops: 1 }, path);
  }
  assert.deepEqual(follow("/"), { at: "/en", hops: 1 });
  assert.equal(RULES.at(-1)?.source, UNPREFIXED, "the language default is tried last");
});

test("next.config.mjs serves exactly this list", () => {
  const config = readFileSync(join(app, "next.config.mjs"), "utf8");
  assert.match(config, /async redirects\(\) \{\n\s+return helpRedirects\(\);\n\s+\}/);
});

test("the move is done and its folder table agrees with the URL map", () => {
  assert.deepEqual(folderProblems(), []);
  for (const from of Object.keys(MOVED_ARTICLES))
    for (const suffix of ["", ".ar", ".ru"])
      assert.ok(!existsSync(join(content, `${from}${suffix}.mdx`)), `${from}${suffix} still waits`);
  // The menu: the root lists the products, each product its sections, each section its pages.
  for (const lang of LANGS) {
    const name = lang === "en" ? "meta.json" : `meta.${lang}.json`;
    const meta = (dir) => {
      const text = readFileSync(join(content, dir, name), "utf8");
      const parsed = JSON.parse(text);
      // The file is exactly what the move script writes (formatted as oxfmt keeps it).
      assert.equal(
        text,
        metaJson(parsed.title, parsed.pages, parsed.root === true),
        `${dir}/${name}`,
      );
      return parsed;
    };
    assert.deepEqual(meta(".").pages, [...FOLDERS.map((p) => p.slug), ...ADDED_AFTER_MOVE]);
    // Every moved section and page is still in the menu. Sections and pages written after the move
    // join it, and the order is the menu's own since (Start here, the role paths' board order).
    const moved = (pages, isNew) => pages.filter((page) => !isNew(page)).toSorted();
    for (const p of FOLDERS) {
      assert.equal(meta(p.slug).root, true, `${p.slug} is a root folder (a tab)`);
      assert.deepEqual(
        moved(meta(p.slug).pages, (s) => ADDED_SECTIONS.includes(`${p.slug}/${s}`)),
        p.sections.map((s) => s.slug).toSorted(),
      );
      for (const s of p.sections)
        assert.deepEqual(
          moved(meta(join(p.slug, s.slug)).pages, (page) =>
            ADDED_ARTICLES.includes(`/${p.slug}/${s.slug}/${page}`),
          ),
          s.pages.toSorted(),
          `${p.slug}/${s.slug}/${name}`,
        );
    }
  }
  assert.equal(folderPaths().length, 55);
});

test("links inside articles use the new addresses", () => {
  for (const f of files(content).filter((n) => n.endsWith(".mdx"))) {
    const src = readFileSync(join(content, f), "utf8");
    for (const [, link] of [
      ...src.matchAll(/\]\((\/[^)\s]*)\)/g),
      ...src.matchAll(/href="(\/[^"]*)"/g),
    ])
      assert.equal(movedPath(link), link, `${f}: ${link} is an old address`);
  }
});

test("the landing's product bar and library link straight to articles", () => {
  const bar = readFileSync(
    join(root, "apps/academorix/landing/src/functions/marketing/product-bar.function.ts"),
    "utf8",
  );
  const helps = [...bar.matchAll(/^\s+help: "([a-z-]+(?:\/[a-z-]+)+)",$/gm)].map((m) => `/${m[1]}`);
  assert.ok(helps.length > 5, "the product bar names Help Centre articles");
  for (const path of helps)
    assert.ok(articles.has(path), `product-bar.ts: ${path} is not an article`);
  // The library's Help Centre links (its snapshot, the seed of the Sanity dataset).
  const library = readFileSync(
    join(
      root,
      "apps/academorix/landing/src/constants/marketing/content/docs/land/library.constant.ts",
    ),
    "utf8",
  );
  const links = [...library.matchAll(/path: "(\/[a-z-]+\/[a-z-]+\/[a-z-]+)"/g)].map((m) => m[1]);
  assert.ok(links.length >= 8, "the library names Help Centre articles");
  for (const path of links) assert.ok(articles.has(path), `library.ts: ${path} is not an article`);
});
