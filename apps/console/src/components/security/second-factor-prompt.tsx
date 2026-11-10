import { useMySecurity } from "@academorix/api/react";
import { ShieldCheck } from "@gravity-ui/icons";
import { Button, Modal } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { Link } from "react-router";

import { SECURITY_ROUTES } from "@/components/onboarding/integrations";
import { closeSecurityPrompt, securityPromptStore } from "@/components/platform/security-prompt";
import { useT } from "@/lib/i18n";
import { PasskeysCard, TwoFactorCard } from "@/routes/me-security";

/*
 * The security enrolment prompt (row 20.7). A founder may skip the journey's security step, but
 * the server refuses the money moments — connecting Stripe, payouts, exports — until the account
 * has a passkey or two-step verification. That refusal opens this dialog (components/platform/
 * security-prompt.ts) with the same enrolment cards as the journey's step and `/me/security`.
 * Nothing is decided here: the server answers again when the person retries, and closing the
 * dialog refetches whatever read was refused (the payouts list).
 */
export function SecondFactorPromptHost() {
  const isOpen = useSyncExternalStore(securityPromptStore.subscribe, securityPromptStore.isOpen);
  return isOpen ? <SecondFactorPrompt /> : null;
}

function SecondFactorPrompt() {
  const t = useT();
  const qc = useQueryClient();
  const status = useMySecurity().data;
  const enrolled = (status?.passkeys ?? 0) > 0 || status?.totp === true;

  const close = () => {
    closeSecurityPrompt();
    // A refused read (payouts) asks again now that the account may have a factor.
    void qc.refetchQueries({ predicate: (q) => q.state.status === "error", type: "active" });
  };

  return (
    <Modal.Backdrop isOpen onOpenChange={(open) => !open && close()}>
      <Modal.Container size="lg">
        <Modal.Dialog data-testid="second-factor-prompt">
          <Modal.Header className="flex-col items-start gap-1">
            <Modal.Heading className="type-title text-xl">
              {t("console.error.secondFactor.title")}
            </Modal.Heading>
            <p className="type-small text-muted">{t("console.error.secondFactor.body")}</p>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4">
            {enrolled ? (
              <div className="flex gap-3 rounded-lg bg-success-soft p-4" role="status">
                <ShieldCheck aria-hidden className="size-5 shrink-0 text-success" />
                <p className="type-small">{t("console.error.secondFactor.ready")}</p>
              </div>
            ) : null}
            <PasskeysCard />
            <TwoFactorCard />
          </Modal.Body>
          <Modal.Footer className="flex-wrap justify-between gap-2">
            <Link
              className="type-small self-center underline underline-offset-2"
              to={SECURITY_ROUTES.passkey}
              onClick={close}
            >
              {t("console.error.secondFactor.openPage")}
            </Link>
            <Button size="sm" variant={enrolled ? "primary" : "secondary"} onPress={close}>
              {enrolled
                ? t("console.error.secondFactor.done")
                : t("console.error.secondFactor.later")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
