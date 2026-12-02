import { Envelope } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { CodeField, ExternalLink, type CodeStatus } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { CODE_VALID_MINUTES, resendLeft } from "./model";
import { StepCard } from "./parts";

const MAIL_APPS = [
  { id: "gmail", href: "https://mail.google.com/mail/u/0/#inbox", label: "auth.signIn.openGmail" },
  {
    id: "outlook",
    href: "https://outlook.live.com/mail/0/inbox",
    label: "auth.signIn.openOutlook",
  },
] as const;

/*
 * Step 3: "Check your email". One email carries the link and, for an existing account, a six-digit
 * code: the link opens its page, whose button (a POST) signs in (ACA-2199), or the code is typed
 * here in the shared `CodeField` (it sends itself on the sixth digit). The code works only in this
 * browser (identity sign-in-code.ts). Every refusal reads the same. A new link and code can be
 * asked for after 30 seconds (ACA-1259).
 */
export function CodeStep({
  email,
  sentAt,
  code,
  onCode,
  status,
  error,
  appOnly,
  onVerify,
  onResend,
  onUsePassword,
  turnstile,
}: {
  email: string;
  sentAt: number;
  code: string;
  onCode: (value: string) => void;
  status: CodeStatus;
  error: string | null;
  appOnly: string | null;
  onVerify: (value: string) => void;
  onResend: () => void;
  onUsePassword: () => void;
  /** The Turnstile check a new link needs (ACA-2170), when the server asks for one. */
  turnstile?: ReactNode;
}) {
  const t = useT();
  // Spec 044, 10.2: an error moves focus back to the code field (lead follow-up, wave 6).
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (error) form.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [error]);
  const [now, setNow] = useState(() => Date.now());
  // One new code per press: locked until the new send moves `sentAt`, so a double tap sends once.
  // A resend that FAILS leaves `sentAt` where it was and reports an error: the lock is released
  // then, so the person can press again (adjusted while rendering, not in an effect).
  const [pressedFor, setPressedFor] = useState<number | null>(null);
  const [errorSeen, setErrorSeen] = useState(error);
  if (error !== errorSeen) {
    setErrorSeen(error);
    if (error && pressedFor !== null) setPressedFor(null);
  }
  const resending = pressedFor === sentAt;
  const left = resendLeft(now, sentAt);
  useEffect(() => {
    if (left === 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [left]);
  return (
    <StepCard testId="sign-in-code" onBack={onUsePassword}>
      <div className="space-y-1" data-testid="magic-sent">
        <h2 className="type-h3">{t("console.signIn.codeTitle")}</h2>
        <p className="type-small flex items-start gap-2 text-muted" role="status">
          <Envelope aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{t("console.signIn.codeSent", { email, minutes: CODE_VALID_MINUTES })}</span>
        </p>
      </div>
      {appOnly ? (
        <p className="type-small" role="alert">
          {t("auth.signIn.useMobile", { name: appOnly })}
        </p>
      ) : null}
      <form
        ref={form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onVerify(code);
        }}
      >
        <CodeField
          autoFocus
          errorMessage={error}
          label={t("console.signIn.codeLabel")}
          name="signInCode"
          status={status}
          value={code}
          onChange={onCode}
          onComplete={onVerify}
        />
      </form>
      <div className="grid grid-cols-2 gap-2">
        {MAIL_APPS.map((m) => (
          <ExternalLink
            key={m.id}
            className="justify-center rounded-control border border-separator px-3 py-2 type-small no-underline"
            href={m.href}
          >
            {t(m.label)}
          </ExternalLink>
        ))}
      </div>
      {turnstile}
      <Button
        fullWidth
        isDisabled={left > 0 || resending}
        size="sm"
        variant="secondary"
        onPress={() => {
          if (resending) return;
          setPressedFor(sentAt);
          onResend();
        }}
      >
        {left > 0
          ? t("console.signIn.codeResendIn", { seconds: left })
          : t("console.signIn.codeResend")}
      </Button>
    </StepCard>
  );
}
