import { CircleInfo, ShieldKeyhole } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";

import { AuthFrame } from "@/components/auth-frame";
import { TwoStepSetup } from "@/components/two-step-setup";
import { useT } from "@/lib/i18n";

/*
 * Signed in, but not allowed in: the server said "not on the operator roster", or the sign-in did
 * not use a passkey or two-step verification. The first says what to do next; the second lets the
 * operator set up a second factor right here (an operator usually belongs to no academy, so the
 * console's security page is out of reach). The server refuses every operator route regardless.
 * No navigation is shown here.
 */
export function AccessScreen({
  access,
  onSignOut,
}: {
  access: "not_operator" | "factor_required";
  onSignOut: () => void;
}) {
  const t = useT();
  const factor = access === "factor_required";
  return (
    <AuthFrame wide>
      <Card className="space-y-4 p-6">
        <div className="flex items-start gap-3" role="status">
          {factor ? (
            <ShieldKeyhole aria-hidden className="mt-1 size-6 shrink-0 text-warning" />
          ) : (
            <CircleInfo aria-hidden className="mt-1 size-6 shrink-0 text-muted" />
          )}
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-extrabold uppercase">
              {t(factor ? "ops.gate.factorRequired" : "ops.gate.notOperator")}
            </h1>
            <p className="text-sm text-muted">
              {t(factor ? "ops.gate.factorBody" : "ops.access.notOperatorBody")}
            </p>
          </div>
        </div>
        {factor ? (
          <>
            <TwoStepSetup onSignOut={onSignOut} />
            <div className="space-y-2 border-t border-separator pt-4">
              <p className="text-sm text-muted">{t("ops.enrol.haveOne")}</p>
              <Button size="sm" variant="secondary" onPress={onSignOut}>
                {t("ops.access.signOutAgain")}
              </Button>
            </div>
          </>
        ) : (
          <>
            <ul className="list-disc space-y-1 ps-9 text-sm">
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
