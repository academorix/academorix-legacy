import { useMyOperatorRecovery, useMySecurity } from "@academorix/api/react";
import { Button, Card, Spinner } from "@heroui/react";
import { useEffect, useState } from "react";

import { AuthFrame } from "@/components/auth-frame/auth-frame";
import { ConfirmFactor } from "@/components/confirm-factor/confirm-factor";
import { SpotIllustration } from "@/components/spot-illustration/spot-illustration";
import { OperatorRecoveryPanel } from "@/components/code-field/operator-recovery";
import { TwoStepSetup } from "@/components/two-step-setup/two-step-setup";
import { gatePlanFor } from "@/functions/confirm.function";
import { setEnrolHold } from "@/functions/enrol-hold";
import { useT } from "@/components/i18n/i18n";
import { recoveryUnderWay, recoveryView } from "@/functions/recovery";
import { StatusNote } from "@/components/ui";

/*
 * Signed in, but not allowed in: the server said "not on the operator roster", or the sign-in did
 * not use a passkey or two-step verification. The first says what to do next. The second asks the
 * server which factors the account already has: with one, the operator confirms it in place (no
 * sign-out); only an account with none sets one up here (an operator usually belongs to no
 * academy, so the console's security page is out of reach). The server refuses every operator
 * route regardless. No navigation is shown here.
 *
 * Confirming uses the shared second step ("Use another way" lists every factor the account has:
 * passkey, authenticator code, backup code; ACA-2707) with "Can't use any of these?", which opens
 * operator recovery (components/operator-recovery.tsx): another operator holding
 * `platform_config` approves it after a waiting period; the email link alone never restores
 * anything. Once the server says THIS session may enrol after an approved recovery
 * (`canEnrolNow`), the gate offers the set-up (with new backup codes) instead.
 *
 * ACA-2764 (`enrol_more`, board AuthSetup): the factor was proved, but Ops opens only with TWO
 * second factors (a passkey and the app, or two passkeys) plus backup codes, a server rule. The
 * gate shows what the account has and offers what is missing (`TwoStepSetup` with `more`); the
 * server's answer opens Ops once it holds.
 *
 * A locked session is not shown here: it gets the shared lock screen (`screens/lock.tsx`, ui.md
 * "Lock screen (console and Ops)").
 *
 * The screen takes the place of the console, so it carries a brand drawing (apps/academorix/docs/src/internal/standards/ui.md,
 * "Full-page states always carry a brand illustration"): the padlock (`primer-biometric`) for not
 * on the roster, the shield (`security`) for a second step. Decorative; the heading says it.
 */
export function AccessScreen({
  access,
  onSignOut,
}: {
  access: "not_operator" | "factor_required" | "enrol_more";
  onSignOut: () => void;
}) {
  const t = useT();
  const more = access === "enrol_more";
  const factor = access === "factor_required" || more;
  const security = useMySecurity(factor);
  // Once a set-up starts here it stays on screen while the server's answer moves under it.
  const [enrolling, setEnrolling] = useState(false);
  // ACA-2764: the floor set-up keeps the gate on screen until it is done (lib/enrol-hold.ts).
  useEffect(() => {
    setEnrolHold(more && enrolling);
    return () => setEnrolHold(false);
  }, [more, enrolling]);
  const plan = security.data ? gatePlanFor(security.data, enrolling) : null;
  // Operator recovery (ACA-2707): the server's answer for this account and THIS session.
  const recovery = useMyOperatorRecovery(factor && !more);
  const view = recoveryView(recovery.data);
  const [askedToRecover, setAskedToRecover] = useState(false);
  // One place for the set-up, so a set-up started after a recovery is not remounted when the
  // server's answer moves under it (the account gains a factor, the recovery is used).
  const stage = !plan
    ? null
    : more
      ? "more"
      : plan.kind === "enrol" || view === "enrol"
        ? "setup"
        : askedToRecover || recoveryUnderWay(view)
          ? "recovery"
          : "confirm";
  const confirming = stage === "confirm" || stage === "recovery";
  return (
    <AuthFrame wide>
      <Card className="space-y-4 p-6">
        <SpotIllustration
          className="pointer-events-none w-full max-w-[160px] select-none"
          name={!factor ? "primer-biometric" : "security"}
        />
        <div role="status">
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-extrabold uppercase">
              {t(
                !factor
                  ? "ops.gate.notOperator"
                  : more
                    ? "ops.gate.moreTitle"
                    : confirming
                      ? "ops.gate.secondStepTitle"
                      : "ops.gate.addSecondStep",
              )}
            </h1>
            {confirming || more ? null : (
              <p className="text-sm text-muted">
                {t(factor ? "ops.gate.addSecondStepBody" : "ops.access.notOperatorBody")}
              </p>
            )}
          </div>
        </div>
        {factor ? (
          security.isError ? (
            <div className="space-y-2" role="alert">
              <p className="text-sm text-danger">{t("ops.confirm.loadError")}</p>
              <Button size="sm" variant="secondary" onPress={() => void security.refetch()}>
                {t("ops.confirm.retry")}
              </Button>
            </div>
          ) : !plan ? (
            <p className="flex items-center gap-2 text-sm text-muted" role="status">
              <Spinner size="sm" />
              {t("ops.confirm.loading")}
            </p>
          ) : stage === "more" && security.data ? (
            <>
              <TwoStepSetup
                hasPassword={security.data.hasPassword}
                more={{
                  passkeys: security.data.passkeys,
                  totp: security.data.totp,
                  codes: security.data.backupCodesRemaining ?? 0,
                }}
                onEnrolling={setEnrolling}
              />
              <div className="border-t border-separator pt-4">
                <Button size="sm" variant="ghost" onPress={onSignOut}>
                  {t("ops.signOut")}
                </Button>
              </div>
            </>
          ) : stage === "confirm" && plan.kind === "confirm" ? (
            <>
              <ConfirmFactor
                backupCodes={plan.backup}
                emailCode={security.data?.emailCode === true}
                passkey={plan.passkey}
                totp={plan.totp}
                onCantUse={() => setAskedToRecover(true)}
              />
              <div className="border-t border-separator pt-4">
                <Button size="sm" variant="ghost" onPress={onSignOut}>
                  {t("ops.signOut")}
                </Button>
              </div>
            </>
          ) : stage === "recovery" ? (
            <>
              <OperatorRecoveryPanel
                isError={recovery.isError}
                my={recovery.data}
                onBack={() => setAskedToRecover(false)}
                onRetry={() => void recovery.refetch()}
              />
              <div className="border-t border-separator pt-4">
                <Button size="sm" variant="ghost" onPress={onSignOut}>
                  {t("ops.signOut")}
                </Button>
              </div>
            </>
          ) : (
            <>
              {view === "enrol" ? (
                <StatusNote
                  body={t("ops.recovery.enrolNow")}
                  status="success"
                  title={t("ops.recovery.approvedTitle")}
                />
              ) : null}
              {/* A new operator cannot skip this: the server refuses every action until a second
                  step exists. Signing out is the only other way out of the screen. */}
              <TwoStepSetup hasPassword={security.data?.hasPassword} onEnrolling={setEnrolling} />
              <div className="border-t border-separator pt-4">
                <Button size="sm" variant="ghost" onPress={onSignOut}>
                  {t("ops.signOut")}
                </Button>
              </div>
            </>
          )
        ) : (
          <>
            <ul className="list-disc space-y-1 ps-5 text-sm">
              <li>{t("ops.access.notOperatorWrong")}</li>
              <li>{t("ops.access.notOperatorAsk")}</li>
            </ul>
            <div className="pt-1">
              <Button variant="primary" onPress={onSignOut}>
                {t("ops.signOut")}
              </Button>
            </div>
          </>
        )}
      </Card>
    </AuthFrame>
  );
}
