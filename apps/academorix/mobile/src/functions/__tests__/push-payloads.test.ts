import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEEP_LINKS, deepLinkFor, NOTIFICATION_CATEGORIES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { notificationTarget } from "../deep-link.function";

/*
 * The simulated pushes the e2e workflow sends with `xcrun simctl push` (spec 050 Requirement 15,
 * row 4.33). Each one must look like what the notifications service really sends (`pushData`:
 * ids and an in-app path, nothing else) and name no child — not in its data and not in its words.
 * expo-notifications reads a remote push's custom data from the `body` key.
 */

const PUSH_DIR = join(__dirname, "../../../__tests__/maestro/push");
const JOURNEYS_DIR = join(__dirname, "../../../__tests__/maestro/journeys");

/** The keys `pushData` (services/platform/notifications/src/modules/notifications/services/core.service.ts) sends: ids only. */
const PUSH_DATA_KEYS = ["consoleLink", "deepLink", "notificationId", "persona", "tenantId"];

/** The demo world's people (services/platform/service-kit/seed/demo-world.ts): a scripted push must name none. */
const SEEDED_NAMES = [
  "Adam",
  "Layla",
  "Yousef",
  "Zain",
  "Maya",
  "Sami",
  "Sara",
  "Lina",
  "Rami",
  "Hessa",
  "Mansoori",
  "Rahman",
  "Saab",
  "Park",
];

interface ApnsPayload {
  "Simulator Target Bundle": string;
  aps: { alert: { title: string; body: string }; sound?: string };
  body: Record<string, string | null>;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function readPayload(file: string): ApnsPayload {
  const raw: unknown = JSON.parse(readFileSync(join(PUSH_DIR, file), "utf8"));
  if (!isRecord(raw) || !isRecord(raw.aps) || !isRecord(raw.aps.alert) || !isRecord(raw.body))
    throw new Error(`${file}: not an APNs payload with aps.alert and body`);
  const { title, body } = raw.aps.alert;
  const bundle = raw["Simulator Target Bundle"];
  if (typeof title !== "string" || typeof body !== "string" || typeof bundle !== "string")
    throw new Error(`${file}: alert title / body or target bundle missing`);
  const data: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(raw.body)) {
    if (typeof v !== "string" && v !== null) throw new Error(`${file}: body.${k} is not a string`);
    data[k] = v;
  }
  return { "Simulator Target Bundle": bundle, aps: { alert: { title, body } }, body: data };
}

const payloads = readdirSync(PUSH_DIR).filter((f) => f.endsWith(".apns"));

/** Where each payload must land, as the flow that taps it asserts. */
const EXPECTED: Record<string, string> = {
  "schedule-changed.apns": "/family/schedule",
  "offsite-link.apns": "/notifications",
};

describe("simulated push payloads (.maestro/push)", () => {
  it("every payload has a flow expectation, and every expectation a payload", () => {
    expect(payloads.sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it.each(payloads)("%s carries the pushData keys only (ids and a path)", (file) => {
    const p = readPayload(file);
    expect(Object.keys(p.body).sort()).toEqual(PUSH_DATA_KEYS);
    expect(p.body.notificationId).toMatch(/^ntf_[A-Za-z0-9]+$/);
  });

  it.each(payloads)("%s names no child, in its data or its words", (file) => {
    const p = readPayload(file);
    const text = [p.aps.alert.title, p.aps.alert.body, ...Object.values(p.body)].join(" ");
    for (const name of SEEDED_NAMES) expect(text).not.toMatch(new RegExp(`\\b${name}\\b`, "i"));
    expect(text).not.toMatch(/\{\{|athlete|child'?s name/i);
  });

  it.each(payloads)("%s targets the bundle the e2e Release build installs", (file) => {
    expect(readPayload(file)["Simulator Target Bundle"]).toBe("app.academorix.mobile");
  });

  it.each(payloads)("%s opens the screen its flow expects", (file) => {
    expect(notificationTarget(readPayload(file).body).path).toBe(EXPECTED[file]);
  });

  it("each tap flow waits for the alert title of the payload the workflow sends before it", () => {
    const flows: Record<string, string> = {
      "push-tap.yaml": "schedule-changed.apns",
      "push-tap-offsite.yaml": "offsite-link.apns",
    };
    for (const [flow, file] of Object.entries(flows)) {
      const yaml = readFileSync(join(JOURNEYS_DIR, flow), "utf8");
      expect(yaml).toContain(`apps/academorix/mobile/__tests__/maestro/push/${file}`);
      expect(yaml).toContain(`visible: "${readPayload(file).aps.alert.title}"`);
      expect(yaml).toMatch(/^tags: \[push\]$/m);
    }
  });
});

/** A notice's `data` full of the names a producer may carry for its email or inbox copy. */
const NAMED_DATA = {
  athleteName: "Layla Mansoori",
  athleteFirstName: "Layla",
  childName: "Layla",
  firstName: "Layla",
  lastName: "Mansoori",
  name: "Layla Mansoori",
  displayName: "Layla Mansoori",
  guardianName: "Sara Mansoori",
  pickupBy: "Sara Mansoori",
  eventId: "evt_1",
  athleteId: "ath_1",
  invoiceId: "inv_1",
  teamId: "tem_1",
  fixtureId: "fix_1",
  incidentId: "inc_1",
  threadId: "thr_1",
};

describe("push deepLink paths (every notice kind)", () => {
  const kinds = Object.keys(DEEP_LINKS);

  it("covers the notice kinds that link anywhere", () => {
    expect(kinds.length).toBeGreaterThan(20);
  });

  it.each(kinds)("%s: the in-app path names no one, even when the notice data does", (key) => {
    const [name = "", kind = ""] = key.split(".");
    const category = NOTIFICATION_CATEGORIES.find((c) => c === name);
    if (!category) throw new Error(`${key}: not a notification category`);
    const mobile = deepLinkFor({ category, kind, data: NAMED_DATA })?.mobile ?? "/notifications";
    expect(mobile).not.toMatch(/Layla|Mansoori|Sara/i);
    // An in-app path the app follows as it is (never off-site, never the inbox fallback).
    expect(mobile).toMatch(/^\/(?!\/)/);
    expect(notificationTarget({ deepLink: mobile }).path).toBe(mobile);
  });
});
