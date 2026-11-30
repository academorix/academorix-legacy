import { clsx } from "clsx";
import type {
  CaseDeadline,
  CaseEntry,
  CaseEntryKind,
  CaseMeasure,
  CaseRow,
  CaseStep,
  OfficialRef,
} from "@academorix/oversight-api";
import {
  Check,
  CircleExclamation,
  CirclePause,
  Clock,
  Envelope,
  FolderOpen,
  ListCheck,
  Magnifier,
  Paperclip,
  Persons,
  Receipt,
  ScalesBalanced,
  ShieldCheck,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Timeline } from "@heroui-pro/react/timeline";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { EntityLink } from "@/components/entity-link/entity-link";
import { PersonAvatar } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { isCode } from "@/functions/record-code.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useTextRef } from "@/functions/text-ref.function";
import { TextBlock } from "@/components/text-block/text-block";

/*
 * What the cases list, a case's page and its drawer share (design canvas, boards CcCases and
 * CcCase): the step chip, the words of a deadline, and the timeline. A step is always an icon
 * and a word; an entry's marker has its own shape for each kind. Nothing here names a child:
 * the server sends none.
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
type Tone = "success" | "warning" | "danger" | "accent" | "default";

const STEP: Record<CaseStep, { tone: Tone; icon: Icon }> = {
  opened: { tone: "default", icon: FolderOpen },
  notice: { tone: "default", icon: Envelope },
  warning: { tone: "warning", icon: TriangleExclamation },
  fine_reference: { tone: "warning", icon: Receipt },
  measure: { tone: "danger", icon: CirclePause },
  appeal: { tone: "accent", icon: ScalesBalanced },
  closed: { tone: "success", icon: Check },
};

export function CaseStepChip({ step, size }: { step: CaseStep; size?: "sm" | "lg" }) {
  const { t } = useI18n();
  return (
    <StatusChip
      icon={STEP[step].icon}
      label={t(`oversight.case.step.${step}`)}
      size={size}
      tone={STEP[step].tone}
    />
  );
}

/** A gate standard: failing it puts the academy in the lowest band whatever its score. */
export function GateChip({ failed = false }: { failed?: boolean }) {
  const { t } = useI18n();
  return (
    <StatusChip
      icon={failed ? CircleExclamation : ShieldCheck}
      label={failed ? t("oversight.pillar.gateFailed") : t("oversight.standard.gate")}
      tone={failed ? "danger" : "default"}
    />
  );
}

/** A reference that is always Latin (a number, the end of a certificate): it never mirrors. */
export function Ltr({ children }: { children: ReactNode }) {
  return (
    <bdi
      className={clsx(
        "whitespace-nowrap",
        isCode(children) && "font-mono text-[length:max(0.92em,12px)]",
      )}
      dir="ltr"
    >
      {children}
    </bdi>
  );
}

export function useCaseWords() {
  const { t, td } = useI18n();
  const { date } = useFmt();
  return {
    // A case opened here is titled by its standard (`people.first_aid`); the sample cases by a title.
    title: (titleKey: string) =>
      titleKey.includes(".")
        ? td(`oversight.standard.${titleKey}`, titleKey)
        : td(`oversight.caseTitle.${titleKey}`, titleKey),
    standard: (key: string) => td(`oversight.standard.${key}`, key),
    origin: (origin: CaseRow["origin"]) => t(`oversight.case.origin.${origin}`),
    measure: (m: CaseMeasure) =>
      `${t(m.kind === "suspension" ? "oversight.licence.status.suspended" : "oversight.licence.status.paused")} · ${t("oversight.licence.until", { date: date(m.until) })}`,
    deadline: (d: CaseDeadline) => `${t(`oversight.case.deadline.${d.kind}`)} · ${date(d.date)}`,
  };
}

/** A deadline in words, with "Passed" beside it when it is behind the server's clock. */
export function DeadlineLine({ deadline }: { deadline: CaseDeadline }) {
  const { t } = useI18n();
  const words = useCaseWords();
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>{words.deadline(deadline)}</span>
      {deadline.passed ? (
        <StatusChip icon={Clock} label={t("oversight.case.deadline.passed")} tone="warning" />
      ) : null}
    </span>
  );
}

export function OfficialLine({ official, role }: { official: OfficialRef; role?: string }) {
  const { text } = useI18n();
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <PersonAvatar person={official} size="sm" />
      <span className="min-w-0">
        {text(official.name)}
        {role ? <span className="text-muted"> · {role}</span> : null}
      </span>
    </span>
  );
}

const ENTRY: Record<
  CaseEntryKind,
  { icon: Icon; status: "default" | "current" | "success" | "warning" | "danger" }
> = {
  finding: { icon: TriangleExclamation, status: "danger" },
  opened: { icon: FolderOpen, status: "default" },
  notice: { icon: Envelope, status: "default" },
  warning: { icon: CircleExclamation, status: "warning" },
  fine_reference: { icon: Receipt, status: "warning" },
  measure: { icon: CirclePause, status: "danger" },
  recheck: { icon: Magnifier, status: "default" },
  deadline: { icon: Clock, status: "warning" },
  appeal: { icon: ScalesBalanced, status: "current" },
  evidence: { icon: Paperclip, status: "default" },
  committee: { icon: Persons, status: "default" },
  inspection: { icon: ListCheck, status: "default" },
  closed: { icon: Check, status: "success" },
};

function EntryBody({ entry: e }: { entry: CaseEntry }) {
  const { t, text, format } = useI18n();
  const { date, time } = useFmt();
  const words = useCaseWords();
  const sentence = useTextRef();
  const when = (iso: string) => `${date(iso)} ${time(iso)}`;
  const severity = e.text?.params?.severity;
  return (
    <div className="min-w-0 space-y-1.5 pb-2 text-sm">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <span>{date(e.at)}</span>
        <span dir="ltr">{time(e.at)}</span>
        <span className="font-semibold text-foreground">{t(`oversight.case.entry.${e.kind}`)}</span>
        {typeof severity === "string" ? (
          <StatusChip
            icon={TriangleExclamation}
            label={t(`oversight.finding.severity.${severity as "critical" | "major" | "minor"}`)}
            tone={severity === "minor" ? "default" : "danger"}
          />
        ) : null}
      </p>
      {e.text ? <p className="font-medium">{sentence("oversight.caseText.", e.text)}</p> : null}
      {e.reason ? <TextBlock>{e.reason}</TextBlock> : null}
      {e.branch ? <p className="text-muted">{text(e.branch.name)}</p> : null}
      {e.measure ? <p>{words.measure(e.measure)}</p> : null}
      {e.correctiveBy ? (
        <p>{t("oversight.case.correctBy", { date: date(e.correctiveBy) })}</p>
      ) : null}
      {e.fine ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Ltr>{e.fine.reference}</Ltr>
          <Ltr>{format.money({ amountMinor: e.fine.amountMinor, currency: e.fine.currency })}</Ltr>
          <span>{t(`oversight.case.fine.${e.fine.status}`)}</span>
          {e.fine.dueOn ? (
            <span className="text-muted">
              {t("oversight.case.fine.due", { date: date(e.fine.dueOn) })}
            </span>
          ) : null}
        </p>
      ) : null}
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {e.by.kind === "official" ? (
          <OfficialLine
            official={e.by.official}
            role={e.issuedAt ? t("oversight.case.issuedAt", { when: when(e.issuedAt) }) : undefined}
          />
        ) : (
          <span className="text-muted">{t(`oversight.case.by.${e.by.kind}`)}</span>
        )}
        {e.approvedBy ? (
          <OfficialLine
            official={e.approvedBy}
            role={
              e.approvedAt
                ? t("oversight.case.approvedAt", { when: when(e.approvedAt) })
                : t("oversight.case.approved")
            }
          />
        ) : null}
        {e.members?.map((m) => (
          <OfficialLine key={m.id} official={m} />
        ))}
      </p>
      {e.documents.length ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted">
          {e.documents.map((d, i) => (
            <li key={`${d.kind}-${i}`} className="inline-flex items-center gap-1.5">
              <Paperclip aria-hidden className="size-3.5 shrink-0" />
              <span>
                {t(`oversight.case.document.${d.kind}`, { pages: d.pages ?? 0 })}
                {d.reference ? (
                  <>
                    {" "}
                    <Ltr>{d.reference}</Ltr>
                  </>
                ) : null}
                {d.maskedReference ? (
                  <>
                    {" · "}
                    {t("oversight.people.refEnding")} <Ltr>{d.maskedReference}</Ltr>
                  </>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {e.inspectionId ? (
        <p>
          <EntityLink entity={{ kind: "inspection", id: e.inspectionId }}>
            {t("oversight.case.openInspection")}
          </EntityLink>
        </p>
      ) : null}
      {e.note ? <p className="text-muted">{sentence("oversight.caseEntryNote.", e.note)}</p> : null}
    </div>
  );
}

/** A case's entries, oldest first. Each kind has its own marker shape; steps stand out. */
export function CaseTimeline({ entries, label }: { entries: readonly CaseEntry[]; label: string }) {
  if (!entries.length) return null;
  return (
    <Timeline aria-label={label} size="sm">
      {entries.map((e) => {
        const Glyph = ENTRY[e.kind].icon;
        return (
          <Timeline.Item key={e.id} align="start" status={ENTRY[e.kind].status}>
            <Timeline.Marker aria-hidden="true">
              <Glyph className="size-3.5" />
            </Timeline.Marker>
            <Timeline.Content>
              <EntryBody entry={e} />
            </Timeline.Content>
          </Timeline.Item>
        );
      })}
    </Timeline>
  );
}
