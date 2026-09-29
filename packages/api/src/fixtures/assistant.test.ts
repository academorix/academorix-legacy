import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const as = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );

describe("assistant interest (no engine yet)", () => {
  it("records a request and the launch list, idempotently", async () => {
    const c = await as("reem@elite.academy");
    expect(await c.assistantWaitlist()).toEqual({ notifying: false });
    const input = {
      idempotencyKey: "k1",
      context: { route: "/athletes/ath_adam", kind: "athlete", recordId: "ath_adam" },
      prompt: "Summarise Adam's last 4 weeks",
      notify: false,
    };
    const first = await c.assistantInterest(input);
    expect(first.notifying).toBe(false);
    expect((await c.assistantInterest(input)).id).toBe(first.id);
    const joined = await c.assistantInterest({
      idempotencyKey: "k2",
      context: { route: "/" },
      notify: true,
    });
    expect(joined.notifying).toBe(true);
    expect(await c.assistantWaitlist()).toEqual({ notifying: true });
  });

  it("lists the caller's own saved prompts, newest first, for the panel's recent requests", async () => {
    const c = await as("reem@elite.academy");
    expect(await c.assistantRequests()).toEqual([]);
    for (const [i, prompt] of ["Summarise this week", "Who's missing this week?"].entries())
      await c.assistantInterest({
        idempotencyKey: `r${i}`,
        context: { route: "/schedule" },
        prompt,
        notify: false,
      });
    // A plain "notify me" has no prompt and is not a request.
    await c.assistantInterest({ idempotencyKey: "n", context: { route: "/" }, notify: true });
    const mine = await c.assistantRequests();
    expect(mine.map((r) => r.prompt)).toEqual(["Who's missing this week?", "Summarise this week"]);
    expect(mine[0]).toMatchObject({ route: "/schedule", kind: null });
    expect(await c.assistantRequests({ limit: 1 })).toHaveLength(1);
    // Someone else's list stays their own.
    await c.signIn({ email: "daniel@elite.academy" });
    expect(await c.assistantRequests()).toEqual([]);
  });

  it("refuses safeguarding and medical context", async () => {
    const c = await as("reem@elite.academy");
    for (const kind of ["safeguarding", "medical", "incident"])
      expect(
        await code(
          c.assistantInterest({
            idempotencyKey: kind,
            context: { route: "/health/x", kind, recordId: "x" },
            notify: false,
          }),
        ),
      ).toBe("invalid_argument");
  });

  it("needs a session", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    expect(await code(c.assistantWaitlist())).toBe("unauthenticated");
    expect(await code(c.assistantRequests())).toBe("unauthenticated");
  });
});

describe("the coach console (Daniel)", () => {
  it("is a console account whose grants stay on his teams", async () => {
    const c = await as("daniel@elite.academy");
    const me = await c.me();
    expect(me.consoleRole).toBe("coach");
    expect(me.grants.every((g) => g.scopePath.split(".").length > 2)).toBe(true);
    const t = await c.tenancy();
    expect(t.grantedPaths.every((p) => p.includes(".tea_"))).toBe(true);
  });

  it("lists only his teams, their athletes and their sessions", async () => {
    const c = await as("daniel@elite.academy");
    const teams = (await c.adminTeams()).map((t) => t.team.id).sort();
    expect(teams).toEqual(["tea_tennis", "tea_u10", "tea_u12g"]);
    const athletes = await c.adminAthletes();
    expect(athletes.length).toBeGreaterThan(0);
    expect(athletes.every((a) => a.teams.some((t) => teams.includes(t.id)))).toBe(true);
    const page = await c.adminAthletePage();
    expect(page.items.map((a) => a.athlete.id)).not.toContain("ath_zain"); // swim squad
    expect(await code(c.adminAthlete("ath_zain" as never))).toBe("not_found");
    const events = await c.adminEvents({
      from: new Date(NOW.getTime() - 7 * 864e5).toISOString(),
      to: new Date(NOW.getTime() + 7 * 864e5).toISOString(),
    });
    expect(events.every((e) => teams.includes(e.team.id))).toBe(true);
  });

  it("is refused academy-wide data", async () => {
    const c = await as("daniel@elite.academy");
    for (const p of [c.adminOverview(), c.adminInvoices(), c.adminStaff(), c.adminStructure()])
      expect(await code(p)).toBe("permission_denied");
  });
});
