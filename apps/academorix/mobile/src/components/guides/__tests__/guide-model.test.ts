import { describe, expect, it } from "vitest";

import { guideReducer, startGuide, type MobileGuideStep } from "../guide-model";

/* Mobile guide player rules: route changes, waiting for an anchor, press steps (plan §15). */

const steps: MobileGuideStep[] = [
  { kind: "navigate", pathname: "/tours", title: "Go to Tours" },
  { kind: "spotlight", pathname: "/tours", anchor: "tours.welcome", title: "Welcome" },
  { kind: "wait_for_action", pathname: "/tours", anchor: "tours.list", title: "Press a tour" },
];

describe("mobile guide player", () => {
  it("waits for the route, then the anchor", () => {
    let s = startGuide(steps, "/settings");
    expect(s.phase).toBe("route");
    s = guideReducer(steps, s, { type: "routeReady" }, "/tours");
    s = guideReducer(steps, s, { type: "next" }, "/tours");
    expect(s).toEqual({ index: 1, phase: "anchor", ended: null });
    expect(guideReducer(steps, s, { type: "anchorMissing" }, "/tours")).toMatchObject({
      phase: "shown",
      missing: true,
    });
  });

  it("a press step goes on only on the person's press; Later ends the guide", () => {
    const s = { index: 2, phase: "shown" as const, ended: null };
    expect(guideReducer(steps, s, { type: "next" }, "/tours")).toBe(s);
    expect(guideReducer(steps, s, { type: "anchorPressed" }, "/tours").ended).toBe("done");
    expect(guideReducer(steps, s, { type: "later" }, "/tours").ended).toBe("later");
  });
});
