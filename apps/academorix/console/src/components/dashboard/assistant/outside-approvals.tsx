import { isApiError, type OutsideApproval } from "@academorix/api";
import {
  useApproveOutsideApproval,
  useDeclineOutsideApproval,
  useFlag,
  useOutsideApproval,
  useOutsideApprovals,
} from "@academorix/api/react";
import { CircleCheck, CircleXmark, Clock, ShieldCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useId, useState } from "react";
import { useSearchParams } from "react-router";

import { formatTime } from "@/components/dashboard/datetime";
import { errorSentence, notify } from "@/components/platform/notify";
import { EmptyState } from "@/components/platform/empty-state";
import { StatePage } from "@/components/platform/state-page";
import { ConfirmItsYou } from "@/components/website/widgets/confirm-its-you";
import { useI18n, useT } from "@/components/i18n/i18n";

import { PageShell } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  cardsInOrder,
  decidedKey,
  outsideToolKey,
  pressRefusalOf,
  readRefusalOf,
} from "./outside-approvals-model";

/*
 * Approvals (ACA-2723, apps/academorix/docs/src/internal/standards/ui.md "Approving an outside assistant's change"; behind
 * `ai.approvals.outside`): the writes an outside assistant (an MCP client the person connected)
 * asked to make, waiting on the person.
 *
 *   /ai/approvals          the person's own waiting cards, newest first (read again every 15 s)
 *   /ai/approvals?id=aap_  opened from the "waiting for your approval" push or inbox item: that
 *                          card first, in any state, pressed as `push`
 *
 * Everything on a card is the server's (the title, the lines, the amount in integer minor units
 * shown with the money formatter); nothing is the model's. Approve sends the hash of the card shown,
 * so a card that changed meanwhile is refused. The server decides every press: never the session
 * that asked, only the person's own first-party session, once, within ten minutes; every refusal
 * answers the same fixed words, shown as they come. Where the academy's sign-in policy marks writes
 * the press may answer `step_up_required`: "Confirm it's you" opens, then the press is sent once more.
 */
export function OutsideApprovalsView() {
  const t = useT();
  const on = useFlag("ai.approvals.outside") === true;
  return (
    <PageShell
      variant="document"
      title={t("assistant.outsideApprovals.title")}
      description={t("assistant.outsideApprovals.intro")}
    >
      {on ? (
        <Approvals />
      ) : (
        <EmptyState illustration="onboarding" title={t("assistant.outsideApprovals.unavailable")} />
      )}
    </PageShell>
  );
}

function Approvals() {
  const t = useT();
  const [params] = useSearchParams();
  const openedId = params.get("id");
  const list = useOutsideApprovals();
  const opened = useOutsideApproval(openedId);
  const refusal = readRefusalOf(list.error) ?? (openedId ? readRefusalOf(opened.error) : null);

  if (list.isPending || (openedId && opened.isPending)) return <RowsSkeleton rows={2} />;
  if (refusal === "own_session")
    return (
      <StatePage
        illustration="error"
        level={2}
        role="alert"
        testId="outside-approvals-own-session"
        title={t("assistant.outsideApprovals.title")}
        body={t("assistant.outsideApprovals.ownSession")}
      />
    );
  if (list.isError) return <ErrorNote error={list.error} onRetry={() => void list.refetch()} />;

  const cards = cardsInOrder(opened.data?.approval ?? null, list.data.approvals);
  return (
    <div className="flex flex-col gap-4">
      {refusal === "not_found" ? (
        <p className="type-small m-0 text-danger" role="alert" data-testid="outside-approval-gone">
          {t("assistant.outsideApprovals.notFound")}
        </p>
      ) : null}
      {cards.length === 0 ? (
        <EmptyState
          illustration="onboarding"
          title={t("assistant.outsideApprovals.empty")}
          why={t("assistant.outsideApprovals.emptyBody")}
        />
      ) : (
        <section
          aria-label={t("assistant.outsideApprovals.waitingLabel")}
          className="flex flex-col gap-3"
        >
          {cards.map(({ approval, fromPush }) => (
            <ApprovalItem key={approval.id} approval={approval} fromPush={fromPush} />
          ))}
        </section>
      )}
    </div>
  );
}

function ApprovalItem({ approval, fromPush }: { approval: OutsideApproval; fromPush: boolean }) {
  const t = useT();
  const { format } = useI18n();
  const id = useId();
  const approve = useApproveOutsideApproval();
  const decline = useDeclineOutsideApproval();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = approval.preview;
  const hash = approval.previewHash;
  const decided = decidedKey(approval.state);
  const busy = approve.isPending || decline.isPending;
  const client = approval.clientName;
  const title = p?.title ?? t(outsideToolKey(approval.tool));
  const via = fromPush ? "push" : "card";

  // The server's own words (a refused press answers the same fixed sentence, whatever failed).
  const refused = (e: unknown) => {
    const words = isApiError(e) ? e.message : errorSentence(e);
    setError(words);
    notify.danger(words);
  };

  const press = async () => {
    if (!hash) return;
    setError(null);
    try {
      await approve.mutateAsync({ id: approval.id, previewHash: hash, via });
      notify.success(t("assistant.outsideApprovals.approved"));
    } catch (e) {
      if (pressRefusalOf(e) === "step_up") return setConfirming(true);
      refused(e);
    }
  };

  const no = async () => {
    setError(null);
    try {
      await decline.mutateAsync({ id: approval.id, via });
      notify.success(t("assistant.outsideApprovals.declined"));
    } catch (e) {
      refused(e);
    }
  };

  return (
    <article
      aria-busy={busy || undefined}
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3 rounded-surface border border-separator bg-surface p-4"
      data-testid={`outside-approval-${approval.id}`}
    >
      <div className="flex items-start gap-2">
        <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-mark" />
        <div className="min-w-0">
          <p className="type-label m-0 text-muted">
            {client
              ? t("assistant.outsideApprovals.asks", { client })
              : t("assistant.outsideApprovals.asksUnnamed")}{" "}
            · {t(outsideToolKey(approval.tool))}
          </p>
          <h2 className="type-body m-0 font-semibold" id={`${id}-title`}>
            {title}
          </h2>
        </div>
      </div>
      {p?.lines.length ? (
        <ul className="type-small m-0 flex list-disc flex-col gap-1 ps-5">
          {p.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      ) : null}
      {p?.amount ? (
        <p className="m-0 flex items-baseline justify-between gap-3">
          <span className="type-small text-muted">{t("assistant.outsideApprovals.amount")}</span>
          <span className="type-h3 tabular-nums">{format.money(p.amount)}</span>
        </p>
      ) : null}
      {decided ? (
        <p
          className="type-small m-0 flex items-center gap-1.5"
          data-testid={`outside-approval-state-${approval.state}`}
        >
          {approval.state === "approved" ? (
            <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
          ) : approval.state === "declined" ? (
            <CircleXmark aria-hidden className="size-4 shrink-0 text-muted" />
          ) : (
            <Clock aria-hidden className="size-4 shrink-0 text-muted" />
          )}
          {t(decided)}
        </p>
      ) : (
        <>
          <p className="type-small m-0 text-muted">
            {t("assistant.outsideApprovals.note")}{" "}
            {t("assistant.outsideApprovals.expires", { time: formatTime(approval.expiresAt) })}
          </p>
          {approval.needsStepUp ? (
            <p className="type-small m-0 flex items-center gap-1.5 text-muted">
              <ShieldCheck aria-hidden className="size-4 shrink-0" />
              {t("assistant.outsideApprovals.stepUpHint")}
            </p>
          ) : null}
          {error ? (
            <p className="type-small m-0 text-danger" role="alert">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              aria-label={t("assistant.outsideApprovals.approveA11y", { title })}
              className="min-h-11 sm:min-h-9"
              data-testid={`outside-approval-approve-${approval.id}`}
              isDisabled={busy || !hash}
              isPending={approve.isPending}
              size="sm"
              onPress={() => void press()}
            >
              {t("assistant.outsideApprovals.approve")}
            </Button>
            <Button
              aria-label={t("assistant.outsideApprovals.declineA11y", { title })}
              className="min-h-11 sm:min-h-9"
              data-testid={`outside-approval-decline-${approval.id}`}
              isDisabled={busy}
              isPending={decline.isPending}
              size="sm"
              variant="secondary"
              onPress={() => void no()}
            >
              {t("assistant.outsideApprovals.decline")}
            </Button>
          </div>
        </>
      )}
      <ConfirmItsYou
        detail={title}
        isOpen={confirming}
        what={
          client
            ? t("assistant.outsideApprovals.stepUpWhat", { client })
            : t("assistant.outsideApprovals.stepUpWhatUnnamed")
        }
        why={t("assistant.outsideApprovals.stepUpWhy")}
        onCancel={() => setConfirming(false)}
        onConfirmed={() => {
          setConfirming(false);
          void press();
        }}
      />
    </article>
  );
}
