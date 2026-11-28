import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { contrastRatio, parseColor, SEMANTIC_TOKENS_BY_MODE, toOklch } from "@academorix/theming";

import {
  AA_LARGE,
  AA_TEXT,
  READABLE_IDS,
  meetsAA,
  readableChecks,
  readableSummary,
  roleState,
  wcagRatio,
} from "./readable-model";

const NO_LOGO = { light: null, dark: null };
const check = (id: string, input: Parameters<typeof readableChecks>[0]) => {
  const c = readableChecks(input).find((x) => x.id === id);
  assert.ok(c, `has the ${id} check`);
  return c;
};

describe("wcagRatio, known pairs", () => {
  it("black on white is 21:1 and a colour on itself is 1:1", () => {
    assert.equal(wcagRatio("#000000", "#ffffff"), 21);
    assert.equal(wcagRatio("#ffffff", "#000000"), 21);
    assert.equal(wcagRatio("#0e7c66", "#0e7c66"), 1);
  });

  it("matches the published WCAG greys on white", () => {
    // #767676 is the lightest grey that passes 4.5:1 on white; #777777 just misses it.
    assert.equal(wcagRatio("#767676", "#ffffff"), 4.54);
    assert.equal(wcagRatio("#777777", "#ffffff"), 4.48);
    // #949494 is the classic 3:1 grey for large text.
    assert.equal(wcagRatio("#949494", "#ffffff"), 3.03);
  });

  it("reads oklch as well as hex, and refuses nonsense", () => {
    assert.equal(wcagRatio("oklch(1 0 0)", "#000"), 21);
    assert.equal(wcagRatio("not a colour", "#fff"), null);
  });
});

describe("meetsAA", () => {
  it("needs 4.5:1 for text and 3:1 for large text", () => {
    assert.equal(AA_TEXT, 4.5);
    assert.equal(AA_LARGE, 3);
    assert.equal(meetsAA(4.54, "text"), true);
    assert.equal(meetsAA(4.48, "text"), false);
    assert.equal(meetsAA(4.48, "large"), true);
    assert.equal(meetsAA(3.03, "large"), true);
    assert.equal(meetsAA(2.99, "large"), false);
  });
});

describe("readableChecks", () => {
  it("returns the six checks in the board's order", () => {
    const ids = readableChecks({ primary: "#0f2f4a", accent: "#3399cc", logo: NO_LOGO }).map(
      (c) => c.id,
    );
    assert.deepEqual(ids, READABLE_IDS);
  });

  it("passes everything on the Academorix colours (nothing chosen)", () => {
    const checks = readableChecks({ primary: null, accent: null, logo: NO_LOGO });
    assert.ok(checks.every((c) => c.state === "passes"));
    assert.deepEqual(readableSummary(checks), { total: 6, toCheck: 0 });
  });

  it("deep blue main colour: white name text passes as chosen; the sky accent's buttons take dark words", () => {
    const input = { primary: "#0f2f4a", accent: "#3399cc", logo: NO_LOGO };
    const name = check("name", input);
    assert.equal(name.state, "passes");
    assert.equal(name.reason, "white");
    assert.ok((name.ratio ?? 0) >= AA_TEXT);
    // Colour roles: buttons wear the accent, never the main colour (board BrandStudio).
    const buttons = check("buttons", input);
    assert.equal(buttons.state, "passes");
    assert.equal(buttons.reason, "dark");
    assert.ok((buttons.ratio ?? 0) >= AA_TEXT);
  });

  it("each check names the colour role it reads", () => {
    const roles = Object.fromEntries(
      readableChecks({ primary: "#0f2f4a", accent: "#3399cc", logo: NO_LOGO }).map((c) => [
        c.id,
        c.role,
      ]),
    );
    assert.deepEqual(roles, {
      name: "main",
      buttons: "accent",
      link: "accent",
      dark: "accent",
      status: null,
      crest: null,
    });
  });

  it("buttons read the accent in light and dark, and a deep main colour never changes them", () => {
    const a = check("buttons", { primary: "#0f2f4a", accent: "#0b3d5c", logo: NO_LOGO });
    const b = check("buttons", { primary: "#9ad0f5", accent: "#0b3d5c", logo: NO_LOGO });
    assert.deepEqual(a, b);
    assert.equal(a.reason, "white");
    assert.ok((a.ratio ?? 0) >= AA_TEXT, "the lower of the two modes still holds 4.5:1");
  });

  it("with no accent, the main colour stands in for the accent's checks", () => {
    const own = check("link", { primary: "#3399cc", accent: null, logo: NO_LOGO });
    const chosen = check("link", { primary: null, accent: "#3399cc", logo: NO_LOGO });
    assert.deepEqual(own, chosen);
  });

  it("a light main colour gets the dark ink on buttons and a deepened band behind the name", () => {
    const input = { primary: "#9ad0f5", accent: null, logo: NO_LOGO };
    const buttons = check("buttons", input);
    assert.equal(buttons.reason, "dark");
    assert.ok((buttons.ratio ?? 0) >= AA_TEXT);
    const name = check("name", input);
    assert.equal(name.state, "fixed");
    assert.equal(name.reason, "darkened");
    assert.ok(name.to && name.from && name.to !== name.from);
    const band = parseColor(name.to);
    assert.ok(band);
    assert.ok(
      contrastRatio({ l: 1, c: 0, h: 0, alpha: 1 }, { ...band, alpha: 1 }) >= AA_TEXT - 0.01,
    );
  });

  it("sky blue accent: a deeper shade for links on white, measured at 4.5:1 or more", () => {
    const link = check("link", { primary: "#0f2f4a", accent: "#3399cc", logo: NO_LOGO });
    assert.equal(link.state, "fixed");
    assert.equal(link.reason, "deeper");
    assert.equal(link.from, "#3399cc");
    assert.ok(link.to && link.to !== link.from);
    assert.ok((link.ratio ?? 0) >= AA_TEXT);
  });

  it("a dark accent is kept on white and lifted on the dark page", () => {
    const input = { primary: "#0f2f4a", accent: "#0b3d5c", logo: NO_LOGO };
    const link = check("link", input);
    assert.equal(link.state, "passes");
    assert.equal(link.reason, "asIs");
    const dark = check("dark", input);
    assert.equal(dark.state, "fixed");
    assert.equal(dark.reason, "lifted");
    const page = toOklch(SEMANTIC_TOKENS_BY_MODE.dark.background ?? "oklch(0 0 0)");
    const lifted = parseColor(dark.to ?? "");
    assert.ok(lifted);
    assert.ok(contrastRatio({ ...lifted, alpha: 1 }, page, page) >= AA_LARGE - 0.01);
  });

  it("a bright accent stands out on the dark page as it is", () => {
    const dark = check("dark", { primary: null, accent: "#7fd0ff", logo: NO_LOGO });
    assert.equal(dark.state, "passes");
    assert.equal(dark.reason, "asIs");
    assert.equal(dark.min, AA_LARGE);
  });

  it("a red brand moves the danger colour; a blue one moves nothing", () => {
    const red = check("status", { primary: "#d0302a", accent: null, logo: NO_LOGO });
    assert.equal(red.state, "fixed");
    assert.ok(red.statuses?.includes("danger"));
    const blue = check("status", { primary: "#0f2f4a", accent: "#3399cc", logo: NO_LOGO });
    assert.equal(blue.state, "passes");
    assert.equal(blue.reason, "apart");
  });

  it("the crest on dark: its own dark version, the pale plate, or none yet", () => {
    assert.equal(
      check("crest", { primary: null, accent: null, logo: { light: "fil_a", dark: "fil_b" } })
        .reason,
      "dark",
    );
    assert.equal(
      check("crest", { primary: null, accent: null, logo: { light: "fil_a", dark: null } }).reason,
      "plate",
    );
    assert.equal(check("crest", { primary: null, accent: null, logo: NO_LOGO }).reason, "none");
  });

  it("an unreadable colour counts as not chosen", () => {
    const checks = readableChecks({ primary: "nope", accent: "also nope", logo: NO_LOGO });
    assert.ok(checks.every((c) => c.state === "passes"));
  });
});

describe("roleState (the readable line under each colour)", () => {
  it("deep blue main passes; the sky accent was fixed for links and the dark page", () => {
    const checks = readableChecks({ primary: "#0f2f4a", accent: "#3399cc", logo: NO_LOGO });
    assert.equal(roleState(checks, "main"), "passes");
    assert.equal(roleState(checks, "accent"), "fixed");
  });

  it("a pale main colour is fixed (a deeper band), whatever the accent", () => {
    const checks = readableChecks({ primary: "#fde047", accent: "#0b3d5c", logo: NO_LOGO });
    assert.equal(roleState(checks, "main"), "fixed");
  });

  it("a moved status colour does not count against either colour", () => {
    const checks = readableChecks({ primary: "#0f2f4a", accent: "#d0302a", logo: NO_LOGO });
    assert.equal(checks.find((c) => c.id === "status")?.state, "fixed");
    assert.equal(roleState(checks, "main"), "passes");
  });

  it("nothing chosen passes for both", () => {
    const checks = readableChecks({ primary: null, accent: null, logo: NO_LOGO });
    assert.equal(roleState(checks, "main"), "passes");
    assert.equal(roleState(checks, "accent"), "passes");
  });
});
