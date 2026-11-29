import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { OPENING_PACE, openingSchedule } from "./opening-audio";
import {
  WEB_OPENING_HOLD_MS,
  WELCOME_CAP_MS,
  WELCOME_STORY_ID,
  WELCOME_VERSION,
  atHome,
  clearLinkEntry,
  isLinkEntry,
  noteLinkEntry,
  welcomeDecision,
  welcomeEvent,
  welcomeOutcome,
  welcomeSeen,
  type MarkerStorage,
  type WelcomeInput,
} from "./web-welcome-model";

/* ACA-2835: when the web console's first-open welcome plays, and what it records and sends. */

const base: WelcomeInput = {
  desktop: false,
  supportSession: false,
  stationOnDevice: false,
  path: "/",
  search: "",
  linkEntry: false,
  seen: false,
  autoplay: true,
};
const decide = (over: Partial<WelcomeInput>) => welcomeDecision({ ...base, ...over });

function memory(): MarkerStorage & { size(): number } {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    size: () => m.size,
  };
}

describe("once per member", () => {
  it("plays on the member's first open of the console's home", () => {
    assert.equal(decide({}), "play");
    assert.equal(decide({ search: "?welcome=1" }), "play", "the sign-up's own marker is home");
  });

  it("never again once recorded, whether it was watched, skipped or passed by a link", () => {
    for (const outcome of ["completed", "skipped"] as const) {
      const seen = { [WELCOME_STORY_ID]: { version: WELCOME_VERSION, outcome, at: "x" } };
      assert.equal(welcomeSeen(seen), true);
      assert.equal(decide({ seen: welcomeSeen(seen) }), "none");
    }
    assert.equal(welcomeSeen({}), false);
    assert.equal(welcomeSeen({ "other.story": { version: 3 } }), false);
  });

  it("waits for the member's settings instead of guessing", () => {
    assert.equal(decide({ seen: null }), "wait");
  });

  it("records how it ended: to the end is completed, anything else skipped", () => {
    assert.equal(welcomeOutcome("end"), "completed");
    for (const how of ["skip", "key", "pointer", "link"] as const)
      assert.equal(welcomeOutcome(how), "skipped");
  });

  it("respects the member's 'Play tours automatically' off, and records nothing then", () => {
    assert.equal(decide({ autoplay: false }), "none");
  });
});

describe("a link always wins", () => {
  it("an invite, a handoff, a connector or the desktop sign-in is a link", () => {
    for (const path of [
      "/i/abc123",
      "/invite/accept",
      "/handoff",
      "/connect/footbar",
      "/desktop/authorize",
    ])
      assert.equal(isLinkEntry(path, ""), true, path);
  });

  it("a sign-in with a destination, or a token or invite in the query, is a link", () => {
    assert.equal(isLinkEntry("/sign-in", "?next=%2Fpeople%2Fathletes"), true);
    assert.equal(isLinkEntry("/sign-in", "?token=t"), true);
    assert.equal(isLinkEntry("/sign-up", "?invite=1"), true);
    assert.equal(isLinkEntry("/sign-in", "?next=%2F"), false, "home is no destination");
    assert.equal(isLinkEntry("/sign-in", ""), false);
    assert.equal(isLinkEntry("/", ""), false);
  });

  it("any address but home is a deep link: no opening, recorded as skipped", () => {
    assert.equal(decide({ path: "/people/athletes/ath_1" }), "mark");
    assert.equal(decide({ path: "/", search: "?invoice=inv_1" }), "mark");
    assert.equal(decide({ linkEntry: true }), "mark");
    assert.equal(decide({ linkEntry: true, autoplay: false }), "mark");
    assert.equal(atHome("/", ""), true);
    assert.equal(atHome("/", "?welcome=1"), true);
    assert.equal(atHome("/schedule", ""), false);
  });

  it("an invite's acceptance reloads at home and is still a link, once", () => {
    const tab = memory();
    assert.equal(noteLinkEntry(tab, "/invite/accept", ""), true);
    // The acceptance reloads the console at its home: the marker carries it over.
    assert.equal(noteLinkEntry(tab, "/", ""), true);
    clearLinkEntry(tab);
    assert.equal(noteLinkEntry(tab, "/", ""), false);
    assert.equal(tab.size(), 0, "a flag only, gone once decided");
  });

  it("with storage blocked, the address alone decides", () => {
    const blocked: MarkerStorage = {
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
    assert.equal(noteLinkEntry(blocked, "/i/x", ""), true);
    assert.equal(noteLinkEntry(blocked, "/", ""), false);
    assert.equal(noteLinkEntry(null, "/", ""), false);
    assert.doesNotThrow(() => clearLinkEntry(blocked));
  });
});

describe("never on shared or special surfaces", () => {
  it("not in the desktop app, a support session or with a station open on this device", () => {
    assert.equal(decide({ desktop: true }), "none");
    assert.equal(decide({ supportSession: true }), "none");
    assert.equal(decide({ stationOnDevice: true }), "none");
  });

  it("not on the check-in station, the reception desk, the venue wall or the operator page", () => {
    for (const path of [
      "/front-desk/kiosk",
      "/front-desk",
      "/front-desk/visitors",
      "/venue/wall",
      "/operator",
    ])
      assert.equal(decide({ path }), "none", path);
    assert.equal(decide({ path: "/venue" }), "mark", "the venue page is an ordinary deep link");
  });

  it("records nothing there, so the member still gets it on their own first open", () => {
    // Even unseen and from a link: "none", never "mark".
    assert.equal(decide({ supportSession: true, linkEntry: true }), "none");
    assert.equal(decide({ path: "/operator", seen: null }), "none");
  });
});

describe("three seconds at most", () => {
  it("the web opening, with all its pictograms, ends inside the cap with room to load", () => {
    const source = readFileSync(
      new URL("../components/onboarding/opening.tsx", import.meta.url),
      "utf8",
    );
    const sports = source.match(/^\s*"sport-[a-z-]+",$/gm) ?? [];
    assert.equal(sports.length, 10);
    const schedule = openingSchedule(sports.length, {
      ...OPENING_PACE,
      holdMs: WEB_OPENING_HOLD_MS,
    });
    assert.ok(schedule.end * 1000 <= WELCOME_CAP_MS - 150, `ends at ${schedule.end}s`);
    // Same picture as the desktop: the cuts, the gather and the landing are unchanged.
    const desktop = openingSchedule(sports.length);
    assert.deepEqual(schedule.cuts, desktop.cuts);
    assert.equal(schedule.landing, desktop.landing);
    assert.equal(WELCOME_CAP_MS, 3000);
  });

  it("the gate caps it from the moment it covers the console", () => {
    const gate = readFileSync(
      new URL("../components/onboarding/web-welcome-gate.tsx", import.meta.url),
      "utf8",
    );
    assert.match(gate, /setTimeout\(\(\) => finish\("end"\), WELCOME_CAP_MS\)/);
  });
});

describe("analytics: catalogued props only", () => {
  it("welcome_seen when it played to its end", () => {
    assert.deepEqual(welcomeEvent("end", 2843.6, false), {
      name: "welcome_seen",
      props: { surface: "console", reduced_motion: false, ms: 2844 },
    });
    assert.deepEqual(welcomeEvent("end", 1500, true).props, {
      surface: "console",
      reduced_motion: true,
      ms: 1500,
    });
  });

  it("welcome_skipped with how, and a link at 0 ms", () => {
    assert.deepEqual(welcomeEvent("skip", 812.2, false), {
      name: "welcome_skipped",
      props: { surface: "console", method: "skip", ms: 812 },
    });
    assert.deepEqual(welcomeEvent("link", 0, false).props, {
      surface: "console",
      method: "link",
      ms: 0,
    });
    assert.equal(welcomeEvent("key", -5, false).props.ms, 0);
  });

  it("both events are in the catalogue with exactly these props", () => {
    const events = readFileSync(
      new URL("../../../../packages/figentra/analytics/src/core/events.ts", import.meta.url),
      "utf8",
    );
    assert.match(
      events,
      /welcome_seen: \{\s*surface: p\.enum\(\["console", "mobile", "desktop"\]\),\s*reduced_motion: p\.boolean\(\),\s*ms: p\.number\(\),\s*\}/,
    );
    assert.match(
      events,
      /welcome_skipped: \{\s*surface: p\.enum\(\["console", "mobile", "desktop"\]\),\s*method: p\.enum\(\["skip", "key", "pointer", "link"\]\),\s*ms: p\.number\(\),\s*\}/,
    );
  });
});

describe("Skip is accessible", () => {
  const view = readFileSync(
    new URL("../components/onboarding/web-welcome.tsx", import.meta.url),
    "utf8",
  );

  it("a named modal dialog: a screen reader hears 'Welcome to Academorix'", () => {
    assert.match(view, /role="dialog"/);
    assert.match(view, /aria-modal="true"/);
    assert.match(view, /aria-labelledby="web-welcome-title"/);
    assert.match(view, /id="web-welcome-title"[^>]*>\s*\{t\("console\.opening\.title"\)\}/);
    const en = JSON.parse(
      readFileSync(
        new URL("../../../../packages/figentra/i18n/locales/en.json", import.meta.url),
        "utf8",
      ),
    );
    assert.equal(en["console.opening.title"], "Welcome to Academorix");
    assert.equal(en["console.opening.skip"], "Skip");
  });

  it("Skip is a real button, the first focus, before the opening", () => {
    const skip = view.search(/<Button\s+autoFocus\b/);
    assert.ok(skip > 0, "Skip takes the focus when the welcome opens");
    assert.ok(skip < view.indexOf("<Opening"), "Skip comes first in the reading order");
    assert.match(view, /onPress=\{\(\) => onDone\("skip"\)\}/);
  });
});
