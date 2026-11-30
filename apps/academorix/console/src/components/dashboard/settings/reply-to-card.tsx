import { isApiError } from "@academorix/api";
import {
  useConfirmReplyTo,
  useEffectiveSettings,
  useReplyToVerification,
  useSendReplyToCode,
} from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { OtpField } from "@/components/auth/otp-field";
import { LifecycleChip, notify } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";

import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsCard } from "./kit";

/*
 * Settings → Branding → Reply-to confirmation (spec 057 V.7, row 15.20). The reply-to address is
 * the settings field above this card (`branding.email.replyTo`). Saving a new address mails a
 * six-digit code to it; the address is used on academy email only after the code is entered
 * here (`POST /tenancy/branding/reply-to/confirm`). Until then the card says, in words and a
 * chip, that emails go out without a reply-to. Owners and admins (`settings.tenant.edit`)
 * confirm; everyone else sees the status only, never the address. Nothing shows while no
 * address is saved.
 */

const KEY = "branding.email.replyTo";
/** How long the card re-reads after a save while the code is still being mailed. */
const SETTLE_MS = 20_000;
const POLL_MS = 2_000;

/** True once the moment `iso` has passed (or there is none); re-renders when it does. */
function useReached(iso: string | null): boolean {
  const [reached, setReached] = useState(() => !iso || Date.parse(iso) <= Date.now());
  useEffect(() => {
    const ms = iso ? Date.parse(iso) - Date.now() : 0;
    if (ms <= 0) {
      // oxlint-disable-next-line react/set-state-in-effect -- the clock decides: a reset while rendering would read the clock while rendering
      setReached(true);
      return;
    }
    // oxlint-disable-next-line react/set-state-in-effect -- as above: a new deadline in the future starts unreached, then the timer flips it
    setReached(false);
    const id = setTimeout(() => setReached(true), ms + 250);
    return () => clearTimeout(id);
  }, [iso]);
  return reached;
}

export function ReplyToVerificationCard() {
  const { t, formatLocale } = useI18n();
  const saved = useEffectiveSettings("tenant");
  const savedValue = saved.data
    ? String(saved.data.entries.find((e) => e.key === KEY)?.value ?? "")
        .trim()
        .toLowerCase()
    : null;

  // A save of the field above mails the code in the background: re-read until it shows up.
  const [settling, setSettling] = useState(false);
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (savedValue === null) return;
    const changed = last.current !== null && last.current !== savedValue;
    last.current = savedValue;
    if (!changed) return;
    setSettling(true);
    const id = setTimeout(() => setSettling(false), SETTLE_MS);
    return () => clearTimeout(id);
  }, [savedValue]);

  const view = useReplyToVerification({ pollMs: settling ? POLL_MS : undefined });
  const send = useSendReplyToCode();
  const confirm = useConfirmReplyTo();
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);

  const v = view.data;
  const canResend = useReached(v?.resendAvailableAt ?? null);
  const expired = useReached(v?.codeExpiresAt ?? null);
  const refetch = view.refetch;
  // The code just ran out: read the status again so the card offers a new one.
  useEffect(() => {
    if (expired && v?.codeExpiresAt) void refetch();
  }, [expired, v?.codeExpiresAt, refetch]);

  // The save has landed once the status is for the saved address and a code (or a wait) shows.
  const landed =
    !!v &&
    (v.status !== "pending" || !!v.codeExpiresAt || !!v.resendAvailableAt) &&
    (!v.canManage || savedValue === null || (v.address ?? "") === savedValue);
  // A guarded set while rendering: false after the set, so it runs once.
  if (settling && landed) setSettling(false);

  if (view.isPending) return <RowsSkeleton label={t("theming.replyTo.title")} rows={1} />;
  if (view.isError) return <ErrorNote error={view.error} onRetry={() => void view.refetch()} />;
  if (!v || v.status === "none") return null;

  const time = new Intl.DateTimeFormat(formatLocale, { timeStyle: "short" });
  const at = (iso: string) => time.format(new Date(iso));
  const verified = v.status === "verified";
  const hasCode = !verified && !!v.codeExpiresAt && !expired;

  const onSend = () =>
    send.mutate(undefined, {
      onSuccess: () => {
        setCode("");
        setCodeError(null);
        notify.success(t("theming.replyTo.toast.sent"));
      },
      onError: (e) => {
        const field = isApiError(e) ? e.details.find((d) => d.message === "wait") : undefined;
        const none = isApiError(e) ? e.details.find((d) => d.message === "none") : undefined;
        if (field) notify.warning(t("theming.replyTo.error.wait"));
        else if (none) notify.warning(t("theming.replyTo.error.none"));
        else notify.apiError(e);
      },
    });

  const onConfirm = (value: string) => {
    if (confirm.isPending) return;
    if (!/^\d{6}$/.test(value)) {
      setCodeError(t("theming.replyTo.error.format"));
      return;
    }
    confirm.mutate(
      { code: value },
      {
        onSuccess: () => {
          setCode("");
          setCodeError(null);
          notify.success(t("theming.replyTo.toast.verified"));
        },
        onError: (e) => {
          const field = isApiError(e) ? e.details.find((d) => d.field === "code") : undefined;
          setCode("");
          if (field?.message === "mismatch") setCodeError(t("theming.replyTo.error.mismatch"));
          else if (field?.message === "expired") setCodeError(t("theming.replyTo.error.expired"));
          else if (field?.message === "format") setCodeError(t("theming.replyTo.error.format"));
          else notify.apiError(e);
        },
      },
    );
  };

  return (
    <SettingsCard
      action={
        <LifecycleChip
          label={t(verified ? "theming.replyTo.status.verified" : "theming.replyTo.status.pending")}
          status={verified ? "active" : "pending"}
        />
      }
      helper={t("theming.replyTo.helper")}
      title={t("theming.replyTo.title")}
    >
      <div className="space-y-4" data-testid="reply-to-verification">
        <p className="type-small" role="status">
          {verified
            ? v.address
              ? t("theming.replyTo.verified.body", { address: v.address })
              : t("theming.replyTo.verified.readOnly")
            : !v.canManage || !v.address
              ? t("theming.replyTo.pending.readOnly")
              : hasCode
                ? t("theming.replyTo.pending.sent", {
                    address: v.address,
                    time: at(v.codeExpiresAt!),
                  })
                : settling
                  ? t("theming.replyTo.pending.sending")
                  : t("theming.replyTo.pending.noCode", { address: v.address })}
        </p>

        {!verified && v.canManage && v.address ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              onConfirm(code);
            }}
          >
            {hasCode ? (
              <div className="space-y-2">
                <OtpField
                  errorMessage={codeError}
                  kind="totp"
                  label={t("theming.replyTo.code.label")}
                  value={code}
                  onChange={(next) => {
                    setCodeError(null);
                    setCode(next);
                  }}
                  onComplete={onConfirm}
                />
                <p className="type-small text-muted">
                  {t("theming.replyTo.attemptsLeft", { count: v.attemptsLeft })}
                </p>
              </div>
            ) : codeError ? (
              <p className="type-small text-danger" role="alert">
                {codeError}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              {hasCode ? (
                <Button
                  isDisabled={code.length !== 6}
                  isPending={confirm.isPending}
                  type="submit"
                  variant="primary"
                >
                  {t("theming.replyTo.confirm")}
                </Button>
              ) : null}
              <Button
                isDisabled={!canResend || settling}
                isPending={send.isPending}
                variant={hasCode ? "tertiary" : "primary"}
                onPress={onSend}
              >
                {t(hasCode ? "theming.replyTo.resend" : "theming.replyTo.send")}
              </Button>
              {!canResend && v.resendAvailableAt ? (
                <p className="type-small text-muted">
                  {t("theming.replyTo.resendAt", { time: at(v.resendAvailableAt) })}
                </p>
              ) : null}
            </div>
          </form>
        ) : null}
      </div>
    </SettingsCard>
  );
}
