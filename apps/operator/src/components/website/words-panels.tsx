import {
  ArrowRight,
  CircleExclamation,
  Clock,
  ClockArrowRotateLeft,
  LayoutHeader,
  Pencil,
  Shield,
  CircleCheck,
} from "@gravity-ui/icons";
import { Button, Chip, Description, Label, TextArea, TextField } from "@heroui/react";
import type { ReactNode } from "react";

import { Picker } from "@/components/picker";
import { useI18n } from "@/lib/i18n";
import { DUBAI, moment } from "@/lib/website-dates";
import { diffWords, WORD_LOCALES, type DiffPart, type WordLocale } from "@/lib/words-text";
import type { WordApprover, WordRow, WordsDraft, WordsVersion } from "@/lib/words-view";

/*
 * The panels around the editor on Ops → Website → Words: versions (restore an older one as a new
 * draft), the draft against live for the phrase on screen, and the card that sends the draft to a
 * second operator. A request that waits, and one that was rejected, replace the send card with
 * their own words (board states).
 */

function Card({
  icon,
  title,
  aside,
  children,
}: {
  icon: ReactNode;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 text-base font-semibold">
          <span
            aria-hidden
            className="grid size-8 place-items-center rounded-control border border-separator text-accent-soft-foreground"
          >
            {icon}
          </span>
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function VersionsCard({
  versions,
  canRestore,
  onRestore,
}: {
  versions: readonly WordsVersion[];
  /** An older version can be brought back only while no request is waiting. */
  canRestore: boolean;
  onRestore: (v: WordsVersion) => void;
}) {
  const { t, format } = useI18n();
  const stamp = (at: string) => moment(format, at, (time) => t("ops.words.today", { time }));
  return (
    <Card icon={<ClockArrowRotateLeft className="size-4" />} title={t("ops.words.versions")}>
      <ul aria-label={t("ops.words.versions")} className="flex flex-col gap-1">
        {versions.map((v) => (
          <li
            key={v.version}
            className="flex items-center justify-between gap-3 rounded-control px-2 py-1.5"
          >
            <div className="flex min-w-0 items-center gap-4">
              <span className="w-10 text-sm font-bold tabular-nums">
                {t("ops.words.versionNo", { version: v.version })}
              </span>
              <div className="min-w-0 text-sm">
                <p className="truncate">{v.author}</p>
                <p className="truncate text-xs text-muted">
                  {v.state === "live"
                    ? t("ops.words.approvedAt", { at: stamp(v.at) })
                    : stamp(v.at)}
                </p>
              </div>
            </div>
            {v.state === "draft" ? (
              <Chip size="sm" variant="soft">
                <Pencil aria-hidden className="size-3" />
                <Chip.Label>{t("ops.words.state.draft")}</Chip.Label>
              </Chip>
            ) : v.state === "live" ? (
              <Chip color="success" size="sm" variant="soft">
                <CircleCheck aria-hidden className="size-3" />
                <Chip.Label>{t("ops.words.state.live")}</Chip.Label>
              </Chip>
            ) : (
              <Button
                aria-label={t("ops.words.restoreVersion", { version: v.version })}
                isDisabled={!canRestore}
                size="sm"
                variant="ghost"
                onPress={() => onRestore(v)}
              >
                {t("ops.words.restore")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Marked({ parts, locale }: { parts: readonly DiffPart[]; locale: WordLocale }) {
  const { t } = useI18n();
  return (
    <span dir={locale === "ar" ? "rtl" : "ltr"} lang={locale}>
      {parts.map((p, i) =>
        p.kind === "same" ? (
          <span key={i}>{p.text}</span>
        ) : p.kind === "removed" ? (
          <del
            key={i}
            className="rounded-control bg-danger-soft px-0.5 text-danger-soft-foreground"
            title={t("ops.words.removedWord")}
          >
            {p.text}
          </del>
        ) : (
          <ins
            key={i}
            className="rounded-control bg-success-soft px-0.5 text-success-soft-foreground underline decoration-1 underline-offset-2"
            title={t("ops.words.addedWord")}
          >
            {p.text}
          </ins>
        ),
      )}
    </span>
  );
}

export function DiffCard({
  row,
  text,
  changedCount,
}: {
  row: WordRow;
  text: Readonly<Record<WordLocale, string>>;
  changedCount: number;
}) {
  const { t, format } = useI18n();
  const changed = WORD_LOCALES.filter((l) => text[l] !== row.live[l]);
  return (
    <Card
      aside={
        <span className="text-xs text-muted">
          {t("ops.words.diffCount", { count: format.number(changedCount) })}
        </span>
      }
      icon={<LayoutHeader className="size-4" />}
      title={t("ops.words.diffTitle")}
    >
      {changed.length === 0 ? (
        <p className="text-sm text-muted">{t("ops.words.diffNone")}</p>
      ) : (
        <div className="space-y-3">
          {changed.map((l) => (
            <div key={l} className="space-y-1 text-sm">
              <p className="text-xs font-semibold text-muted">{t(`ops.words.lang.${l}`)}</p>
              <p className="grid grid-cols-[3.5rem_1fr] gap-2">
                <span className="font-mono text-xs text-muted">{t("ops.words.state.live")}</span>
                <Marked locale={l} parts={diffWords(row.live[l], text[l], "live")} />
              </p>
              <p className="grid grid-cols-[3.5rem_1fr] gap-2">
                <span className="font-mono text-xs text-muted">{t("ops.words.state.draft")}</span>
                <Marked locale={l} parts={diffWords(row.live[l], text[l], "draft")} />
              </p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

const ANY_OPERATOR = "any";

/** "Publish needs a second operator": the rule, who to ask, and a note for whoever decides; the send button is in the page's top bar. */
export function SendCard({
  note,
  noteMax,
  onNote,
  approvers,
  approverId,
  onApprover,
}: {
  note: string;
  noteMax: number;
  onNote: (v: string) => void;
  /** Operators who can approve (the signed-in one is not in the list). */
  approvers: readonly WordApprover[];
  /** The operator asked, or null for any other one. */
  approverId: string | null;
  onApprover: (id: string | null) => void;
}) {
  const { t } = useI18n();
  return (
    <Card icon={<Shield className="size-4" />} title={t("ops.words.sendTitle")}>
      <p className="text-sm text-muted">{t("ops.words.sendRule")}</p>
      <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
        <Picker
          description={approvers.length === 0 ? t("ops.words.noApprovers") : undefined}
          label={t("ops.words.askLabel")}
          options={[
            { id: ANY_OPERATOR, label: t("ops.words.anyOperator") },
            ...approvers.map((a) => ({ id: a.id, label: a.name })),
          ]}
          value={approverId ?? ANY_OPERATOR}
          onChange={(id) => onApprover(id === null || id === ANY_OPERATOR ? null : id)}
        />
        <TextField name="note" value={note} onChange={onNote}>
          <Label>{t("ops.words.noteLabel")}</Label>
          <TextArea maxLength={noteMax} rows={2} />
          <Description>{t("ops.words.noteHint")}</Description>
        </TextField>
      </div>
    </Card>
  );
}

/** The requester's view while the request waits: the rule said, withdraw, open the approval. */
export function WaitingCard({
  draft,
  onWithdraw,
  onOpen,
  isPending,
}: {
  draft: WordsDraft;
  onWithdraw: () => void;
  onOpen: () => void;
  isPending: boolean;
}) {
  const { t, format } = useI18n();
  const who = draft.approverName ?? t("ops.words.anotherOperator");
  return (
    <section
      aria-label={t("ops.words.waitingFor", { name: who })}
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex items-start gap-3 rounded-control bg-surface-secondary p-3 text-sm">
        <Clock aria-hidden className="mt-0.5 size-4 shrink-0" />
        <div className="space-y-1">
          <p className="font-semibold">
            {t("ops.words.sentTo", {
              name: who,
              at: draft.sentAt
                ? format.time(draft.sentAt, { hourCycle: "h23", timeZone: DUBAI })
                : "",
            })}
          </p>
          <p className="text-muted">{t("ops.words.cannotApproveOwn")}</p>
        </div>
      </div>
      <p className="text-sm text-muted">{t("ops.words.draftLocked")}</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button isPending={isPending} size="sm" variant="secondary" onPress={onWithdraw}>
          {t("ops.words.withdraw")}
        </Button>
        <Button size="sm" variant="ghost" onPress={onOpen}>
          {t("ops.words.openApproval")}
          <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
      </div>
    </section>
  );
}

/** A rejection with its reason: the draft opens again for edits. */
export function RejectedCard({ draft }: { draft: WordsDraft }) {
  const { t, format } = useI18n();
  return (
    <section
      aria-label={t("ops.words.rejected")}
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div
        className="flex items-start gap-3 rounded-control bg-danger-soft p-3 text-sm"
        role="status"
      >
        <CircleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
        <div className="space-y-1">
          <p className="font-semibold">
            {t("ops.words.rejectedBy", {
              name: draft.decidedBy ?? "",
              at: draft.decidedAt
                ? format.time(draft.decidedAt, { hourCycle: "h23", timeZone: DUBAI })
                : "",
            })}
          </p>
          {draft.reason ? (
            <p className="text-muted" dir="auto">
              {`“${draft.reason}”`}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
