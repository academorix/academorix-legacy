import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  STRIP_ORDER,
  STRIP_VARIANTS,
  nextStoredStrip,
  nextStripVisit,
  parseStoredStrip,
  pickStrip,
  serializeStoredStrip,
  stripHolds,
  stripScope,
  stripVariantOf,
  stripWaiting,
  type StoredStrip,
  type StripKind,
  type StripRead,
  type StripReads,
  type StripVisit,
} from "../strip-model";

/*
 * The app strip's one slot above the top bar (ui.md "The app strip: one slot, most severe first").
 *
 * The replay below drives `nextStripVisit` render by render, as `StripProvider` does (it calls it
 * on every render and keeps the result), with reads answering early, late and never. What the top
 * bar's offset depends on is the banner the slot holds (`strip.value`); the loading screen covers
 * the console while `stripHolds`. So "the top bar never moves after first paint" is: from the first
 * render that does not hold, the slot's banner only changes where ui.md allows it (a kept answer the
 * reads correct inside the boot wait, or a new page).
 */

const OUT: StripRead = { settled: false, show: false };
const NO: StripRead = { settled: true, show: false };
const YES: StripRead = { settled: true, show: true };

function reads(over: Partial<Record<StripKind, StripRead>> = {}, base = NO): StripReads {
  const r = (k: StripKind) => over[k] ?? base;
  return {
    impersonation: r("impersonation"),
    billing: r("billing"),
    factor: r("factor"),
    sandbox: r("sandbox"),
    supportAccess: r("supportAccess"),
    sample: r("sample"),
    setup: r("setup"),
    trial: r("trial"),
    openInApp: r("openInApp"),
  };
}

const ALL_OUT = reads({}, OUT);
const SETUP_OUT = { settled: false, active: false };
const SETUP_ON = { settled: true, active: true };
const SETUP_OFF = { settled: true, active: false };

const A = stripScope("usr_1", "ten_a");
const B = stripScope("usr_1", "ten_b");

interface Frame {
  scope?: string;
  page?: string;
  reads: StripReads;
  setup?: { settled: boolean; active: boolean };
  /** The boot wait ran out before this render. */
  waited?: boolean;
}

/**
 * Renders the frames in order, as the provider does: the boot wait's timer closes the current
 * boot when a frame says so. `stored` is what the device kept per scope. Returns every render's
 * visit and the index of the first painted one (the first that does not hold).
 */
function replay(frames: Frame[], stored: Record<string, StoredStrip | null> = {}) {
  let visit: StripVisit | null = null;
  let closedBoot: number | null = null;
  const seen: StripVisit[] = [];
  for (const f of frames) {
    const scope = f.scope ?? A;
    if (f.waited && visit && stripWaiting(visit, closedBoot)) closedBoot = visit.boot;
    visit = nextStripVisit(visit, {
      scope,
      page: f.page ?? "/",
      pick: pickStrip(f.reads),
      setup: f.setup ?? SETUP_OUT,
      stored: stored[scope] ?? null,
      closedBoot,
    });
    seen.push(visit);
  }
  return { seen, painted: seen.findIndex((v) => !stripHolds(v)) };
}

const kinds = (seen: StripVisit[]) => seen.map((v) => v.strip.value);

describe("the severity order", () => {
  it("is ui.md's list, in ui.md's order", () => {
    const ui = readFileSync(
      new URL("../../../../../../docs/src/internal/standards/ui.md", import.meta.url),
      "utf8",
    );
    const block = ui.slice(
      ui.indexOf("<!-- strip-order:start -->"),
      ui.indexOf("<!-- strip-order:end -->"),
    );
    const listed = [...block.matchAll(/^\d+\. `([A-Za-z]+)`/gm)].map((m) => m[1]);
    assert.deepEqual(listed, [...STRIP_ORDER]);
  });

  it("the most severe true banner wins, once every more severe one has answered", () => {
    assert.deepEqual(pickStrip(reads({ sandbox: YES, sample: YES, setup: YES })), {
      settled: true,
      kind: "sandbox",
    });
    // A less severe read still out does not hold the answer back.
    assert.deepEqual(pickStrip(reads({ billing: YES, openInApp: OUT })), {
      settled: true,
      kind: "billing",
    });
    // A more severe read still out does.
    assert.equal(pickStrip(reads({ factor: OUT, sample: YES })).settled, false);
    assert.deepEqual(pickStrip(reads()), { settled: true, kind: null });
    assert.equal(pickStrip(reads({ openInApp: OUT })).settled, false);
  });
});

describe("a member's first visit on this device (nothing kept)", () => {
  it("holds behind the loading screen until the reads answer, then paints the winner", () => {
    const { seen, painted } = replay([
      { reads: ALL_OUT },
      { reads: reads({ sample: YES, setup: OUT, trial: OUT, openInApp: OUT }) },
    ]);
    assert.equal(stripHolds(seen[0]), true);
    assert.equal(painted, 1);
    assert.equal(seen[1].strip.value, "sample");
    assert.equal(seen[1].strip.final, true);
  });

  it("past the boot wait it paints with no strip; a late read never adds one (the top bar stays)", () => {
    const { seen, painted } = replay([
      { reads: ALL_OUT },
      { reads: ALL_OUT, waited: true },
      { reads: reads({ sandbox: YES }) },
      { reads: reads({ impersonation: NO, billing: YES }) },
    ]);
    assert.equal(painted, 1);
    assert.deepEqual(kinds(seen.slice(painted)), [null, null, null]);
  });
});

describe("a repeat visit (an answer kept on this device)", () => {
  const kept = { [A]: { kind: "setup", setup: true } satisfies StoredStrip };

  it("paints at once from the kept answer: no loading screen, no wait", () => {
    const { seen, painted } = replay([{ reads: ALL_OUT }], kept);
    assert.equal(painted, 0);
    assert.equal(seen[0].strip.value, "setup");
    assert.equal(seen[0].setup.value, true);
  });

  it("reads that agree change nothing: the same strip from the first paint", () => {
    const { seen } = replay(
      [
        { reads: ALL_OUT },
        { reads: reads({ setup: YES, trial: OUT, openInApp: OUT }), setup: SETUP_ON },
        { reads: reads({ setup: YES }), setup: SETUP_ON },
      ],
      kept,
    );
    assert.deepEqual(kinds(seen), ["setup", "setup", "setup"]);
    assert.equal(seen[2].strip.final, true);
  });

  it("reads that disagree inside the boot wait correct it in place (rare)", () => {
    const { seen } = replay(
      [{ reads: ALL_OUT }, { reads: reads({ sample: YES }), setup: SETUP_OFF }],
      kept,
    );
    assert.deepEqual(kinds(seen), ["setup", "sample"]);
    assert.equal(seen[1].setup.value, false);
  });

  it("a late strip read (past the boot wait) cannot change the top bar's offset", () => {
    const { seen, painted } = replay(
      [
        { reads: ALL_OUT },
        { reads: ALL_OUT, waited: true },
        { reads: reads({ billing: YES }), setup: SETUP_OFF },
        { reads: reads(), setup: SETUP_OFF },
      ],
      kept,
    );
    assert.equal(painted, 0);
    assert.deepEqual(kinds(seen), ["setup", "setup", "setup", "setup"]);
    assert.deepEqual(
      seen.map((v) => v.setup.value),
      [true, true, true, true],
    );
  });

  it("a support session in this tab wins from the first render, over the kept answer", () => {
    const { seen } = replay([{ reads: reads({ impersonation: YES }, OUT) }], kept);
    assert.equal(seen[0].strip.value, "impersonation");
  });
});

describe("later pages of the visit", () => {
  it("a new page takes the reads' answer in the same render as the page", () => {
    const { seen } = replay([
      { reads: reads({ sample: YES }) },
      { reads: reads({ sample: NO, setup: YES }), page: "/athletes" },
    ]);
    assert.deepEqual(kinds(seen), ["sample", "setup"]);
  });

  it("on the same page nothing is added or swapped, whatever the reads say later", () => {
    const { seen } = replay([
      { reads: reads() },
      { reads: reads({ sandbox: YES }) },
      { reads: reads({ factor: YES }), waited: true },
      { reads: reads({ impersonation: YES }) },
    ]);
    assert.deepEqual(kinds(seen), [null, null, null, null]);
  });

  it("a read still out on a new page keeps the last page's strip (and never holds)", () => {
    const { seen } = replay([
      { reads: reads({ trial: YES }) },
      { reads: ALL_OUT, page: "/money", waited: true },
      { reads: reads({ sandbox: YES }), page: "/money" },
    ]);
    assert.deepEqual(kinds(seen), ["trial", "trial", "trial"]);
    assert.ok(seen.every((v) => !stripHolds(v)));
  });
});

describe("an academy switch", () => {
  it("uses the target academy's kept answer at once", () => {
    const { seen } = replay(
      [
        { reads: reads({ sample: YES }) },
        { scope: B, reads: ALL_OUT },
        { scope: B, reads: reads({ sandbox: YES }), waited: true },
      ],
      { [B]: { kind: "sandbox", setup: false } },
    );
    assert.deepEqual(kinds(seen), ["sample", "sandbox", "sandbox"]);
    assert.ok(seen.every((v) => !stripHolds(v)));
  });

  it("with nothing kept for it, holds at most the boot wait (never inserts above a painted top bar)", () => {
    const { seen } = replay([
      { reads: reads({ sample: YES }) },
      { scope: B, reads: ALL_OUT },
      { scope: B, reads: ALL_OUT, waited: true },
      { scope: B, reads: reads({ setup: YES }), setup: SETUP_ON },
    ]);
    assert.equal(stripHolds(seen[1]), true);
    assert.deepEqual(kinds(seen.slice(2)), [null, null]);
    assert.equal(seen[1].boot, 1);
  });

  it("an earlier boot's wait never closes the next one", () => {
    let visit = nextStripVisit(null, {
      scope: A,
      page: "/",
      pick: pickStrip(ALL_OUT),
      setup: SETUP_OUT,
      stored: null,
      closedBoot: null,
    });
    visit = nextStripVisit(visit, {
      scope: B,
      page: "/",
      pick: pickStrip(ALL_OUT),
      setup: SETUP_OUT,
      stored: null,
      // Boot 0's timer fired after the switch.
      closedBoot: 0,
    });
    assert.equal(stripHolds(visit), true);
    assert.equal(stripWaiting(visit, 0), true);
  });
});

describe("set-up mode beside the strip", () => {
  it("a first visit decides it with the read, or as off when the wait runs out", () => {
    const answered = replay([{ reads: reads({ setup: YES }), setup: SETUP_ON }]);
    assert.equal(answered.seen[0].setup.value, true);
    const slow = replay([
      { reads: reads({ sample: YES }) },
      { reads: reads({ sample: YES }), waited: true },
      { reads: reads({ sample: YES }), setup: SETUP_ON },
    ]);
    assert.deepEqual(
      slow.seen.map((v) => v.setup.value),
      [undefined, false, false],
    );
  });

  it("a kept answer is taken at once; a new page takes the read's answer", () => {
    const { seen } = replay(
      [
        { reads: reads(), setup: SETUP_OUT },
        { reads: reads(), setup: SETUP_OUT, waited: true },
        { reads: reads(), setup: SETUP_OFF, page: "/go-live" },
      ],
      { [A]: { kind: null, setup: true } },
    );
    assert.deepEqual(
      seen.map((v) => v.setup.value),
      [true, true, false],
    );
  });

  it("returns the same visit when nothing changed (kept in React state)", () => {
    const input = {
      scope: A,
      page: "/",
      pick: pickStrip(reads()),
      setup: SETUP_OFF,
      stored: null,
      closedBoot: null,
    };
    const first = nextStripVisit(null, input);
    assert.equal(nextStripVisit(first, input), first);
    assert.equal(stripWaiting(first, null), false);
  });
});

describe("what the device keeps", () => {
  it("ids and enums only, never text; anything else is ignored", () => {
    const s = serializeStoredStrip({ kind: "sample", setup: false });
    assert.deepEqual(JSON.parse(s), { kind: "sample", setup: false });
    assert.deepEqual(parseStoredStrip(s), { kind: "sample", setup: false });
    for (const raw of [
      null,
      "",
      "{",
      "[]",
      '"x"',
      '{"kind":"banner","setup":true}',
      '{"kind":null,"setup":"yes"}',
    ])
      assert.equal(parseStoredStrip(raw), null, String(raw));
  });

  it("a support session is never painted from a kept answer", () => {
    assert.deepEqual(parseStoredStrip('{"kind":"impersonation","setup":null}'), {
      kind: null,
      setup: null,
    });
    const prev: StoredStrip = { kind: "trial", setup: false };
    assert.equal(nextStoredStrip(prev, { settled: true, kind: "impersonation" }, SETUP_OFF), prev);
  });

  it("keeps the reads' latest answer; an answer still out keeps the old one", () => {
    assert.equal(nextStoredStrip(null, { settled: false, kind: null }, SETUP_ON), null);
    assert.deepEqual(nextStoredStrip(null, { settled: true, kind: "setup" }, SETUP_ON), {
      kind: "setup",
      setup: true,
    });
    const prev: StoredStrip = { kind: "setup", setup: true };
    assert.equal(nextStoredStrip(prev, { settled: true, kind: "setup" }, SETUP_ON), prev);
    assert.deepEqual(nextStoredStrip(prev, { settled: false, kind: null }, SETUP_OFF), {
      kind: "setup",
      setup: false,
    });
    assert.deepEqual(nextStoredStrip(prev, { settled: true, kind: null }, SETUP_OUT), {
      kind: null,
      setup: true,
    });
  });
});

describe("a banner's look is decided with it (round 6: pending keeps the loaded variant)", () => {
  const look = (v: StripRead["variant"]): StripRead => ({ settled: true, show: true, variant: v });
  const looks = (seen: StripVisit[]) => seen.map((v) => [v.strip.value, v.variant.value]);

  it("the winner's look rides with the pick; another banner's look is ignored", () => {
    assert.deepEqual(pickStrip(reads({ billing: look("pastDueOther") })), {
      settled: true,
      kind: "billing",
      variant: "pastDueOther",
    });
    assert.deepEqual(pickStrip(reads({ sandbox: look("noLive"), sample: look("loading") })), {
      settled: true,
      kind: "sandbox",
      variant: "noLive",
    });
    // A look that is not the winner's own (tampered or wired wrong) is dropped, not painted.
    assert.deepEqual(pickStrip(reads({ trial: look("pastDue") })), {
      settled: true,
      kind: "trial",
    });
    assert.equal(stripVariantOf("sample", "loadingJob"), "loadingJob");
    assert.equal(stripVariantOf("sample", "live"), null);
    assert.equal(stripVariantOf("billing", null), null);
  });

  it("every look is an enum id: no two banners share one", () => {
    const all = Object.values(STRIP_VARIANTS).flat();
    assert.equal(new Set(all).size, all.length);
    for (const v of all) assert.match(v, /^[a-z][A-Za-z]*$/);
  });

  it("the device keeps the look with the banner, and reads an older answer without one", () => {
    const kept: StoredStrip = { kind: "billing", setup: false, variant: "readOnlyOther" };
    const raw = serializeStoredStrip(kept);
    assert.deepEqual(JSON.parse(raw), { kind: "billing", setup: false, variant: "readOnlyOther" });
    assert.deepEqual(parseStoredStrip(raw), kept);
    assert.deepEqual(parseStoredStrip('{"kind":"sample","setup":null}'), {
      kind: "sample",
      setup: null,
    });
    assert.deepEqual(parseStoredStrip('{"kind":"sample","setup":null,"variant":null}'), {
      kind: "sample",
      setup: null,
    });
    for (const bad of [
      '{"kind":"sample","setup":null,"variant":"noLive"}',
      '{"kind":"factor","setup":null,"variant":"loaded"}',
      '{"kind":null,"setup":null,"variant":"loaded"}',
      '{"kind":"billing","setup":null,"variant":"Lifetime discount"}',
      '{"kind":"billing","setup":null,"variant":3}',
    ])
      assert.equal(parseStoredStrip(bad), null, bad);
  });

  it("keeps the reads' latest look; a read still out keeps the old one", () => {
    const prev: StoredStrip = { kind: "sample", setup: false, variant: "loadingJob" };
    assert.equal(
      nextStoredStrip(prev, { settled: true, kind: "sample", variant: "loadingJob" }, SETUP_OFF),
      prev,
    );
    assert.deepEqual(
      nextStoredStrip(prev, { settled: true, kind: "sample", variant: "loaded" }, SETUP_OFF),
      { kind: "sample", setup: false, variant: "loaded" },
    );
    assert.equal(nextStoredStrip(prev, { settled: false, kind: null }, SETUP_OFF), prev);
    assert.deepEqual(nextStoredStrip(prev, { settled: true, kind: "factor" }, SETUP_OFF), {
      kind: "factor",
      setup: false,
    });
  });

  for (const [kind, variants] of Object.entries(STRIP_VARIANTS))
    for (const variant of variants)
      it(`${kind}/${variant}: a repeat visit paints the kept look; the reads agreeing change nothing`, () => {
        const k = STRIP_ORDER.find((x) => x === kind);
        assert.ok(k);
        const stored: StoredStrip = { kind: k, setup: false, variant };
        const over: Partial<Record<StripKind, StripRead>> = {};
        over[k] = look(variant);
        const answered = reads(over);
        const { seen, painted } = replay(
          [
            { reads: ALL_OUT, setup: SETUP_OFF },
            { reads: answered, setup: SETUP_OFF },
          ],
          { [A]: stored },
        );
        assert.equal(painted, 0, "paints at once");
        assert.deepEqual(looks(seen), [
          [k, variant],
          [k, variant],
        ]);
        assert.equal(seen[1].variant.final, true);
      });

  it("an older kept answer (no look) paints the default look until the reads decide it", () => {
    const { seen } = replay(
      [
        { reads: ALL_OUT, setup: SETUP_OFF },
        { reads: reads({ billing: look("pastDueOther") }), setup: SETUP_OFF },
      ],
      { [A]: { kind: "billing", setup: false } },
    );
    assert.deepEqual(looks(seen), [
      ["billing", null],
      ["billing", "pastDueOther"],
    ]);
  });

  it("a first visit holds, then paints the banner and its look in the same render", () => {
    const { seen, painted } = replay([
      { reads: ALL_OUT, setup: SETUP_OFF },
      { reads: reads({ sample: look("loadingJob") }), setup: SETUP_OFF },
    ]);
    assert.equal(painted, 1);
    assert.deepEqual(looks(seen)[1], ["sample", "loadingJob"]);
  });

  it("past the boot wait a late look never flips the painted one (no shift after paint)", () => {
    const { seen } = replay(
      [
        { reads: ALL_OUT, setup: SETUP_OFF },
        { reads: ALL_OUT, setup: SETUP_OFF, waited: true },
        { reads: reads({ sandbox: look("noLive") }), setup: SETUP_OFF },
      ],
      { [A]: { kind: "sandbox", setup: false, variant: "live" } },
    );
    assert.deepEqual(looks(seen), [
      ["sandbox", "live"],
      ["sandbox", "live"],
      ["sandbox", "live"],
    ]);
  });

  it("inside the boot wait the reads correct a kept look in place; a new page takes the new look", () => {
    const { seen } = replay(
      [
        { reads: ALL_OUT, setup: SETUP_OFF },
        { reads: reads({ sample: look("loaded") }), setup: SETUP_OFF },
        { reads: reads({ sample: look("loading") }), setup: SETUP_OFF },
        { reads: reads({ sample: look("loading") }), setup: SETUP_OFF, page: "/athletes" },
      ],
      { [A]: { kind: "sample", setup: false, variant: "loadingJob" } },
    );
    assert.deepEqual(looks(seen), [
      ["sample", "loadingJob"],
      ["sample", "loaded"],
      ["sample", "loaded"],
      ["sample", "loading"],
    ]);
  });

  it("returns the same visit when neither the banner nor its look changed", () => {
    const input = {
      scope: A,
      page: "/",
      pick: pickStrip(reads({ trial: look("founding") })),
      setup: SETUP_OFF,
      stored: null,
      closedBoot: null,
    };
    const first = nextStripVisit(null, input);
    assert.equal(
      nextStripVisit(first, { ...input, pick: pickStrip(reads({ trial: look("founding") })) }),
      first,
    );
  });
});
