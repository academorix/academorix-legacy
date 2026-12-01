import { Envelope } from "@gravity-ui/icons";
import { Button, FieldError, Input, Label, TextField } from "@heroui/react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { CodeField, type CodeStatus } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { CODE_VALID_MINUTES, resendLeft } from "./model";
import { StepCard } from "./parts";

/*
 * Self-serve recovery for a member who lost every second factor (ACA-2768), entered from "Can't use
 * any of these?" on the second step or "I lost my phone or passkey" on "Can't sign in?" (board
 * AuthRecovery). Two steps built from the sign-in's own parts (the email step's field, the code
 * step's `CodeField`): the address, then the emailed code typed in this browser. What follows (the
 * request is waiting) is said on the sign-in's first step as one neutral line; the waiting and
 * cancel pages wait for their boards (ACA-2786 item 2). The server answers the address step the
 * same way for every address, so these steps never say whether an account exists.
 */

/** "Recover your sign-in": what happens, the address, and one button. */
export function RecoveryStartStep({
  email,
  onEmail,
  error,
  busy,
  onSend,
  onBack,
}: {
  email: string;
  onEmail: (value: string) => void;
  error: string | null;
  busy: boolean;
  onSend: () => void;
  onBack: () => void;
}) {
  const t = useT();
  return (
    <StepCard testId="sign-in-recover" onBack={onBack}>
      <div className="space-y-1">
        <h2 className="type-h3">{t("auth.recovery.title")}</h2>
        <p className="type-small text-muted">{t("auth.recovery.body")}</p>
      </div>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (!busy) onSend();
        }}
      >
        <TextField
          fullWidth
          isInvalid={Boolean(error)}
          isRequired
          name="email"
          type="email"
          value={email}
          onChange={onEmail}
        >
          <Label>{t("auth.signIn.email")}</Label>
          <Input
            autoFocus
            autoComplete="username"
            dir="ltr"
            placeholder="you@academy.com" /* i18n-ignore: example address */
          />
          <FieldError>{error}</FieldError>
        </TextField>
        <Button fullWidth isPending={busy} type="submit">
          {t("auth.recovery.send")}
        </Button>
      </form>
      <p className="type-small text-muted">{t("auth.recovery.notForOps")}</p>
    </StepCard>
  );
}

/** "Check your email": the code, typed here (it works only in this browser). */
export function RecoveryCodeStep({
  email,
  sentAt,
  code,
  onCode,
  status,
  error,
  busy,
  onVerify,
  onResend,
  onBack,
}: {
  email: string;
  sentAt: number;
  code: string;
  onCode: (value: string) => void;
  status: CodeStatus;
  error: string | null;
  busy: boolean;
  onVerify: (value: string) => void;
  onResend: () => void;
  onBack: () => void;
}) {
  const t = useT();
  // An error moves focus back to the code field (spec 044, 10.2, as the sign-in code step).
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (error) form.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [error]);
  const [now, setNow] = useState(() => Date.now());
  const left = resendLeft(now, sentAt);
  useEffect(() => {
    if (left === 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [left]);
  const verify = (value: string) => {
    if (!busy) onVerify(value);
  };
  return (
    <StepCard testId="sign-in-recover-code" onBack={onBack}>
      <div className="space-y-1">
        <h2 className="type-h3">{t("console.signIn.codeTitle")}</h2>
        <p className="type-small flex items-start gap-2 text-muted" role="status">
          <Envelope aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{t("auth.recovery.codeSent", { email, minutes: CODE_VALID_MINUTES })}</span>
        </p>
      </div>
      <form
        ref={form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          verify(code);
        }}
      >
        <CodeField
          autoFocus
          errorMessage={error}
          label={t("console.signIn.codeLabel")}
          name="recoveryCode"
          status={status}
          value={code}
          onChange={onCode}
          onComplete={verify}
        />
      </form>
      <Button
        fullWidth
        isDisabled={left > 0 || busy}
        size="sm"
        variant="secondary"
        onPress={onResend}
      >
        {left > 0
          ? t("console.signIn.codeResendIn", { seconds: left })
          : t("console.signIn.codeResend")}
      </Button>
    </StepCard>
  );
}
