/**
 * @file safeguarding-lead-offer-page.tsx
 * @description "You were asked to be the safeguarding lead" (ACA-2881): the page the notice opens
 * for the person asked, at `/me/safeguarding-lead`. It shows their own latest request (who asked,
 * when it ends), what the role means, and Accept or Decline.
 *
 * Purpose: the person asked answers from their own session. Accept needs a second factor proved in
 * the last few minutes: the server answers `step_up_required`, "Confirm it's you" opens (a code,
 * the server's step-up), and the same acceptance is sent once more with the same idempotency key.
 * Nothing changes until the server says accepted; the toast says what happened.
 * Boundary: reads and writes only through `@academorix/api/react` hooks; tenant and member come
 * from the session (no id in the address). Shows no case, child or concern: only the request.
 * ACA-2886: a request for the deputy says so in its heading, and a deputy hears that they cover
 * when the lead is away (the same access, the same acceptance).
 * Runtime: console (React, HeroUI v3).
 * Governing contract: Linear ACA-2881, ACA-2886; ui.md 5g.4 (one primary, busy buttons), AGENTS.md
 * rule 4.
 */
import { newIdempotencyKey, stableErrorCode, type SafeguardingLeadOffer } from "@academorix/api";
import {
  useAcceptSafeguardingLead,
  useDeclineSafeguardingLead,
  useMySafeguardingLeadOffer,
  useMySecurity,
} from "@academorix/api/react";
import { CircleCheck, CircleXmark, Clock, Hourglass, ShieldCheck } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useRef, useState } from "react";

import { notify } from "@/components/platform/notify";
import { StatusChip, type StatusTone } from "@/components/platform/status";
import { useOptionalConsoleSession } from "@/lib/console-session";
import { identity } from "@/lib/identity";
import { useI18n } from "@/lib/i18n";

import { formatDate } from "../format";
import { PageShell } from "../layout";
import { ConfirmItsYou } from "../security/confirm-its-you";
import { ErrorNote, FormSkeleton } from "../ui";

const STATUS_STYLE: Record<
  SafeguardingLeadOffer["status"],
  { tone: StatusTone; icon: typeof CircleCheck }
> = {
  pending: { tone: "warning", icon: Hourglass },
  accepted: { tone: "success", icon: CircleCheck },
  declined: { tone: "default", icon: CircleXmark },
  cancelled: { tone: "default", icon: CircleXmark },
  expired: { tone: "default", icon: Clock },
};

/** The page: loading, an error with Retry, no request, or the request. */
export function SafeguardingLeadOfferPage() {
  const { t } = useI18n();
  const q = useMySafeguardingLeadOffer();
  return (
    <PageShell
      description={t("console.setup.requirements.lead.offer.description")}
      title={t("console.setup.requirements.lead.offer.title")}
      variant="document"
    >
      {q.isPending ? (
        <FormSkeleton label={t("console.setup.requirements.lead.loading")} rows={4} />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.offer ? (
        <OfferCard offer={q.data.offer} onStale={() => void q.refetch()} />
      ) : (
        <Card className="p-4">
          <p className="type-small">{t("console.setup.requirements.lead.offer.none")}</p>
        </Card>
      )}
    </PageShell>
  );
}

/**
 * Sign in again with a factor, then come back here: a member without an authenticator app proves
 * one that way (a passkey sign-in stamps the session), as on Sign-in and security.
 */
function useSignInAgain() {
  const session = useOptionalConsoleSession();
  return () => {
    void (session ? session.signOut() : identity.signOut()).finally(() => {
      window.location.assign(`/sign-in?next=${encodeURIComponent("/me/safeguarding-lead")}`);
    });
  };
}

/** One request: the facts, what the role means, and (while open) Decline and Accept. */
function OfferCard({ offer, onStale }: { offer: SafeguardingLeadOffer; onStale: () => void }) {
  const { t } = useI18n();
  const accept = useAcceptSafeguardingLead();
  const decline = useDeclineSafeguardingLead();
  const security = useMySecurity();
  const [confirming, setConfirming] = useState(false);
  const signInAgain = useSignInAgain();
  // One key per press of Accept: the retry after "Confirm it's you" sends the same intent again.
  const acceptKey = useRef<string | null>(null);
  const busy = accept.isPending || decline.isPending;
  const open = offer.status === "pending";
  const style = STATUS_STYLE[offer.status];

  const sendAccept = () => {
    accept.mutate(
      { nominationId: offer.id, idempotencyKey: acceptKey.current ?? undefined },
      {
        onSuccess: () => {
          acceptKey.current = null;
          notify.success(t("console.setup.requirements.lead.offer.accepted"), {
            description: t("console.setup.requirements.lead.offer.acceptedBody"),
          });
        },
        onError: (e) => {
          if (stableErrorCode(e) === "step_up_required") {
            setConfirming(true);
            return;
          }
          acceptKey.current = null;
          notify.apiError(e);
          onStale();
        },
      },
    );
  };

  const onAccept = () => {
    if (busy) return;
    acceptKey.current = newIdempotencyKey();
    sendAccept();
  };

  const onDecline = () => {
    if (busy) return;
    decline.mutate(
      { nominationId: offer.id },
      {
        onSuccess: () => notify.success(t("console.setup.requirements.lead.offer.declined")),
        onError: (e) => {
          notify.apiError(e);
          onStale();
        },
      },
    );
  };

  return (
    <Card className="gap-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="type-body-lg font-semibold">
            {t(
              offer.position === "deputy"
                ? "console.setup.requirements.lead.offer.headingDeputy"
                : "console.setup.requirements.lead.offer.heading",
            )}
          </h2>
          <p className="type-small text-muted">
            {t("console.setup.requirements.lead.offer.askedBy", {
              name: offer.nominatedByName,
              date: formatDate(offer.createdAt),
            })}
          </p>
        </div>
        <StatusChip
          icon={style.icon}
          label={t.dynamic(
            `console.setup.requirements.lead.offer.status.${offer.status}`,
            offer.status,
          )}
          tone={style.tone}
        />
      </div>

      <section aria-labelledby="lead-offer-role" className="space-y-2">
        <h3 className="type-label text-muted" id="lead-offer-role">
          {t("console.setup.requirements.lead.offer.roleTitle")}
        </h3>
        <ul className="type-small list-disc space-y-1 ps-5">
          <li>{t("console.setup.requirements.lead.offer.role1")}</li>
          <li>{t("console.setup.requirements.lead.offer.role2")}</li>
          <li>{t("console.setup.requirements.lead.offer.role3")}</li>
          {offer.position === "deputy" ? (
            <li>{t("console.setup.requirements.lead.offer.roleDeputy")}</li>
          ) : null}
        </ul>
      </section>

      {open ? (
        <>
          <p className="type-caption flex items-start gap-2 text-muted">
            <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {t("console.setup.requirements.lead.offer.confirmLine", {
                date: formatDate(offer.expiresAt),
              })}
            </span>
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              data-testid="lead-offer-decline"
              isPending={decline.isPending}
              variant="secondary"
              onPress={onDecline}
            >
              {t("console.setup.requirements.lead.offer.decline")}
            </Button>
            <Button
              data-testid="lead-offer-accept"
              isPending={accept.isPending}
              variant="primary"
              onPress={onAccept}
            >
              {t("console.setup.requirements.lead.offer.accept")}
            </Button>
          </div>
        </>
      ) : (
        <p className="type-small" role="status">
          {t.dynamic(`console.setup.requirements.lead.offer.closed.${offer.status}`, "")}
        </p>
      )}

      <ConfirmItsYou
        isOpen={confirming}
        reason={t("console.setup.requirements.lead.offer.confirmReason")}
        withCode={security.data?.totp !== false}
        onConfirmed={() => sendAccept()}
        onOpenChange={setConfirming}
        onSignInAgain={signInAgain}
      />
    </Card>
  );
}
