import { useMySecurity } from "@academorix/api/react";
import { Button, Card, Spinner } from "@heroui/react";
import { useState } from "react";

import { AuthFrame } from "@/components/auth-frame";
import { ConfirmFactor } from "@/components/confirm-factor";
import { SpotIllustration } from "@/components/spot-illustration";
import { TwoStepSetup } from "@/components/two-step-setup";
import { gatePlanFor } from "@/lib/confirm";
import { useT } from "@/lib/i18n";

/*
 * Signed in, but not allowed in: the server said "not on the operator roster", or the sign-in did
 * not use a passkey or two-step verification. The first says what to do next. The second asks the
 * server which factors the account already has: with one, the operator confirms it in place (no
 * sign-out); only an account with none sets one up here (an operator usually belongs to no
 * academy, so the console's security page is out of reach). The server refuses every operator
 * route regardless. No navigation is shown here.
 *
 * `locked`: the operator session sat idle past its timeout (or the operator locked it). The same
 * confirm step unlocks it in place; nothing of the console is shown behind this screen.
 *
 * The screen takes the place of the console, so it carries a brand drawing (docs/standards/ui.md,
 * "Full-page states always carry a brand illustration"): the padlock (`primer-biometric`) for not
 * on the roster and locked, the shield (`security`) for a second step. Decorative; the heading says it.
 */
export function AccessScreen({
  access,
  onSignOut,
}: {
  access: "not_operator" | "factor_required" | "locked";
  onSignOut: () => void;
}) {
  const t = useT();
  const locked = access === "locked";
  const factor = access === "factor_required" || locked;
  const security = useMySecurity(factor);
  // Once a set-up starts here it stays on screen while the server's answer moves under it.
  const [enrolling, setEnrolling] = useState(false);
  const plan = security.data ? gatePlanFor(security.data, enrolling) : null;
  const confirming = plan?.kind === "confirm";
  return (
    <AuthFrame wide>
      <Card className="space-y-4 p-6">
        <SpotIllustration
          className="pointer-events-none w-full max-w-[160px] select-none"
          name={locked || !factor ? "primer-biometric" : "security"}
        />
        <div role="status">
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-extrabold uppercase">
              {t(
                locked
                  ? "ops.lock.title"
                  : !factor
                    ? "ops.gate.notOperator"
                    : confirming
                      ? "ops.gate.secondStepTitle"
                      : "ops.gate.addSecondStep",
              )}
            </h1>
            {locked ? (
              <p className="text-sm text-muted">{t("ops.lock.body")}</p>
            ) : confirming ? null : (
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
          ) : plan.kind === "confirm" ? (
            <>
              <ConfirmFactor
                {...(locked
                  ? { title: t("ops.lock.confirmTitle"), body: t("ops.lock.confirmBody") }
                  : {})}
                passkey={plan.passkey}
                totp={plan.totp}
              />
              <div className="border-t border-separator pt-4">
                <Button size="sm" variant="ghost" onPress={onSignOut}>
                  {t("ops.signOut")}
                </Button>
              </div>
            </>
          ) : (
            <>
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
