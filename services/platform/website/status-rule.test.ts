import { ADD_ONS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  ADD_ON_CHIPS,
  OWNER_LIVE_OVERRIDES,
  codeCeiling,
  noteProblem,
  staleOverrides,
  statusRefusal,
} from "./status-rule";

/** The sixteen add-on pages (apps/web `ADDON_SLUGS`); Workforce was Operations. */
const ADD_ON_PAGES = [
  "own-domain",
  "white-label",
  "email-sender",
  "whatsapp-number",
  "sms-sender",
  "store-app",
  "video-analysis",
  "payroll-wps",
  "e-signatures",
  "developer-api",
  "live-streaming",
  "ads-connector",
  "background-check",
  "showcase-studio",
  "shop",
  "workforce",
];

describe("status chips against the product code", () => {
  it("a chip that stands for an add-on that is not on sale can only be Coming", () => {
    // The owner's explicit overrides are tested below; the ceiling is about the rest.
    const rest = Object.entries(ADD_ON_CHIPS).filter(([key]) => !(key in OWNER_LIVE_OVERRIDES));
    const isNotBuilt = (id: (typeof ADD_ON_CHIPS)[string]) =>
      ADD_ONS[id].launchState === "soon" || ADD_ONS[id].launchState === "after_launch";
    for (const [key, id] of rest) expect(codeCeiling(key)).toBe(isNotBuilt(id) ? "coming" : null);
    for (const [key] of rest.filter(([, id]) => isNotBuilt(id))) {
      expect(statusRefusal(key, "live")).toContain("not built");
      expect(statusRefusal(key, "beta_invite")).not.toBeNull();
      expect(statusRefusal(key, "coming")).toBeNull();
    }
    // Every add-on chip is day one today (owner, 2026-11-16), so each is an override and none has a
    // ceiling; the rule above still applies to any chip added to ADD_ON_CHIPS without an override.
    expect(Object.keys(ADD_ON_CHIPS).filter((k) => codeCeiling(k) === "coming")).toEqual(
      Object.keys(ADD_ON_CHIPS).filter(
        (k) => !(k in OWNER_LIVE_OVERRIDES) && ADD_ONS[ADD_ON_CHIPS[k]!].launchState !== "live",
      ),
    );
  });

  it("a key with no evidence in code has no ceiling: the operator decides", () => {
    expect(codeCeiling("/product/shop")).toBeNull();
    expect(statusRefusal("/product/shop", "live")).toBeNull();
    expect(statusRefusal("/oversight", "beta_invite")).toBeNull();
  });

  it("the ten sport AI and analysis topic chips (Live by migration 7) have no ceiling, so Live is allowed", () => {
    for (const sport of [
      "athletics",
      "basketball",
      "football",
      "gymnastics",
      "handball",
      "karate",
      "padel",
      "swimming",
      "tennis",
      "volleyball",
    ]) {
      const key = `/sports/${sport}#ai-and-analysis`;
      expect(codeCeiling(key), key).toBeNull();
      expect(statusRefusal(key, "live"), key).toBeNull();
    }
  });

  it("every add-on the owner said is day one is an explicit override the ceiling honours", () => {
    for (const slug of ADD_ON_PAGES) {
      const key = `/pricing/add-ons/${slug}`;
      expect(OWNER_LIVE_OVERRIDES[key], key).toBeDefined();
      expect(codeCeiling(key)).toBeNull();
      expect(statusRefusal(key, "live")).toBeNull();
    }
    // The topic chips that stand for an add-on are overridden too (they would be forced to Coming).
    for (const key of Object.keys(ADD_ON_CHIPS))
      expect(OWNER_LIVE_OVERRIDES[key], key).toBeDefined();
    // The two the code maps by page are overridden against a "soon" add-on.
    expect(ADD_ON_CHIPS["/pricing/add-ons/own-domain"]).toBe("own_domain");
    expect(ADD_ON_CHIPS["/pricing/add-ons/payroll-wps"]).toBe("payroll");
    const overridden = Object.keys(ADD_ON_CHIPS).filter((k) => k in OWNER_LIVE_OVERRIDES);
    expect(overridden.map((k) => ADD_ONS[ADD_ON_CHIPS[k]!].launchState)).not.toContain("live");
  });

  it("an override is deleted once the code sells the add-on (the build lane flipped launchState)", () => {
    expect(staleOverrides(), "delete these entries from OWNER_LIVE_OVERRIDES").toEqual([]);
  });

  it("notes are per language, short text", () => {
    expect(noteProblem(undefined)).toBeNull();
    expect(noteProblem({ en: "Opens in the spring" })).toBeNull();
    expect(noteProblem({ de: "x" })).toContain("not a language");
    expect(noteProblem({ en: "x".repeat(201) })).toContain("at most 200");
    expect(noteProblem("text")).not.toBeNull();
    expect(noteProblem([])).not.toBeNull();
  });
});
