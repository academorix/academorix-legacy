import { Button, Checkbox } from "@heroui/react";
import type { FormEvent } from "react";

import { OtpField } from "@/components/auth/otp-field";
import type { CodeStatus } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { StepCard } from "./parts";

/*
 * The second step, when the server asks: the authenticator's code in the shared `CodeField`, or a
 * backup code typed as printed. "Trust this device" stays here.
 */
export function FactorStep({
  factor,
  code,
  onCode,
  status,
  error,
  trust,
  onTrust,
  busy,
  onVerify,
  onSwitch,
  onBack,
}: {
  factor: "totp" | "backup_code";
  code: string;
  onCode: (value: string) => void;
  status: CodeStatus;
  error: string | null;
  trust: boolean;
  onTrust: (value: boolean) => void;
  busy: boolean;
  onVerify: (value: string) => void;
  onSwitch: () => void;
  onBack: () => void;
}) {
  const t = useT();
  const totp = factor === "totp";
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
        noValidate
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onVerify(code);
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
          onComplete={onVerify}
        />
        <Checkbox isSelected={trust} onChange={onTrust}>
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            <span className="type-small">{t("auth.twoFactor.trust")}</span>
          </Checkbox.Content>
        </Checkbox>
        <Button fullWidth isPending={busy} type="submit">
          {t("auth.twoFactor.verify")}
        </Button>
      </form>
      <Button fullWidth size="sm" variant="ghost" onPress={onSwitch}>
        {t(totp ? "auth.twoFactor.useBackup" : "auth.twoFactor.useApp")}
      </Button>
    </StepCard>
  );
}
