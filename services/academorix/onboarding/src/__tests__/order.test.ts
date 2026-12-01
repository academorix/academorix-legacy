import { newPublicId } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { onboarding, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";

/*
 * The order of the journey-run writes (and of the reads and sample writes around them), pinned
 * through what a caller and the audit topic can see:
 *
 *   tenant caller  ->  input checks (prepare)  ->  Idempotency-Key checks and replay lookup
 *                  ->  one transaction (row lock, ownership rule, change)  ->  answer
 *
 * No permission line stands in front of a run write: the ownership rule (the run is the member's
 * own, or the academy's and then `settings.tenant.edit`) reads the run row inside the
 * transaction, and the transaction is inside the replay, so a replay runs nothing and answers
 * the caller's first answer. The input check comes before the key. The run writes record no audit
 * line. `startOnboardingRun`, `loadOnboardingSample` and `removeOnboardingSample` are written by
 * hand (their order differs: the permission is checked inside the replay, or before the key) and
 * are pinned here so a later generator cannot change it silently. Any change to how these
 * endpoints are built, by hand or by the service generator, must keep every case here green
 * without editing it. Fake ids and answers only.
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details`, if any. */
  stable: string | undefined;
}

// Several calls started together get their handlers in the same tick (an awaited-later promise
// that rejects first is reported by Node as an unhandled rejection).
const failures = (ps: Promise<unknown>[]) => Promise.all(ps.map((p) => failure(p)));

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
    };
  }
};

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
const noKey = "";

const missingKey = {
  code: "invalid_argument",
  message: "Idempotency-Key header is required",
  stable: "idempotency_key_required",
};

const invalidKey = {
  code: "invalid_argument",
  message: "Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]",
  stable: "idempotency_key_invalid",
};

// A value outside a union type (journey, size) is refused while the request body is decoded,
// before any handler code or the key check runs; the message names the field and the value.
const notDecoded = (field: string) => ({
  code: "invalid_argument",
  message: expect.stringContaining(`unable to decode request body: ${field}:`),
  stable: undefined,
});

const unknownJourney = {
  code: "invalid_argument",
  message: "unknown journey",
  stable: "onboarding_unknown_journey",
};

const runNotFound = {
  code: "not_found",
  message: "journey run not found",
  stable: "onboarding_journey_run_not_found",
};

interface World {
  tenantId: string;
  rootPath: string;
  /** Owner at the academy root: may run the academy journey. */
  owner: AuthData;
  /** Admin granted on a branch node only: holds `settings.tenant.edit` somewhere in the tree. */
  branchAdmin: AuthData;
  /** Two coaches: members with no settings permission. */
  coach: AuthData;
  otherCoach: AuthData;
  /** The session of no academy. */
  noTenant: AuthData;
}

// One tenant per case, so a run or an audit count never carries another case's rows.
async function world(): Promise<World> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "order group",
    slug: testSlug("onbo"),
    name: "order academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const as = (role: string, path: string) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      grants: [grant(role, path)],
    });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner: as("owner", t.rootPath),
    branchAdmin: as("admin", `${t.rootPath}.north`),
    coach: as("coach", t.rootPath),
    otherCoach: as("coach", t.rootPath),
    noTenant: authAs({ tenantID: null, grants: [] }),
  };
}

describe("order of the journey-run writes", () => {
  const audits = vi.spyOn(auditRecorded, "publish");

  // Block bodies: vitest takes a function returned from a hook for its teardown and calls it
  // without `this`, and the spy forwards to the real Topic.publish (`this.impl`).
  beforeAll(() => {
    audits.mockClear();
  });
  afterAll(() => {
    audits.mockRestore();
  });

  /** The audit lines of this tenant, oldest first. */
  const lines = (tenantId: string) =>
    audits.mock.calls.map(([m]) => m).filter((m) => m.tenantId === tenantId);

  const start = (who: AuthData, journey: "personal" | "academy" | "arrival", key = idem()) =>
    onboarding.startOnboardingRun({ idempotencyKey: key, journey }, { authData: who });
  const complete = (
    who: AuthData,
    runId: string,
    stepId: string,
    answers: Record<string, string | number | boolean | string[] | null>,
    key = idem(),
  ) =>
    onboarding.completeOnboardingStep(
      { idempotencyKey: key, runId, stepId, answers },
      { authData: who },
    );
  const skip = (who: AuthData, runId: string, stepId: string, key = idem()) =>
    onboarding.skipOnboardingStep({ idempotencyKey: key, runId, stepId }, { authData: who });
  const read = (who: AuthData, runId: string) =>
    onboarding.onboardingRun({ runId }, { authData: who });

  it("O1 the session comes first, on every generated endpoint", async () => {
    const w = await world();
    const run = await start(w.coach, "personal");
    const noSession = {
      code: "failed_precondition",
      message: "no active tenant; switch tenant first",
      stable: "no_active_tenant",
    };
    const as = { authData: w.noTenant };

    // Even with a missing key and credential-like answers, the session is what is refused.
    for (const r of await failures([
      onboarding.onboardingRun({ runId: run.id }, as),
      onboarding.saveOnboardingDraft(
        {
          idempotencyKey: noKey,
          runId: run.id,
          stepId: "language",
          answers: { password: "x" },
          updatedAt: "nope",
          device: "console",
        },
        as,
      ),
      onboarding.completeOnboardingStep(
        { idempotencyKey: noKey, runId: run.id, stepId: "language", answers: { password: "x" } },
        as,
      ),
      onboarding.skipOnboardingStep({ idempotencyKey: noKey, runId: run.id, stepId: "x" }, as),
      onboarding.finishOnboardingLater({ idempotencyKey: noKey, runId: run.id }, as),
      onboarding.saveOnboardingPosition({ idempotencyKey: noKey, runId: run.id, step: "x" }, as),
      onboarding.onboardingAnalytics({ journey: "nope" }, as),
      onboarding.onboardingSample(as),
    ]))
      expect(r).toMatchObject(noSession);
  });

  it("O2 the input is checked before the key", async () => {
    const w = await world();
    const run = await start(w.coach, "personal");

    // Credential-like answers and no key: the input error is the answer, not the missing key.
    const credentials = {
      code: "invalid_argument",
      message: "Onboarding never stores credentials or payment details",
      stable: "onboarding_never_stores_credentials_or_payment_details",
    };
    expect(await failure(complete(w.coach, run.id, "security", { password: "x" }, noKey))).toEqual(
      credentials,
    );
    expect(
      await failure(
        onboarding.saveOnboardingDraft(
          {
            idempotencyKey: noKey,
            runId: run.id,
            stepId: "security",
            answers: { iban: "x" },
            updatedAt: new Date().toISOString(),
            device: "console",
          },
          { authData: w.coach },
        ),
      ),
    ).toEqual(credentials);

    // A draft time that is not a time, and no key.
    const draft = (updatedAt: string, key: string) =>
      onboarding.saveOnboardingDraft(
        {
          idempotencyKey: key,
          runId: run.id,
          stepId: "appearance",
          answers: { mode: "dark" },
          updatedAt,
          device: "mobile",
        },
        { authData: w.coach },
      );
    expect(await failure(draft("nope", noKey))).toEqual({
      code: "invalid_argument",
      message: "updatedAt must be an ISO time",
      stable: "onboarding_updatedat_must_be_iso_time",
    });
    // The same call with valid input and no key: now the key message; a malformed key likewise.
    expect(await failure(draft(new Date().toISOString(), noKey))).toEqual(missingKey);
    expect(await failure(draft(new Date().toISOString(), "short"))).toEqual(invalidKey);
  });

  it("O3 every write needs a key, the reads need none", async () => {
    const w = await world();
    const run = await start(w.coach, "personal");

    for (const r of await failures([
      complete(w.coach, run.id, "language", { locale: "en" }, noKey),
      skip(w.coach, run.id, "appearance", noKey),
      onboarding.finishOnboardingLater(
        { idempotencyKey: noKey, runId: run.id },
        { authData: w.coach },
      ),
      onboarding.saveOnboardingPosition(
        { idempotencyKey: noKey, runId: run.id, step: "tour" },
        { authData: w.coach },
      ),
      onboarding.saveOnboardingDraft(
        {
          idempotencyKey: noKey,
          runId: run.id,
          stepId: "appearance",
          answers: {},
          updatedAt: new Date().toISOString(),
          device: "console",
        },
        { authData: w.coach },
      ),
    ]))
      expect(r).toEqual(missingKey);

    // Nothing above ran: the run is as it was started.
    expect(await read(w.coach, run.id)).toMatchObject({
      status: "not_started",
      completed: [],
      skipped: [],
      lastStep: null,
    });
    // The reads answer without a key.
    expect(await failure(onboarding.onboardingSample({ authData: w.coach }))).toBe("ok");
    expect(await failure(onboarding.onboardingRun({ runId: run.id }, { authData: w.coach }))).toBe(
      "ok",
    );
  });

  it("O4 a draft time far ahead is clamped to now plus a minute; an older envelope is ignored", async () => {
    const w = await world();
    const run = await start(w.coach, "personal");
    const draft = (updatedAt: string, mode: string) =>
      onboarding.saveOnboardingDraft(
        {
          idempotencyKey: idem(),
          runId: run.id,
          stepId: "appearance",
          answers: { mode },
          updatedAt,
          device: "mobile",
        },
        { authData: w.coach },
      );

    const ahead = new Date(Date.now() + 10 * 60_000).toISOString();
    const saved = await draft(ahead, "dark");
    const stored = Date.parse(saved.draft!.updatedAt);
    expect(stored).toBeLessThanOrEqual(Date.now() + 61_000);
    expect(stored).toBeGreaterThan(Date.now() + 30_000);

    // An envelope older than the stored one is answered unchanged, not refused.
    const stale = await draft(new Date(Date.now() - 30_000).toISOString(), "light");
    expect(stale.draft).toMatchObject({ answers: { mode: "dark" } });
  });

  it("O5 a replay runs nothing and answers the first answer", async () => {
    const w = await world();
    const run = await start(w.coach, "personal");
    const k = idem();

    const first = await complete(w.coach, run.id, "language", { locale: "en" }, k);
    const again = await complete(w.coach, run.id, "language", { locale: "ar" }, k);
    expect(again).toEqual(first);
    expect((await read(w.coach, run.id)).answers.language).toEqual({ locale: "en" });

    // Only a fresh key changes it.
    await complete(w.coach, run.id, "language", { locale: "ar" });
    expect((await read(w.coach, run.id)).answers.language).toEqual({ locale: "ar" });
  });

  it("O6 the replay is per run: one key on two runs performs both writes", async () => {
    const w = await world();
    const personal = await start(w.coach, "personal");
    const arrival = await start(w.coach, "arrival");
    const k = idem();

    const a = await skip(w.coach, personal.id, "language", k);
    const b = await skip(w.coach, arrival.id, "profile", k);
    expect(a.skipped).toContain("language");
    expect(b.skipped).toContain("profile");
    expect((await read(w.coach, arrival.id)).skipped).toContain("profile");
  });

  it("O7 a refusal stores nothing and its key stays usable", async () => {
    const w = await world();
    const run = await start(w.coach, "personal");
    const k = idem();

    expect(await failure(skip(w.coach, run.id, "fees", k))).toEqual({
      code: "invalid_argument",
      message: "That step isn't part of this journey",
      stable: "onboarding_that_step_is_not_part",
    });
    expect(await read(w.coach, run.id)).toMatchObject({ status: "not_started", skipped: [] });

    // The same key now succeeds with a valid step: a refusal is never cached.
    expect((await skip(w.coach, run.id, "appearance", k)).skipped).toEqual(["appearance"]);
  });

  it("O8 the ownership rule runs inside the replay, after the key", async () => {
    const w = await world();
    const run = await start(w.owner, "academy");
    const k = idem();

    const first = await complete(w.owner, run.id, "security", { later: true }, k);
    expect(first.completed).toContain("security");

    // The same member, now holding coach rights only, repeats the call with the same key: the
    // first answer is replayed (the row rule is not read again). A fresh key reads the row.
    const demoted = authAs({
      tenantID: w.tenantId,
      userID: w.owner.userID,
      grants: [grant("coach", w.rootPath)],
    });
    expect(await complete(demoted, run.id, "security", { later: true }, k)).toEqual(first);
    expect(await failure(complete(demoted, run.id, "security", { later: true }))).toEqual(
      runNotFound,
    );

    // The key is per caller: another member never sees the first answer, and never the run.
    const mine = await start(w.coach, "personal");
    const k2 = idem();
    await skip(w.coach, mine.id, "language", k2);
    expect(await failure(skip(w.otherCoach, mine.id, "language", k2))).toEqual(runNotFound);
  });

  it("O9 the reads", async () => {
    const w = await world();
    const mine = await start(w.coach, "personal");
    const academy = await start(w.owner, "academy");

    expect(await failure(read(w.coach, newPublicId("onboardingRun")))).toEqual(runNotFound);
    expect(await failure(read(w.otherCoach, mine.id))).toEqual(runNotFound);
    // The academy's run is the academy's (ACA-2649, CTO 28 Nov): readable with settings.tenant.edit
    // on the academy root only, so neither an admin of one branch nor a coach reaches it.
    expect(await failure(read(w.owner, academy.id))).toBe("ok");
    expect(await failure(read(w.branchAdmin, academy.id))).toEqual(runNotFound);
    expect(await failure(read(w.coach, academy.id))).toEqual(runNotFound);
    // Every member sees the sample state; this academy never loaded one.
    expect(await onboarding.onboardingSample({ authData: w.coach })).toMatchObject({
      status: "none",
      loadId: null,
    });
  });

  it("O10 analytics: the journey is checked first, then the owner / admin, with the service's code", async () => {
    const w = await world();
    await start(w.coach, "personal");

    expect(
      await failure(onboarding.onboardingAnalytics({ journey: "nope" }, { authData: w.coach })),
    ).toEqual(unknownJourney);
    expect(
      await failure(onboarding.onboardingAnalytics({ journey: "personal" }, { authData: w.coach })),
    ).toEqual({
      code: "permission_denied",
      message: "Only the academy's owner or an admin sees onboarding analytics",
      stable: "onboarding_only_academy_owner_or_admin_sees",
    });
    expect(
      await failure(onboarding.onboardingAnalytics({ journey: "personal" }, { authData: w.owner })),
    ).toBe("ok");
    // The permission counts wherever it is held in the tree: an admin on a branch passes too.
    expect(
      await failure(
        onboarding.onboardingAnalytics({ journey: "personal" }, { authData: w.branchAdmin }),
      ),
    ).toBe("ok");
  });

  it("O11 the run writes record no audit line", async () => {
    const w = await world();
    const run = await start(w.coach, "personal");
    await onboarding.saveOnboardingDraft(
      {
        idempotencyKey: idem(),
        runId: run.id,
        stepId: "appearance",
        answers: { mode: "dark" },
        updatedAt: new Date().toISOString(),
        device: "console",
      },
      { authData: w.coach },
    );
    await complete(w.coach, run.id, "language", { locale: "en" });
    await skip(w.coach, run.id, "appearance");
    await onboarding.saveOnboardingPosition(
      { idempotencyKey: idem(), runId: run.id, step: "tour" },
      { authData: w.coach },
    );
    await onboarding.finishOnboardingLater(
      { idempotencyKey: idem(), runId: run.id },
      { authData: w.coach },
    );
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O12 a complete run stays complete when written to again", async () => {
    const w = await world();
    const run = await start(w.coach, "personal");
    let done = run;
    for (const stepId of run.steps) done = await skip(w.coach, run.id, stepId);
    expect(done).toMatchObject({ status: "complete", currentStep: null });

    const later = await onboarding.finishOnboardingLater(
      { idempotencyKey: idem(), runId: run.id },
      { authData: w.coach },
    );
    expect(later).toMatchObject({ status: "complete", deferredAt: null });
    expect(later.completedAt).toBe(done.completedAt);
  });

  it("O13 startOnboardingRun is written by hand: input, then key, then the permission", async () => {
    const w = await world();

    // An unknown journey is refused while the body is decoded, before the key (the handler's own
    // "unknown journey" check cannot be reached through the typed client, before or after the
    // conversion: `journey` is the JourneyId union on the wire).
    expect(
      await failure(
        onboarding.startOnboardingRun(
          { idempotencyKey: noKey, journey: "nope" as "personal" },
          { authData: w.coach },
        ),
      ),
    ).toMatchObject(notDecoded("journey"));
    // The academy journey for a coach: the key comes first (the permission is read inside the replay) ...
    expect(await failure(start(w.coach, "academy", noKey))).toEqual(missingKey);
    // ... then the permission, with the service's own code.
    expect(await failure(start(w.coach, "academy"))).toEqual({
      code: "permission_denied",
      message: "Only the academy's owner or an admin sets the academy up",
      stable: "onboarding_only_academy_owner_or_admin_sets",
    });

    // Two members start their own run; the same member starting twice gets the same run.
    const a = await start(w.coach, "personal");
    const b = await start(w.otherCoach, "personal");
    expect(a.id).not.toBe(b.id);
    expect((await start(w.coach, "personal")).id).toBe(a.id);
  });

  it("O14 the sample writes are written by hand: permission, then input, then the key", async () => {
    const w = await world();
    const denied = {
      code: "permission_denied",
      message: "missing permission settings.tenant.edit",
      stable: "missing_permission",
    };

    // A coach without a key is told about the permission, on both writes.
    expect(
      await failure(
        onboarding.loadOnboardingSample(
          { idempotencyKey: noKey, size: "minimal" },
          { authData: w.coach },
        ),
      ),
    ).toEqual(denied);
    expect(
      await failure(
        onboarding.removeOnboardingSample({ idempotencyKey: noKey }, { authData: w.coach }),
      ),
    ).toEqual(denied);

    // The owner: a size that is not one is refused while the body is decoded (same as the journey
    // in O13), then no key, then `none` records nothing.
    expect(
      await failure(
        onboarding.loadOnboardingSample(
          { idempotencyKey: noKey, size: "huge" as "minimal" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject(notDecoded("size"));
    expect(
      await failure(
        onboarding.loadOnboardingSample(
          { idempotencyKey: noKey, size: "none" },
          { authData: w.owner },
        ),
      ),
    ).toEqual(missingKey);
    expect(
      await onboarding.loadOnboardingSample(
        { idempotencyKey: idem(), size: "none" },
        { authData: w.owner },
      ),
    ).toMatchObject({ status: "none", loadId: null });
    expect(await onboarding.onboardingSample({ authData: w.owner })).toMatchObject({
      status: "none",
    });
    expect(lines(w.tenantId)).toHaveLength(0);
  });
});
