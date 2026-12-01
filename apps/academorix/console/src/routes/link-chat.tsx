import type { AiAssistantChannel } from "@academorix/api";
import {
  useChannelLinkRequest,
  useChannelStepUp,
  useConfirmChannelLink,
  useConfirmChannelStepUp,
  useSwitchTenant,
} from "@academorix/api/react";
import { ArrowRight, Clock, Copy, Shield } from "@gravity-ui/icons";
import { Button, Card, Spinner } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { useConfirmThenRetry } from "@/components/dashboard/security/confirm-then-retry";
import { SelectField } from "@/components/dashboard/pickers/select-field";
import { Notice } from "@/components/platform";
import { copyText } from "@/components/platform/copy-text";
import { stableCodeOf } from "@/components/platform/errors";
import { notify } from "@/components/platform/notify";
import { StatePage } from "@/components/platform/state-page";
import {
  CHAT_LINK_PATH,
  CHAT_LINK_SIGN_IN,
  chatLinkFromHash,
  chatLinkReadView,
  chatLinkRefusal,
  codeGroups,
  forgetChatLink,
  keptChatLink,
  rememberChatLink,
  spokenCode,
  type ChatLinkRefusal,
  type ChatLinkToken,
  type ChatLinkView,
} from "@/functions/chat-link";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";

/*
 * `/link/chat` on the sign-in host (ACA-2718; ui.md "Linking a chat to the Assistant", the same card
 * as "Connecting an outside app"). The Assistant sent an unknown sender on WhatsApp, Telegram, email
 * or Apple Messages a sign-in link (`#r=<token>`), or a linked chat a step-up link (`#s=<token>`).
 *
 *   signed out   the normal sign-in, every way, then back here (the token waits in this tab; a
 *                family member keeps their session for this page)
 *   link         "Link <channel> to the Academorix Assistant": the chat (its last four characters),
 *                the academy it lands in (the session's; switched here with the academy switcher,
 *                never a request field), the phone check on WhatsApp, what it can and can never do,
 *                how long, the account, then Cancel and "Show my code". Nothing links until the code
 *                is typed back in that chat.
 *   code         the 6-digit code, shown once, to type back in the chat (copy button, ten minutes)
 *   step-up      "Confirm it's you" for a chat that was idle for 12 hours or wants to make a change:
 *                a fresh second factor on this session (the shared Confirm it's you dialog)
 *   gone         a link that is unknown, used or expired: send any message in the chat for a new one
 *
 * The page sends the token to the server as it came and shows only what the server answers.
 */

const CHANNEL_KEY: Readonly<
  Record<AiAssistantChannel, `auth.chatLink.channel.${AiAssistantChannel}`>
> = {
  whatsapp: "auth.chatLink.channel.whatsapp",
  telegram: "auth.chatLink.channel.telegram",
  email: "auth.chatLink.channel.email",
  apple: "auth.chatLink.channel.apple",
};

/** Read the fragment once: keep the token for this tab and drop it from the address bar. */
function takeLink(): ChatLinkToken | null {
  const fromHash = chatLinkFromHash(window.location.hash);
  if (fromHash) {
    rememberChatLink(fromHash);
    window.history.replaceState(window.history.state, "", CHAT_LINK_PATH);
    return fromHash;
  }
  return keptChatLink();
}

export default function LinkChatPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { status, me, signOut } = useConsoleSession();
  const [link] = useState(takeLink);
  const ready = status === "ready" && me !== null;
  const token = ready ? (link?.token ?? null) : null;
  const request = useChannelLinkRequest(link?.kind === "link" ? token : null);
  const stepUp = useChannelStepUp(link?.kind === "step_up" ? token : null);
  const confirmLink = useConfirmChannelLink();
  const confirmStepUp = useConfirmChannelStepUp();
  const switchTenant = useSwitchTenant();
  const retry = useConfirmThenRetry();
  const [code, setCode] = useState<string | null>(null);
  const [steppedUp, setSteppedUp] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [refused, setRefused] = useState<ChatLinkRefusal | null>(null);
  const [gone, setGone] = useState(false);

  // Signed out: the normal sign-in, which comes back here.
  useEffect(() => {
    if (status !== "signed_out" || !link) return;
    void navigate(CHAT_LINK_SIGN_IN, { replace: true });
  }, [status, link, navigate]);

  const query = link?.kind === "step_up" ? stepUp : request;
  const view: ChatLinkView = !link
    ? "missing"
    : gone
      ? "gone"
      : cancelled
        ? "cancelled"
        : code
          ? "code"
          : steppedUp
            ? "stepped_up"
            : status === "signed_out"
              ? "sign_in"
              : !ready || query.isPending
                ? "loading"
                : query.isError
                  ? chatLinkReadView(stableCodeOf(query.error))
                  : link.kind === "step_up"
                    ? "step_up"
                    : "link";

  // A finished page forgets its token: nothing is left in the tab to reuse.
  useEffect(() => {
    if (view === "code" || view === "stepped_up" || view === "cancelled" || view === "gone")
      forgetChatLink();
  }, [view]);

  const academies = (me?.memberships ?? []).map((m) => ({ id: m.tenant.id, label: m.tenant.name }));
  const academyName = (id: string | undefined) =>
    academies.find((a) => a.id === id)?.label ?? t("auth.chatLink.thisAcademy");
  const channelName = (c: AiAssistantChannel | undefined) =>
    c ? t(CHANNEL_KEY[c]) : t("auth.chatLink.thisChat");

  function refuse(e: unknown) {
    const why = chatLinkRefusal(stableCodeOf(e));
    if (why === null) setGone(true);
    else setRefused(why);
  }

  async function showCode() {
    if (!token) return;
    setRefused(null);
    try {
      const r = await confirmLink.mutateAsync(token);
      setCode(r.code);
    } catch (e) {
      refuse(e);
    }
  }

  async function confirmItsYou() {
    if (!token) return;
    setRefused(null);
    try {
      await retry.run(t("auth.chatLink.stepUp.reason"), () => confirmStepUp.mutateAsync(token));
      setSteppedUp(true);
    } catch (e) {
      if (retry.message(e) === "declined") return;
      refuse(e);
    }
  }

  async function changeAcademy(tenantId: string | null, current: string | undefined) {
    if (!tenantId || tenantId === current) return;
    setRefused(null);
    try {
      await switchTenant.mutateAsync({ tenantId });
    } catch {
      setRefused("failed");
    }
  }

  async function copyCode() {
    if (code && (await copyText(code))) notify.success(t("auth.chatLink.code.copied"));
  }

  const data = request.data;
  const step = stepUp.data;
  const channel = channelName(data?.channel ?? step?.channel);
  const refusedLine = refused
    ? t(`auth.chatLink.refused.${refused}`, {
        academy: academyName(data?.academyId ?? step?.academyId),
        channel,
      })
    : null;

  return (
    <AuthFrame context="signin" docTitle={t("auth.chatLink.docTitle")}>
      {view === "loading" || view === "sign_in" ? (
        <Card className="p-5" data-testid="chat-link" data-view={view}>
          <div className="flex items-center gap-3">
            <Spinner size="sm" />
            <p className="type-small" role="status">
              {t("console.state.loading")}
            </p>
          </div>
        </Card>
      ) : view === "missing" || view === "gone" || view === "failed" || view === "acting" ? (
        <StatePage
          illustration="error"
          level={1}
          role="alert"
          testId="chat-link-error"
          title={t(
            view === "failed" ? "auth.chatLink.error.failedTitle" : "auth.chatLink.error.title",
          )}
          body={t(
            view === "acting"
              ? "auth.chatLink.error.acting"
              : view === "failed"
                ? "auth.chatLink.error.failed"
                : "auth.chatLink.error.gone",
          )}
          actions={
            view === "failed" ? (
              <Button variant="secondary" onPress={() => void query.refetch()}>
                {t("auth.chatLink.tryAgain")}
              </Button>
            ) : null
          }
        />
      ) : view === "cancelled" ? (
        <StatePage
          illustration="onboarding"
          level={1}
          testId="chat-link-cancelled"
          title={t("auth.chatLink.cancelled.title")}
          body={t("auth.chatLink.cancelled.body")}
        />
      ) : view === "stepped_up" ? (
        <StatePage
          illustration="security"
          level={1}
          testId="chat-link-stepped-up"
          title={t("auth.chatLink.stepUp.doneTitle")}
          body={t("auth.chatLink.stepUp.doneBody", { channel })}
        />
      ) : view === "code" && code ? (
        <Card className="space-y-5 p-5" data-testid="chat-link" data-view="code">
          <div className="space-y-1">
            <h1 className="type-h3 text-pretty">{t("auth.chatLink.code.title", { channel })}</h1>
            <p className="type-small text-muted text-pretty">{t("auth.chatLink.code.body")}</p>
          </div>
          <p
            aria-label={t("auth.chatLink.code.spoken", { code: spokenCode(code) })}
            className="flex justify-center gap-3 rounded-surface border border-separator bg-surface py-4 font-mono text-4xl font-semibold tabular-nums tracking-[0.2em]"
            data-testid="chat-link-code"
            dir="ltr"
          >
            <span aria-hidden>{codeGroups(code)[0]}</span>
            <span aria-hidden>{codeGroups(code)[1]}</span>
          </p>
          <dl className="flex items-start gap-2">
            <Clock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <div>
              <dt className="sr-only">{t("auth.chatLink.howLong")}</dt>
              <dd className="type-small text-muted text-pretty">
                {t("auth.chatLink.code.expiry")}
              </dd>
            </div>
          </dl>
          <Button fullWidth variant="secondary" onPress={() => void copyCode()}>
            <Copy aria-hidden className="size-4" />
            {t("auth.chatLink.code.copy")}
          </Button>
        </Card>
      ) : view === "step_up" && step ? (
        <Card className="space-y-5 p-5" data-testid="chat-link" data-view="step_up">
          <div className="space-y-1">
            <h1 className="type-h3 text-pretty">{t("auth.chatLink.stepUp.title", { channel })}</h1>
            <p className="type-small text-muted text-pretty">{t("auth.chatLink.stepUp.body")}</p>
          </div>
          {step.sameAcademy ? null : (
            <section aria-labelledby="chat-link-where" className="space-y-2">
              <Notice kind="warning">
                {t("auth.chatLink.stepUp.otherAcademy", { academy: academyName(step.academyId) })}
              </Notice>
              <h2 className="sr-only" id="chat-link-where">
                {t("auth.chatLink.whereTitle")}
              </h2>
              <Button
                isPending={switchTenant.isPending}
                variant="secondary"
                onPress={() => void changeAcademy(step.academyId, undefined)}
              >
                {t("auth.chatLink.stepUp.switchTo", { academy: academyName(step.academyId) })}
              </Button>
            </section>
          )}
          {refusedLine ? (
            <p className="type-small text-danger" role="alert">
              {refusedLine}
            </p>
          ) : null}
          <Button
            fullWidth
            data-testid="chat-link-step-up"
            isDisabled={!step.sameAcademy}
            isPending={confirmStepUp.isPending}
            onPress={() => void confirmItsYou()}
          >
            <Shield aria-hidden className="size-4" />
            {t("auth.chatLink.stepUp.confirm")}
          </Button>
          {retry.dialog}
        </Card>
      ) : data ? (
        <Card className="space-y-5 p-5" data-testid="chat-link" data-view="link">
          <div className="space-y-1">
            <h1 className="type-h3 text-pretty">{t("auth.chatLink.title", { channel })}</h1>
            <p className="type-small text-muted text-pretty">
              {t("auth.chatLink.chat")}{" "}
              <bdi className="font-semibold text-foreground" dir="ltr">
                {data.senderHint}
              </bdi>
            </p>
          </div>

          <section aria-labelledby="chat-link-where" className="space-y-2">
            <h2 className="type-caption text-muted uppercase" id="chat-link-where">
              {t("auth.chatLink.whereTitle")}
            </h2>
            {academies.length > 1 ? (
              <SelectField
                isDisabled={switchTenant.isPending || confirmLink.isPending}
                label={t("auth.chatLink.academy")}
                options={academies}
                value={data.academyId}
                onChange={(id) => void changeAcademy(id, data.academyId)}
              />
            ) : (
              <dl>
                <dt className="type-caption text-muted">{t("auth.chatLink.academy")}</dt>
                <dd className="type-small font-semibold">{academyName(data.academyId)}</dd>
              </dl>
            )}
          </section>

          {data.available ? null : (
            <Notice kind="warning" title={t("auth.chatLink.closed.title")}>
              {t(
                data.closedReason === "channel_off"
                  ? "auth.chatLink.refused.channelOff"
                  : data.closedReason === "person_ai_off"
                    ? "auth.chatLink.refused.personAiOff"
                    : "auth.chatLink.refused.academyAiOff",
                { academy: academyName(data.academyId), channel },
              )}
            </Notice>
          )}
          {data.phone === "unverified" ? (
            <Notice kind="warning">{t("auth.chatLink.refused.phoneUnverified")}</Notice>
          ) : data.phone === "mismatch" ? (
            <Notice kind="warning">{t("auth.chatLink.refused.phoneMismatch")}</Notice>
          ) : data.phone === "match" ? (
            <Notice kind="success">{t("auth.chatLink.phoneMatch")}</Notice>
          ) : null}

          <section aria-labelledby="chat-link-can" className="space-y-3">
            <h2 className="type-caption text-muted uppercase" id="chat-link-can">
              {t("auth.chatLink.canTitle")}
            </h2>
            <ul className="type-small list-disc space-y-1 ps-5">
              <li>{t("auth.chatLink.can.answer")}</li>
              <li>{t("auth.chatLink.can.approve")}</li>
              <li>{t("auth.chatLink.can.idle")}</li>
            </ul>
            <Notice icon={Shield} kind="info" title={t("auth.chatLink.never")}>
              {t("auth.chatLink.neverMore")}
            </Notice>
          </section>

          <dl className="flex items-start gap-2">
            <Clock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <div>
              <dt className="sr-only">{t("auth.chatLink.howLong")}</dt>
              <dd className="type-small text-muted text-pretty">
                {t("auth.chatLink.howLongValue")}
              </dd>
              {data.replaces ? (
                <dd className="type-small text-muted text-pretty">
                  {t("auth.chatLink.replaces", { channel })}
                </dd>
              ) : null}
            </div>
          </dl>

          <dl className="space-y-1">
            <dt className="type-caption text-muted">{t("auth.chatLink.account")}</dt>
            <dd className="type-small font-semibold">
              {`${me?.user.firstName ?? ""} ${me?.user.lastName ?? ""}`.trim()}
            </dd>
          </dl>

          {refusedLine ? (
            <p className="type-small text-danger" role="alert">
              {refusedLine}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              isDisabled={confirmLink.isPending}
              variant="secondary"
              onPress={() => setCancelled(true)}
            >
              {t("auth.chatLink.cancel")}
            </Button>
            <Button
              data-testid="chat-link-show-code"
              isDisabled={
                !data.available || data.phone === "unverified" || data.phone === "mismatch"
              }
              isPending={confirmLink.isPending}
              onPress={() => void showCode()}
            >
              {t("auth.chatLink.showCode")}
              <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
          </div>
          <Button
            fullWidth
            isDisabled={confirmLink.isPending}
            variant="ghost"
            onPress={() => void signOut().catch(() => undefined)}
          >
            {t("auth.chatLink.anotherAccount")}
          </Button>
        </Card>
      ) : null}
    </AuthFrame>
  );
}
