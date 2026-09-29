import type { Id } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00Z");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const as = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const adamCard = {
  kind: "card" as const,
  athleteId: "ath_adam" as Id<"athlete">,
  sportKey: "football" as const,
};

describe("share links (fixture)", () => {
  it("a guardian shares a minor's card: first name + last initial, no academy, no team", async () => {
    const sara = await as("sara@elite.academy");
    const link = await sara.createShareLink({ idempotencyKey: key(), locale: "en", ...adamCard });
    expect(link.url).toBe(`https://academorix.com/s/${link.token}`);
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(link.snapshot).toMatchObject({
      kind: "card",
      displayName: "Adam A.",
      academyName: null,
      sportKey: "football",
      sportName: "Football",
      headline: "Player card",
      accent: "team",
    });
    // The academy hides card numbers for juniors: no "Overall" on a 9-year-old's public card.
    expect(link.snapshot.detail).toBeNull();
    expect(Date.parse(link.expiresAt) - NOW.getTime()).toBe(30 * 86_400_000);
    const all = `${JSON.stringify(link.snapshot)}\n${link.text}`;
    expect(all).not.toContain("Al Mansoori");
    expect(all).not.toContain("Elite");
    expect(all).not.toContain("U10");
    expect(await sara.publicShare(link.token)).toEqual(link.snapshot);
  });

  it("is idempotent per key and writes Arabic snapshots under /ar", async () => {
    const sara = await as("sara@elite.academy");
    const k = key();
    const a = await sara.createShareLink({ idempotencyKey: k, locale: "ar", ...adamCard });
    const b = await sara.createShareLink({ idempotencyKey: k, locale: "ar", ...adamCard });
    expect(b.token).toBe(a.token);
    expect(a.url).toBe(`https://academorix.com/ar/s/${a.token}`);
    expect(a.snapshot.sportName).toBe("كرة القدم");
    expect(a.snapshot.headline).toBe("بطاقة اللاعب");
  });

  it("refuses without photo consent, for the minor themself, and for someone else's child", async () => {
    const sara = await as("sara@elite.academy");
    expect(
      await code(
        sara.createShareLink({
          idempotencyKey: key(),
          locale: "en",
          kind: "card",
          athleteId: "ath_layla" as Id<"athlete">,
          sportKey: "swimming",
        }),
      ),
    ).toBe("failed_precondition");
    const zain = await as("zain@student.elite.academy");
    expect(
      await code(
        zain.createShareLink({
          idempotencyKey: key(),
          locale: "en",
          kind: "card",
          athleteId: "ath_zain" as Id<"athlete">,
          sportKey: "swimming",
        }),
      ),
    ).toBe("failed_precondition");
    const nadia = await as("nadia@elite.academy");
    expect(
      await code(nadia.createShareLink({ idempotencyKey: key(), locale: "en", ...adamCard })),
    ).toBe("not_found");
    expect(
      await code(
        sara.createShareLink({ idempotencyKey: key(), locale: "en", ...adamCard, ttlDays: 91 }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        sara.createShareLink({
          idempotencyKey: key(),
          locale: "en",
          kind: "match",
          matchId: "fix_1",
          teamId: "tea_u10" as Id<"team">,
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("an adult's own share carries the full name and the academy", async () => {
    const zain = await as("zain@student.elite.academy");
    zain.world.athletes.find((a) => a.id === "ath_zain")!.dateOfBirth = "1998-02-09";
    const link = await zain.createShareLink({
      idempotencyKey: key(),
      locale: "en",
      kind: "card",
      athleteId: "ath_zain" as Id<"athlete">,
      sportKey: "swimming",
    });
    expect(link.snapshot).toMatchObject({
      displayName: "Zain Rahman",
      academyName: "Elite Sports Academy",
      accent: "aquatic",
    });
  });

  it("awards: live ones share; a revoked one is refused", async () => {
    const sara = await as("sara@elite.academy");
    const award = (await sara.awards()).find((a) => a.athleteId === "ath_adam")!;
    const link = await sara.createShareLink({
      idempotencyKey: key(),
      locale: "en",
      kind: "award",
      awardId: award.id,
    });
    expect(link.snapshot.kind).toBe("award");
    expect(link.snapshot.displayName).toBe("Adam A.");
    expect(link.snapshot.headline).toContain(award.templateName);
    await sara.signIn({ email: "reem@elite.academy" });
    await sara.revokeAward({ idempotencyKey: key(), awardId: award.id, reason: "Mistake" });
    expect(
      await code(
        sara.createShareLink({
          idempotencyKey: key(),
          locale: "en",
          kind: "award",
          awardId: award.id,
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("goals: only an achieved one", async () => {
    const nadia = await as("nadia@elite.academy");
    const mine = await nadia.athleteGoals("ath_zain" as Id<"athlete">);
    const goals = [...mine.current, ...mine.past];
    const achieved = goals.find((g) => g.status === "achieved")!;
    const active = goals.find((g) => g.status === "active")!;
    const link = await nadia.createShareLink({
      idempotencyKey: key(),
      locale: "en",
      kind: "goal",
      goalId: achieved.id,
    });
    expect(link.snapshot).toMatchObject({
      kind: "goal",
      displayName: "Zain R.",
      headline: "Goal achieved",
      detail: achieved.title,
    });
    expect(
      await code(
        nadia.createShareLink({
          idempotencyKey: key(),
          locale: "en",
          kind: "goal",
          goalId: active.id,
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("public: unknown, expired and revoked tokens are null; demo tokens resolve", async () => {
    const sara = await as("sara@elite.academy");
    expect(await sara.publicShare("nope")).toBeNull();
    const short = await sara.createShareLink({
      idempotencyKey: key(),
      locale: "en",
      ...adamCard,
      ttlDays: 1,
    });
    const later = createFixtureClient({
      latencyMs: 0,
      now: new Date(NOW.getTime() + 2 * 86_400_000),
    });
    expect(await later.publicShare(short.token)).toBeNull();
    for (const t of ["demo-card", "demo-award", "demo-goal", "demo-match"])
      expect((await later.publicShare(t))?.locale).toBe("en");
    const ar = await later.publicShare("demo-card-ar");
    expect(ar).toMatchObject({ locale: "ar", displayName: "عمر ك.", sportName: "كرة القدم" });
    expect((await later.publicShare("demo-match"))?.displayName).toBeNull();
  });

  it("revoke: the creator (idempotent) or managers; others can't", async () => {
    const c = await as("sara@elite.academy");
    const link = await c.createShareLink({ idempotencyKey: key(), locale: "en", ...adamCard });
    await c.signIn({ email: "khalid@elite.academy" });
    expect(await code(c.revokeShareLink({ idempotencyKey: key(), token: link.token }))).toBe(
      "not_found",
    );
    await c.signIn({ email: "omar@elite.academy" });
    expect(await code(c.revokeShareLink({ idempotencyKey: key(), token: link.token }))).toBe(
      "permission_denied",
    );
    await c.signIn({ email: "sara@elite.academy" });
    expect(await c.revokeShareLink({ idempotencyKey: key(), token: link.token })).toEqual({
      revoked: true,
    });
    expect(await c.revokeShareLink({ idempotencyKey: key(), token: link.token })).toEqual({
      revoked: true,
    });
    expect(await c.publicShare(link.token)).toBeNull();

    const other = await c.createShareLink({ idempotencyKey: key(), locale: "en", ...adamCard });
    await c.signIn({ email: "reem@elite.academy" });
    await c.revokeShareLink({ idempotencyKey: key(), token: other.token });
    expect(await c.publicShare(other.token)).toBeNull();
  });
});
