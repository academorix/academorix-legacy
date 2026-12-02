import {
  ArrowRotateRight,
  CircleExclamation,
  Ellipsis,
  Clock,
  ClockArrowRotateLeft,
  LayoutHeader,
  Pencil,
  Shield,
  CircleCheck,
} from "@gravity-ui/icons";
import { Button, Chip, Description, Dropdown, Input, Label, TextField } from "@heroui/react";
import type { ReactNode } from "react";

import { Picker } from "@/components/picker/picker";
import { useI18n } from "@/components/i18n/i18n";
import { DUBAI, moment } from "@/functions/website-dates.function";
import { dirOfLocale } from "@/functions/words-languages.function";
import {
  diffWords,
  WORD_LOCALES,
  type DiffPart,
  type WordLocale,
} from "@/functions/words-text.function";
import type {
  WordApprover,
  WordRow,
  WordsDraft,
  WordsVersion,
} from "@/functions/words-view.function";

import { ArrowMark } from "./arrow-link";
import { Card } from "./card";

/*
 * The panels around the editor on Ops → Website → Words: versions (restore an older one as a new
 * draft), the draft against live for the phrase on screen, and the card that sends the draft to a
 * second operator. A request that waits, and one that was rejected, replace the send card with
 * their own words (board states).
 */

export function VersionsCard({
  versions,
  canRestore,
  onRestore,
  onReseed,
}: {
  versions: readonly WordsVersion[];
  /** An older version can be brought back only while no request is waiting. */
  canRestore: boolean;
  onRestore: (v: WordsVersion) => void;
  /** Check the catalogue against the release's phrases (opens the reseed preview). */
  onReseed: () => void;
}) {
  const { t, format } = useI18n();
  const stamp = (at: string) => moment(format, at, (time) => t("ops.words.today", { time }));
  return (
    <Card
      aside={
        <Dropdown>
          <Button
            isIconOnly
            aria-label={t("ops.words.moreWords")}
            className="size-7 min-h-0 min-w-0"
            size="sm"
            variant="ghost"
          >
            <Ellipsis aria-hidden className="size-4" />
          </Button>
          <Dropdown.Popover placement="bottom end">
            <Dropdown.Menu aria-label={t("ops.words.moreWords")}>
              <Dropdown.Item id="reseed" textValue={t("ops.words.reseed")} onAction={onReseed}>
                <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
                <Label>{t("ops.words.reseed")}</Label>
              </Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      }
      bodyClassName="p-0"
      icon={<ClockArrowRotateLeft className="size-4" />}
      title={t("ops.words.versions")}
    >
      <ul aria-label={t("ops.words.versions")}>
        {versions.map((v) => (
          <li
            key={v.version}
            className={`flex items-center gap-3 border-b border-separator px-3 py-2.5 last:border-b-0 ${
              v.state === "draft"
                ? "bg-accent-soft shadow-[inset_3px_0_0_var(--mark)] rtl:shadow-[inset_-3px_0_0_var(--mark)]"
                : ""
            }`}
          >
            <span className="min-w-9 type-small font-semibold tabular-nums">
              {t("ops.words.versionNo", { version: v.version })}
            </span>
            <div className="min-w-0 grow type-small">
              <p className="truncate">{v.author}</p>
              <p className="truncate type-caption tabular-nums text-muted">
                {v.state === "live" ? t("ops.words.approvedAt", { at: stamp(v.at) }) : stamp(v.at)}
              </p>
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
    <span dir={dirOfLocale(locale)} lang={locale}>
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
        <span className="shrink-0 whitespace-nowrap type-caption text-muted">
          {t("ops.words.diffCount", { count: format.number(changedCount) })}
        </span>
      }
      icon={<LayoutHeader className="size-4" />}
      title={t("ops.words.diffTitle")}
    >
      {changed.length === 0 ? (
        <p className="type-small text-muted">{t("ops.words.diffNone")}</p>
      ) : (
        <div className="space-y-3">
          {changed.map((l) => (
            <div key={l} className="space-y-1 type-small">
              <p className="type-caption font-semibold text-muted">{t(`ops.words.lang.${l}`)}</p>
              <p className="grid grid-cols-[3.5rem_1fr] gap-2">
                <span className="font-mono! type-caption text-muted">
                  {t("ops.words.state.live")}
                </span>
                <Marked locale={l} parts={diffWords(row.live[l], text[l], "live")} />
              </p>
              <p className="grid grid-cols-[3.5rem_1fr] gap-2">
                <span className="font-mono! type-caption text-muted">
                  {t("ops.words.state.draft")}
                </span>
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
      <div className="space-y-3">
        <p className="type-small text-muted">{t("ops.words.sendRule")}</p>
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
            <Input maxLength={noteMax} />
            <Description className="sr-only">{t("ops.words.noteHint")}</Description>
          </TextField>
        </div>
      </div>
    </Card>
  );
}

/** "Draft v15" with "3 changes" under it, and the state chip at the end: the header of a request's cards. */
function DraftHeader({ draft, chip }: { draft: WordsDraft; chip: ReactNode }) {
  const { t, format } = useI18n();
  return (
    <>
      <div className="min-w-0">
        <h2 className="type-small font-semibold">
          {t("ops.words.draftTitle", { version: draft.version })}
        </h2>
        <p className="type-caption text-muted">
          {t("ops.words.changesCount", { count: format.number(draft.changes) })}
        </p>
      </div>
      {chip}
    </>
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
    <Card
      header={
        <DraftHeader
          chip={
            <Chip color="warning" size="sm" variant="soft">
              <Clock aria-hidden className="size-3" />
              <Chip.Label>{t("ops.words.waitingFor", { name: who })}</Chip.Label>
            </Chip>
          }
          draft={draft}
        />
      }
      label={t("ops.words.waitingFor", { name: who })}
    >
      <div className="space-y-3">
        <div className="flex items-start gap-3 rounded-control bg-surface-secondary p-3 type-small">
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
        <p className="type-small text-muted">{t("ops.words.draftLocked")}</p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button isPending={isPending} size="sm" variant="outline" onPress={onWithdraw}>
            {t("ops.words.withdraw")}
          </Button>
          <Button className="group" size="sm" variant="ghost" onPress={onOpen}>
            {t("ops.words.openApproval")}
            <ArrowMark />
          </Button>
        </div>
      </div>
    </Card>
  );
}

/** A rejection with its reason: the draft opens again for edits. */
export function RejectedCard({ draft, onEdit }: { draft: WordsDraft; onEdit: () => void }) {
  const { t, format } = useI18n();
  return (
    <Card
      header={
        <DraftHeader
          chip={
            <Chip color="danger" size="sm" variant="soft">
              <CircleExclamation aria-hidden className="size-3" />
              <Chip.Label>{t("ops.words.rejected")}</Chip.Label>
            </Chip>
          }
          draft={draft}
        />
      }
      label={t("ops.words.rejected")}
    >
      <div className="space-y-3">
        <div
          className="flex items-start gap-3 rounded-control bg-danger-soft p-3 type-small"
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
        <Button size="sm" variant="outline" onPress={onEdit}>
          <Pencil aria-hidden className="size-4" />
          {t("ops.words.editDraft")}
        </Button>
      </div>
    </Card>
  );
}
