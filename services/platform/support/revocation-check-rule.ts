/*
 * The Ops side of the revoked-before check's incident pause (ACA-2919 kill switch, CTO FIG-88 30
 * Nov): the operator trail rows and the operators' email. Pure, so the unit test runs without the
 * runtime; the endpoints are ops-revocation-check.ts, the switch itself identity's
 * token-revocation-switch.ts.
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

/** The other operators' email (words only: no name, no reason, no link that signs in). */
export function pauseOperatorNotice(
  locale: string | null,
  resumesAt: string,
): { subject: string; body: string } {
  return locale === "ar"
    ? {
        subject: "أُوقف فحص إنهاء الجلسات مؤقتًا في Academorix Ops",
        body: `أوقف أحد المشغّلين مؤقتًا الفحص الذي يُنهي الجلسة المُسجَّل خروجها فورًا، لمعالجة حادث. يعود الفحص للعمل تلقائيًا في ${resumesAt} (بعد 60 دقيقة على الأكثر). السبب في سجل المشغّلين في Ops.`,
      }
    : {
        subject: "The revoked-before check is paused in Academorix Ops",
        body: `An operator paused the check that stops a signed-out session at once, to handle an incident. It turns back on by itself at ${resumesAt} (60 minutes at most). The reason is in the operator trail in Ops.`,
      };
}
