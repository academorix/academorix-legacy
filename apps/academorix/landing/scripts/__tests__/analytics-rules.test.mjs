/**
 * Guardrail for AGENTS.md rule 15 (analytics, errors, no third-party script), the parts that can be
 * checked by reading the sources and by running the tracker in memory:
 *   1. Every event name the landing sends (`track("x", ...)`, `capture("x", ...)`, the page and screen
 *      hooks, the consent banner) is in the event catalogue `ACADEMORIX_EVENTS` of `@academorix/analytics`;
 *      its property keys are declared for that event and none looks like personal data; a literal given
 *      to an enum property is one of its values. Counts are asserted, so an empty scan cannot pass.
 *   2. The consent gate holds: with the package's own tracker an analytics provider receives nothing
 *      before an answer or after a "reject all", and receives events after "accept all"; the landing's
 *      tracker is built on the catalogue and a consent store, and its page views go through
 *      `maskPrivatePath`.
 *   3. Static `data-cta` ids (the `target` of the one delegated `click`) are label-safe: nothing
 *      `scrubLabel` would redact, no address or number in them.
 *   4. No `next/script`, `<script src>` or third-party analytics host in `app/` and `components/`
 *      outside the allow list below (each entry with its reason); every `<script>` and
 *      `dangerouslySetInnerHTML` is in the allow list too; inline scripts hold no URL.
 *   5. `@sentry/*` is imported only by `src/functions/error-reporting.function.ts`; `Sentry.` and `captureException`
 *      are not used anywhere else; no component or route handler reports through `console.error`
 *      except the listed server log lines.
 *
 * No network, no browser. Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PKG = resolve(WEB, "../../../packages/figentra/analytics/src");

const analytics = await import("@academorix/analytics");
const { ACADEMORIX_EVENTS, PII_KEY_PATTERN, scrubLabel, REDACTED } = analytics;
const { maskPrivatePath, maskClickHref, isPrivatePath } =
  await import("../../src/functions/recognition/private-path.function.ts");
const {
  guardDestination,
  enforcePrivatePath,
  watchHistoryNavigation,
  gtagOptOut,
  adsOptOut,
  ttqOptOut,
} = await import("../../src/functions/analytics-private-guard.function.ts");
const { tallyPrivateCta, drainPrivateCta, privateCtaId, PRIVATE_CTA_KEY, PRIVATE_CTA_CAP } =
  await import("../../src/functions/analytics-private-cta.function.ts");

/* ------------------------------------------------------------------------------------ sources */

const SKIP_DIRS = new Set(["node_modules", ".next", ".open-next", ".turbo"]);
/** Words, not code: the content documents and dictionaries mention "analytics" in sentences. */
const SKIP_PREFIX = ["src/constants/marketing/content/", "src/constants/marketing/live-shots/"];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

/** `{ rel, text }` for every landing source file (app, components, lib, and the root `.ts` files). */
const FILES = [
  ...["src"].flatMap((d) => walk(join(WEB, d))),
  ...readdirSync(WEB)
    .filter((n) => /\.tsx?$/.test(n) && !n.endsWith(".d.ts"))
    .map((n) => join(WEB, n)),
]
  .map((full) => ({ rel: relative(WEB, full), text: readFileSync(full, "utf8") }))
  .filter((f) => !SKIP_PREFIX.some((p) => f.rel.startsWith(p)));

const inDirs = (...dirs) => FILES.filter((f) => dirs.some((d) => f.rel.startsWith(`${d}/`)));
const line = (text, index) => text.slice(0, index).split("\n").length;

/** The text between the brace at `open` and its match, and the text after the match. */
function braceBlock(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return text.slice(open + 1);
}

/** Depth-one entries of an object literal body: `{ key, literal }` (literal only for string values). */
function topLevelEntries(body) {
  const entries = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  const flush = (end) => {
    const part = body.slice(start, end).trim();
    start = end + 1;
    if (!part || part.startsWith("...")) return;
    const m = /^(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][\w$]*))\s*(?::\s*([\s\S]*))?$/.exec(part);
    if (!m) return;
    const key = m[1] ?? m[2] ?? m[3];
    const value = m[4]?.trim();
    const lit = value ? /^["']([^"']*)["']$/.exec(value) : null;
    entries.push({ key, literal: lit ? lit[1] : undefined });
  };
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if ("{([".includes(c)) depth++;
    else if ("})]".includes(c)) depth--;
    else if (c === "," && depth === 0) flush(i);
  }
  flush(body.length);
  return entries;
}

/* ----------------------------------------------------------------------------- 1. the catalogue */

/** Every `track("name", {...})` / `capture("name", ...)` in the landing's sources. */
function findCalls() {
  const calls = [];
  const re = /(?<![\w$])(?:track|capture)\(\s*(["'`])([^"'`]+)\1\s*(?:,\s*(\{)?)?/g;
  for (const f of FILES) {
    for (const m of f.text.matchAll(re)) {
      const entries = m[3] ? topLevelEntries(braceBlock(f.text, m.index + m[0].length - 1)) : [];
      calls.push({ name: m[2], file: f.rel, line: line(f.text, m.index), entries });
    }
  }
  return calls;
}

/** Events sent by a hook or a component of the package rather than by a literal call. */
function implicitEvents() {
  const found = new Map();
  const add = (name, file) => found.set(`${name}@${file}`, { name, file });
  for (const f of FILES) {
    if (/\buseTrackPage\(/.test(f.text)) add("page_view", f.rel);
    if (/\buseTrackScreen\(/.test(f.text)) add("screen_view", f.rel);
    if (/\.page\(/.test(f.text) && /analytics/i.test(f.text)) add("page_view", f.rel);
    if (/\b(useConsent|ConsentBanner)\b/.test(f.text)) add("consent_updated", f.rel);
  }
  return [...found.values()];
}

describe("events the landing sends are in the catalogue", () => {
  const calls = findCalls();
  const implicit = implicitEvents();

  it("finds the landing's calls (not vacuous)", () => {
    assert.ok(Object.keys(ACADEMORIX_EVENTS).length > 10, "the catalogue is not empty");
    assert.ok(calls.length >= 2, `found ${calls.length} literal track calls`);
    assert.ok(implicit.length >= 2, `found ${implicit.length} hook or banner events`);
    const names = new Set([...calls.map((c) => c.name), ...implicit.map((i) => i.name)]);
    for (const known of ["click", "funnel_step", "page_view", "consent_updated"])
      assert.ok(names.has(known), `the scan sees ${known}`);
  });

  it("every event name found in source is catalogued", () => {
    for (const c of calls)
      assert.ok(
        c.name in ACADEMORIX_EVENTS,
        `${c.file}:${c.line} sends "${c.name}", not in the catalogue`,
      );
    for (const i of implicit)
      assert.ok(i.name in ACADEMORIX_EVENTS, `${i.file} sends "${i.name}", not in the catalogue`);
  });

  it("the package sends consent_updated and the page and screen events itself", () => {
    const ctx = readFileSync(join(PKG, "core/react/context.tsx"), "utf8");
    assert.match(ctx, /track\("consent_updated"/);
    const tracker = readFileSync(join(PKG, "core/tracker.ts"), "utf8");
    assert.match(tracker, /send\("page_view"/);
    assert.match(tracker, /send\("screen_view"/);
  });

  it("each call's properties are declared for its event, none is personal data, enum literals are values", () => {
    let checked = 0;
    for (const c of calls) {
      const spec = ACADEMORIX_EVENTS[c.name];
      for (const { key, literal } of c.entries) {
        const where = `${c.file}:${c.line} ${c.name}.${key}`;
        assert.ok(key in spec, `${where} is not a declared property`);
        assert.ok(!PII_KEY_PATTERN.test(key), `${where} looks like personal data`);
        if (literal !== undefined && spec[key].type === "enum")
          assert.ok(
            spec[key].values.includes(literal),
            `${where}: "${literal}" is not an enum value`,
          );
        checked++;
      }
    }
    assert.ok(checked >= 4, `checked ${checked} properties`);
  });

  it("no call's property block names a value that is a form field, an address, a number or a token", () => {
    const sensitive =
      /\b(email|phone|mobile|password|token|message|firstName|lastName|fullName|values)\b/;
    for (const f of FILES) {
      for (const m of f.text.matchAll(
        /(?<![\w$])(?:track|capture)\(\s*["'`][^"'`]+["'`]\s*,\s*(\{)/g,
      )) {
        const block = braceBlock(f.text, m.index + m[0].length - 1);
        assert.ok(
          !sensitive.test(block),
          `${f.rel}:${line(f.text, m.index)} passes a sensitive-looking identifier to track()`,
        );
      }
    }
  });
});

/* ----------------------------------------------------------------------------- 2. consent gate */

describe("analytics only after consent", () => {
  const sent = [];
  const build = () => {
    const provider = { id: "p", category: "analytics", track: (e) => sent.push(e) };
    const ads = { id: "a", category: "advertising", track: () => undefined };
    const consent = analytics.createConsentStore({ storage: analytics.memoryConsentStorage() });
    sent.length = 0;
    return {
      a: analytics.createAnalytics({
        catalog: ACADEMORIX_EVENTS,
        adapters: [provider, ads],
        consent,
      }),
      consent,
    };
  };

  it("sends nothing before an answer, nothing after reject all, and events after accept all", () => {
    const { a, consent } = build();
    a.track("click", { target: "cta.home" });
    a.page("/pricing");
    assert.equal(sent.length, 0, "unanswered: nothing is delivered");
    consent.dispatch({ type: "reject_all" });
    a.track("click", { target: "cta.home" });
    assert.equal(sent.length, 0, "rejected: nothing is delivered");
    consent.dispatch({ type: "accept_all" });
    a.track("click", { target: "cta.home" });
    assert.ok(sent.length >= 1, "accepted: events are delivered");
    assert.equal(sent[0].name, "click");
  });

  it("an undeclared property and an undeclared event never reach a provider", () => {
    const { a, consent } = build();
    consent.dispatch({ type: "accept_all" });
    a.track("click", { target: "x", email: "a@b.co" });
    a.track("not_in_the_catalogue", {});
    assert.equal(sent.length, 1);
    assert.equal(sent[0].props.email, undefined);
    assert.ok(sent[0].dropped.includes("email"));
  });

  it("the landing's tracker uses the catalogue and a consent store, and masks private paths", () => {
    const src = FILES.find((f) => f.rel === "src/components/analytics/analytics.tsx").text;
    assert.match(src, /catalog:\s*ACADEMORIX_EVENTS/);
    assert.match(src, /consent:\s*createConsentStore\(/);
    assert.match(src, /replayBlockedRoutes:\s*\[\/\.\*\/\]/, "the landing never records replay");
    assert.match(src, /useTrackPage\(path \? maskPrivatePath\(path\) : path\)/);
  });

  it("a certificate number and a QR token never reach analytics as a path", () => {
    assert.equal(maskPrivatePath("/c/AbC123xyz"), "/c/:token");
    assert.equal(maskPrivatePath("/ar/check/ELT-2026-0481"), "/ar/check/:number");
  });

  it("a pay link token, a join token and a signing id never reach analytics as a path", () => {
    assert.equal(maskPrivatePath("/pay/Xk3_aB9-LmN0"), "/pay/:token");
    assert.equal(maskPrivatePath("/ar/join/abc123"), "/ar/join/:token");
    assert.equal(maskPrivatePath("/documents/sign/doc_123"), "/documents/sign/:id");
    assert.equal(maskPrivatePath("/s/abc123"), "/s/:token");
    assert.equal(maskPrivatePath("/live/abc123"), "/live/:token");
    assert.equal(maskPrivatePath("/ar/live/abc123?x=1"), "/ar/live/:token");
  });

  it("the click event masks the href it sends, through the same rule", () => {
    const src = FILES.find((f) => f.rel === "src/components/analytics/analytics.tsx").text;
    assert.match(src, /maskClickHref\(href\)/);
    assert.match(src, /\.\.\.\(sentHref \? \{ href: sentHref \} : \{\}\)/);
    assert.equal(/\{ href \}/.test(src), false, "the raw href is never sent");
    assert.equal(maskClickHref("/pay/Xk3_aB9-LmN0"), "/pay/:token");
    assert.equal(maskClickHref("/ar/pay/Xk3_aB9?redirect_status=succeeded#x"), "/ar/pay/:token");
    assert.equal(maskClickHref("/join/abc?email=a%40b.c"), "/join/:token");
    assert.equal(maskClickHref("/c/AbC123xyz"), "/c/:token");
    assert.equal(maskClickHref("/pricing"), "/pricing");
    assert.equal(maskClickHref("https://example.com/pay/abc"), undefined);
    assert.equal(maskClickHref("//example.com/pay/abc"), undefined);
    assert.equal(maskClickHref(null), undefined);
    assert.equal(maskClickHref(""), undefined);
  });

  it("no destination is loaded or fired on a private path: every destination is guarded", () => {
    const src = FILES.find((f) => f.rel === "src/components/analytics/analytics.tsx").text;
    assert.match(
      src,
      /import \{[^}]*\bisPrivatePath\b[^}]*\} from "@\/src\/functions\/recognition\/private-path\.function"/,
    );
    assert.match(src, /isPrivate:\s*onPrivatePath/);
    assert.match(src, /isPrivatePath\(window\.location\.pathname\)/);
    // Each destination adapter is added through `destination(...)`, never pushed straight in.
    for (const name of ["ga4Adapter", "posthogWebAdapter", "metaPixelAdapter", "googleAdsAdapter"])
      assert.match(
        src,
        new RegExp(`destination\\(\\s*${name}\\(`),
        `${name} goes through the guard`,
      );
    assert.equal(
      /adapters\.push\(\s*(ga4Adapter|posthogWebAdapter|metaPixelAdapter|googleAdsAdapter)/.test(
        src,
      ),
      false,
      "no destination adapter is pushed unguarded",
    );
    assert.match(src, /<PrivatePathGuard guards=\{guards\} \/>/);
    assert.match(
      src,
      /window\.location\.reload\(\)/,
      "a loaded destination meets a private path: full load",
    );
    assert.match(
      src,
      /window\.location\.assign\(url\.href\)/,
      "a link into a private path is a full load",
    );
    const guard = FILES.find(
      (f) => f.rel === "src/functions/analytics-private-guard.function.ts",
    ).text;
    assert.match(guard, /ga-disable-/);
    assert.match(guard, /"consent", "revoke"/);
  });

  it("guardDestination: boots nothing and sends nothing on a private path, starts on a public one", () => {
    let privateNow = true;
    const calls = [];
    const flags = [];
    const inner = {
      id: "ga4",
      category: "analytics",
      track: (e) => calls.push(["track", e.name]),
      setConsent: (c) => calls.push(["consent", c.analytics]),
    };
    const g = guardDestination(inner, {
      isPrivate: () => privateNow,
      setOptOut: (o) => flags.push(o),
    });
    const yes = { necessary: true, analytics: true, replay: false, advertising: false };
    // Consent given on a private path: the library is not started, no event passes.
    g.setConsent(yes);
    g.track({ name: "page_view", props: {}, context: {}, at: "", dropped: [] });
    assert.deepEqual(calls, []);
    assert.equal(g.started, false);
    // Client navigation to a public page: it starts, the page view passes.
    privateNow = false;
    g.sync();
    g.track({ name: "page_view", props: {}, context: {}, at: "", dropped: [] });
    assert.deepEqual(calls, [
      ["consent", true],
      ["track", "page_view"],
    ]);
    assert.equal(g.started, true);
    // A second sync on a public page does nothing more.
    g.sync();
    assert.equal(calls.length, 2);
    // Entering a private path: switched off, nothing passes, and `started` tells the caller to reload.
    privateNow = true;
    g.sync();
    g.track({ name: "click", props: {}, context: {}, at: "", dropped: [] });
    assert.deepEqual(flags, [true]);
    assert.equal(calls.length, 2);
    assert.equal(g.started, true);
    // Back on a public path: switched back on and the adapter is told again.
    privateNow = false;
    g.sync();
    assert.deepEqual(flags, [true, false]);
    assert.deepEqual(calls.at(-1), ["consent", true]);
    // A withdrawal reaches the library on any path.
    privateNow = true;
    g.setConsent({ ...yes, analytics: false });
    assert.deepEqual(calls.at(-1), ["consent", false]);
    assert.equal(g.started, false);
  });

  it("F31: a destination that was loaded and then withdrawn stays loaded, its opt-out flag is set, and a private path still forces the full page load", () => {
    let privateNow = false;
    const flags = [];
    const consents = [];
    const g = guardDestination(
      {
        id: "ga4",
        category: "analytics",
        track: () => {},
        setConsent: (c) => consents.push(c.analytics),
      },
      { isPrivate: () => privateNow, setOptOut: (o) => flags.push(o) },
    );
    const yes = { necessary: true, analytics: true, replay: false, advertising: false };
    g.setConsent(yes);
    assert.equal(g.started, true);
    assert.equal(g.loaded, true);
    // Withdrawn on a public page: the flag is set at once, the library is still loaded.
    g.setConsent({ ...yes, analytics: false });
    assert.equal(g.started, false);
    assert.equal(g.loaded, true);
    assert.deepEqual(flags, [true]);
    // A private path: nothing is started, but the loaded script is still there: a full page load.
    privateNow = true;
    let reloads = 0;
    assert.equal(
      enforcePrivatePath([g], { isPrivate: () => privateNow, reload: () => reloads++ }),
      true,
    );
    assert.equal(reloads, 1);
    // A destination that never loaded asks for no reload.
    const idle = guardDestination(
      { id: "ph", category: "analytics", track: () => {} },
      { isPrivate: () => true },
    );
    assert.equal(idle.loaded, false);
    assert.equal(
      enforcePrivatePath([idle], { isPrivate: () => true, reload: () => reloads++ }),
      false,
    );
    // Re-granted on a public page: the flag is lifted and the adapter is told again.
    privateNow = false;
    g.setConsent(yes);
    assert.deepEqual(flags, [true, false]);
    assert.equal(g.started, true);
  });

  it("F31: the Meta pixel switches off the page view it fires on history.pushState, before init", async () => {
    const calls = [];
    const win = {};
    const { metaPixelAdapter } = await import(join(PKG, "core/adapters/meta-pixel.ts"));
    const meta = metaPixelAdapter({ pixelId: "123", win, loadScript: false });
    meta.setConsent({ necessary: true, analytics: false, replay: false, advertising: true });
    assert.equal(win.fbq.disablePushState, true);
    const names = win.fbq.queue.map((a) => a.slice(0, 2).join(":"));
    assert.ok(names.indexOf("set:autoConfig") < names.indexOf("init:123"), names.join(","));
    void calls;
  });

  describe("Snap, TikTok and LinkedIn pixels (land-pixels, 25 Nov)", () => {
    const yes = { necessary: true, analytics: false, replay: false, advertising: true };
    const make = async () => {
      const { snapPixelAdapter } = await import(join(PKG, "core/adapters/snap-pixel.ts"));
      const { tiktokPixelAdapter } = await import(join(PKG, "core/adapters/tiktok-pixel.ts"));
      const { linkedInInsightAdapter } = await import(
        join(PKG, "core/adapters/linkedin-insight.ts")
      );
      const win = {};
      const signUp = (e) => e.name === "funnel_step" && e.props.step === "sign_up_started";
      return {
        win,
        adapters: [
          snapPixelAdapter({
            pixelId: "s",
            conversion: (e) => (signUp(e) ? "SIGN_UP" : null),
            win,
            loadScript: false,
          }),
          tiktokPixelAdapter({
            pixelId: "t",
            conversion: (e) => (signUp(e) ? "ClickButton" : null),
            win,
            loadScript: false,
          }),
          linkedInInsightAdapter({
            partnerId: "1",
            conversion: (e) => (signUp(e) ? 7 : null),
            win,
            loadScript: false,
          }),
        ],
      };
    };

    it("all three are advertising destinations: nothing is created before the Advertising yes", async () => {
      const { win, adapters } = await make();
      assert.deepEqual(
        adapters.map((a) => [a.id, a.category]),
        [
          ["snap-pixel", "advertising"],
          ["tiktok-pixel", "advertising"],
          ["linkedin-insight", "advertising"],
        ],
      );
      for (const a of adapters) {
        a.setConsent({ ...yes, advertising: false });
        a.track({ name: "page_view", props: {}, context: {}, at: "", dropped: [] });
      }
      assert.deepEqual(Object.keys(win), []);
    });

    it("on a private path none of them boots; on a public page they do", async () => {
      const { win, adapters } = await make();
      let privateNow = true;
      const guards = adapters.map((a) => guardDestination(a, { isPrivate: () => privateNow }));
      for (const g of guards) g.setConsent(yes);
      assert.deepEqual(Object.keys(win), [], "no global on a private path");
      assert.ok(guards.every((g) => !g.loaded));
      privateNow = false;
      for (const g of guards) g.sync();
      assert.ok(win.snaptr && win.ttq && win.lintrk, "booted on a public path");
      assert.ok(guards.every((g) => g.loaded && g.started));
      // Loaded, then a private path: the guard drops events and asks for the full page load.
      privateNow = true;
      let reloads = 0;
      assert.equal(
        enforcePrivatePath(guards, { isPrivate: () => privateNow, reload: () => reloads++ }),
        true,
      );
      assert.equal(reloads, 1);
      const before = [win.snaptr.queue.length, win.ttq.length, win.lintrk.q.length];
      for (const g of guards)
        g.track({
          name: "funnel_step",
          props: { step: "sign_up_started", surface: "landing" },
          context: {},
          at: "",
          dropped: [],
        });
      assert.deepEqual([win.snaptr.queue.length, win.ttq.length, win.lintrk.q.length], before);
    });

    it("the sign-up start is the only conversion and carries no property", async () => {
      const { win, adapters } = await make();
      for (const a of adapters) a.setConsent(yes);
      const ev = (name, props) => ({ name, props, context: {}, at: "", dropped: [] });
      for (const a of adapters) {
        a.track(ev("page_view", { path: "/pricing" }));
        a.track(ev("click", { target: "hero" }));
        a.track(ev("funnel_step", { step: "sign_up_started", surface: "landing" }));
        a.track(ev("funnel_step", { step: "sign_up", surface: "landing" }));
      }
      assert.deepEqual(win.snaptr.queue.slice(1), [
        ["track", "PAGE_VIEW"],
        ["track", "SIGN_UP"],
      ]);
      assert.deepEqual(
        [...win.ttq].filter((c) => c[0] === "page" || c[0] === "track"),
        [["page"], ["track", "ClickButton"]],
      );
      assert.deepEqual(win.lintrk.q, [["track", { conversion_id: 7 }]]);
    });

    it("TikTok's outside switch revokes consent only when going off", () => {
      const win = {};
      globalThis.window = win;
      try {
        const calls = [];
        win.ttq = { revokeConsent: () => calls.push("revoke") };
        ttqOptOut()(false);
        assert.deepEqual(calls, []);
        ttqOptOut()(true);
        assert.deepEqual(calls, ["revoke"]);
      } finally {
        delete globalThis.window;
      }
    });

    it("the landing wires each pixel by env name, offers Advertising for any of them, and has no Tag Manager", () => {
      const src = FILES.find((f) => f.rel === "src/components/analytics/analytics.tsx").text;
      for (const name of [
        "NEXT_PUBLIC_SNAP_PIXEL_ID",
        "NEXT_PUBLIC_TIKTOK_PIXEL_ID",
        "NEXT_PUBLIC_LINKEDIN_PARTNER_ID",
      ])
        assert.ok(src.includes(`process.env.${name}`), `${name} is read`);
      // The Advertising offer is decided by `adPixelConfig` (ACA-2109, src/functions/ad-pixels.function.ts);
      // the component takes it from there.
      assert.match(src, /offerAdvertising: OFFER_ADVERTISING,[\s\S]*?\} = adPixelConfig\(/);
      const pixels = readFileSync(join(WEB, "src", "functions", "ad-pixels.function.ts"), "utf8");
      const offer = pixels.slice(pixels.indexOf("offerAdvertising: Boolean("));
      assert.ok(
        offer.startsWith("offerAdvertising: Boolean("),
        "the offer is computed from the ids",
      );
      for (const v of ["snapPixelId", "tiktokPixelId", "linkedInPartnerId"])
        assert.ok(offer.includes(v), `${v} turns the Advertising choice on`);
      // Every destination goes through the guard; no adapter is pushed straight into the list.
      assert.ok(
        !/adapters\.push\((?!guarded|debugAdapter)/.test(src),
        "all destinations are guarded",
      );
      for (const call of ["snapPixelAdapter(", "tiktokPixelAdapter(", "linkedInInsightAdapter("])
        assert.ok(new RegExp(`destination\\(\\s*${call.replace("(", "\\(")}`).test(src), call);
      assert.match(
        src,
        /function WithdrawalReload/,
        "a withdrawn Advertising yes ends in a page load",
      );
      assert.match(src, /<WithdrawalReload guards=\{guards\} \/>/);
      // No Google Tag Manager container: it would let anyone add a tag past consent and PII rules.
      const adapterSrc = [
        "snap-pixel",
        "tiktok-pixel",
        "linkedin-insight",
        "meta-pixel",
        "google-ads",
        "ga4",
      ]
        .map((n) => readFileSync(join(PKG, "core", "adapters", `${n}.ts`), "utf8"))
        .join("\n");
      for (const text of [src, adapterSrc, ...FILES.map((f) => f.text)])
        assert.ok(
          !/gtm\.js|GTM-[A-Z0-9]{4,}|gtm\.start|googletagmanager\.com\/ns\.html/.test(text),
          "no Tag Manager container",
        );
    });
  });

  it("F31: the certificate form reaches its private address by a full page load, never a router push", () => {
    const src = readFileSync(
      join(WEB, "src", "components", "land", "sections", "flows", "certificate-form.tsx"),
      "utf8",
    );
    assert.match(src, /window\.location\.assign\(target\)/);
    assert.ok(!/router\.push\(/.test(src), "no router.push to the private address");
    assert.match(src, /setLeaving\(true\)/);
    assert.match(src, /pageshow/);
  });

  it("follow-ups 5, 6, 34: ga-disable is for GA ids only, Google Ads is denied through gtag consent, PostHog has no switch and says so", () => {
    const src = FILES.find((f) => f.rel === "src/components/analytics/analytics.tsx").text;
    assert.match(src, /gtagOptOut\(\[gaId\]\)/);
    assert.match(src, /adsOptOut\(\)/);
    assert.ok(!/gtagOptOut\(\[googleAdsId\]\)/.test(src), "no ga-disable flag for the AW id");
    const guard = FILES.find(
      (f) => f.rel === "src/functions/analytics-private-guard.function.ts",
    ).text;
    assert.ok(!/onLoadedOnPrivate/.test(guard), "the guard names no function that does not exist");
    assert.match(guard, /PostHog has no opt-out switch/);
    assert.match(guard, /the full page load is the ONLY control/);
    // Behaviour: the flag is set for the GA id only, and Ads is denied through gtag.
    const win = {};
    globalThis.window = win;
    try {
      gtagOptOut(["G-TEST", undefined])(true);
      assert.deepEqual(Object.keys(win), ["ga-disable-G-TEST"]);
      assert.equal(win["ga-disable-G-TEST"], true);
      const calls = [];
      win.gtag = (...a) => calls.push(a);
      adsOptOut()(false);
      assert.deepEqual(calls, [], "lifting the opt-out is the adapter's own grant");
      adsOptOut()(true);
      assert.deepEqual(calls, [
        [
          "consent",
          "update",
          { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" },
        ],
      ]);
    } finally {
      delete globalThis.window;
    }
  });

  it("follow-up 35: the capture-phase private-link handler does not hide the click from the CTA counter", () => {
    // Both listeners sit on the document in the capture phase. stopPropagation does not stop a
    // listener on the SAME node (only stopImmediatePropagation does), so the click is still counted.
    const src = FILES.find((f) => f.rel === "src/components/analytics/analytics.tsx").text;
    assert.ok(!/stopImmediatePropagation/.test(src), "never stopImmediatePropagation");
    const target = new EventTarget();
    const seen = [];
    target.addEventListener("click", (e) => (e.stopPropagation(), seen.push("guard")), {
      capture: true,
    });
    target.addEventListener("click", () => seen.push("cta"), { capture: true });
    target.dispatchEvent(new Event("click", { cancelable: true }));
    assert.deepEqual(seen, ["guard", "cta"]);
  });

  it("WEB-T10: a CTA click on a private page is never tracked there, only counted by its id and sent later from a public page", () => {
    const src = FILES.find((f) => f.rel === "src/components/analytics/analytics.tsx").text;
    // The CTA listener returns on a private path before any track(), and counts only with analytics on.
    const cta = src.slice(
      src.indexOf("function CtaClicks"),
      src.indexOf("function PrivateCtaTally"),
    );
    assert.ok(cta.indexOf("if (onPrivatePath())") > 0, "the CTA listener checks the private path");
    assert.ok(
      cta.indexOf("if (onPrivatePath())") < cta.indexOf("analytics.track("),
      "the private check comes before any track",
    );
    assert.match(cta, /analyticsOn\(analytics\.consent\.get\(\)\)\) tallyPrivateCta\(/);
    // The flush sends from a public page only, with the fixed area and no href.
    const flush = src.slice(
      src.indexOf("function PrivateCtaTally"),
      src.indexOf("let arrivalGclid"),
    );
    assert.match(flush, /if \(onPrivatePath\(\) \|\| !analyticsOn\(s\)\) return;/);
    assert.match(flush, /analytics\.track\("click", \{ target, area: PRIVATE_CTA_AREA \}\)/);
    assert.ok(!/href/.test(flush.replace(/\/\*[\s\S]*?\*\//g, "")), "no href in the flush");
    assert.ok(src.indexOf("<PrivatePathGuard") < src.indexOf("<PrivateCtaTally />"));

    // The tally: ids and counts only, capped, cleared on drain, safe on bad or blocked storage.
    const mem = new Map();
    const store = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
      removeItem: (k) => mem.delete(k),
    };
    tallyPrivateCta(store, "pay.start-trial");
    tallyPrivateCta(store, "pay.start-trial");
    tallyPrivateCta(store, "/pay/Xk3_aB9-LmN0");
    tallyPrivateCta(store, undefined);
    assert.deepEqual(JSON.parse(mem.get(PRIVATE_CTA_KEY)), { "pay.start-trial": 2, cta: 2 });
    assert.equal(privateCtaId("a@b.co"), "cta");
    for (let i = 0; i < PRIVATE_CTA_CAP + 5; i += 1) tallyPrivateCta(store, "hero.demo");
    assert.deepEqual(drainPrivateCta(store), [
      { target: "cta", count: 2 },
      { target: "hero.demo", count: PRIVATE_CTA_CAP },
      { target: "pay.start-trial", count: 2 },
    ]);
    assert.equal(mem.has(PRIVATE_CTA_KEY), false, "drained once");
    assert.deepEqual(drainPrivateCta(store), []);
    mem.set(PRIVATE_CTA_KEY, '{"/pay/abc":3,"ok":"x","fine":1}');
    assert.deepEqual(drainPrivateCta(store), [{ target: "fine", count: 1 }]);
    mem.set(PRIVATE_CTA_KEY, "not json");
    assert.deepEqual(drainPrivateCta(store), []);
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    tallyPrivateCta(blocked, "x");
    assert.deepEqual(drainPrivateCta(blocked), []);
    tallyPrivateCta(undefined, "x");
    assert.deepEqual(drainPrivateCta(undefined), []);
  });

  it("guardDestination: an advertising destination follows the advertising answer", () => {
    const calls = [];
    const g = guardDestination(
      {
        id: "meta-pixel",
        category: "advertising",
        track: () => {},
        setConsent: (c) => calls.push(c.advertising),
      },
      { isPrivate: () => false },
    );
    g.setConsent({ necessary: true, analytics: true, replay: false, advertising: false });
    assert.equal(g.started, false);
    g.setConsent({ necessary: true, analytics: true, replay: false, advertising: true });
    assert.equal(g.started, true);
    assert.deepEqual(calls, [false, true]);
  });

  it("isPrivatePath agrees with maskPrivatePath for every private form", () => {
    for (const p of [
      "/pay/Xk3_aB9-LmN0",
      "/ar/join/abc123",
      "/s/abc123",
      "/documents/sign/doc_123",
      "/c/AbC123xyz",
      "/check/ELT-2026-0481",
      "/auth/magic?token=abcdefgh12",
      "/delete-account/Xk3_aB9-LmN0",
      // ACA-2952 u5: the pay link's fragment form.
      "/pay#token=abc",
    ])
      assert.equal(isPrivatePath(p), true, p);
    for (const p of ["/", "/pricing", "/check", "/documents/sign", "/payroll/abc"])
      assert.equal(isPrivatePath(p), false, p);
  });

  it("Back or Forward onto a private page (not a click, not a router push) is enforced synchronously, before the destinations", () => {
    const src = FILES.find((f) => f.rel === "src/components/analytics/analytics.tsx").text;
    const guard = FILES.find(
      (f) => f.rel === "src/functions/analytics-private-guard.function.ts",
    ).text;
    // Installed while the tracker is built, before the consent store can start a destination.
    assert.match(src, /watchHistoryNavigation\(window,/);
    assert.ok(
      src.indexOf("watchHistoryNavigation(window,") < src.indexOf("createAnalytics({"),
      "the history listener is installed before the tracker (and its stored consent) starts",
    );
    assert.match(src, /enforcePrivatePath\(guards,/);
    // Capture phase on the window, popstate and a persisted pageshow.
    assert.match(guard, /addEventListener\("popstate", onPop, \{ capture: true \}\)/);
    assert.match(guard, /addEventListener\("pageshow", onShow, \{ capture: true \}\)/);
    assert.match(guard, /\.persisted/);
    // The residual risk is written down where the next person looks.
    for (const [name, text] of [
      ["analytics.tsx", src],
      ["analytics-private-guard.ts", guard],
      ["AGENTS.md", readFileSync(join(WEB, "AGENTS.md"), "utf8")],
    ])
      assert.match(text, /[Rr]esidual risk/, `${name} names the residual risk`);
  });

  it("enforcePrivatePath and watchHistoryNavigation: opt-out flags and the reload happen inside the popstate handler", () => {
    const listeners = new Map();
    const target = {
      addEventListener: (t, fn, o) => listeners.set(t, { fn, o }),
      removeEventListener: (t) => listeners.delete(t),
    };
    let privateNow = false;
    const flags = [];
    let reloads = 0;
    const g = guardDestination(
      { id: "ga4", category: "analytics", track: () => {}, setConsent: () => {} },
      { isPrivate: () => privateNow, setOptOut: (o) => flags.push(o) },
    );
    g.setConsent({ necessary: true, analytics: true, replay: false, advertising: false });
    assert.equal(g.started, true);
    const stop = watchHistoryNavigation(target, () =>
      enforcePrivatePath([g], { isPrivate: () => privateNow, reload: () => reloads++ }),
    );
    assert.deepEqual([...listeners.keys()].sort(), ["pageshow", "popstate"]);
    assert.equal(
      listeners.get("popstate").o.capture,
      true,
      "capture phase: before the destinations",
    );
    // A public Back: nothing happens.
    listeners.get("popstate").fn({});
    assert.deepEqual(flags, []);
    assert.equal(reloads, 0);
    // Back onto a private page: the flag is set and the reload asked for, inside the one call.
    privateNow = true;
    listeners.get("popstate").fn({});
    assert.deepEqual(flags, [true]);
    assert.equal(reloads, 1);
    // A restore from the cache counts only when persisted.
    listeners.get("pageshow").fn({ persisted: false });
    assert.equal(reloads, 1);
    listeners.get("pageshow").fn({ persisted: true });
    assert.equal(reloads, 2);
    // A private path with nothing started (a direct visit) asks for no reload.
    const idle = guardDestination(
      { id: "ga4", category: "analytics", track: () => {}, setConsent: () => {} },
      { isPrivate: () => true },
    );
    assert.equal(
      enforcePrivatePath([idle], { isPrivate: () => true, reload: () => reloads++ }),
      false,
    );
    assert.equal(reloads, 2);
    stop();
    assert.equal(listeners.size, 0);
  });
});

/* ------------------------------------------------------------ 2b. private routes are noindex */

describe("every private route is noindex, nofollow", () => {
  /** Page file under `app/[locale]` for each credential-in-the-address route. */
  const PRIVATE_ROUTES = [
    "pay/[token]/page.tsx",
    "join/[token]/page.tsx",
    "documents/sign/[id]/page.tsx",
    "s/[token]/page.tsx",
    "live/[token]/page.tsx",
    "c/[token]/page.tsx",
    "check/[number]/page.tsx",
    "auth/magic/page.tsx",
    "delete-account/[token]/page.tsx",
  ];
  const NOINDEX = /robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}|noIndex:\s*true/;

  for (const page of PRIVATE_ROUTES) {
    it(`${page}: its metadata says index false, follow false`, () => {
      const src = readFileSync(join(WEB, "src", "app", "[locale]", ...page.split("/")), "utf8");
      assert.match(src, /export const generateMetadata = \w+\.generateMetadata;/, "no metadata");
      // `@/*` is the app root: a route module is under `src/components/` or `components/`.
      const imp = /from "@\/((?:src\/)?components\/[^"]+)"/.exec(src);
      assert.ok(imp, `${page} imports its route module from components/`);
      // A route module is a file, or a folder of the same name that holds `<name>.tsx` and an index.
      const file = existsSync(join(WEB, `${imp[1]}.tsx`))
        ? `${imp[1]}.tsx`
        : `${imp[1]}/${imp[1].split("/").pop()}.tsx`;
      const route = readFileSync(join(WEB, file), "utf8");
      assert.match(route, NOINDEX, `${imp[1]} sets noindex, nofollow`);
      assert.equal(/robots:\s*\{[^}]*index:\s*true/.test(route), false, "never index true");
    });
  }

  it("the shared helper turns noIndex into index false, follow false", () => {
    const src = readFileSync(
      join(WEB, "src", "functions", "marketing", "share-meta.function.ts"),
      "utf8",
    );
    assert.match(src, /i\.noIndex \? \{ index: false, follow: false \}/);
  });
});

/* ------------------------------------------------------------------------- 3. data-cta targets */

describe("click targets carry no personal data", () => {
  it("every static data-cta id and track prop is label-safe", () => {
    const ids = [];
    for (const f of FILES) {
      for (const m of f.text.matchAll(/data-cta="([^"]+)"|(?<![\w-])track="([^"]+)"/g)) {
        const lineText = f.text.split("\n")[line(f.text, m.index) - 1].trim();
        if (/^(\*|\/\/|\/\*)/.test(lineText)) continue; // a comment that shows the attribute
        ids.push({ id: m[1] ?? m[2], at: `${f.rel}:${line(f.text, m.index)}` });
      }
    }
    assert.ok(ids.length >= 10, `found ${ids.length} static click ids`);
    for (const { id, at } of ids) {
      assert.notEqual(
        scrubLabel(id),
        REDACTED,
        `${at}: "${id}" would be redacted (an address or a number)`,
      );
      assert.ok(id.length <= 80, `${at}: "${id}" is longer than a label`);
      assert.match(id, /^[a-z0-9][a-z0-9._-]*$/i, `${at}: "${id}" is not a stable code`);
    }
  });
});

/* -------------------------------------------------------------------- 4. no third-party script */

/** Files that may render a script, with the reason. A new entry needs an owner decision. */
const SCRIPT_ALLOW = {
  "src/components/land/util/json-ld.tsx":
    "JSON-LD (application/ld+json): data for search engines, no code, no URL fetched",
  "src/components/land/sections/sports/sections.tsx":
    "JSON-LD (FAQ page) of repo-owned words, `<` escaped",
  "src/components/land/shell/announcement-bar.tsx":
    "inline first-paint script of our own: reads one localStorage key to hide a closed bar; no URL",
  "src/components/land/sections/demo/booking.tsx":
    "inline first-paint script of our own: marks the wrapper with `?plan=` (letters and digits only); no URL",
  "src/components/land/kit/live-shot.tsx":
    "not a script: repo-owned markup of a design shot (scripts and handlers removed at generation), rendered inert",
  "src/components/pay/pay-form.tsx":
    "Stripe.js (`next/script`, https://js.stripe.com/v3/): the payment processor's required library, only on the token pay page, never analytics",
  "src/components/land/help-chat/turnstile.ts":
    "Cloudflare Turnstile (challenges.cloudflare.com), fetched only on the first assistant or contact question, only when the backend hands over a site key, never analytics",
};
const SCRIPT_URL_ALLOW = {
  "src/components/pay/pay-form.tsx": ["https://js.stripe.com/"],
  "src/components/land/help-chat/turnstile.ts": ["https://challenges.cloudflare.com/"],
};
/** Hosts of analytics, ad and tracking vendors: never written into app or component code. */
const THIRD_PARTY_HOSTS =
  /googletagmanager\.com|google-analytics\.com|doubleclick\.net|connect\.facebook\.net|facebook\.com\/tr|posthog\.com|sentry\.io|hotjar\.com|clarity\.ms|segment\.(?:com|io)|mixpanel\.com|plausible\.io|intercom(?:cdn)?\.(?:com|io)|crisp\.chat|hs-scripts\.com|tiktok\.com\/i18n|analytics\.tiktok\.com|snap\.licdn\.com|px\.ads\.linkedin\.com|sc-static\.net|tr\.snapchat\.com/i;

describe("no third-party script in app and components", () => {
  const scoped = inDirs("src/app", "src/components");

  it("scans the tree (not vacuous)", () => {
    assert.ok(scoped.length > 200, `scanned ${scoped.length} files`);
    assert.ok(
      scoped.some((f) => /dangerouslySetInnerHTML/.test(f.text)),
      "the scan sees the JSON-LD helper",
    );
  });

  it("a script, next/script or raw HTML only where the allow list says, each with a reason", () => {
    const hits = new Set();
    for (const f of scoped) {
      if (
        /<script\b|<Script\b|from "next\/script"|dangerouslySetInnerHTML|createElement\(\s*["']script["']\s*\)/.test(
          f.text,
        )
      ) {
        // The comment in providers.tsx only describes the theme provider's own script.
        if (f.rel === "src/app/providers.tsx") continue;
        hits.add(f.rel);
      }
    }
    for (const rel of hits)
      assert.ok(
        rel in SCRIPT_ALLOW,
        `${rel} renders a script or raw HTML and is not in the allow list`,
      );
    for (const rel of Object.keys(SCRIPT_ALLOW)) {
      assert.ok(
        hits.has(rel),
        `${rel} is in the allow list but no longer needs it: remove the entry`,
      );
      assert.ok(SCRIPT_ALLOW[rel].length > 20, `${rel} needs a real reason`);
    }
  });

  it("next/script and a script src are only the allow-listed ones", () => {
    const withNextScript = scoped
      .filter((f) => /from "next\/script"/.test(f.text))
      .map((f) => f.rel);
    assert.deepEqual(withNextScript, ["src/components/pay/pay-form.tsx"]);
    const pay = scoped.find((f) => f.rel === "src/components/pay/pay-form.tsx").text;
    const srcs = [...pay.matchAll(/<Script[^>]*?\bsrc="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(srcs, ["https://js.stripe.com/v3/"]);
    for (const src of srcs)
      assert.ok(SCRIPT_URL_ALLOW["src/components/pay/pay-form.tsx"].some((p) => src.startsWith(p)));
    for (const f of scoped)
      assert.ok(!/<script\b[^>]*\bsrc=/.test(f.text), `${f.rel}: a <script src> is not allowed`);
  });

  it("no analytics, ad or tracking host is written into app, components or lib", () => {
    for (const f of [...scoped, ...inDirs("src/functions", "src/constants", "src/types")]) {
      const m = THIRD_PARTY_HOSTS.exec(f.text);
      assert.ok(!m, `${f.rel}:${m ? line(f.text, m.index) : 0} names ${m?.[0]}`);
    }
  });

  it("the inline scripts of our own hold no URL", () => {
    const bar = scoped.find((f) => f.rel === "src/components/land/shell/announcement-bar.tsx").text;
    const barScript = bar.slice(
      bar.indexOf("const hideIfClosed"),
      bar.indexOf("return (", bar.indexOf("const hideIfClosed")),
    );
    assert.ok(barScript.length > 100);
    assert.doesNotMatch(barScript, /https?:|\/\/[a-z]/i);
    const booking = scoped.find(
      (f) => f.rel === "src/components/land/sections/demo/booking.tsx",
    ).text;
    const planScript = /const PLAN_SCRIPT =\s*([^;]+);/.exec(booking)?.[1] ?? "";
    assert.ok(planScript.length > 50);
    assert.doesNotMatch(planScript, /https?:|\/\/[a-z]/i);
  });

  it("every JSON-LD script is application/ld+json and escapes `<`", () => {
    for (const rel of [
      "src/components/land/util/json-ld.tsx",
      "src/components/land/sections/sports/sections.tsx",
    ]) {
      const text = scoped.find((f) => f.rel === rel).text;
      assert.match(text, /type="application\/ld\+json"/, rel);
      assert.match(text, /replace\(\/<\/g, "\\\\u003c"\)/, rel);
    }
  });
});

/* ------------------------------------------------------------------- 4b. Cloudflare Turnstile */

describe("the Turnstile loader is the one allowed third-party script, and it is not analytics", () => {
  const scoped = inDirs("src/app", "src/components");
  const TURNSTILE = "src/components/land/help-chat/turnstile.ts";
  const loader = () => FILES.find((f) => f.rel === TURNSTILE);

  it("is in the allow list with the ruled reason and its one host (CTO 2 Dec, FIG-88)", () => {
    assert.equal(
      SCRIPT_ALLOW[TURNSTILE],
      "Cloudflare Turnstile (challenges.cloudflare.com), fetched only on the first assistant or contact question, only when the backend hands over a site key, never analytics",
    );
    assert.deepEqual(SCRIPT_URL_ALLOW[TURNSTILE], ["https://challenges.cloudflare.com/"]);
  });

  it("(1) the script src is only challenges.cloudflare.com: one script, one constant, no other URL", () => {
    const text = loader().text;
    assert.equal([...text.matchAll(/createElement\(\s*["']script["']\s*\)/g)].length, 1);
    const srcs = [...text.matchAll(/\.src\s*=\s*([^;]+);/g)].map((m) => m[1].trim());
    assert.deepEqual(srcs, ["TURNSTILE_SCRIPT_URL"]);
    const url = /TURNSTILE_SCRIPT_URL =\s*"([^"]+)"/.exec(text)?.[1] ?? "";
    const u = new URL(url);
    assert.equal(u.protocol, "https:");
    assert.equal(u.hostname, "challenges.cloudflare.com");
    assert.ok(SCRIPT_URL_ALLOW[TURNSTILE].some((p) => url.startsWith(p)));
    // No other absolute URL in the code (comments name the host, which is the same one).
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const hosts = [...code.matchAll(/https?:\/\/([^/"'`\s]+)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(hosts)], ["challenges.cloudflare.com"]);
    assert.ok(!THIRD_PARTY_HOSTS.test(text), "the loader names no analytics, ad or tracking host");
    // No other component or route handler adds a script of its own for Turnstile.
    for (const f of scoped)
      if (f.rel !== TURNSTILE)
        assert.ok(
          !/challenges\.cloudflare\.com/.test(f.text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")),
          f.rel,
        );
  });

  it("(2) only a question starts it, and only when the backend gave a site key", () => {
    const panel = FILES.find((f) => f.rel === "src/components/land/help-chat/panel.tsx").text;
    // The assistant: the call sits in `send`, behind `siteKey &&`; no key means no call.
    const send = panel.slice(panel.indexOf("async function send("));
    assert.match(send, /siteKey && check\.current\s*\?\s*await turnstileToken\(/);
    assert.equal([...panel.matchAll(/turnstileToken\(/g)].length, 1);
    const form = FILES.find(
      (f) => f.rel === "src/components/land/sections/company/contact-form.tsx",
    ).text;
    // The contact form: only inside the submit (`post`), after `if (!siteKey) return ...`.
    const post = form.slice(form.indexOf("post: async (v)"));
    assert.ok(post.indexOf("if (!siteKey) return") < post.indexOf("turnstileToken("));
    assert.equal([...form.matchAll(/turnstileToken\(/g)].length, 1);
    // The key itself comes only from the backend's reply (shape-checked), never from a constant.
    const ask = FILES.find((f) => f.rel === "src/components/land/help-chat/ask.ts").text;
    assert.match(ask, /siteKey: enabled \? readSiteKey\(body\.turnstileSiteKey\) : null/);
    assert.match(loader().text, /body\?\.turnstileSiteKey/);
  });

  it("(3) never at page load, never analytics: nothing runs on import, no tracker or consent code", () => {
    const text = loader().text;
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "");
    // Only the loader (a function) appends the script; no top-level call, effect or listener.
    assert.equal([...code.matchAll(/document\.head\.append\(/g)].length, 1);
    assert.ok(code.indexOf("document.head.append(") > code.indexOf("function loadTurnstile("));
    assert.doesNotMatch(code, /^(?:loadTurnstile|turnstileToken)\(/m);
    assert.doesNotMatch(code, /\buse(?:Effect|LayoutEffect)\b/);
    // Not wired to analytics: no tracker, catalogue, consent store or reporter, and no logging.
    assert.doesNotMatch(
      code,
      /@academorix\/analytics|\btrack\(|\bcapture\(|ACADEMORIX_EVENTS|gtag|posthog|reportError|console\./i,
    );
    // The page-load importers (launcher, shell) never import it; only the panel and the form do.
    const importers = scoped
      .filter((f) => /help-chat\/turnstile"/.test(f.text) || /from "\.\/turnstile"/.test(f.text))
      .map((f) => f.rel)
      .sort();
    assert.deepEqual(importers, [
      "src/components/land/help-chat/panel.tsx",
      "src/components/land/sections/company/contact-form.tsx",
    ]);
  });

  it("(4) strictly necessary: outside the analytics consent path, and Cloudflare is a listed processor", () => {
    const paths = [
      TURNSTILE,
      "src/components/land/help-chat/panel.tsx",
      "src/components/land/help-chat/ask.ts",
      "src/components/land/help-chat/index.tsx",
      "src/components/land/sections/company/contact-form.tsx",
    ];
    for (const rel of paths) {
      const text = FILES.find((f) => f.rel === rel).text;
      assert.doesNotMatch(
        text,
        /\b(?:useConsent|ConsentBanner|createConsentStore|consent\.(?:dispatch|state)|analyticsAllowed|hasConsent)\b/,
        `${rel} is not behind the analytics consent gate`,
      );
      assert.doesNotMatch(text, /from "@academorix\/analytics"/, rel);
    }
    // The consent banner and tracker never mention Turnstile: it is not an analytics purpose.
    for (const f of FILES.filter((x) => /consent|tracker/i.test(x.rel)))
      assert.doesNotMatch(f.text, /turnstile/i, f.rel);
    // The privacy policy's sub-processor list already names Cloudflare (attack protection).
    const legal = readFileSync(
      join(WEB, "src/constants/marketing/content/docs/legal-v1.generated.ts"),
      "utf8",
    );
    assert.match(
      legal,
      /Cloudflare — hosting and delivery of our websites, protection against attacks/,
    );
  });
});

/* ------------------------------------------------------------------------------ 5. error reports */

describe("errors are reported only through src/functions/error-reporting.function.ts", () => {
  it("only the reporter imports @sentry/* or calls Sentry", () => {
    const reporter = FILES.find((f) => f.rel === "src/functions/error-reporting.function.ts");
    assert.ok(
      reporter && /from "@sentry\/react"/.test(reporter.text),
      "the scan sees the reporter",
    );
    assert.match(reporter.text, /captureException/);
    const others = FILES.filter((f) => f.rel !== "src/functions/error-reporting.function.ts");
    assert.ok(others.length > 200);
    for (const f of others) {
      assert.ok(!/@sentry\//.test(f.text), `${f.rel} imports Sentry directly`);
      assert.ok(!/\bSentry\./.test(f.text), `${f.rel} calls Sentry directly`);
      assert.ok(
        !/\b(captureException|captureMessage)\b/.test(f.text),
        `${f.rel} captures an exception directly`,
      );
    }
  });

  it("the three error boundaries report through reportError", () => {
    const callers = FILES.filter(
      (f) =>
        /\breportError\(/.test(f.text) && f.rel !== "src/functions/error-reporting.function.ts",
    ).map((f) => f.rel);
    for (const rel of [
      "src/app/global-error.tsx",
      "src/app/[locale]/resources/error.tsx",
      "src/components/land/states/route-error.tsx",
    ])
      assert.ok(callers.includes(rel), `${rel} reports through reportError`);
  });

  it("the reporter scrubs the user, the request and private paths", () => {
    const src = FILES.find((f) => f.rel === "src/functions/error-reporting.function.ts").text;
    // Sentry 11 replaced `sendDefaultPii` with `dataCollection`: the reporter must hand it the all-off
    // `NO_DATA_COLLECTION`, and that constant must switch every kind of collection off.
    assert.match(src, /dataCollection:\s*NO_DATA_COLLECTION/);
    assert.doesNotMatch(src, /sendDefaultPii:\s*true/);
    const off = src.match(/export const NO_DATA_COLLECTION\s*=\s*\{([\s\S]*?)\};/);
    assert.ok(off, "NO_DATA_COLLECTION is defined in src/functions/error-reporting.function.ts");
    for (const key of ["userInfo", "cookies", "httpHeaders", "urlQueryParams"])
      assert.match(off[1], new RegExp(`${key}:\\s*false`), `${key} collection is off`);
    assert.match(off[1], /httpBodies:\s*\[\s*\]/, "no HTTP body is collected");
    assert.match(src, /delete event\.user/);
    assert.match(src, /maskPrivateUrl|maskPrivatePath/);
    assert.match(src, /tracesSampleRate:\s*0/);
  });

  it("console.error is not used as reporting in components or pages", () => {
    // Server log lines (Cloudflare logs, as the reporter's header says), no personal data in them.
    const allow = {
      "src/app/api/revalidate/route.ts": "a failed Sanity revalidate webhook, logged on the server",
    };
    for (const f of inDirs("src/app", "src/components")) {
      if (!/console\.error\(/.test(f.text)) continue;
      assert.ok(f.rel in allow, `${f.rel} uses console.error as reporting`);
    }
    for (const rel of Object.keys(allow))
      assert.ok(
        FILES.some((f) => f.rel === rel && /console\.error\(/.test(f.text)),
        `${rel}: stale allow entry`,
      );
  });
});
