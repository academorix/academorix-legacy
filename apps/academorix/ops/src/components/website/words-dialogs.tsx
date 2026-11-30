import { ArrowUturnCcwLeft, CircleInfo, Person, TriangleExclamation } from "@gravity-ui/icons";
import {
  AlertDialog,
  Button,
  Chip,
  Description,
  FieldError,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useEffect, useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { useI18n } from "@/components/i18n/i18n";
import { listJoin } from "@/functions/list-join.function";
import { dirOfLocale } from "@/functions/words-languages.function";
import { moment } from "@/functions/website-dates.function";
import { ActionError } from "@/components/ui";
import { diffWords, type DiffPart, type WordLocale } from "@/functions/words-text.function";
import type {
  WordChange,
  WordOverrider,
  WordsDraft,
  WordsImportPlan,
  WordsImportReading,
  WordsImportResult,
  WordsReseedPreview,
  WordsVersion,
} from "@/functions/words-view.function";

import { useLanguageName } from "./words-languages";

/*
 * The two overlays of Ops → Website → Words: the second operator's approval (what changes, then
 * approve or reject with a reason; the author sees the same and cannot decide) and "Restore vN?"
 * (an old version comes back as a new draft, nothing goes live).
 */

function Marked({ parts, locale }: { parts: readonly DiffPart[]; locale: WordLocale }) {
  return (
    <span dir={dirOfLocale(locale)} lang={locale}>
      {parts.map((p, i) =>
        p.kind === "same" ? (
          <span key={i}>{p.text}</span>
        ) : p.kind === "removed" ? (
          <del key={i} className="rounded-control bg-danger-soft px-0.5">
            {p.text}
          </del>
        ) : (
          <ins key={i} className="rounded-control bg-success-soft px-0.5 underline">
            {p.text}
          </ins>
        ),
      )}
    </span>
  );
}

export function ApprovalDrawer({
  isOpen,
  draft,
  changes,
  isPending,
  error,
  onClose,
  onApprove,
  onReject,
}: {
  isOpen: boolean;
  draft: WordsDraft;
  changes: readonly WordChange[];
  isPending: boolean;
  error: unknown;
  onClose: () => void;
  onApprove: () => void;
  onReject: (reason: string) => void;
}) {
  const { t, format } = useI18n();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const phrases = new Set(changes.map((c) => c.key)).size;
  const waiting = draft.status === "waiting";
  const decide = waiting && draft.canApprove;
  const reasonOk = reason.trim().length >= 10;
  return (
    <DetailDrawer
      eyebrow={t("ops.words.approvalEyebrow")}
      footer={
        decide ? (
          <>
            <Button
              isPending={isPending}
              className="border-danger text-danger"
              variant="outline"
              onPress={() => {
                setTried(true);
                if (reasonOk) onReject(reason.trim());
              }}
            >
              {t("ops.words.reject")}
            </Button>
            <Button isPending={isPending} variant="primary" onPress={onApprove}>
              {t("ops.words.approve")}
            </Button>
          </>
        ) : null
      }
      isOpen={isOpen}
      title={t("ops.words.approvalTitle", { version: draft.version })}
      onClose={onClose}
    >
      <div className="space-y-1">
        <p className="type-small font-semibold">
          {t("ops.words.asksToPublish", {
            name: draft.sentBy ?? "",
            count: format.number(phrases),
          })}
        </p>
        <p className="type-caption text-muted">
          {draft.sentAt
            ? t("ops.words.requestedAt", {
                at: moment(format, draft.sentAt, (time) => t("ops.words.today", { time })),
              })
            : ""}
        </p>
        {draft.note ? (
          <p className="type-small text-muted" dir="auto">
            {`“${draft.note}”`}
          </p>
        ) : null}
      </div>
      <ul aria-label={t("ops.words.changesLabel")} className="space-y-3">
        {changes.map((c) => (
          <li
            key={`${c.key}:${c.locale}`}
            className="space-y-1 rounded-control bg-surface-secondary p-3 type-small"
          >
            <p className="font-mono! type-caption text-muted" dir="ltr">
              {`${c.key} · ${t(`ops.words.lang.${c.locale}`)}`}
            </p>
            <p className="grid grid-cols-[3rem_1fr] gap-2">
              <span className="font-mono! type-caption text-muted">
                {t("ops.words.state.live")}
              </span>
              <Marked locale={c.locale} parts={diffWords(c.live, c.draft, "live")} />
            </p>
            <p className="grid grid-cols-[3rem_1fr] gap-2">
              <span className="font-mono! type-caption text-muted">
                {t("ops.words.state.draft")}
              </span>
              <Marked locale={c.locale} parts={diffWords(c.live, c.draft, "draft")} />
            </p>
          </li>
        ))}
      </ul>
      {decide ? (
        <TextField
          isInvalid={tried && !reasonOk}
          name="reject-reason"
          value={reason}
          onChange={setReason}
        >
          <Label>{t("ops.words.rejectReason")}</Label>
          <TextArea maxLength={500} placeholder={t("ops.words.rejectPlaceholder")} rows={3} />
          <Description>{t("ops.words.rejectHint")}</Description>
          <FieldError>{t("ops.detail.reasonShort")}</FieldError>
        </TextField>
      ) : (
        <div className="flex items-start gap-3 rounded-control bg-surface-secondary p-3 type-small">
          <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p>{waiting ? t("ops.words.cannotApproveOwn") : t("ops.words.approvalClosed")}</p>
        </div>
      )}
      <ActionError error={error} />
    </DetailDrawer>
  );
}

export function RestoreDialog({
  version,
  draftVersion,
  liveVersion,
  isPending,
  error,
  onClose,
  onConfirm,
}: {
  version: WordsVersion | null;
  draftVersion: number;
  liveVersion: number | null;
  isPending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (v: WordsVersion) => void;
}) {
  const { t, format } = useI18n();
  return (
    <AlertDialog.Backdrop isOpen={version !== null} onOpenChange={(o) => (o ? null : onClose())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="rounded-surface sm:max-w-[480px]">
          {version ? (
            <>
              <AlertDialog.Header>
                <AlertDialog.Heading className="type-small font-semibold">
                  {t("ops.words.restoreTitle", { version: version.version })}
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body className="space-y-3">
                <p className="type-caption text-muted">
                  {t("ops.words.restoreMeta", {
                    at: moment(format, version.at, (time) => t("ops.words.today", { time })),
                    name: version.author,
                  })}
                </p>
                <div className="flex items-start gap-3 rounded-control bg-surface-secondary p-3 type-small">
                  <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
                  <div className="space-y-1">
                    <p className="font-semibold">
                      {t("ops.words.restoreReplaced", {
                        draft: draftVersion,
                        version: version.version,
                        next: draftVersion + 1,
                      })}
                    </p>
                    <p className="text-muted">
                      {t("ops.words.restoreKept", {
                        draft: draftVersion,
                        live: liveVersion ?? 0,
                        next: draftVersion + 1,
                      })}
                    </p>
                  </div>
                </div>
                <ActionError error={error} />
              </AlertDialog.Body>
              <AlertDialog.Footer className="justify-between">
                <Button slot="close" variant="ghost">
                  {t("ops.tenants.cancel")}
                </Button>
                <Button
                  isPending={isPending}
                  variant="secondary"
                  onPress={() => onConfirm(version)}
                >
                  <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                  {t("ops.words.restoreAs", { next: draftVersion + 1 })}
                </Button>
              </AlertDialog.Footer>
            </>
          ) : null}
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

/** "3 academies override this: See which": who writes their own words for a phrase, in which languages. */
export function OverridersDrawer({
  phrase,
  isLoading,
  error,
  total,
  academies,
  onClose,
}: {
  /** The phrase's key and its English words; null closes the drawer. */
  phrase: { key: string; text: string } | null;
  isLoading: boolean;
  error: unknown;
  total: number;
  academies: readonly WordOverrider[];
  onClose: () => void;
}) {
  const { t, format } = useI18n();
  return (
    <DetailDrawer
      eyebrow={phrase?.key}
      isOpen={phrase !== null}
      title={t("ops.words.overridersTitle", { count: format.number(total) })}
      onClose={onClose}
    >
      {phrase ? (
        <p className="type-small text-muted" dir="auto">
          {`“${phrase.text}”`}
        </p>
      ) : null}
      {error ? (
        <ActionError error={error} />
      ) : isLoading ? (
        <p className="type-small text-muted" role="status">
          {t("ops.state.loading")}
        </p>
      ) : (
        <>
          <ul aria-label={t("ops.words.overridersLabel")} className="flex flex-col gap-1">
            {academies.map((a) => (
              <li
                key={a.id}
                className="flex items-center justify-between gap-3 rounded-control px-2 py-2"
              >
                <span className="flex min-w-0 items-center gap-3 type-small font-semibold">
                  <Person aria-hidden className="size-4 shrink-0 text-muted" />
                  <span className="truncate" dir="auto">
                    {a.name}
                  </span>
                </span>
                <span className="flex shrink-0 gap-1">
                  {a.locales.map((l) => (
                    <Chip key={l} size="sm" variant="secondary">
                      <Chip.Label>{t(`ops.words.lang.${l}`)}</Chip.Label>
                    </Chip>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          {total > academies.length ? (
            <p className="type-caption text-muted">
              {t("ops.words.overridersMore", {
                shown: format.number(academies.length),
                total: format.number(total),
              })}
            </p>
          ) : null}
          <p className="type-caption text-muted">{t("ops.words.overridersRule")}</p>
        </>
      )}
    </DetailDrawer>
  );
}

/**
 * Reseed: put the code's phrases over the catalogue. A phrase an operator has reworded is kept; the
 * rest are added or updated as one published version (a second run changes nothing). Asks for a
 * fresh second factor when sent.
 */
export function ReseedDialog({
  isOpen,
  preview,
  isPending,
  error,
  onClose,
  onConfirm,
}: {
  isOpen: boolean;
  preview: WordsReseedPreview | null;
  isPending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t, format } = useI18n();
  const nothing = preview !== null && preview.add === 0 && preview.update === 0;
  return (
    <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={(o) => (o ? null : onClose())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="rounded-surface sm:max-w-[480px]">
          <AlertDialog.Header>
            <AlertDialog.Heading className="type-small font-semibold">
              {t("ops.words.reseedTitle")}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            <p className="type-small text-muted">{t("ops.words.reseedBody")}</p>
            {preview ? (
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 type-small">
                <dt>{t("ops.words.reseedAdd")}</dt>
                <dd className="font-semibold tabular-nums">{format.number(preview.add)}</dd>
                <dt>{t("ops.words.reseedUpdate")}</dt>
                <dd className="font-semibold tabular-nums">{format.number(preview.update)}</dd>
                <dt>{t("ops.words.reseedKeep")}</dt>
                <dd className="font-semibold tabular-nums">{format.number(preview.keep)}</dd>
              </dl>
            ) : (
              <p className="type-small text-muted" role="status">
                {t("ops.state.loading")}
              </p>
            )}
            {nothing ? (
              <p className="type-small font-semibold">{t("ops.words.reseedNothing")}</p>
            ) : null}
            <p className="type-caption text-muted">{t("ops.words.reseedRecorded")}</p>
            <ActionError error={error} />
          </AlertDialog.Body>
          <AlertDialog.Footer className="justify-between">
            <Button slot="close" variant="ghost">
              {t("ops.tenants.cancel")}
            </Button>
            <Button
              isDisabled={preview === null || nothing}
              isPending={isPending}
              variant="primary"
              onPress={onConfirm}
            >
              {t("ops.words.reseedConfirm")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

type ImportState =
  | { step: "reading" }
  | { step: "bad"; problem: Extract<WordsImportReading, { ok: false }>["problem"] }
  | { step: "ready"; plan: WordsImportPlan }
  | { step: "writing"; plan: WordsImportPlan; done: number }
  | { step: "done"; plan: WordsImportPlan; result: WordsImportResult }
  | { step: "failed"; error: unknown };

/**
 * Import words from a file (the export's own shape: `key`, then a `draft_<code>` or `<code>` column per
 * language). The file is read and checked first and the dialog says what would change: phrases that
 * differ, phrases already the same, keys the catalogue does not have, phrases that would not pass the
 * checks. Confirming puts the changed phrases in the draft, one at a time through the same edit the
 * screen makes; nothing goes live until a second operator approves, as with any change.
 */
export function ImportDialog({
  file,
  read,
  apply,
  onClose,
}: {
  file: File | null;
  read: (file: File) => Promise<WordsImportReading>;
  apply: (
    plan: WordsImportPlan,
    onProgress?: (done: number, total: number) => void,
  ) => Promise<WordsImportResult>;
  onClose: () => void;
}) {
  const { t, format, locale } = useI18n();
  const name = useLanguageName();
  const [state, setState] = useState<ImportState>({ step: "reading" });
  useEffect(() => {
    if (!file) return;
    let live = true;
    read(file)
      .then((r) => {
        if (live)
          setState(r.ok ? { step: "ready", plan: r.plan } : { step: "bad", problem: r.problem });
      })
      .catch((e: unknown) => live && setState({ step: "failed", error: e }));
    return () => {
      live = false;
    };
  }, [file, read]);
  const plan = "plan" in state ? state.plan : null;
  const busy = state.step === "writing";
  const run = () => {
    if (state.step !== "ready") return;
    const p = state.plan;
    setState({ step: "writing", plan: p, done: 0 });
    apply(p, (done) => setState({ step: "writing", plan: p, done }))
      .then((result) => setState({ step: "done", plan: p, result }))
      .catch((e: unknown) => setState({ step: "failed", error: e }));
  };
  const count = (n: number) => format.number(n);
  return (
    <AlertDialog.Backdrop
      isOpen={file !== null}
      onOpenChange={(o) => (o || busy ? null : onClose())}
    >
      <AlertDialog.Container>
        <AlertDialog.Dialog className="rounded-surface sm:max-w-[520px]">
          <AlertDialog.Header>
            <AlertDialog.Heading className="type-small font-semibold">
              {t("ops.words.importTitle")}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            <p className="type-caption text-muted" dir="auto">
              {file?.name}
            </p>
            {state.step === "reading" ? (
              <p className="type-small text-muted" role="status">
                {t("ops.words.importReading")}
              </p>
            ) : null}
            {state.step === "bad" ? (
              <p className="flex items-start gap-3 type-small text-danger" role="alert">
                <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
                {t(`ops.words.importBad.${state.problem}`)}
              </p>
            ) : null}
            {state.step === "failed" ? <ActionError error={state.error} /> : null}
            {plan ? (
              <>
                <p className="type-small text-muted">
                  {t("ops.words.importLanguages", {
                    languages: listJoin(plan.languages.map(name), locale),
                  })}
                </p>
                <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 type-small">
                  <dt>{t("ops.words.importChange")}</dt>
                  <dd className="font-semibold tabular-nums">{count(plan.change.length)}</dd>
                  <dt>{t("ops.words.importSame")}</dt>
                  <dd className="font-semibold tabular-nums">{count(plan.same)}</dd>
                  <dt>{t("ops.words.importUnknown")}</dt>
                  <dd className="font-semibold tabular-nums">{count(plan.unknown.length)}</dd>
                  <dt>{t("ops.words.importSkipped")}</dt>
                  <dd className="font-semibold tabular-nums">{count(plan.skipped)}</dd>
                  <dt>{t("ops.words.importRefused")}</dt>
                  <dd className="font-semibold tabular-nums">{count(plan.refused.length)}</dd>
                </dl>
                {plan.refused.length > 0 ? (
                  <ul
                    aria-label={t("ops.words.importRefused")}
                    className="space-y-1 rounded-control bg-danger-soft p-3 type-caption text-danger"
                  >
                    {plan.refused.slice(0, 5).map((r) => (
                      <li key={`${r.key}:${r.locale}`} dir="ltr">
                        {`${r.key} · ${r.locale} · `}
                        {t.dynamic(`ops.words.problem.${r.problem}`, r.problem)}
                      </li>
                    ))}
                    {plan.refused.length > 5 ? (
                      <li>{t("ops.words.andMore", { count: count(plan.refused.length - 5) })}</li>
                    ) : null}
                  </ul>
                ) : null}
              </>
            ) : null}
            {state.step === "writing" ? (
              <p className="type-small text-muted" role="status">
                {t("ops.words.importWriting", {
                  done: count(state.done),
                  total: count(state.plan.change.length),
                })}
              </p>
            ) : null}
            {state.step === "done" ? (
              <div className="space-y-1" role="status">
                <p className="type-small font-semibold">
                  {t("ops.words.importDone", { count: state.result.changed })}
                </p>
                {state.result.failed.length > 0 ? (
                  <ul className="space-y-1 type-caption text-danger">
                    {state.result.failed.slice(0, 5).map((f) => (
                      <li key={f.key} dir="ltr">{`${f.key} · ${f.message}`}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            <p className="type-caption text-muted">{t("ops.words.importRule")}</p>
          </AlertDialog.Body>
          <AlertDialog.Footer className="justify-between">
            <Button isDisabled={busy} slot="close" variant="ghost">
              {state.step === "done" ? t("ops.words.importClose") : t("ops.tenants.cancel")}
            </Button>
            {state.step === "done" ? null : (
              <Button
                isDisabled={state.step !== "ready" || state.plan.change.length === 0}
                isPending={busy}
                variant="primary"
                onPress={run}
              >
                {plan && plan.change.length > 0
                  ? t("ops.words.importConfirm", { count: plan.change.length })
                  : t("ops.words.importNothing")}
              </Button>
            )}
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
