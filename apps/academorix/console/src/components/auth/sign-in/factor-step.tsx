import { OtherWays } from "@academorix/web-ui/lock";
import { Button, Checkbox } from "@heroui/react";
import { useEffect, useRef, type FormEvent } from "react";

import { OtpField } from "@/components/auth/otp-field";
import type { CodeStatus } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { StepCard } from "./parts";

/*
 * The second step, when the server asks: the authenticator's code in the shared `CodeField`, or a
 * backup code typed as printed. "Don't ask again on this device for N days" (board AuthFactor,
 * ACA-2770) shows only with the app's code and only while the realm policy offers it
 * (`rememberDays` > 0, from the server; never for an operator, an official or an "always ask"
 * role). The switch between the two ways is the shared "Use another way" (`OtherWays`, ACA-2707),
 * the same one as the lock screen and every "Confirm it's you". The server asks this step only of
 * an account with an authenticator app, and backup codes are issued with every authenticator
 * enrolment, so these are the two ways it has.
 * "Can't use any of these?" (`onCantUse`, while member recovery is switched on) opens the
 * self-serve recovery request (ACA-2768).
 */
export function FactorStep({
  factor,
  code,
  onCode,
  status,
  error,
  trust,
  onTrust,
  rememberDays,
  busy,
  onVerify,
  onSwitch,
  onBack,
  onCantUse,
}: {
  factor: "totp" | "backup_code";
  code: string;
  onCode: (value: string) => void;
  status: CodeStatus;
  error: string | null;
  trust: boolean;
  onTrust: (value: boolean) => void;
  /** How many days the box may offer (0: no box). */
  rememberDays: number;
  busy: boolean;
  onVerify: (value: string) => void;
  onSwitch: () => void;
  onBack: () => void;
  /** "Can't use any of these?": the member recovery request (absent while it is switched off). */
  onCantUse?: () => void;
}) {
  const t = useT();
  const totp = factor === "totp";
  // One check at a time: the sixth digit and a quick Enter must not send the same code twice.
  const verify = (value: string) => {
    if (!busy) onVerify(value);
  };
  // Spec 044, 10.2: an error moves focus back to the field it is about (lead follow-up, wave 6),
  // so a keyboard or screen-reader user is not left on the Verify button.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (error) form.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [error]);
  return (
    <StepCard testId="two-factor" onBack={onBack}>
      <div className="min-w-0">
        <h2 className="type-h3">
          {t(totp ? "auth.twoFactor.title" : "auth.twoFactor.backupTitle")}
        </h2>
        <p className="type-small text-muted">
          {t(totp ? "auth.twoFactor.body" : "auth.twoFactor.backupBody")}
        </p>
      </div>
      <form
        ref={form}
        noValidate
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          verify(code);
        }}
      >
        <OtpField
          autoFocus
          errorMessage={error}
          kind={totp ? "totp" : "backup"}
          label={t(totp ? "auth.twoFactor.code" : "auth.twoFactor.backupCode")}
          status={totp ? status : undefined}
          value={code}
          onChange={onCode}
          onComplete={verify}
        />
        {totp && rememberDays > 0 ? (
          <Checkbox isSelected={trust} onChange={onTrust}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <span className="type-small">
                {t("auth.twoFactor.trustDays", { days: rememberDays })}
              </span>
            </Checkbox.Content>
          </Checkbox>
        ) : null}
        <Button fullWidth isPending={busy} type="submit">
          {t("auth.twoFactor.verify")}
        </Button>
      </form>
      <OtherWays
        isDisabled={busy}
        ways={[totp ? "backup" : "totp"]}
        onCantUse={onCantUse}
        onPick={onSwitch}
      />
    </StepCard>
  );
}
