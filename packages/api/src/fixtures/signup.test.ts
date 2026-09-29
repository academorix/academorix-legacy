import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { isPlanLimitError, planLimitKind } from "../signup";
import { createFixtureClient } from "./client";
import type { FixtureAcademySpec } from "./signup";

const NOW = new Date("2026-09-29T09:00:00Z");
let n = 0;
const key = () => `k-${n++}`;

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return isApiError(e) ? e.code : `thrown: ${String(e)}`;
  }
}

/** Register → "open the email" → verified and signed in (fixture). */
async function signUp(email = "founder@noor.example") {
  let spec: FixtureAcademySpec | null = null;
  const c = createFixtureClient({ latencyMs: 0, now: NOW, onAcademyCreated: (s) => (spec = s) });
  const r = await c.registerAccount({
    email,
    password: "correct horse battery",
    firstName: "Layla",
    lastName: "Haddad",
    locale: "ar",
    plan: "free",
    callbackURL: "/sign-up",
  });
  expect(r).toEqual({ status: "verification_sent", email, method: "password" });
  const mail = await c.signupOutbox(email);
  expect(mail?.kind).toBe("verify_email");
  const token = new URL(mail!.url, "http://x").searchParams.get("verify")!;
  const session = await c.verifyAccount({ token });
  expect(session.token).toMatch(/^demo\./);
  return { c, spec: () => spec };
}

describe("fixture sign-up", () => {
  it("registers, verifies, checks the slug and creates a Free academy", async () => {
    const { c, spec } = await signUp();
    expect(await c.workspaceSlugAvailability("elite")).toMatchObject({
      available: false,
      reason: "taken",
      suggestion: "elite-2",
    });
    expect(await c.workspaceSlugAvailability("admin")).toMatchObject({ reason: "reserved" });
    expect(await c.workspaceSlugAvailability("Bad Slug")).toMatchObject({ reason: "invalid" });
    expect(await c.workspaceSlugAvailability("al-noor")).toMatchObject({ available: true });

    const created = await c.createAcademy({
      idempotencyKey: key(),
      name: "Al Noor Academy",
      sports: ["football", "swimming"],
      country: "SA",
      language: "ar",
      slug: "al-noor",
      plan: "free",
    });
    expect(created).toMatchObject({
      slug: "al-noor",
      plan: { plan: "free", limits: { athletes: 5, branches: 1, staffLogins: 1 } },
    });
    expect(spec()?.tenant).toMatchObject({ slug: "al-noor", country: "SA" });
    // The slug is now taken for this session.
    expect(await c.workspaceSlugAvailability("al-noor")).toMatchObject({ reason: "taken" });
    expect(
      await code(
        c.createAcademy({
          idempotencyKey: key(),
          name: "Copycat",
          sports: ["football"],
          country: "AE",
          language: "en",
          slug: "al-noor",
          plan: "free",
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("answers the same for an existing address and never emails it a verification link", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    const r = await c.registerAccount({
      email: "reem@elite.academy",
      password: null,
      firstName: "Reem",
      lastName: "X",
      locale: "en",
      plan: "free",
      callbackURL: "/sign-up",
    });
    expect(r.status).toBe("verification_sent");
    expect(await c.signupOutbox("reem@elite.academy")).toBeNull();
  });

  it("refuses plans that need a demo, and rate-limits one address", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    const input = {
      email: "busy@example.com",
      password: null,
      firstName: "B",
      lastName: "Usy",
      locale: "en" as const,
      plan: "free" as const,
      callbackURL: "/sign-up",
    };
    expect(await code(c.registerAccount({ ...input, plan: "pro" }))).toBe("failed_precondition");
    for (let i = 0; i < 5; i++) expect(await code(c.registerAccount(input))).toBe("ok");
    expect(await code(c.registerAccount(input))).toBe("resource_exhausted");
  });
});

describe("a self-served academy (blank world)", () => {
  async function blank() {
    const { c, spec } = await signUp(`owner${n++}@example.com`);
    await c.createAcademy({
      idempotencyKey: key(),
      name: "Blue Wave Swim",
      sports: ["swimming"],
      country: "AE",
      language: "en",
      slug: `blue-wave-${n++}`,
      plan: "free",
    });
    const s = spec()!;
    const fresh = createFixtureClient({ latencyMs: 0, now: NOW, academy: s });
    fresh.setToken(`demo.${s.owner.id}`);
    return { c: fresh, s };
  }

  it("starts empty: the owner, one branch, the Free plan — none of the demo academy's data", async () => {
    const { c, s } = await blank();
    const me = await c.me();
    expect(me.consoleRole).toBe("owner");
    expect(me.activeTenantId).toBe(s.tenant.id);
    expect(await c.adminAthletes()).toEqual([]);
    const t = await c.tenancy();
    expect(t.tenant.slug).toBe(s.tenant.slug);
    expect(t.scopes.map((x) => x.type)).toEqual(["academy", "branch"]);
    expect(await c.academyPlan()).toMatchObject({
      plan: "free",
      usage: { branches: 1, athletes: 0, staffLogins: 1 },
    });
  });

  it("every no-argument read works on a blank world and shows none of the demo academy", async () => {
    const { c } = await blank();
    const failures: string[] = [];
    const leaks: string[] = [];
    const DEMO = /elite|usr_reem|usr_sara|usr_daniel|ath_adam|ath_layla|ath_zain|tea_u10/i;
    for (const [name, fn] of Object.entries(c)) {
      if (typeof fn !== "function" || fn.length !== 0 || name === "signOut") continue;
      try {
        const out = await (fn as () => Promise<unknown>).call(c);
        const hit = JSON.stringify(out ?? null).match(DEMO);
        if (hit) leaks.push(`${name}: ${hit[0]}`);
      } catch (e) {
        if (!isApiError(e)) failures.push(`${name}: ${String(e)}`);
      }
    }
    // Reads with a filter that the dashboard makes on first open.
    for (const [name, call] of [
      ["analyticsOverview", () => c.analyticsOverview({} as never)],
      [
        "runReport(enrollment_funnel)",
        () => c.runReport({ key: "enrollment_funnel", filters: {} } as never),
      ],
    ] as const) {
      const out = await call().catch((e: unknown) => (isApiError(e) ? null : e));
      const hit = JSON.stringify(out ?? null).match(DEMO);
      if (hit) leaks.push(`${name}: ${hit[0]}`);
    }
    const overview = (await c.analyticsOverview()) as unknown as {
      funnel?: { steps: { reached: number }[] } | null;
    };
    expect((overview.funnel?.steps ?? []).every((s) => s.reached === 0)).toBe(true);
    expect(failures).toEqual([]);
    expect(leaks).toEqual([]);
  });

  it("the Free plan stops at 5 athletes and 1 branch with an upgrade prompt", async () => {
    const { c } = await blank();
    const draft = (i: number) => ({
      idempotencyKey: key(),
      athlete: {
        firstName: ["Amal", "Badr", "Dana", "Hadi", "Jana", "Kenz"][i]!,
        lastName: "Swimmer",
        dateOfBirth: `1990-05-0${i + 1}`,
        gender: "female" as const,
      },
      guardians: [],
      documents: [],
      enrollment: null,
      membership: null,
    });
    for (let i = 0; i < 5; i++)
      await c.createAthlete(draft(i)).catch((e: Error & { details?: unknown }) => {
        throw new Error(`${e.message} ${JSON.stringify(e.details)}`);
      });
    const sixth = await c.createAthlete(draft(5)).catch((e: unknown) => e);
    expect(isPlanLimitError(sixth)).toBe(true);
    expect(planLimitKind(sixth)).toBe("athletes");
    expect((sixth as Error).message).toMatch(/upgrade to add more/i);

    const t = await c.tenancy();
    const root = t.scopes.find((x) => x.parentId === null)!;
    const second = await c
      .saveScopeNode({ idempotencyKey: key(), type: "branch", parentId: root.id, name: "North" })
      .catch((e: unknown) => e);
    expect(planLimitKind(second)).toBe("branches");
  });

  it("the demo academy has no plan record, so no limits apply", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    await c.signIn({ email: "reem@elite.academy" });
    expect(await c.academyPlan()).toMatchObject({ plan: null, limits: null });
  });
});
