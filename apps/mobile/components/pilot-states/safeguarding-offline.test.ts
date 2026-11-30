import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { readSource, tagProps } from "./contract";

/*
 * F40 (HIGH RISK verdicts, 18 Nov 2026). Offline detection is not wired yet (lib/connectivity.ts); when it
 * is, `useIsOnline()` is a guess. An action that protects a child must never be refused on that guess:
 * releasing a child at pickup, raising a concern or an incident, moving a session's stages, and the
 * emergency answers are always tried. A hint line may say the phone looks offline; the button stays
 * pressable and the request is sent, and a failure shows the normal failure message.
 *
 * Money screens are not in this list: they keep their own offline rules.
 */
const PROTECTIVE = [
  "app/safety/verify/[eventId].tsx",
  "app/staff/(desk)/pickup.tsx",
  "app/safety/concern.tsx",
  "app/safety/report-incident.tsx",
  "app/safety/session/[eventId].tsx",
  "app/safety/roll-call/[id].tsx",
  "app/safety/alerts.tsx",
  "components/safety/emergency-alert-card.tsx",
  "components/messages/report-panel.tsx",
  "app/safety/incident/[id].tsx",
] as const;

/** Each protective action's submit button (the one that sends it), by test id or component. */
const SUBMITS: Record<string, string[]> = {
  "app/safety/verify/[eventId].tsx": [
    "verifyPickup.verify",
    "verifyPickup.scan",
    "verifyPickup.release",
    "verifyPickup.block",
  ],
  "app/staff/(desk)/pickup.tsx": ["desk.pickup.verify", "desk.pickup.scan"],
  "app/safety/concern.tsx": ["StepFooter"],
  "app/safety/report-incident.tsx": ["StepFooter"],
  "components/messages/report-panel.tsx": ["messagesThread.report.send"],
  // The guardian's sign-off and query and the coach's return-to-play step (X7): the server answers.
  "app/safety/incident/[id].tsx": [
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
    const src = readSource("components/safety/emergency-alert-card.tsx");
    expect(src).not.toMatch(/\buseIsOnline\b/);
  });

  it("the desk pickup keeps the academy's written instruction as a notice, above the form", () => {
    const src = readSource("app/staff/(desk)/pickup.tsx");
    expect(src).toMatch(/desk\.pickup\.fallback/);
    // It sits inside the form screen, not in place of it.
    expect(src).toMatch(/<FormScreen[^>]*>\s*\{offlineNotice\}/);
  });
});

/*
 * ACA-183 moved the safety writes to generated hooks: `useSafetyWrite` is gone, and each write in
 * packages/academorix/api/src/react/safety.tsx now hands the generated write one shared option,
 * `always` ({ networkMode: "always" }), which `useEndpointMutation` applies with the library retry
 * off. The family consent writes stay hand-written on `useIdempotentWrite`, with the same mode.
 */
const apiReact = (file: string) =>
  readFileSync(resolve(__dirname, "../../../../packages/academorix/api/src/react", file), "utf8");

/** The writes `useSafetyWrite` wrapped before ACA-183: every one still always tried. */
const SAFETY_WRITES = [
  "SavePickupPerson",
  "RevokePickupPerson",
  "IssuePickupCode",
  "CancelPickupCode",
  "SetConsent",
  "UpdateMedicalCard",
  "PostponeMedicalCardPrompt",
  "SignOffIncident",
  "AcknowledgeEmergency",
  "AdvanceSession",
  "VerifyPickup",
  "ReportIncident",
  "AdvanceRtp",
  "RaiseConcern",
  "UpdateSafeguardingCase",
  "SaveCredential",
  "SaveRatioRules",
  "SavePickupPolicy",
  "SaveAutonomyPolicy",
  "RecordRtpClearance",
  "SendEmergencyBroadcast",
  "CloseEmergencyBroadcast",
  "ConfirmEmergencyReached",
  "ResendEmergencyBroadcast",
  "DiscardEmergencyBroadcast",
];

describe("safety writes are always tried (F40 check condition)", () => {
  it("useSafetyWrite uses networkMode always, so a wired connection state never pauses a protective write", () => {
    const src = apiReact("safety.tsx");
    // The one option every generated safety write takes.
    expect(src).toContain('const always: EndpointMutationOptions = { networkMode: "always" };');
    for (const name of SAFETY_WRITES)
      expect(src).toContain(`export const use${name} = () => use${name}Mutation(always);`);
    // No safety write is generated without it.
    const generatedWrites = [...src.matchAll(/=>\s*use\w+Mutation\(([^)]*)\)/g)];
    expect(generatedWrites.length).toBeGreaterThanOrEqual(SAFETY_WRITES.length);
    for (const m of generatedWrites) expect(m[1]).toBe("always");
    // The family consent writes, still hand-written, keep the same mode.
    const consent = src.slice(src.indexOf("function useFamilyConsentWrite"));
    expect(consent.slice(0, consent.indexOf("onSettled"))).toContain('networkMode: "always"');
  });

  it("a generated write given networkMode applies it with the library retry off", () => {
    const src = apiReact("endpoint-hooks.ts");
    const body = src.slice(src.indexOf("export function useEndpointMutation"));
    expect(body.slice(0, body.indexOf("onSettled"))).toContain(
      "...(networkMode ? { networkMode, retry: false } : {}),",
    );
  });
});
