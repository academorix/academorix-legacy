import { describe, expect, it } from "vitest";
import { settings } from "~encore/clients";

import { MEMBER_ANSWER_KEYS, memberAnswerKeyAllowed } from "../actions/internal.action";
import { REGISTRY } from "../services/registry.service";

/*
 * `memberAnswers` reads other members' own answers as the system, so it answers for a closed list
 * of keys only (the website's "Show me on the academy website", the staff photo notice line
 * acknowledgement): any other key, whatever its definition, is refused before a row is read.
 */
const TENANT = "ten_AAAAAAAAAAAA";
const USER = "usr_AAAAAAAAAAAA";

describe("memberAnswers: the key allowlist", () => {
  it("lists the website's key and the staff photo notice (ACA-683), each a public per-academy user key", () => {
    expect([...MEMBER_ANSWER_KEYS]).toEqual([
      "marketing.website.showMe",
      "staff.photo.noticeAcknowledged",
    ]);
    for (const k of MEMBER_ANSWER_KEYS) {
      expect(REGISTRY[k]).toMatchObject({ sensitivity: "public", perTenantUser: true });
    }
  });

  it("matches exactly: no prefix, other case, padding or a non-string", () => {
    expect(memberAnswerKeyAllowed("marketing.website.showMe")).toBe(true);
    for (const k of [
      "marketing.website",
      "marketing.website.showme",
      " marketing.website.showMe",
      "marketing.website.showMe.extra",
      "",
      null,
      undefined,
      42,
      ["marketing.website.showMe"],
    ])
      expect(memberAnswerKeyAllowed(k)).toBe(false);
  });

  it("reads an allowlisted key", async () => {
    expect(
      await settings.memberAnswers({
        tenantId: TENANT,
        key: "marketing.website.showMe",
        userIds: [],
      }),
    ).toEqual({ answers: [] });
  });

  it("refuses a privacy, consent or AI key, existing or not", async () => {
    for (const key of [
      "privacy.analytics",
      "ai.permissions",
      "ai.enabled",
      "security.password.minLength",
    ])
      await expect(
        settings.memberAnswers({ tenantId: TENANT, key, userIds: [USER] }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("refuses every other per-academy user key the registry holds", async () => {
    const others = Object.values(REGISTRY)
      .filter((d) => d.sensitivity === "public" && d.perTenantUser)
      .map((d) => d.key)
      .filter((k) => !memberAnswerKeyAllowed(k));
    expect(others.length).toBeGreaterThan(0);
    for (const key of others)
      await expect(
        settings.memberAnswers({ tenantId: TENANT, key, userIds: [USER] }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
