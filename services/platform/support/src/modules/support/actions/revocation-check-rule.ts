/*
 * The Ops side of the revoked-before check's incident pause (ACA-2919 kill switch, CTO FIG-88 30
 * Nov): the operator trail rows, the Ops notices and the order every pause and early end follows
 * (`runPause` / `runResume`). Pure, so the unit test runs without the runtime; the endpoints are
 * ops-revocation-check.ts, the switch itself identity's token-revocation-switch.ts.
 *
 * The pause endpoint's rules (CTO addendum 3, r4b): operator only (`platform_config`), a fresh
 * second factor (step-up) and a reason, both checked before anything else; audited (the operator
 * trail row here, identity's security event in the pause's own transaction); every operator and the
 * Ops alerts channel told, and every academy's owners (identity); the check turns back on by
 * itself 60 minutes after the pause began (identity's rule never holds longer).
 */

/** The roster capability that may pause the check or end a pause. */
export const REVOCATION_CHECK_CAPABILITY = "platform_config";

/** The operator trail actions (`operator_tenant_log`, platform-wide: no academy). */
export const PAUSED_ACTION = "operator.token_revocation_check_paused";
export const RESUMED_ACTION = "operator.token_revocation_check_resumed";

/** One operator trail row: what was done, until when, and the operator's reason. */
export function pauseTrailEntry(input: {
  reason: string;
  resumesAt: string;
  alreadyPaused: boolean;
}): { action: string; body: string } {
  return {
    action: PAUSED_ACTION,
    body: input.alreadyPaused
      ? `Revoked-before check already paused until ${input.resumesAt}; not extended — ${input.reason}`
      : `Revoked-before check paused until ${input.resumesAt} (60 minutes, then on again by itself) — ${input.reason}`,
  };
}

export function resumeTrailEntry(input: { reason: string; resumed: boolean }): {
  action: string;
  body: string;
} {
  return {
    action: RESUMED_ACTION,
    body: input.resumed
      ? `Revoked-before check pause ended early; the check is on again — ${input.reason}`
      : `No revoked-before check pause was holding; nothing changed — ${input.reason}`,
  };
}

/** Every operator's email, the pausing operator's included (words only: no name, no reason, no link that signs in). */
export function pauseOperatorNotice(
  locale: string | null,
  resumesAt: string,
): { subject: string; body: string } {
  return locale === "ar"
    ? {
        subject: "أُوقف فحص إنهاء الجلسات مؤقتًا في أكاديموريكس Ops",
        body: `أوقف أحد المشغّلين مؤقتًا الفحص الذي يُنهي الجلسة المُسجَّل خروجها فورًا، لمعالجة حادث. يعود الفحص للعمل تلقائيًا في ${resumesAt} (بعد 60 دقيقة على الأكثر). السبب في سجل المشغّلين في Ops.`,
      }
    : {
        subject: "The revoked-before check is paused in Academorix Ops",
        body: `An operator paused the check that stops a signed-out session at once, to handle an incident. It turns back on by itself at ${resumesAt} (60 minutes at most). The reason is in the operator trail in Ops.`,
      };
}

/** The Ops alerts channel the pause and an early end are posted to (support/ops-slack.ts). */
export const PAUSE_OPS_CHANNEL = "#acx-alerts-prod";

/**
 * The Ops alerts channel's line (words and times only: no operator, no reason, no person).
 * `null` for an early end that found no pause (nothing changed, nothing to say).
 */
export function pauseOpsAlert(
  env: string,
  input: { paused: true; resumesAt: string } | { paused: false; resumed: boolean },
): { channel: typeof PAUSE_OPS_CHANNEL; text: string } | null {
  if (input.paused)
    return {
      channel: PAUSE_OPS_CHANNEL,
      text: `[${env}] token_revocation_check.paused · the revoked-before check is off until ${input.resumesAt} (60 minutes at most, then on again by itself) · reason in the operator trail`,
    };
  if (!input.resumed) return null;
  return {
    channel: PAUSE_OPS_CHANNEL,
    text: `[${env}] token_revocation_check.resumed · the pause was ended early; the revoked-before check is on again`,
  };
}

/** A pause as identity answers it (ISO times). */
export interface PauseView {
  id: string;
  pausedAt: string;
  resumesAt: string;
}

export interface PauseOutcome {
  pause: PauseView;
  /** A pause already held: returned as it is, never extended (and nobody is told twice). */
  alreadyPaused: boolean;
}

/**
 * The steps of an Ops pause or early end, injected so the order is unit-tested without the runtime.
 * `gate` is `operatorWith(platform_config, { stepUp: true })` (anyone else: not_found; no fresh
 * factor: operator_step_up_required) and `reason` the live `ops.reason.*` rule; both throw.
 */
export interface SwitchSteps<A> {
  gate(): Promise<A>;
  reason(raw: string | undefined): Promise<string>;
  /** The idempotency wrapper: everything after the gate and the reason runs inside it. */
  once<T>(a: A, run: () => Promise<T>): Promise<T>;
  /** The operator trail row (the audit). */
  trail(a: A, entry: { action: string; body: string }): Promise<void>;
  /** Tell Ops (every operator's email and the alerts channel). Best effort: may throw, never fails the act. */
  tellOps(a: A, what: { paused: true; pause: PauseView } | { paused: false }): Promise<void>;
}

/**
 * An Ops pause, in its one order: the gate (operator, capability, step-up), then the reason, then
 * identity (which checks the operator and the factor again, writes the pause and its security
 * event in one transaction and tells every academy's owners), then the audit row, then Ops. Ops is
 * told even when the trail write fails (the pause holds either way); that failure is then thrown,
 * so the operator retries and the retry's row ("already paused; not extended") is the audit.
 */
export async function runPause<A>(
  raw: string | undefined,
  steps: SwitchSteps<A> & { pause(reason: string): Promise<PauseOutcome> },
): Promise<PauseOutcome> {
  const a = await steps.gate();
  const reason = await steps.reason(raw);
  return steps.once(a, async () => {
    const out = await steps.pause(reason);
    const entry = pauseTrailEntry({
      reason,
      resumesAt: out.pause.resumesAt,
      alreadyPaused: out.alreadyPaused,
    });
    const trailed = await settle(() => steps.trail(a, entry));
    if (!out.alreadyPaused)
      await settle(() => steps.tellOps(a, { paused: true, pause: out.pause }));
    if (!trailed.ok) throw trailed.error;
    return out;
  });
}

/** An Ops early end: the same gate and reason, identity, the audit row, then Ops when it ended one. */
export async function runResume<A>(
  raw: string | undefined,
  steps: SwitchSteps<A> & { resume(reason: string): Promise<{ resumed: boolean }> },
): Promise<{ resumed: boolean }> {
  const a = await steps.gate();
  const reason = await steps.reason(raw);
  return steps.once(a, async () => {
    const out = await steps.resume(reason);
    const trailed = await settle(() =>
      steps.trail(a, resumeTrailEntry({ reason, resumed: out.resumed })),
    );
    if (out.resumed) await settle(() => steps.tellOps(a, { paused: false }));
    if (!trailed.ok) throw trailed.error;
    return out;
  });
}

async function settle(
  run: () => Promise<void>,
): Promise<{ ok: true } | { ok: false; error: unknown }> {
  try {
    await run();
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}
