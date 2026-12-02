// `pnpm --filter @academorix/docs test`: the Help canvas v3 parts (ACA-2680), rendered to HTML.
//   - AppliesTo: who it's for, which app, the iam label and key, the status; nothing typed twice
//   - badges: an icon and a word every time, "Off until your academy asks", never a Coming badge
//   - callouts: the feedback family, one edge, an icon and a title, no side bar
//   - the More menu: lit and named after the open More product; Planner never in it
//   - the role path: ticks start empty on the server, "Next for you" on the first page
//   - the branded 404 (role pills with the home's faces) and the review-pending banner (which can't
//     be closed)
//   - the help figure: a real capture on the stage at scale 1 from its region, never a drawing
//   - the numbered step: "STEP n" counted by Steps, in the reader's language
import "../tsx-hooks.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const { AppliesTo } = await import("../../src/components/brand-illustration/applies-to.tsx");
const { Badge, StatusBadge, UpdatedBadge } =
  await import("../../src/components/brand-illustration/status-badge.tsx");
const { Callout, FigureStage, Step, Steps, shotPlan, stageBox, STAGE_MAX } =
  await import("../../src/components/parts/parts.tsx");
const { MoreMenu } = await import("../../src/components/brand-illustration/more-menu.tsx");
const { RolePath } = await import("../../src/components/brand-illustration/role-path.tsx");
const { NotFoundView } = await import("../../src/components/brand-illustration/not-found-view.tsx");
const { ReviewBanner } = await import("../../src/components/brand-illustration/review-banner.tsx");
const { ProductMark } = await import("../../src/components/brand-illustration/product-mark.tsx");
const { MORE, TAB_BAR, productBadge, productOfPath, visibleProducts } =
  await import("../../src/functions/help-nav.ts");
const { SHOTS } = await import("../../src/functions/shots.function.ts");

const html = (el) => renderToStaticMarkup(el);
const text = (markup) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const needs = {
  key: "attendance.take",
  label: "Take attendance",
  labelLang: "en",
  group: "attendance",
  restricted: false,
};

test("AppliesTo shows who, which app, what it needs and the status, from the page's facts", () => {
  const page = {
    surfaces: ["console", "app"],
    facts: { status: { kind: "live", words: "Live" }, noindex: false, needs },
  };
  const en = html(h(AppliesTo, { lang: "en", roles: ["coach", "admin"], page }));
  assert.match(en, /role="group"/);
  assert.match(text(en), /Who it's for Coach, admin/);
  assert.match(text(en), /Which app Console and app/);
  assert.match(text(en), /Needs Take attendance attendance\.take/);
  assert.match(text(en), /Status Live/);
  // The iam label is English only, so it reads left to right inside Arabic.
  const ar = html(h(AppliesTo, { lang: "ar", roles: ["coach"], page }));
  assert.match(ar, /لمن هذه الصفحة/);
  assert.match(ar, /لوحة التحكم والتطبيق/);
  assert.match(ar, /<span dir="ltr" lang="en">Take attendance<\/span>/);
  // A cell with nothing to say is left out.
  const bare = html(h(AppliesTo, { lang: "en", page: { surfaces: [], facts: null } }));
  assert.doesNotMatch(bare, /help-strip-cell/);
});

test("badges carry an icon and a word; a module off by default says so; no Coming badge", () => {
  for (const kind of ["live", "academy", "beta", "invitation"]) {
    const markup = html(h(StatusBadge, { kind, lang: "en" }));
    assert.match(markup, /<svg[^>]*aria-hidden="true"/, `${kind} has its icon`);
    assert.ok(text(markup).length > 0, `${kind} has its word`);
  }
  assert.match(
    text(html(h(StatusBadge, { kind: "academy", lang: "en" }))),
    /^Off until your academy asks$/,
  );
  assert.match(
    text(html(h(StatusBadge, { kind: "invitation", lang: "en" }))),
    /^Beta, by invitation$/,
  );
  assert.equal(
    html(h(StatusBadge, { kind: null, lang: "en" })),
    "",
    "a Coming product shows nothing",
  );
  assert.equal(productBadge("planner"), null);
  // The Developers tab is Beta (CTO ruling 29 Nov 2026, ACA-2680 item 4).
  assert.equal(productBadge("developers"), "beta");
  assert.match(
    text(html(h(UpdatedBadge, { day: "2026-11-27", lang: "en" }))),
    /^Updated 27 Nov 2026$/,
  );
  assert.match(
    text(html(h(UpdatedBadge, { day: "2026-11-27", lang: "ar" }))),
    /^حُدّثت في 27 نوفمبر 2026$/,
  );
  assert.match(html(h(Badge, { tone: "internal" }, "Internal")), /data-tone="int"/);
});

test("callouts are the feedback family: an icon, a title, one edge, never a side bar", () => {
  const warn = html(
    h(Callout, { lang: "en", kind: "warning", title: "Submitting needs a connection" }, "x"),
  );
  assert.match(warn, /data-kind="warning"/);
  assert.match(warn, /role="note"/);
  assert.match(warn, /<svg/);
  assert.match(text(warn), /^Submitting needs a connection x$/);
  // A Fumadocs type an older article uses maps to ours; no title shows the status word.
  assert.match(html(h(Callout, { lang: "en", type: "error" }, "x")), /data-kind="danger"/);
  assert.match(text(html(h(Callout, { lang: "en", type: "idea" }, "x"))), /^Tip x$/);
  assert.doesNotMatch(warn, /border-s-|border-l-|before:w-/);
});

test("the More menu is lit and named after the open More product, and lists only products with pages", () => {
  const items = [
    { product: "desk", url: "/en/desk", title: "Desk", line: "Reception.", active: false },
    { product: "care", url: "/en/care", title: "Care", line: "Medical.", active: true },
  ];
  const bar = [{ product: "academorix", url: "/en/academorix", title: "Academorix" }];
  const lit = html(h(MoreMenu, { lang: "en", items, bar }));
  assert.match(lit, /aria-label="More products, showing Care"/);
  assert.match(lit, /data-active="true"/);
  assert.match(text(lit), /Care/);
  const idle = html(
    h(MoreMenu, { lang: "en", items: items.map((i) => ({ ...i, active: false })), bar }),
  );
  assert.match(idle, /aria-label="More products"/);
  assert.match(text(idle), /More/);
  // Planner is in neither list, so it never shows; a product without pages never shows.
  assert.equal(MORE.includes("planner"), false);
  assert.equal(TAB_BAR.includes("planner"), false);
  const shown = visibleProducts(["planner", "care", "start", "academorix"]);
  assert.deepEqual(shown.more, ["care"]);
  assert.deepEqual(shown.tabs, ["start", "academorix"]);
  assert.equal(shown.developers, false);
  assert.equal(productOfPath("/ar/care/overview/who-can-see-what"), "care");
  assert.equal(productOfPath("/en"), undefined);
});

test("every product mark is a decorative svg", () => {
  for (const product of [...TAB_BAR, ...MORE, "more", "developers"]) {
    assert.match(html(h(ProductMark, { product })), /^<svg[^>]*aria-hidden="true"/, product);
  }
});

test("the role path starts unticked on the server, with Next for you on the first page", () => {
  const steps = [
    { url: "/en/a", title: "Get the app and sign in", where: "App", minutes: 3 },
    { url: "/en/b", title: "Take a register", where: "Console and app", minutes: 5 },
  ];
  const markup = html(h(RolePath, { lang: "en", role: "coach", steps }));
  assert.match(text(markup), /0 of 2 done/);
  assert.match(text(markup), /Ticks are saved on this device only/);
  assert.match(markup, /role="progressbar"/);
  assert.match(markup, /aria-valuenow="0"/);
  assert.equal((markup.match(/aria-pressed="false"/g) ?? []).length, 2);
  assert.match(markup, /aria-label="Step 1, Get the app and sign in: mark as done"/);
  assert.match(markup, /data-state="now"[\s\S]*Next for you/);
});

test("the branded 404 leads to search, home, support, the roles and the popular pages", () => {
  const lists = {
    home: "/en",
    contact: "/en/start/contact-support/contact-support",
    roles: [
      { title: "Owner", url: "/en/start/choose-your-role/owner", slug: "owner" },
      { title: "Parent", url: "/en/start/choose-your-role/parent", slug: "parent" },
    ],
    popular: [
      {
        title: "Taking attendance",
        url: "/en/academorix/attendance/registers",
        product: "academorix",
        section: "Attendance",
        icon: "attendance",
      },
    ],
  };
  const markup = html(h(NotFoundView, { data: { en: lists, ar: lists, ru: lists } }));
  const words = text(markup);
  assert.match(words, /Error 404/);
  assert.match(words, /Page not found/);
  assert.match(words, /Old links to articles still work/);
  assert.match(markup, /href="\/en"/);
  assert.match(markup, /href="\/en\/start\/contact-support\/contact-support"/);
  assert.match(words, /Or start with your role Owner Parent/);
  assert.match(words, /Popular pages Taking attendance/);
  // HelpNotFound: each role pill carries the home's face for the role, decorative, at 32 px; the
  // parent keeps the guardian pictogram (CTO 29 Nov), never a photo.
  const pills = [
    ...markup.matchAll(/<a [^>]*class="help-pill help-row help-role-pill"[^>]*>[\s\S]*?<\/a>/g),
  ];
  assert.equal(pills.length, 2);
  assert.match(pills[0][0], /<span class="help-role-pic" data-photo="true" data-size="sm">/);
  assert.match(
    pills[0][0],
    /<img alt="" decoding="async" height="32" loading="lazy" src="\/people\/staff-khalid\.webp" width="32"\/>/,
  );
  assert.doesNotMatch(pills[1][0], /<img/);
  assert.match(pills[1][0], /class="help-picto"/);
  // A Popular row's tile is the page's pictogram, not the product mark.
  assert.match(
    markup,
    /<span class="help-pic" data-size="sm"><svg aria-hidden="true" class="help-picto"/,
  );
});

test("the home's tiles and the 404's pills show one face per role", async () => {
  const { ROLE_PHOTOS, roleSlug } = await import("../../src/functions/role-photos.ts");
  const { RolePicture } = await import("../../src/components/brand-illustration/role-picture.tsx");
  assert.equal(roleSlug("/ar/start/choose-your-role/front-desk"), "front-desk");
  assert.equal(roleSlug("/en/start/choose-your-role/owner#first-week"), "owner");
  assert.equal(roleSlug(""), "");
  assert.equal(ROLE_PHOTOS.parent, undefined, "no realistic guardian photo (CTO 29 Nov)");
  const { existsSync } = await import("node:fs");
  for (const [slug, src] of Object.entries(ROLE_PHOTOS)) {
    assert.match(src, /^\/people\/[a-z-]+\.webp$/, slug);
    assert.ok(
      existsSync(new URL(`../../public${src}`, import.meta.url)),
      `${slug}: ${src} is missing`,
    );
    const tile = html(h(RolePicture, { slug }));
    const pill = html(h(RolePicture, { slug, size: 32 }));
    assert.match(tile, new RegExp(`height="56"[^>]*src="${src}" width="56"`), slug);
    assert.match(pill, new RegExp(`height="32"[^>]*src="${src}" width="32"`), slug);
    assert.doesNotMatch(tile, /data-size/);
  }
});

test("the review-pending banner says why and cannot be closed", () => {
  const markup = html(h(ReviewBanner, { lang: "en" }));
  assert.match(text(markup), /Preview, waiting for review\./);
  assert.match(text(markup), /Internal preview/);
  assert.doesNotMatch(markup, /<button/, "no close button: Fumadocs gives none without an id");
});

test("the help figure: a real capture on the stage, from its region, never a drawing", () => {
  for (const [id, shot] of Object.entries(SHOTS)) {
    const plan = shotPlan("en", id, () => true);
    assert.equal(plan.frame, shot.app === "mobile" ? "phone" : "console", id);
  }
  const id = Object.keys(SHOTS).find((k) => SHOTS[k].app === "console");
  // Only the light capture exists: it shows in both themes, and no drawing stands in for it.
  const lightOnly = shotPlan("ar", id, (lang, mode) => lang === "ar" && mode === "light");
  assert.deepEqual(lightOnly, { shotLang: "ar", light: true, dark: false, frame: "console" });
  const markup = html(h(FigureStage, { lang: "ar", id, plan: lightOnly }, "سطر خافت"));
  assert.match(markup, /class="help-stage"/);
  assert.match(markup, /class="help-frag"/);
  assert.match(markup, /src="\/shots\/ar\/light\//);
  assert.doesNotMatch(markup, /\/dark\//, "no dark capture is asked for");
  assert.doesNotMatch(markup, /data-theme=/, "the light capture shows in both themes");
  assert.doesNotMatch(markup, /help-frame-drawing|<svg/, "no illustration stands in for a capture");
  assert.doesNotMatch(markup, /help-frame-bar/, "no browser bar");
  assert.match(markup, /<figcaption class="help-cap">[\s\S]*<b>[^<]+<\/b> سطر خافت/);
  // On a phone a figure can fold: "Show the picture" stands in its place until asked for.
  assert.match(
    markup,
    /^<figure class="help-figure"><button aria-expanded="false" class="help-show"/,
  );
  assert.match(markup, /type="button">اعرض الصورة<\/button>/);
  // Both captures: each theme shows its own.
  const both = html(h(FigureStage, { lang: "en", id, plan: shotPlan("en", id, () => true) }));
  assert.match(
    both,
    /data-theme="light"[^>]*src="\/shots\/en\/light\/|src="\/shots\/en\/light\/[^>]*data-theme="light"/,
  );
  assert.match(both, /\/shots\/en\/dark\//);
  // Russian readers see the English capture until a Russian one exists.
  assert.equal(shotPlan("ru", id, (lang) => lang === "en").shotLang, "en");
  // Scale 1 from the region's first line, cut where it leaves the stage.
  assert.deepEqual(stageBox({ width: 1440, height: 900 }, undefined), {
    x: 0,
    y: 0,
    width: 1440,
    height: STAGE_MAX,
  });
  assert.deepEqual(stageBox({ width: 1440, height: 900 }, { x: 240, y: 96, height: 300 }), {
    x: 240,
    y: 96,
    width: 1200,
    height: 300,
  });
});

test("the numbered step: STEP n counted by Steps, in the reader's language, no discs", () => {
  const steps = (lang) =>
    html(
      h(
        Steps,
        { lang },
        h(Step, { title: "Open today's session" }, "a"),
        "\n",
        h(Step, { title: "Mark each athlete" }, "b"),
      ),
    );
  assert.match(text(steps("en")), /Step 1 Open today's session a Step 2 Mark each athlete b/);
  assert.match(text(steps("ar")), /الخطوة 1 .* الخطوة 2/);
  assert.match(
    steps("en"),
    /<p class="help-step-eyebrow"><span aria-hidden="true" class="help-tick"><\/span>/,
  );
  assert.match(steps("en"), /<h3 class="help-step-title">/);
});
