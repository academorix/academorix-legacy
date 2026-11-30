import type {
  EvidenceDecision,
  EvidenceDocumentView,
  EvidenceItem,
  OversightSession,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useDecideEvidence,
  useEvidenceItem,
  useIntentKey,
  useOpenEvidenceDocument,
  useReturnEvidenceUnread,
} from "@academorix/oversight-api/react";
import { ChevronLeft, ChevronRight, CircleCheck, FileText, Lock } from "@gravity-ui/icons";
import { Button, FieldError, TextArea, TextField } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { GateChip, Ltr, OfficialLine, useCaseWords } from "@/components/case-kit/case-kit";
import { useEditGuard } from "@/components/conflict-guard/conflict-guard";
import { EntityLink } from "@/components/entity-link/entity-link";
import {
  EvidenceStatusChip,
  EvidenceValueText,
  SafetyChip,
  useWaitWords,
} from "@/components/evidence-kit/evidence-kit";
import { FieldLabel } from "@/components/field-label/field-label";
import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { Fact, Facts, Loading, OrgTile, Panel } from "@/components/kit/kit";
import { OpenFileButton } from "@/components/signed-link/signed-link";
import { EmptyState } from "@/components/kit-console/empty-state";
import { ErrorState } from "@/components/kit-console/error-state";
import { IconButton } from "@/components/kit-console/icon-button";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { Notice } from "@/components/notice/notice";
import { OverlayConfirm } from "@/components/overlay/overlay";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * Reviewing one piece of evidence (design canvas, board CcEvidenceReview): the document beside
 * what the academy entered, what to check, and the decision. The document is not part of the
 * item: it opens through a signed link that lasts a few minutes, and every opening is recorded
 * in the academy's log and the official's. Download is off. Evidence that names a child is
 * closed unread and returned. The demo holds no file: the server answers the first page as
 * fields, and the link's end is counted here from the moment it opened.
 */

const REASON_MAX = 500;

function Document({ item }: { item: EvidenceItem }) {
  const { t, td, text } = useI18n();
  const { n, time } = useFmt();
  const sentence = useTextRef();
  const open = useOpenEvidenceDocument();
  const [view, setView] = useState<EvidenceDocumentView | null>(null);
  const [expired, setExpired] = useState(false);

  // The signed link stops working after the time the server gave it.
  useEffect(() => {
    if (!view) return;
    const timer = window.setTimeout(() => setExpired(true), view.lastsSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [view]);

  const ask = () =>
    open.mutate(
      { itemId: item.id },
      {
        onSuccess: (doc) => {
          setExpired(false);
          setView(doc);
        },
        onError: () => notify.error(t("oversight.evidence.doc.error")),
      },
    );

  const name = sentence("oversight.evidence.", item.document);
  if (!item.file)
    return (
      <Panel title={name}>
        <EmptyState
          icon={<FileText aria-hidden className="size-5" />}
          title={t("oversight.evidence.doc.none.title")}
          why={
            item.status === "returned_unread"
              ? t("oversight.evidence.doc.removed")
              : t("oversight.evidence.doc.none.why")
          }
        />
      </Panel>
    );

  const file = (
    <span className="text-sm text-muted">
      <Ltr>{item.file.name}</Ltr> ·{" "}
      {t("oversight.evidence.doc.size", { pages: item.file.pages, size: n(item.file.sizeKb) })}
    </span>
  );

  if (!view || expired)
    return (
      <Panel aside={file} title={name}>
        <EmptyState
          action={
            item.can.open ? (
              <Button isPending={open.isPending} size="sm" variant="secondary" onPress={ask}>
                {expired ? t("oversight.evidence.doc.openAgain") : t("oversight.evidence.doc.open")}
              </Button>
            ) : undefined
          }
          icon={<Lock aria-hidden className="size-5" />}
          title={
            expired
              ? t("oversight.evidence.doc.expired.title")
              : t("oversight.evidence.doc.closed.title")
          }
          why={
            expired && view
              ? t("oversight.evidence.doc.expired.why", {
                  minutes: Math.round(view.lastsSeconds / 60),
                  time: time(view.expiresAt),
                })
              : item.can.open
                ? t("oversight.evidence.doc.closed.why")
                : t("oversight.evidence.doc.closed.notYours")
          }
        />
      </Panel>
    );

  return (
    <Panel aside={file} title={name}>
      <div className="space-y-3">
        <Notice
          kind="info"
          title={t("oversight.evidence.doc.signed", {
            opened: time(view.openedAt),
            expires: time(view.expiresAt),
            academy: text(item.academy.name),
          })}
        />
        <OpenFileButton fileId={view.fileId} name={view.file.name} />
        <article
          aria-label={t("oversight.evidence.doc.page", { page: 1, pages: view.file.pages })}
          className="space-y-4 rounded-surface border border-separator bg-surface-secondary p-5 text-sm"
        >
          <header className="space-y-0.5">
            <h3 className="type-section-title">
              {sentence("oversight.evidence.", view.page.title)}
            </h3>
            {view.page.issuer ? <p className="text-muted">{text(view.page.issuer)}</p> : null}
            <p className="text-xs text-muted">
              {t("oversight.evidence.doc.page", { page: 1, pages: view.file.pages })}
            </p>
          </header>
          <Facts>
            {view.page.fields.map((f) => (
              <Fact key={f.key} label={td(`oversight.evidence.field.${f.key}`, f.key)}>
                <EvidenceValueText value={f.value} />
              </Fact>
            ))}
          </Facts>
          {view.page.note ? (
            <p className="text-muted">{sentence("oversight.evidence.", view.page.note)}</p>
          ) : null}
        </article>
      </div>
    </Panel>
  );
}

function Decision({
  item,
  reload,
  onNext,
}: {
  item: EvidenceItem;
  /** Asks the server for the item again and answers its revision. */
  reload: () => Promise<string | undefined>;
  onNext: () => void;
}) {
  const { t, td, text } = useI18n();
  const { n, day } = useFmt();
  const sentence = useTextRef();
  const decide = useDecideEvidence();
  const giveBack = useReturnEvidenceUnread();
  // One intent per decision on this item (a retry after a lost answer replays the first attempt).
  // The decision is recorded on the item as the reviewer saw it (its revision): an item another
  // reviewer decided or returned meanwhile is "This changed while you were editing", the words kept.
  const intent = useIntentKey();
  const returnKey = useIntentKey();
  const guard = useEditGuard({ revision: item.revision, reload, intent });
  const [decision, setDecision] = useState<EvidenceDecision | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [fieldErrors, setFieldErrors] = useState<readonly string[]>([]);
  const [returning, setReturning] = useState(false);
  const needsReason = decision === "ask_again" || decision === "reject";
  const name = sentence("oversight.evidence.", item.document);

  const failed = (error: unknown) => {
    if (guard.failed(error)) return;
    // A refusal for a person in the words is kept as `person:<field>`, said at that field.
    if (isPersonRefusal(error)) setFieldErrors(error.details.map((d) => `person:${d.field}`));
    else if (isApiError(error, "invalid_argument") && error.details.length)
      setFieldErrors(error.details.map((d) => d.field));
    else if (isApiError(error, "failed_precondition") && error.reason === "already_decided")
      notify.error(t("oversight.evidence.decision.already"));
    else if (isApiError(error, "permission_denied"))
      notify.error(t("oversight.evidence.decision.denied"));
    else notify.error(t("oversight.evidence.decision.error"));
  };

  if (item.decision || item.decisions.length === 0)
    return (
      <Panel title={t("oversight.evidence.decision.title")}>
        <div className="space-y-3 text-sm">
          <EvidenceStatusChip row={item} />
          {item.decision ? (
            <>
              <OfficialLine official={item.decision.by} role={day(item.decision.at.slice(0, 10))} />
              {item.status === "returned_unread" ? (
                <p className="text-muted">{t("oversight.evidence.returned.body")}</p>
              ) : null}
              <section className="space-y-1 rounded-surface border border-separator p-3">
                <h3 className="text-xs font-semibold text-muted">
                  {t("oversight.evidence.decision.academySees")}
                </h3>
                <p className="font-medium">{name}</p>
                <p>
                  {td(`oversight.evidence.sees.${item.status}`, item.status, {
                    date: day(item.decision.at.slice(0, 10)),
                  })}
                </p>
                {item.decision.reason ? (
                  <p className="whitespace-pre-wrap text-muted">{item.decision.reason}</p>
                ) : null}
              </section>
              {item.status === "returned_unread" ? (
                <p className="text-xs text-muted">{t("oversight.evidence.returned.logs")}</p>
              ) : null}
            </>
          ) : (
            <p className="text-muted">
              {item.status === "escalated"
                ? t("oversight.evidence.decision.escalated")
                : t("oversight.evidence.decision.notYours")}
            </p>
          )}
        </div>
      </Panel>
    );

  return (
    <Panel title={t("oversight.evidence.decision.title")}>
      <form
        noValidate
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!decision) {
            setFieldErrors(["decision"]);
            return;
          }
          setFieldErrors([]);
          decide.mutate(
            {
              itemId: item.id,
              decision,
              ...(needsReason ? { reason } : {}),
              ...(note.trim() ? { note } : {}),
              ...guard.field,
            },
            {
              intentKey: intent,
              onSuccess: () => {
                notify.success(
                  t("oversight.evidence.decision.recorded", {
                    name: text(item.academy.name),
                  }),
                );
                onNext();
              },
              onError: failed,
            },
          );
        }}
      >
        {guard.notice}
        <div className="space-y-2">
          <ChoiceCards
            columns={2}
            label={t("oversight.evidence.decision.label")}
            options={item.decisions.map((d) => ({
              id: d,
              label: t(`oversight.evidence.decision.option.${d}`),
              description: t(`oversight.evidence.decision.hint.${d}`),
            }))}
            value={decision}
            onChange={(d) => {
              setDecision(d);
              setFieldErrors([]);
            }}
          />
          {fieldErrors.includes("decision") ? (
            <p className="text-sm text-danger" role="alert">
              {t("oversight.evidence.decision.choose")}
            </p>
          ) : null}
        </div>

        {needsReason ? (
          <CountedText
            counter={t("oversight.issue.counter", { count: n(reason.length), max: n(REASON_MAX) })}
            description={t("oversight.evidence.decision.reasonHint")}
            errorMessage={
              fieldErrors.includes("person:reason")
                ? t("oversight.person.refused")
                : fieldErrors.includes("reason")
                  ? t("oversight.evidence.decision.reasonError")
                  : undefined
            }
            label={t("oversight.evidence.decision.reason")}
            max={REASON_MAX}
            rows={3}
            value={reason}
            onChange={setReason}
          />
        ) : null}

        <TextField
          fullWidth
          className="w-full"
          isInvalid={fieldErrors.includes("person:note")}
          value={note}
          onChange={setNote}
        >
          <FieldLabel optional>{t("oversight.evidence.decision.note")}</FieldLabel>
          <TextArea fullWidth className="text-base sm:text-sm" maxLength={REASON_MAX} rows={2} />
          <span className="text-xs text-muted">{t("oversight.evidence.decision.noteHint")}</span>
          {fieldErrors.includes("person:note") ? (
            <FieldError>{t("oversight.person.refused")}</FieldError>
          ) : null}
        </TextField>

        {decision && decision !== "escalate" ? (
          <section className="space-y-1 rounded-surface border border-separator p-3 text-sm">
            <h3 className="text-xs font-semibold text-muted">
              {t("oversight.evidence.decision.academySees")}
            </h3>
            <p className="font-medium">{name}</p>
            <p>{t(`oversight.evidence.preview.${decision}`)}</p>
            {needsReason && reason.trim() ? (
              <p className="whitespace-pre-wrap text-muted">{reason}</p>
            ) : null}
          </section>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-4">
          {item.can.returnUnread ? (
            <div className="space-y-1">
              <p className="text-xs text-muted">{t("oversight.evidence.child.ask")}</p>
              <Button size="sm" variant="danger-soft" onPress={() => setReturning(true)}>
                {t("oversight.evidence.child.action")}
              </Button>
            </div>
          ) : (
            <span />
          )}
          <div className="space-y-1 text-end">
            <p className="text-xs text-muted">{t("oversight.evidence.decision.logged")}</p>
            <Button
              isDisabled={guard.changed}
              isPending={decide.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.evidence.decision.record")}
            </Button>
          </div>
        </div>
      </form>

      <OverlayConfirm
        body={t("oversight.evidence.child.body")}
        confirmLabel={t("oversight.evidence.child.confirm")}
        isOpen={returning}
        isPending={giveBack.isPending}
        title={t("oversight.evidence.child.title")}
        tone="danger"
        onCancel={() => setReturning(false)}
        onConfirm={() =>
          giveBack.mutate(
            { itemId: item.id },
            {
              intentKey: returnKey,
              onSuccess: () => {
                setReturning(false);
                notify.success(t("oversight.evidence.child.done"));
              },
              onError: (error) => {
                setReturning(false);
                failed(error);
              },
            },
          )
        }
      />
    </Panel>
  );
}

export function EvidenceReviewScreen({ session }: { session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { n, day } = useFmt();
  const names = useNames();
  const words = useCaseWords();
  const wait = useWaitWords();
  const sentence = useTextRef();
  const navigate = useNavigate();
  const itemId = useParams().itemId ?? "";
  const query = useEvidenceItem(itemId || null);
  const to = (id: string) =>
    void navigate(`/evidence/${encodeURIComponent(id)}`, { replace: true });

  if (query.data === undefined) {
    if (query.isError)
      return (
        <PageShell variant="list">
          <SubPageHeader fallback="/evidence" title={t("oversight.nav.evidence")} />
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </PageShell>
      );
    return <Loading rows={8} />;
  }
  const item = query.data;
  const { previous, next } = item;

  return (
    <PageShell variant="list">
      <header className="space-y-3">
        <SubPageHeader
          actions={
            <>
              {previous ? (
                <IconButton
                  label={t("oversight.evidence.previous", { name: text(previous.academy.name) })}
                  onPress={() => to(previous.id)}
                >
                  <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                </IconButton>
              ) : null}
              {next ? (
                <>
                  <IconButton
                    label={t("oversight.evidence.next", { name: text(next.academy.name) })}
                    onPress={() => to(next.id)}
                  >
                    <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
                  </IconButton>
                  <Button size="sm" variant="secondary" onPress={() => to(next.id)}>
                    {t("oversight.evidence.skip")}
                  </Button>
                </>
              ) : null}
            </>
          }
          fallback="/evidence"
          title={sentence("oversight.evidence.", item.document)}
        />
        <div className="flex items-start gap-3">
          <OrgTile initials={item.initials} size="lg" />
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {item.status === "waiting" ? (
                <span className="font-medium">
                  {t("oversight.evidence.waitingFor", { time: wait(item.waitingMinutes) })}
                </span>
              ) : null}
              <EvidenceStatusChip row={item} />
              {item.gate ? <GateChip /> : null}
              {item.safety ? <SafetyChip /> : null}
              {item.context ? (
                <span className="text-muted">{sentence("oversight.evidence.", item.context)}</span>
              ) : null}
              {item.licence ? (
                <span className="text-muted">
                  {t("oversight.evidence.licenceEnds", { date: day(item.licence.validTo) })}
                </span>
              ) : null}
            </div>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              <EntityLink entity={{ kind: "academy", id: item.academy.id }}>
                {text(item.academy.name)}
              </EntityLink>
              <span>
                · {item.place ? `${text(item.place)} · ` : ""}
                {names.office(item.officeId)}
              </span>
              <span>
                · {t("oversight.drawer.reportsThrough")}{" "}
                {td(`oversight.through.${item.reportsThrough}`, item.reportsThrough)}
              </span>
              <span>
                · {words.standard(item.standardKey)} (<Ltr>{item.standardKey}</Ltr>)
              </span>
              <span>
                ·{" "}
                {t("oversight.standards.pillarWeight", {
                  pillar: t(`oversight.pillar.${item.pillar}`),
                  weight: n(item.weight),
                  of: n(item.pillarWeight),
                })}
              </span>
            </p>
          </div>
        </div>
      </header>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Document key={item.id} item={item} />
        <div className="space-y-4">
          <Panel title={t("oversight.evidence.entered.title")}>
            <Facts>
              {item.entered.map((f) => (
                <Fact key={f.key} label={td(`oversight.evidence.field.${f.key}`, f.key)}>
                  <EvidenceValueText value={f.value} />
                </Fact>
              ))}
            </Facts>
          </Panel>
          <Panel title={t("oversight.evidence.checks.title")}>
            <ul className="space-y-2 text-sm">
              {item.checks.map((c) => (
                <li key={c.key} className="flex items-start gap-2">
                  <CircleCheck aria-hidden className="mt-1 size-4 shrink-0 text-muted" />
                  <span>
                    {td(`oversight.evidence.check.${c.key}`, c.key, {
                      pages: item.file?.pages ?? 0,
                    })}
                    {c.detail ? (
                      <span className="block text-xs text-muted">
                        <EvidenceValueText value={c.detail} />
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
          <Decision
            key={item.id}
            item={item}
            reload={async () => (await query.refetch()).data?.revision}
            onNext={() => {
              if (next) to(next.id);
              else void navigate("/evidence");
            }}
          />
        </div>
      </div>
      {session.can.reviewEvidence ? null : (
        <p className="text-xs text-muted">{t("oversight.evidence.decision.notYours")}</p>
      )}
    </PageShell>
  );
}
