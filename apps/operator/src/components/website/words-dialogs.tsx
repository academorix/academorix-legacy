import { ArrowUturnCcwLeft, CircleInfo } from "@gravity-ui/icons";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer";
import { useI18n } from "@/lib/i18n";
import { moment } from "@/lib/website-dates";
import { ActionError } from "@/ui";
import { diffWords, type DiffPart, type WordLocale } from "@/lib/words-text";
import type { WordChange, WordsDraft, WordsVersion } from "@/lib/words-view";

/*
 * The two overlays of Ops → Website → Words: the second operator's approval (what changes, then
 * approve or reject with a reason; the author sees the same and cannot decide) and "Restore vN?"
 * (an old version comes back as a new draft, nothing goes live).
 */

function Marked({ parts, locale }: { parts: readonly DiffPart[]; locale: WordLocale }) {
  return (
    <span dir={locale === "ar" ? "rtl" : "ltr"} lang={locale}>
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
              variant="danger-soft"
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
        <p className="text-sm font-semibold">
          {t("ops.words.asksToPublish", {
            name: draft.sentBy ?? "",
            count: format.number(phrases),
          })}
        </p>
        <p className="text-xs text-muted">
          {draft.sentAt
            ? t("ops.words.requestedAt", {
                at: moment(format, draft.sentAt, (time) => t("ops.words.today", { time })),
              })
            : ""}
        </p>
        {draft.note ? (
          <p className="text-sm text-muted" dir="auto">
            {`“${draft.note}”`}
          </p>
        ) : null}
      </div>
      <ul aria-label={t("ops.words.changesLabel")} className="space-y-3">
        {changes.map((c) => (
          <li
            key={`${c.key}:${c.locale}`}
            className="space-y-1 rounded-control bg-surface-secondary p-3 text-sm"
          >
            <p className="font-mono text-xs text-muted" dir="ltr">
              {`${c.key} · ${t(`ops.words.lang.${c.locale}`)}`}
            </p>
            <p className="grid grid-cols-[3rem_1fr] gap-2">
              <span className="font-mono text-xs text-muted">{t("ops.words.state.live")}</span>
              <Marked locale={c.locale} parts={diffWords(c.live, c.draft, "live")} />
            </p>
            <p className="grid grid-cols-[3rem_1fr] gap-2">
              <span className="font-mono text-xs text-muted">{t("ops.words.state.draft")}</span>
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
        <div className="flex items-start gap-3 rounded-control bg-surface-secondary p-3 text-sm">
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
        <AlertDialog.Dialog className="sm:max-w-[480px]">
          {version ? (
            <>
              <AlertDialog.Header>
                <AlertDialog.Icon status="accent" />
                <AlertDialog.Heading>
                  {t("ops.words.restoreTitle", { version: version.version })}
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body className="space-y-3">
                <p className="text-xs text-muted">
                  {t("ops.words.restoreMeta", {
                    at: moment(format, version.at, (time) => t("ops.words.today", { time })),
                    name: version.author,
                  })}
                </p>
                <div className="flex items-start gap-3 rounded-control bg-surface-secondary p-3 text-sm">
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
              <AlertDialog.Footer>
                <Button slot="close" variant="tertiary">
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
