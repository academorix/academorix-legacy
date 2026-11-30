import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { readSource, tagProps } from "../contract";

/*
 * F40 (HIGH RISK verdicts, 18 Nov 2026). Offline detection is not wired yet (src/functions/connectivity.function.ts); when it
 * is, `useIsOnline()` is a guess. An action that protects a child must never be refused on that guess:
 * releasing a child at pickup, raising a concern or an incident, moving a session's stages, and the
 * emergency answers are always tried. A hint line may say the phone looks offline; the button stays
 * pressable and the request is sent, and a failure shows the normal failure message.
 *
 * Money screens are not in this list: they keep their own offline rules.
 */
const PROTECTIVE = [
  "src/app/safety/verify/[eventId].tsx",
  "src/app/staff/(desk)/pickup.tsx",
  "src/app/safety/concern.tsx",
  "src/app/safety/report-incident.tsx",
  "src/app/safety/session/[eventId].tsx",
  "src/app/safety/roll-call/[id].tsx",
  "src/app/safety/alerts.tsx",
  "src/components/safety/emergency-alert-card.tsx",
  "src/components/messages/report-panel.tsx",
  "src/app/safety/incident/[id].tsx",
] as const;

/** Each protective action's submit button (the one that sends it), by test id or component. */
const SUBMITS: Record<string, string[]> = {
  "src/app/safety/verify/[eventId].tsx": [
    "verifyPickup.verify",
    "verifyPickup.scan",
    "verifyPickup.release",
    "verifyPickup.block",
  ],
  "src/app/staff/(desk)/pickup.tsx": ["desk.pickup.verify", "desk.pickup.scan"],
  "src/app/safety/concern.tsx": ["StepFooter"],
  "src/app/safety/report-incident.tsx": ["StepFooter"],
  "src/components/messages/report-panel.tsx": ["messagesThread.report.send"],
  // The guardian's sign-off and query and the coach's return-to-play step (X7): the server answers.
  "src/app/safety/incident/[id].tsx": [
    "incident.signOff",
    "incident.query.send",
    "incident.advanceRtp",
  ],
};

/** Any `isDisabled` / `disabled` prop value that reads the connection. */
const DISABLED_BY_ONLINE =
  /\b(?:isDisabled|disabled)\s*=\s*\{[^}]*(?:!\s*online\b|online\s*===\s*false|!\s*isOnline\b|!\s*useIsOnline\b)/;

describe("protective safety actions are never refused on an offline guess", () => {
  for (const f of PROTECTIVE) {
    const src = readSource(f);

    it(`${f}: no button is disabled by the connection`, () => {
      expect(src).not.toMatch(DISABLED_BY_ONLINE);
    });

    it(`${f}: no early return or busy flag is built from the connection`, () => {
      // `if (!online) return ...`, `busy = ... || !online`, `const x = !online && ...`.
      expect(src).not.toMatch(/if\s*\(\s*!\s*online\s*\)\s*(?:return|\{\s*return)/);
      expect(src).not.toMatch(/(?:busy|blocked|disabled|off)\s*=\s*[^;\n]*!\s*online\b/);
      expect(src).not.toMatch(/online\s*&&[^;\n]*\bisDisabled\b/);
    });

    it(`${f}: the offline hint, when there is one, is the 'still tried' line`, () => {
      // The "This needs a connection. Reconnect to continue." line promises a refusal: not here.
      expect(src).not.toMatch(/mobile\.offline\.needsConnection/);
    });
  }

  for (const [f, ids] of Object.entries(SUBMITS))
    for (const id of ids)
      it(`${f}: ${id} does not read the connection`, () => {
        const src = readSource(f);
        const tags =
          id === "StepFooter"
            ? tagProps(src, "StepFooter")
            : tagProps(src, "Button").filter((t) => t.props.includes(`"${id}"`));
        expect(tags.length).toBeGreaterThan(0);
        for (const t of tags) expect(t.props).not.toMatch(/\bonline\b/);
      });

  it("the emergency alert answers never read the connection at all", () => {
    const src = readSource("src/components/safety/emergency-alert-card.tsx");
    expect(src).not.toMatch(/\buseIsOnline\b/);
  });

  it("the desk pickup keeps the academy's written instruction as a notice, above the form", () => {
    const src = readSource("src/app/staff/(desk)/pickup.tsx");
    expect(src).toMatch(/desk\.pickup\.fallback/);
    // It sits inside the form screen, not in place of it.
    expect(src).toMatch(/<FormScreen[^>]*>\s*\{offlineNotice\}/);
  });
});

describe("safety writes are always tried (F40 check condition)", () => {
  it("useSafetyWrite uses networkMode always, so a wired connection state never pauses a protective write", () => {
    const src = readFileSync(
      resolve(
        __dirname,
        "..",
        "..",
        "..",
        "..",
        "..",
        "..",
        "..",
        "packages",
        "academorix",
        "api",
        "src",
        "core",
        "react",
        "safety.tsx",
      ),
      "utf8",
    );
    const body = src.slice(src.indexOf("function useSafetyWrite"));
    expect(body.slice(0, body.indexOf("onSettled"))).toContain('networkMode: "always"');
  });
});
