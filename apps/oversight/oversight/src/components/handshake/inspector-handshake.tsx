import {
  isApiError,
  type HandshakeSkipReason,
  type VisitChecklist,
} from "@academorix/oversight-api";
import { CircleCheck, Clock, CloudSlash, Link, Minus } from "@gravity-ui/icons";
import { Button, ProgressBar } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { CodePanel } from "@/components/code-panel/code-panel";
import { ChoiceCards } from "@/components/fields/fields";
import { useFieldWords } from "@/components/checklist/use-words";
import { useInspectorHandshake } from "@/components/handshake/use-handshake";
import { Loading, PersonAvatar } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { OverlaySheet } from "@/components/overlay/overlay";
import {
  offerOf,
  publicLinkOf,
  SKIP_REASONS,
  type InspectorPhase,
} from "@/functions/handshake.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The inspector's side of the handshake (INSPECTION-END-TO-END.md section 4): at the start and at the close the
 * phone shows six digits that change every 30 seconds, worked out on the phone from a seed it holds in memory (so
 * they keep changing with no signal), with the inspector's own approved photo as the academy will see it. The
 * academy reads them on its own screen and confirms. It is a confirmation, never a key: if the academy refuses or
 * cannot, the visit goes on and the record says "not confirmed by the academy". Never for a mystery visit.
 */

/** The card on a visit's page: what the handshake is, where it stands, and the way to show the code. */
export function HandshakeCard({
  checklist,
  phase,
  onHandPhone,
  inline = false,
}: {
  checklist: VisitChecklist;
  phase: InspectorPhase;
  /** The close only: the academy has no screen, so it signs on this phone (the weakest form). */
  onHandPhone?: () => void;
  /** Show the code in place, inside a form, instead of on a sheet. */
  inline?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const offer = offerOf(checklist, phase);
  if (offer.kind === "none") return null;
  const Screen = inline ? HandshakeInline : HandshakeSheet;
  const state = offer.state;
  const confirmed = state === "confirmed";
  return (
    <section
      aria-label={t(`oversight.handshake.card.${phase}.title`)}
      className="space-y-2 rounded-surface bg-surface-secondary p-3.5"
    >
      <h3 className="font-semibold">{t(`oversight.handshake.card.${phase}.title`)}</h3>
      <p className="text-sm text-muted">{t(`oversight.handshake.card.${phase}.why`)}</p>
      {state === "not_started" ? null : confirmed ? (
        <StatusChip
          icon={CircleCheck}
          label={t(`oversight.handshake.fact.${phase}.confirmed`)}
          tone="success"
        />
      ) : (
        <StatusChip
          icon={Minus}
          label={t(`oversight.handshake.fact.${phase}.${state}`)}
          tone="default"
        />
      )}
      {confirmed ? null : (
        <div>
          <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
            {t(
              state === "not_started"
                ? "oversight.handshake.card.show"
                : "oversight.handshake.card.again",
            )}
          </Button>
        </div>
      )}
      {open ? (
        <Screen
          checklist={checklist}
          phase={phase}
          onClose={() => setOpen(false)}
          onHandPhone={
            onHandPhone
              ? () => {
                  setOpen(false);
                  onHandPhone();
                }
              : undefined
          }
        />
      ) : null}
    </section>
  );
}

interface HandshakeViewProps {
  checklist: VisitChecklist;
  phase: InspectorPhase;
  onClose: () => void;
  onHandPhone?: () => void;
  /** Inside a form that has its own main button: nothing here is the accent. */
  quiet?: boolean;
}

/**
 * The parts of the code screen: its title, its body and its buttons. The seed is made when it opens and is gone
 * when it closes. A sheet puts the buttons in its foot; inside a form they sit under the body.
 */
function useHandshakeView({
  checklist,
  phase,
  onClose,
  onHandPhone,
  quiet = false,
}: HandshakeViewProps) {
  const { t, text } = useI18n();
  const words = useFieldWords();
  const h = useInspectorHandshake(checklist, phase);
  const [skipping, setSkipping] = useState(false);
  const [showLink, setShowLink] = useState(false);
  // The seed is made once, when the sheet opens (a repeated mount in development makes no second one).
  const began = useRef(false);
  const { make } = h;
  useEffect(() => {
    if (began.current) return;
    began.current = true;
    make();
  }, [make]);

  const inspector = checklist.inspection.inspector;
  const approved = inspector.picture?.kind === "photo" && inspector.picture.verified;
  const academy = text(checklist.inspection.academy.name);
  const stage = h.stage;
  const finished = stage === "confirmed" || stage === "refused" || stage === "skipped";

  const footer = skipping ? null : (
    <>
      {stage === "showing" ? (
        <Button size="sm" variant="secondary" onPress={() => setSkipping(true)}>
          {t("oversight.handshake.skip.open")}
        </Button>
      ) : null}
      {stage === "expired" || stage === "no_connection" || stage === "failed" ? (
        <Button size="sm" variant={quiet ? "secondary" : "primary"} onPress={h.make}>
          {t(
            stage === "expired" ? "oversight.handshake.code.new" : "oversight.handshake.code.retry",
          )}
        </Button>
      ) : null}
      {stage === "refused" || stage === "skipped" ? (
        <Button size="sm" variant="secondary" onPress={h.make}>
          {t("oversight.handshake.card.again")}
        </Button>
      ) : null}
      <Button size="sm" variant={finished && !quiet ? "primary" : "secondary"} onPress={onClose}>
        {finished ? t("oversight.handshake.done") : t("oversight.handshake.close")}
      </Button>
    </>
  );

  const body = skipping ? (
    <SkipForm
      busy={h.skipping}
      error={h.skipError}
      onBack={() => setSkipping(false)}
      onSend={(reason) => h.skip(reason, () => setSkipping(false))}
    />
  ) : (
    <div className="space-y-5">
      <section
        aria-label={t("oversight.handshake.sheet.seen")}
        className="flex items-center gap-3 rounded-surface bg-surface-secondary p-3"
      >
        <PersonAvatar person={inspector} size="lg" />
        <div className="min-w-0 text-sm">
          <p className="font-semibold wrap-break-word">{text(inspector.name)}</p>
          <p className="text-muted">
            {t("oversight.handshake.sheet.kind", {
              kind: words.kind(checklist.visitKind ?? checklist.inspection.kind),
            })}
          </p>
          <p className="text-muted">{t("oversight.handshake.sheet.seenBy", { academy })}</p>
        </div>
      </section>
      {approved ? null : (
        <Notice kind="warning" role="note" title={t("oversight.handshake.sheet.noPhoto")}>
          {t("oversight.handshake.sheet.noPhotoWhy")}
        </Notice>
      )}

      {stage === "starting" ? <Loading rows={3} /> : null}

      {stage === "showing" && h.face ? (
        <div className="space-y-3 text-center">
          <div aria-label={t("oversight.handshake.code.label")} role="group">
            <p
              aria-hidden
              className="font-mono text-5xl font-semibold tracking-widest"
              dir="ltr"
              data-testid="handshake-code"
            >
              {h.face.text}
            </p>
            <p className="sr-only" dir="ltr">
              {h.face.code.split("").join(" ")}
            </p>
          </div>
          <ProgressBar
            aria-label={t("oversight.handshake.code.countdown", {
              seconds: h.face.secondsLeft,
            })}
            maxValue={h.held?.rotateSeconds ?? 30}
            size="sm"
            value={h.face.secondsLeft}
          >
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
          <p aria-hidden className="text-sm text-muted">
            {t("oversight.handshake.code.countdown", { seconds: h.face.secondsLeft })}
          </p>
          <p className="flex items-center justify-center gap-2 text-sm" role="status">
            <Clock aria-hidden className="size-4 shrink-0" />
            {t("oversight.handshake.confirming")}
          </p>
          {h.online ? null : (
            <p className="flex items-center justify-center gap-2 text-sm text-muted">
              <CloudSlash aria-hidden className="size-4 shrink-0" />
              {t("oversight.handshake.code.offline")}
            </p>
          )}
        </div>
      ) : null}

      {stage === "expired" ? (
        <Notice kind="info" role="status" title={t("oversight.handshake.code.expired")}>
          {t("oversight.handshake.code.expiredWhy")}
        </Notice>
      ) : null}
      {stage === "no_connection" ? (
        <Notice kind="warning" role="alert" title={t("oversight.handshake.code.noConnection")}>
          {t("oversight.handshake.code.noConnectionWhy")}
        </Notice>
      ) : null}
      {stage === "failed" ? (
        <Notice kind="danger" role="alert" title={t("oversight.handshake.code.failed")}>
          {h.failedReason ? (
            <FailedWhy reason={h.failedReason} />
          ) : (
            t("oversight.handshake.code.failedWhy")
          )}
        </Notice>
      ) : null}

      {stage === "confirmed" ? (
        <Notice
          kind="success"
          role="status"
          title={t(`oversight.handshake.result.${phase}.confirmed`)}
        >
          {t("oversight.handshake.result.confirmedWhy")}
        </Notice>
      ) : null}
      {stage === "refused" ? (
        <Notice kind="info" role="status" title={t("oversight.handshake.result.refused")}>
          {t("oversight.handshake.result.refusedWhy")}
        </Notice>
      ) : null}
      {stage === "skipped" ? (
        <Notice kind="info" role="status" title={t("oversight.handshake.result.skipped")}>
          {t("oversight.handshake.result.skippedWhy")}
        </Notice>
      ) : null}

      {stage === "showing" && h.held ? (
        <section className="space-y-2">
          <p className="text-sm text-muted">{t("oversight.handshake.public.why")}</p>
          {showLink ? (
            <CodePanel
              code={publicLinkOf(window.location.origin, h.held.publicToken)}
              copiedLabel={t("oversight.handshake.public.copied")}
              copyLabel={t("oversight.handshake.public.copy")}
              label={t("oversight.handshake.public.link")}
            />
          ) : (
            <Button size="sm" variant="secondary" onPress={() => setShowLink(true)}>
              <Link aria-hidden className="size-4" />
              {t("oversight.handshake.public.show")}
            </Button>
          )}
        </section>
      ) : null}

      {phase === "close" && onHandPhone && !finished && stage !== "starting" ? (
        <section className="space-y-2">
          <p className="text-sm text-muted">{t("oversight.handshake.hand.why")}</p>
          <Button size="sm" variant="secondary" onPress={onHandPhone}>
            {t("oversight.handshake.hand.action")}
          </Button>
        </section>
      ) : null}
    </div>
  );

  return { title: t(`oversight.handshake.sheet.${phase}.title`), kicker: academy, body, footer };
}

/** The code on a sheet over the page (the visit's page, before the start). */
function HandshakeSheet(props: HandshakeViewProps) {
  const view = useHandshakeView(props);
  return (
    <OverlaySheet
      footer={view.footer}
      kicker={view.kicker}
      title={view.title}
      onClose={props.onClose}
    >
      {view.body}
    </OverlaySheet>
  );
}

/** The code inside a form (the sign-off, which may itself be a sheet): in place, Escape puts it away. */
function HandshakeInline(props: HandshakeViewProps) {
  const view = useHandshakeView({ ...props, quiet: true });
  return (
    <div
      aria-label={view.title}
      className="space-y-4 rounded-surface border border-separator p-3.5"
      role="group"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        props.onClose();
      }}
    >
      {view.body}
      {view.footer ? <div className="flex flex-wrap justify-end gap-2">{view.footer}</div> : null}
    </div>
  );
}

function FailedWhy({ reason }: { reason: string }) {
  const { t, td } = useI18n();
  return <>{td(`oversight.handshake.error.${reason}`, t("oversight.handshake.code.failedWhy"))}</>;
}

/** "The academy can't confirm now": the reason, in words, and the skip; the record says it was not confirmed. */
function SkipForm({
  busy,
  error,
  onBack,
  onSend,
}: {
  busy: boolean;
  error: unknown;
  onBack: () => void;
  onSend: (reason: HandshakeSkipReason) => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState<HandshakeSkipReason | null>(null);
  const [needed, setNeeded] = useState(false);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{t("oversight.handshake.skip.why")}</p>
      <ChoiceCards
        label={t("oversight.handshake.skip.reasonLabel")}
        options={SKIP_REASONS.map((id) => ({
          id,
          label: t(`oversight.handshake.skip.reason.${id}`),
        }))}
        value={reason}
        onChange={(next) => {
          setReason(next);
          setNeeded(false);
        }}
      />
      {needed ? (
        <p className="text-sm text-danger" role="alert">
          {t("oversight.handshake.skip.needed")}
        </p>
      ) : null}
      {error ? (
        <Notice
          kind="danger"
          role="alert"
          title={t(
            isApiError(error, "failed_precondition")
              ? "oversight.handshake.skip.already"
              : "oversight.handshake.skip.failed",
          )}
        />
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button isDisabled={busy} size="sm" variant="secondary" onPress={onBack}>
          {t("oversight.handshake.skip.back")}
        </Button>
        <Button
          isPending={busy}
          size="sm"
          variant="primary"
          onPress={() => (reason ? onSend(reason) : setNeeded(true))}
        >
          {t("oversight.handshake.skip.send")}
        </Button>
      </div>
    </div>
  );
}
