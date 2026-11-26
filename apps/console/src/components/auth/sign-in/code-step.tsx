import { Envelope } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";

import { ExternalLink } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { resendLeft } from "./model";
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
 * Step 3: "Check your email". The email carries the sign-in link only: it opens the link page,
 * whose button (a POST) signs this browser in (ACA-2199). The typed six-digit code (R1-07) is not
 * offered: the backend that answers it is not mounted on launch (CTO, 25 Nov; ACA-2246). A new
 * link can be asked for after 30 seconds.
 */
export function LinkSentStep({
  email,
  sentAt,
  error,
  appOnly,
  onResend,
  onUsePassword,
  turnstile,
}: {
  email: string;
  sentAt: number;
  error: string | null;
  appOnly: string | null;
  onResend: () => void;
  onUsePassword: () => void;
  /** The Turnstile check a new link needs (ACA-2170), when the server asks for one. */
  turnstile?: ReactNode;
}) {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  // One new link per press: locked until the new send moves `sentAt`, so a double tap sends once.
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
    <StepCard testId="sign-in-link-sent" onBack={onUsePassword}>
      <div className="space-y-1" data-testid="magic-sent">
        <h2 className="type-h3">{t("console.signIn.codeTitle")}</h2>
        <p className="type-small flex items-start gap-2 text-muted" role="status">
          <Envelope aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{t("auth.signIn.magicSent", { email })}</span>
        </p>
        <p className="type-small text-muted">{t("auth.signIn.magicSentHint")}</p>
      </div>
      {appOnly ? (
        <p className="type-small" role="alert">
          {t("auth.signIn.useMobile", { name: appOnly })}
        </p>
      ) : null}
      {error ? (
        <p className="type-small text-danger" role="alert">
          {error}
        </p>
      ) : null}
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
          ? t("auth.signIn.magicResendIn", { seconds: left })
          : t("auth.signIn.magicResend")}
      </Button>
    </StepCard>
  );
}
