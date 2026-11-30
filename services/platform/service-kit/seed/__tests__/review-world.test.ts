import { describe, expect, it } from "vitest";

import { isDemoWorldAddress } from "../demo-accounts";
import { buildDemoWorld } from "../demo-world";
import {
  buildReviewWorld,
  isReviewAccountEmail,
  REVIEW_ACCOUNTS,
  REVIEW_MAIL_DOMAIN,
  REVIEW_TENANT,
} from "../review-world";

/*
 * The App Store review academy's world (pure): one academy, a small fictional slice of the demo
 * world, two sign-in accounts, nobody shared with the demo academies.
 */

const NOW = new Date("2026-10-04T08:00:00Z");

describe("review world", () => {
  const w = buildReviewWorld(NOW);

  it("is exactly one academy, slug `review`, its tree rooted at the same label", () => {
    expect(w.tenancy.tenants).toHaveLength(1);
    expect(w.tenant.slug).toBe(REVIEW_TENANT.slug);
    expect(w.tenant.name).toBe("Academorix Demo Academy");
    expect(w.tenancy.memberships).toEqual([]);
    const tree = w.tenancy.trees.get(w.tenant.id) ?? [];
    expect(tree.filter((n) => n.parentId === null).map((n) => n.path)).toEqual([
      REVIEW_TENANT.slug,
    ]);
    for (const n of tree)
      expect(n.path === REVIEW_TENANT.slug || n.path.startsWith(`${REVIEW_TENANT.slug}.`)).toBe(
        true,
      );
    for (const t of w.teams) expect(tree.some((n) => n.path === t.scopePath)).toBe(true);
  });

  it("is small but populated: three teams, two athletes each, with guardians and memberships", () => {
    expect(w.teams.map((t) => t.name).sort()).toEqual(
      ["Advanced Swim Squad", "U10 Boys", "U12 Girls"].sort(),
    );
    // Production's one 512 MiB instance (2026-10-25): every team populated, nothing more.
    expect(w.athletes.length).toBeGreaterThanOrEqual(4);
    expect(w.athletes.length).toBeLessThanOrEqual(6);
    for (const t of w.teams)
      expect(w.enrollments.some((e) => e.teamId === t.id && e.endedOn === null)).toBe(true);
    for (const a of w.athletes) {
      expect(w.guardians.some((g) => g.athleteId === a.id) || w.athleteLogins.size > 0).toBe(true);
      expect(a.personId).toBeNull(); // never linked to the cross-academy registry
    }
    expect(w.memberships.length).toBeGreaterThan(0);
    expect(w.events.length).toBeGreaterThan(0);
    expect(w.events.every((e) => w.teams.some((t) => t.id === e.teamId))).toBe(true);
  });

  it("signs in only the two review accounts; the guardian pays for both her children", () => {
    expect(REVIEW_ACCOUNTS.map((a) => a.email)).toEqual([
      "review@academorix.com",
      "review-coach@academorix.com",
    ]);
    const emails = w.users.map((u) => u.email);
    for (const a of REVIEW_ACCOUNTS) expect(emails).toContain(a.email);
    const others = emails.filter((e) => !isReviewAccountEmail(e));
    expect(others.length).toBe(w.users.length - 2);
    // Everyone else at a reserved domain: never mailed, never an identity shared with Elite.
    for (const e of others) {
      expect(e.endsWith(`@${REVIEW_MAIL_DOMAIN}`)).toBe(true);
      expect(isDemoWorldAddress(e)).toBe(true);
    }
    const demoEmails = new Set(buildDemoWorld(NOW).users.map((u) => u.email));
    expect(emails.filter((e) => demoEmails.has(e))).toEqual([]);
    const guardian = w.users.find((u) => u.email === "review@academorix.com")!;
    const children = w.guardians.filter((g) => g.userId === guardian.id).map((g) => g.athleteId);
    expect(children.sort()).toEqual(["ath_adam", "ath_layla"]);
    for (const c of children)
      expect(w.memberships.find((m) => m.athleteId === c)?.payerUserId).toBe(guardian.id);
  });

  it("is identical on every build (a refresh loads the same academy)", () => {
    const again = buildReviewWorld(NOW);
    expect(again.users).toEqual(w.users);
    expect(again.athletes).toEqual(w.athletes);
    expect(again.scopes).toEqual(w.scopes);
    expect(again.events).toEqual(w.events);
  });
});
