import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications, onboarding, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { canStartLoad, isStaleLoad } from "../modules/onboarding/actions/sample";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/*
 * Journey runs and sample loads through the real handlers: start is idempotent per member,
 * steps advance monotonically, drafts are newest-wins, "finish later" stops auto-open, the
 * academy run needs settings.tenant.edit, answers never carry credentials, and sample data
 * loads once, is removable, and is audited.
 */

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      grants: [grant(role, t.rootPath)],
    });
  return { ...t, as };
}

let A: Awaited<ReturnType<typeof academy>>;
beforeAll(async () => {
  A = await academy("onb");
});

const start = (who: AuthData, journey: "personal" | "academy" | "arrival") =>
  onboarding.startOnboardingRun({ idempotencyKey: idem(), journey }, { authData: who });

describe("personal journey", () => {
  it("starts once per member; walking every step completes it exactly once", async () => {
    const me = A.as("coach");
    const first = await start(me, "personal");
    const again = await start(me, "personal");
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({
      status: "not_started",
      currentStep: "language",
      autoOpen: true,
      steps: ["language", "appearance", "notifications", "preferences", "security", "tour"],
    });

    let run = await onboarding.completeOnboardingStep(
      { idempotencyKey: idem(), runId: first.id, stepId: "language", answers: { locale: "ar" } },
      { authData: me },
    );
    expect(run).toMatchObject({ status: "in_progress", currentStep: "appearance" });
    for (const stepId of ["appearance", "notifications", "preferences"])
      run = await onboarding.skipOnboardingStep(
        { idempotencyKey: idem(), runId: first.id, stepId },
        { authData: me },
      );
    run = await onboarding.completeOnboardingStep(
      { idempotencyKey: idem(), runId: first.id, stepId: "security", answers: { later: true } },
      { authData: me },
    );
    // The welcome tour is the last step: the run is open until it is seen or skipped.
    expect(run).toMatchObject({ status: "in_progress", currentStep: "tour" });
    run = await onboarding.completeOnboardingStep(
      { idempotencyKey: idem(), runId: first.id, stepId: "tour", answers: { shown: true } },
      { authData: me },
    );
    expect(run).toMatchObject({ status: "complete", currentStep: null, autoOpen: false });
    expect(run.answers.language).toEqual({ locale: "ar" });
    expect(run.completedAt).not.toBeNull();

    const summary = await onboarding.onboardingSummary({ authData: me });
    expect(summary.personal).toMatchObject({
      runId: first.id,
      status: "complete",
      done: 6,
      total: 6,
      securityReminder: true,
    });
    expect(summary.academy).toBeNull(); // a coach doesn't set the academy up
  });

  it("drafts are newest-wins; finish later keeps it in progress and stops auto-open", async () => {
    const me = A.as("coach");
    const run = await start(me, "personal");
    const save = (updatedAt: string, mode: string) =>
      onboarding.saveOnboardingDraft(
        {
          idempotencyKey: idem(),
          runId: run.id,
          stepId: "appearance",
          answers: { mode },
          updatedAt,
          device: "mobile",
        },
        { authData: me },
      );
    const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
    await save(ago(5), "dark");
    const stale = await save(ago(30), "light");
    expect(stale.draft).toMatchObject({ answers: { mode: "dark" }, device: "mobile" });
    expect(stale.status).toBe("in_progress");

    const later = await onboarding.finishOnboardingLater(
      { idempotencyKey: idem(), runId: run.id },
      { authData: me },
    );
    expect(later).toMatchObject({ status: "in_progress", autoOpen: false });
    expect(later.deferredAt).not.toBeNull();
    expect(
      (await onboarding.onboardingRun({ runId: run.id }, { authData: me })).draft?.answers,
    ).toEqual({
      mode: "dark",
    });
  });

  it("refuses an unknown step and credential-like answers", async () => {
    const me = A.as("coach");
    const run = await start(me, "personal");
    await expect(
      onboarding.skipOnboardingStep(
        { idempotencyKey: idem(), runId: run.id, stepId: "fees" },
        { authData: me },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      onboarding.completeOnboardingStep(
        { idempotencyKey: idem(), runId: run.id, stepId: "security", answers: { password: "x" } },
        { authData: me },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("another member of the same academy can't read or write my run", async () => {
    const me = A.as("coach");
    const other = A.as("coach");
    const run = await start(me, "personal");
    await expect(
      onboarding.onboardingRun({ runId: run.id }, { authData: other }),
    ).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      onboarding.finishOnboardingLater(
        { idempotencyKey: idem(), runId: run.id },
        { authData: other },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("resume position (map R10)", () => {
  const position = (who: AuthData, runId: string, step: string, key = idem()) =>
    onboarding.saveOnboardingPosition({ idempotencyKey: key, runId, step }, { authData: who });

  it("saves the step on screen, reads it back, and changes nothing else", async () => {
    const me = A.as("coach");
    const first = await start(me, "personal");
    expect(first.lastStep).toBeNull();
    const done = await onboarding.completeOnboardingStep(
      { idempotencyKey: idem(), runId: first.id, stepId: "language", answers: { locale: "ar" } },
      { authData: me },
    );
    const saved = await position(me, first.id, "notifications");
    expect(saved.lastStep).toBe("notifications");
    expect(saved).toMatchObject({
      status: done.status,
      currentStep: done.currentStep,
      completed: done.completed,
      skipped: done.skipped,
      answers: done.answers,
      deferredAt: done.deferredAt,
      updatedAt: done.updatedAt,
    });
    const read = await onboarding.onboardingRun({ runId: first.id }, { authData: me });
    expect(read.lastStep).toBe("notifications");
    // Starting again returns the same run, with the position.
    expect((await start(me, "personal")).lastStep).toBe("notifications");
  });

  it("does not start a run that has not started", async () => {
    const me = A.as("coach");
    const run = await start(me, "personal");
    const saved = await position(me, run.id, "tour");
    expect(saved).toMatchObject({ status: "not_started", startedAt: null, lastStep: "tour" });
  });

  it("refuses a step of another journey and an unknown step", async () => {
    const me = A.as("coach");
    const run = await start(me, "personal");
    await expect(position(me, run.id, "fees")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(position(me, run.id, "nope")).rejects.toMatchObject({ code: "invalid_argument" });
    expect(
      (await onboarding.onboardingRun({ runId: run.id }, { authData: me })).lastStep,
    ).toBeNull();
  });

  it("another member can't write it: the same not_found as other run writes", async () => {
    const me = A.as("coach");
    const other = A.as("coach");
    const run = await start(me, "personal");
    await expect(position(other, run.id, "tour")).rejects.toMatchObject({ code: "not_found" });
    expect(
      (await onboarding.onboardingRun({ runId: run.id }, { authData: me })).lastStep,
    ).toBeNull();
  });

  it("a complete run ignores it", async () => {
    const me = A.as("coach");
    const run = await start(me, "personal");
    let done = run;
    for (const stepId of run.steps)
      done = await onboarding.skipOnboardingStep(
        { idempotencyKey: idem(), runId: run.id, stepId },
        { authData: me },
      );
    expect(done.status).toBe("complete");
    const saved = await position(me, run.id, "language");
    expect(saved.lastStep).toBeNull();
    expect(saved.status).toBe("complete");
  });

  it("replays with the same key and the latest position wins across keys", async () => {
    const me = A.as("coach");
    const run = await start(me, "personal");
    const key = idem();
    const a = await position(me, run.id, "appearance", key);
    await position(me, run.id, "preferences");
    // The replay returns the first answer and does not move the position back.
    const b = await position(me, run.id, "appearance", key);
    expect(b).toEqual(a);
    expect((await onboarding.onboardingRun({ runId: run.id }, { authData: me })).lastStep).toBe(
      "preferences",
    );
  });
});

describe("summary counts (map R16)", () => {
  it("returns completed and skipped apart; done keeps counting both", async () => {
    const me = A.as("coach");
    const run = await start(me, "personal");
    await onboarding.completeOnboardingStep(
      { idempotencyKey: idem(), runId: run.id, stepId: "language", answers: { locale: "ar" } },
      { authData: me },
    );
    await onboarding.skipOnboardingStep(
      { idempotencyKey: idem(), runId: run.id, stepId: "appearance" },
      { authData: me },
    );
    const s = await onboarding.onboardingSummary({ authData: me });
    expect(s.personal).toMatchObject({ done: 2, completed: 1, skipped: 1, total: 6 });
    expect(s.arrival).toMatchObject({ completed: 0, skipped: 0 });
  });
});

describe("academy journey", () => {
  it("needs settings.tenant.edit; one run per academy, shared by its owners", async () => {
    await expect(start(A.as("coach"), "academy")).rejects.toMatchObject({
      code: "permission_denied",
    });
    const owner = A.as("owner");
    const run = await start(owner, "academy");
    expect(run.steps).toEqual([
      "security",
      "plan",
      "profile",
      "sports",
      "branding",
      "structure",
      "staff",
      "fees",
      "sample",
    ]);
    const coOwner = A.as("owner");
    expect((await start(coOwner, "academy")).id).toBe(run.id);
    const summary = await onboarding.onboardingSummary({ authData: owner });
    expect(summary.academy).toMatchObject({ runId: run.id, autoOpen: true, total: 9 });
  });
});

describe("journey analytics (row 12.14)", () => {
  it("owner sees the per-step funnel of this academy only; others are refused", async () => {
    const B = await academy("onb-an");
    await start(B.as("coach"), "personal");
    await start(B.as("parent_guardian"), "personal");
    await start(A.as("coach"), "personal");

    const owner = B.as("owner");
    const f = await onboarding.onboardingAnalytics({ journey: "personal" }, { authData: owner });
    expect(f).toMatchObject({ journey: "personal", runs: 2, notStarted: 2, complete: 0 });
    // Every step of the journey, the console-only welcome tour included (owner, 2026-11-11).
    expect(f.steps.map((s) => s.stepId)).toEqual([
      "language",
      "appearance",
      "notifications",
      "preferences",
      "security",
      "tour",
    ]);
    expect(JSON.stringify(f)).not.toContain("usr_");

    await expect(
      onboarding.onboardingAnalytics({ journey: "personal" }, { authData: B.as("coach") }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      onboarding.onboardingAnalytics({ journey: "nope" }, { authData: owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("arrival journey (spec 057 §6.3)", () => {
  it("auto-opens before the first run; only the caller's persona steps count", async () => {
    const me = A.as("coach");
    const before = await onboarding.onboardingSummary({ authData: me });
    expect(before.arrival).toMatchObject({
      runId: null,
      autoOpen: true,
      steps: ["profile", "roster"],
      nextStep: "profile",
      done: 0,
      total: 2,
    });

    const run = await start(me, "arrival");
    expect((await start(me, "arrival")).id).toBe(run.id);
    expect(run).toMatchObject({
      status: "not_started",
      currentStep: "profile",
      skipped: ["children", "athlete", "frontDesk"],
    });
    let next = await onboarding.completeOnboardingStep(
      { idempotencyKey: idem(), runId: run.id, stepId: "profile", answers: {} },
      { authData: me },
    );
    expect(next).toMatchObject({ status: "in_progress", currentStep: "roster" });
    expect((await onboarding.onboardingSummary({ authData: me })).arrival).toMatchObject({
      done: 1,
      total: 2,
      autoOpen: true,
    });
    next = await onboarding.skipOnboardingStep(
      { idempotencyKey: idem(), runId: run.id, stepId: "roster" },
      { authData: me },
    );
    expect(next).toMatchObject({ status: "complete", autoOpen: false });
    expect((await onboarding.onboardingSummary({ authData: me })).arrival).toMatchObject({
      status: "complete",
      autoOpen: false,
      done: 2,
      total: 2,
    });
  });

  it("is per member: a guardian gets children, another member can't read the run", async () => {
    const guardian = A.as("parent_guardian");
    const run = await start(guardian, "arrival");
    expect(run.currentStep).toBe("profile");
    expect((await onboarding.onboardingSummary({ authData: guardian })).arrival.steps).toEqual([
      "profile",
      "children",
    ]);
    await expect(
      onboarding.onboardingRun({ runId: run.id }, { authData: A.as("owner") }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("sample data", () => {
  it("loads once, reports state to every member, removes in one click", async () => {
    const owner = A.as("owner");
    const none = await onboarding.loadOnboardingSample(
      { idempotencyKey: idem(), size: "none" },
      { authData: owner },
    );
    expect(none.status).toBe("none");
    await expect(
      onboarding.loadOnboardingSample(
        { idempotencyKey: idem(), size: "full" },
        { authData: A.as("coach") },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });

    // Rows 20.3 / 20.14: the request returns at once; the seed runs in the background.
    const queued = await onboarding.loadOnboardingSample(
      { idempotencyKey: idem(), size: "minimal" },
      { authData: owner },
    );
    expect(queued).toMatchObject({ status: "loading", size: "minimal" });
    let state = queued;
    for (let i = 0; i < 240 && state.status === "loading"; i++) {
      await sleep(500);
      state = await onboarding.onboardingSample({ authData: owner });
    }
    expect(state.status).toBe("loaded");
    expect((await onboarding.onboardingSample({ authData: A.as("coach") })).status).toBe("loaded");
    // The starter's job finished with progress, and its notification is in their inbox.
    const { items: jobs } = await notifications.backgroundJobs({ authData: owner });
    expect(jobs[0]).toMatchObject({ kind: "sample_data", status: "done" });
    expect(jobs[0]!.done).toBe(jobs[0]!.total);
    // The notification arrives through pub/sub, a moment after the job is marked done.
    let finished = false;
    for (let i = 0; i < 40 && !finished; i++) {
      const inbox = await notifications.notifications({}, { authData: owner });
      finished = inbox.items.some((n) => n.kind === "job_finished");
      if (!finished) await sleep(250);
    }
    expect(finished).toBe(true);
    await expect(
      onboarding.loadOnboardingSample(
        { idempotencyKey: idem(), size: "full" },
        { authData: owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });

    const removed = await onboarding.removeOnboardingSample(
      { idempotencyKey: idem() },
      { authData: owner },
    );
    expect(removed.status).toBe("removed");
    expect(removed.removedAt).not.toBeNull();
    await expect(
      onboarding.removeOnboardingSample({ idempotencyKey: idem() }, { authData: owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  }, 180_000); // the real sample engine seeds and removes across services
});

describe("sample load staleness", () => {
  const now = new Date("2026-10-17T12:00:00Z");
  const ago = (min: number) => new Date(now.getTime() - min * 60_000);

  it("a load in flight blocks another; one silent for 15+ minutes reads failed and may retry", () => {
    expect(canStartLoad({ status: "loading", loadedAt: ago(2) }, now)).toBe(false);
    expect(isStaleLoad({ status: "loading", loadedAt: ago(16) }, now)).toBe(true);
    expect(canStartLoad({ status: "loading", loadedAt: ago(16) }, now)).toBe(true);
    expect(canStartLoad({ status: "loaded", loadedAt: ago(60) }, now)).toBe(false);
    expect(canStartLoad({ status: "failed", loadedAt: ago(1) }, now)).toBe(true);
    expect(canStartLoad({ status: "removed", loadedAt: ago(1) }, now)).toBe(true);
    expect(isStaleLoad({ status: "loaded", loadedAt: ago(60) }, now)).toBe(false);
  });
});

describe("internal summary (spec 042)", () => {
  it("returns status and next step for the member", async () => {
    const me = A.as("owner");
    await start(me, "personal");
    const s = await onboarding.internalOnboardingSummary({
      tenantId: A.tenantId,
      userId: me.userID,
      includeAcademy: true,
    });
    expect(s.personal).toEqual({ status: "not_started", nextStep: "language" });
    expect(s.academy?.status).toBeDefined();
  });
});
