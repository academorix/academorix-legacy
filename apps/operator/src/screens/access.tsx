import { securityLink } from "@/lib/access";
import { CircleInfo, ShieldKeyhole } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";

import { AuthFrame } from "@/components/auth-frame";
import { useT } from "@/lib/i18n";

/*
 * Signed in, but not allowed in: the server said "not on the operator roster", or the sign-in did
 * not use a passkey or two-step verification. Either way the page says what to do next; the
 * server refuses every operator route regardless. No navigation is shown here.
 */
export function AccessScreen({
  access,
  onSignOut,
}: {
  access: "not_operator" | "factor_required";
  onSignOut: () => void;
}) {
  const t = useT();
  const link = securityLink(window.location.hostname);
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
          <ol className="list-decimal space-y-1 ps-9 text-sm">
            <li>{t("ops.access.step1")}</li>
            <li>{t("ops.access.step2")}</li>
            <li>{t("ops.access.step3")}</li>
          </ol>
        ) : (
          <ul className="list-disc space-y-1 ps-9 text-sm">
            <li>{t("ops.access.notOperatorWrong")}</li>
            <li>{t("ops.access.notOperatorAsk")}</li>
          </ul>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          {factor && link ? (
            <a
              className="button button--secondary"
              href={link}
              rel="noopener noreferrer"
              target="_blank"
            >
              {t("ops.access.openSecurity")}
              <span className="sr-only">{t("ops.access.newTab")}</span>
            </a>
          ) : null}
          <Button variant="primary" onPress={onSignOut}>
            {t(factor ? "ops.access.signOutAgain" : "ops.signOut")}
          </Button>
        </div>
      </Card>
    </AuthFrame>
  );
}
