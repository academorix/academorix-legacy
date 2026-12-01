/**
 * HIGH RISK (consent): the cookie banner's sheet moved from a native <dialog> to a library Modal
 * (React Aria). This proves the consent rules did not move with it:
 *   1. The decisions (what shows, how a settings flag is followed, what leaving does, the three
 *      answers) are replayed against the ORACLE below: the expressions exactly as the banner computed
 *      them inline before the change (git d82314f10, src/components/land/states/consent-banner.tsx), over
 *      every input combination.
 *   2. The answers run against the real consent store (`createConsentStore`, memory storage) and end
 *      in the same stored state, and the actions are called in the same order as before.
 *   3. The component's source still follows the rules it is proved by: it renders nothing before it
 *      has mounted (no flash before hydration), the sheet closes only through `onOpenChange` ->
 *      `leave`, there is no native dialog or `showModal`, Accept and Reject are the same flat
 *      secondary button and Choose is the quiet one, and the banner's CSS no longer restyles them.
 * No network, no browser. Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const logic = await import("../../src/components/land/states/consent-banner-logic.ts");
const analytics = await import("@academorix/analytics");

/* ------------------------------------------------------------------ the oracle (the old rules) */

const old = {
  sheetOpen: (mounted, choosing) => mounted && choosing,
  bannerVisible: (mounted, shouldAsk, decided, choosing) =>
    mounted && shouldAsk && !decided && !choosing,
  /** Render-time follow of the settings flag, as the banner wrote it inline. */
  follow(seenOpen, settingsOpen, choosing) {
    let seen = seenOpen;
    let c = choosing;
    if (seen !== settingsOpen) {
      seen = settingsOpen;
      c = settingsOpen;
    }
    return { seenOpen: seen, choosing: c };
  },
  /** `leave`: close the flag when it was raised or a choice exists; the sheet always shuts. */
  leave(settingsOpen, decided) {
    const calls = [];
    if (settingsOpen || decided) calls.push("closeSettings");
    calls.push("setChoosing(false)");
    return calls;
  },
  allowAll(consent, offerAdvertising) {
    if (offerAdvertising) consent.acceptAll();
    else consent.save(true, true, false);
    return { analytics: true, advertising: offerAdvertising };
  },
  onlyNeeded(consent) {
    consent.rejectAll();
    return { analytics: false, advertising: false };
  },
  save(consent, analyticsOn, advertising, offerAdvertising) {
    consent.save(analyticsOn, false, offerAdvertising && advertising);
    return { analytics: analyticsOn, advertising: offerAdvertising && advertising };
  },
};

const BOOLS = [false, true];
const grid = (n) => {
  let out = [[]];
  for (let i = 0; i < n; i++) out = out.flatMap((p) => BOOLS.map((b) => [...p, b]));
  return out;
};

/** A consent object that records calls (name and arguments) in order. */
function spy() {
  const calls = [];
  return {
    calls,
    acceptAll: () => calls.push(["acceptAll"]),
    rejectAll: () => calls.push(["rejectAll"]),
    save: (...args) => calls.push(["save", ...args]),
  };
}

/** `useConsent()`'s actions over a real store, without React: record, then dispatch. */
function realConsent() {
  const store = analytics.createConsentStore({
    storage: analytics.memoryConsentStorage(),
    now: () => new Date("2026-11-17T10:00:00Z"),
  });
  const events = [];
  const record = (s) => events.push([s.choices.analytics, s.choices.replay, s.choices.advertising]);
  return {
    store,
    events,
    acceptAll: () => record(store.dispatch({ type: "accept_all" })),
    rejectAll: () => record(store.dispatch({ type: "reject_all" })),
    save: (a, r, ad = false) =>
      record(store.dispatch({ type: "save", analytics: a, replay: r, advertising: ad })),
  };
}

/* ----------------------------------------------------------------------------- 1. the decisions */

describe("what shows (sheet and banner)", () => {
  it("matches the old expressions for every input", () => {
    let n = 0;
    for (const [mounted, shouldAsk, decided, choosing] of grid(4)) {
      const got = logic.bannerFlags({ mounted, shouldAsk, decided, choosing });
      assert.equal(got.sheetOpen, old.sheetOpen(mounted, choosing));
      assert.equal(got.bannerVisible, old.bannerVisible(mounted, shouldAsk, decided, choosing));
      n++;
    }
    assert.equal(n, 16);
  });

  it("shows nothing before the page has mounted (no flash before hydration)", () => {
    for (const [shouldAsk, decided, choosing] of grid(3)) {
      const got = logic.bannerFlags({ mounted: false, shouldAsk, decided, choosing });
      assert.deepEqual(got, { sheetOpen: false, bannerVisible: false });
    }
  });

  it("shows the banner only while nothing is decided and nobody is choosing", () => {
    const base = { mounted: true, shouldAsk: true, decided: false, choosing: false };
    assert.equal(logic.bannerFlags(base).bannerVisible, true);
    assert.equal(logic.bannerFlags({ ...base, decided: true }).bannerVisible, false);
    assert.equal(logic.bannerFlags({ ...base, choosing: true }).bannerVisible, false);
    assert.equal(logic.bannerFlags({ ...base, choosing: true }).sheetOpen, true);
  });
});

describe("following the settings flag", () => {
  it("matches the old inline step for every input", () => {
    for (const [seenOpen, settingsOpen, choosing] of grid(3)) {
      assert.deepEqual(
        logic.followSettings(seenOpen, settingsOpen, choosing),
        old.follow(seenOpen, settingsOpen, choosing),
      );
    }
  });

  it("opens the sheet when the footer raises the flag and shuts it when it drops", () => {
    let seen = false;
    let choosing = false;
    for (const [flag, expected] of [
      [false, false],
      [true, true],
      [true, true],
      [false, false],
    ]) {
      const next = logic.followSettings(seen, flag, choosing);
      seen = next.seenOpen;
      choosing = next.choosing;
      assert.equal(choosing, expected);
    }
  });

  it("keeps a sheet the visitor opened from the banner while the flag stays down", () => {
    assert.equal(logic.followSettings(false, false, true).choosing, true);
  });
});

describe("leaving the sheet (Escape, the scrim, the close button)", () => {
  it("closes the settings flag exactly when the old leave did", () => {
    for (const [settingsOpen, decided] of grid(2)) {
      const calls = [];
      const closeSettings = () => calls.push("closeSettings");
      // the component's `leave`, with the same two steps in the same order
      if (logic.closesSettingsOnLeave({ settingsOpen, decided })) closeSettings();
      calls.push("setChoosing(false)");
      assert.deepEqual(calls, old.leave(settingsOpen, decided));
    }
  });

  it("onOpenChange leaves on a close and never on an open", () => {
    let leaves = 0;
    logic.onSheetOpenChange(false, () => leaves++);
    assert.equal(leaves, 1);
    logic.onSheetOpenChange(true, () => leaves++);
    assert.equal(leaves, 1);
  });
});

/* ------------------------------------------------------------------------------- 2. the answers */

describe("the answers", () => {
  it("call the consent actions with the old arguments, in the old order, and report the same", () => {
    for (const offer of BOOLS) {
      const a = spy();
      const b = spy();
      assert.deepEqual(logic.allowAll(a, offer), old.allowAll(b, offer));
      // One change on purpose (follow-up 7): never a replay yes, the landing offers no replay.
      assert.deepEqual(a.calls, [["save", true, false, offer]]);
      assert.equal(b.calls.length, 1);
    }
    {
      const a = spy();
      const b = spy();
      assert.deepEqual(logic.onlyNeeded(a), old.onlyNeeded(b));
      assert.deepEqual(a.calls, b.calls);
    }
    for (const [an, ad, offer] of grid(3)) {
      const a = spy();
      const b = spy();
      assert.deepEqual(
        logic.saveChoices(a, { analytics: an, advertising: ad, offerAdvertising: offer }),
        old.save(b, an, ad, offer),
      );
      assert.deepEqual(a.calls, b.calls);
      assert.equal(a.calls.length, 1, "one store call per answer");
    }
  });

  it("end in the same stored consent and the same consent_updated payloads (real store)", () => {
    const answers = [];
    for (const offer of BOOLS) {
      answers.push([
        `allowAll(${offer})`,
        (c) => logic.allowAll(c, offer),
        (c) => old.allowAll(c, offer),
      ]);
    }
    answers.push(["onlyNeeded", logic.onlyNeeded, old.onlyNeeded]);
    for (const [an, ad, offer] of grid(3)) {
      answers.push([
        `save(${an},${ad},${offer})`,
        (c) => logic.saveChoices(c, { analytics: an, advertising: ad, offerAdvertising: offer }),
        (c) => old.save(c, an, ad, offer),
      ]);
    }
    for (const [name, next, before] of answers) {
      const a = realConsent();
      const b = realConsent();
      next(a);
      before(b);
      const same = (x) => ({ ...x, choices: { ...x.choices, replay: false } });
      if (name.startsWith("allowAll")) {
        // The old answer stored replay true; the new one stores replay false, everything else equal.
        assert.equal(b.store.get().choices.replay, true, `${name}: the old answer`);
        assert.deepEqual(a.store.get(), same(b.store.get()), name);
        assert.deepEqual(
          a.events,
          b.events.map(([an, , ad]) => [an, false, ad]),
          name,
        );
      } else {
        assert.deepEqual(a.store.get(), b.store.get(), name);
        assert.deepEqual(a.events, b.events, name);
      }
      assert.equal(a.store.get().choices.replay, false, `${name}: never a replay yes`);
      assert.equal(a.store.get().status, "set", name);
    }
  });

  it("gate analytics and advertising as before: nothing is on until the visitor says yes", () => {
    const fresh = realConsent();
    assert.equal(analytics.allows(fresh.store.get(), "analytics"), false);
    assert.equal(analytics.allows(fresh.store.get(), "advertising"), false);

    const rejected = realConsent();
    logic.onlyNeeded(rejected);
    assert.equal(analytics.allows(rejected.store.get(), "analytics"), false);
    assert.equal(analytics.allows(rejected.store.get(), "advertising"), false);

    // "Allow all" where no pixel is offered never says yes to advertising.
    const noPixel = realConsent();
    logic.allowAll(noPixel, false);
    assert.equal(analytics.allows(noPixel.store.get(), "analytics"), true);
    assert.equal(analytics.allows(noPixel.store.get(), "advertising"), false);

    const pixel = realConsent();
    logic.allowAll(pixel, true);
    assert.equal(analytics.allows(pixel.store.get(), "advertising"), true);

    // A sheet saved with the advertising switch on, where no pixel is offered, stays off.
    const hidden = realConsent();
    logic.saveChoices(hidden, { analytics: true, advertising: true, offerAdvertising: false });
    assert.equal(analytics.allows(hidden.store.get(), "advertising"), false);
  });
});

/* ------------------------------------------------------------------------------ 3. the sources */

describe("the banner's source", () => {
  const src = readFileSync(`${WEB}/src/components/land/states/consent-banner.tsx`, "utf8");
  const flows = readFileSync(`${WEB}/src/styles/land/flows.css`, "utf8");

  it("follow-up 8: leaving the sheet without Save puts the switches back to the stored choices", () => {
    const leave = src.slice(
      src.indexOf("const leave = useCallback"),
      src.indexOf("// The store first"),
    );
    assert.match(leave, /setAnalytics\(stored\.analytics\)/);
    assert.match(leave, /setAdvertising\(stored\.advertising\)/);
    assert.match(leave, /closesSettingsOnLeave\(\{ settingsOpen, decided \}\)/);
    assert.match(leave, /setChoosing\(false\)/);
  });

  it("renders nothing before it has mounted, and decides through the logic functions", () => {
    assert.match(src, /useSyncExternalStore\(subscribeNothing, onClient, onServer\)/);
    assert.match(src, /const onServer = \(\) => false;/);
    const nullAt = src.indexOf("if (!mounted) return null;");
    const jsxAt = src.indexOf("return (\n    <>");
    assert.ok(nullAt > 0 && jsxAt > nullAt, "the mounted guard comes before the markup");
    for (const fn of [
      "bannerFlags(",
      "followSettings(",
      "closesSettingsOnLeave(",
      "onSheetOpenChange(",
      "allowAll(consent",
      "onlyNeeded(consent",
      "saveChoices(consent",
    ]) {
      assert.ok(src.includes(fn), `${fn} is used by the banner`);
    }
  });

  it("opens and closes the sheet only through `isOpen` and `onOpenChange` -> leave", () => {
    assert.match(
      src,
      /<Modal\.Backdrop isOpen=\{sheetOpen\} onOpenChange=\{\(open\) => onSheetOpenChange\(open, leave\)\}>/,
    );
    assert.ok(!/<dialog/.test(src), "no native dialog");
    assert.ok(!src.includes("showModal"), "no showModal");
    assert.ok(!/isDismissable=\{false\}/.test(src), "the scrim still dismisses the sheet");
    assert.ok(!/isKeyboardDismissDisabled/.test(src), "Escape still closes the sheet");
  });

  it("makes Accept and Reject the same flat secondary button and Choose the quiet one", () => {
    const acts = [
      ...src.matchAll(
        // an optional ref, an onPress that is a handler name or an inline block ("Choose"), and the
        // label's words in LegalText (ACA-2837: marked English where no native review is recorded)
        /<Button\s+(?:ref=\{\w+\}\s+)?className=\{ACT\}\s+variant="(\w+)"\s+onPress=\{(\(\) => \{[\s\S]*?\n\s*\}|[^}]+)\}\s*>\s*(?:<LegalText>)?\{copy\.(\w+)\}/g,
      ),
    ].map((m) => ({ variant: m[1], press: m[2], label: m[3] }));
    // the banner's three actions come first in the source, the sheet's three after the switches
    const banner = acts.slice(0, 3);
    assert.deepEqual(
      banner.map((a) => [a.label, a.variant]),
      [
        ["onlyNeeded", "secondary"],
        ["allowAll", "secondary"],
        ["choose", "ghost"],
      ],
    );
    const sheet = acts.slice(3);
    assert.deepEqual(
      sheet.map((a) => [a.label, a.variant, a.press]),
      [
        ["onlyNeeded", "secondary", "onOnlyNeeded"],
        ["allowAll", "secondary", "onAllowAll"],
        ["save", "secondary", "onSave"],
      ],
    );
    assert.ok(!/variant="primary"/.test(src), "no lime key on the banner");
  });

  it("no longer restyles the banner's buttons to outline", () => {
    assert.ok(!/\[data-consent-banner\] :is\(\.button--primary, \.button--secondary\)/.test(flows));
    // the one remaining colour rule is the earlier card's (no `states` in the dataset), and it is flat
    const rule = flows.match(
      /\[data-consent-banner\]:not\(\.st-consent\) \.button--primary \{[^}]*\}/,
    );
    assert.ok(rule, "the earlier card keeps Accept all as flat as Reject all");
    assert.ok(!/border:\s*1px/.test(rule[0]));
    assert.ok(!/--button-bg:\s*transparent/.test(flows.slice(flows.indexOf("consent banner"))));
  });
});

describe("the notify dialog's source (the same newsletter post, a library Modal)", () => {
  const src = readFileSync(`${WEB}/src/components/land/sections/addons/shared/notify.tsx`, "utf8");
  const squash = (s) => s.replace(/\s+/g, " ");

  it("posts the same request: one URL, the trimmed address, the list and the honeypot", () => {
    assert.ok(
      squash(src).includes(
        'await postForm("/api/forms/newsletter", { email: email.trim(), list: words.list, [HONEYPOT]: trap, });',
      ),
    );
  });

  it("keeps the submit guards: no second send, an invalid address never posts", () => {
    const at = src.indexOf("async function submit");
    const submit = squash(src.slice(at, src.indexOf("return (", at)));
    assert.match(submit, /if \(state === "sending"\) return;/);
    assert.match(submit, /if \(!EMAIL\.test\(email\.trim\(\)\)\) \{ setError\(words\.invalid\);/);
    assert.ok(
      submit.indexOf("EMAIL.test") < submit.indexOf("postForm("),
      "the address is checked before the post",
    );
    assert.match(src, /<form\s+noValidate/);
  });

  it("opens through state and the ao:notify event, in a Modal with a TextField email field", () => {
    assert.match(src, /window\.addEventListener\(OPEN_EVENT, open\)/);
    assert.match(src, /<Modal\.Backdrop isOpen=\{isOpen\} onOpenChange=\{setOpen\}>/);
    assert.ok(!/<dialog|showModal/.test(src), "no native dialog");
    assert.match(src, /<TextField[^>]*name="email"[^>]*type="email"/s);
    assert.ok(!/<input/.test(src), "no raw input");
    assert.ok(!/<button/.test(src), "no raw button");
  });
});
