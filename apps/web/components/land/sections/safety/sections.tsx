/**
 * The feature sections of `/safety` (boards LandSafetyPageP1 to P4). Each is words and proof points
 * beside a captured product shot; the rows alternate (the words first, then the shot first). The
 * ratio rules, the concern steps, the age ladder and the data record are coded: they are the
 * page's own words, not a screen. Server components.
 *
 * The section types still carry the example data of the earlier coded mockups (pickup list,
 * access-log entries, consent toggles, credentials, card, case log, thread, alert, roll-call);
 * the shots show those screens now, so that data is not drawn.
 */
import { ArrowUpFromSquare, Check, Gear, Pencil, TrashBin, Xmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, SVGProps } from "react";

import type {
  AccessLogSection,
  AutonomyLadderSection,
  ConcernButtonSection,
  DataProtectionSection,
  DataRightKind,
  EmergencyBroadcastSection,
  MedicalCardSection,
  MessagingRulesSection,
  PhotoConsentSection,
  RatioGuardSection,
  SafePickupSection,
  VerifiedCoachesSection,
} from "@/lib/marketing/content";

import { Checks, Eyebrow, More, Picto, Section, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { Points, SafetyRow } from "./parts";

/* --------------------------------------------------------------------------- shot rows */

/** `safePickup` — the pickup check at the desk beside the points. */
export function SafePickup({ section, site }: SectionProps<SafePickupSection>) {
  return (
    <SafetyRow
      points={section.points}
      section={section}
      settings={site.settings}
      shot={section.shot}
    />
  );
}

/** `accessLog` — the family app's Who viewed page, then the words. */
export function AccessLog({ section, site }: SectionProps<AccessLogSection>) {
  return (
    <SafetyRow
      flip
      points={section.points}
      section={section}
      settings={site.settings}
      shot={section.shot}
    />
  );
}

/** `photoConsent` — the consents page of the console beside the points. */
export function PhotoConsent({ section, site }: SectionProps<PhotoConsentSection>) {
  return (
    <SafetyRow
      points={section.points}
      section={section}
      settings={site.settings}
      shot={section.shot}
    />
  );
}

/** `verifiedCoaches` — staff credentials, then the words. */
export function VerifiedCoaches({ section, site }: SectionProps<VerifiedCoachesSection>) {
  return (
    <SafetyRow
      flip
      points={section.points}
      section={section}
      settings={site.settings}
      shot={section.shot}
    />
  );
}

/** `medicalCard` — the coach's phone with the card locked, then the words. */
export function MedicalCard({ section, site }: SectionProps<MedicalCardSection>) {
  return (
    <SafetyRow
      flip
      points={section.points}
      section={section}
      settings={site.settings}
      shot={section.shot}
    />
  );
}

/** `messagingRules` — a staff thread with an athlete under 18, then the rules. */
export function MessagingRules({ section, site }: SectionProps<MessagingRulesSection>) {
  return (
    <SafetyRow
      flip
      points={section.rules}
      section={section}
      settings={site.settings}
      shot={section.shot}
    />
  );
}

/** `emergencyBroadcast` — on night: the words beside the emergency roll-call. */
export function EmergencyBroadcast({ section, site }: SectionProps<EmergencyBroadcastSection>) {
  return (
    <SafetyRow
      points={section.points}
      section={section}
      settings={site.settings}
      shot={section.shot}
    />
  );
}

/* ------------------------------------------------------------------------------- ratio */

/** `ratioGuard` — the words beside the example rules (one row per age group) and the worked case. */
export function RatioGuard({ section, site }: SectionProps<RatioGuardSection>) {
  const id = section.anchor ?? section._key;
  const aside = (
    <div className="flex w-full max-w-[560px] flex-col gap-3">
      {section.rulesLabel || section.rulesNote ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {section.rulesLabel ? (
            <p className="ld-label" id={`${id}-rules`}>
              {section.rulesLabel}
            </p>
          ) : (
            <span />
          )}
          {section.rulesNote ? (
            <span className="ld-st">
              <Gear aria-hidden="true" />
              {section.rulesNote}
            </span>
          ) : null}
        </div>
      ) : null}
      <dl
        aria-labelledby={section.rulesLabel ? `${id}-rules` : undefined}
        className="flex flex-col overflow-hidden rounded-(--radius-lg) bg-surface shadow-(--surface-shadow)"
      >
        {section.rules.map((r) => (
          <div
            key={r.group}
            className="flex min-h-13 items-center justify-between gap-4 border-b border-separator px-5 py-2 last:border-b-0"
          >
            <dt className="ld-small">{r.group}</dt>
            <dd className="ld-stat-v text-[26px]!">{r.ratio}</dd>
          </div>
        ))}
      </dl>
      <p className="ld-small text-muted">{section.blockedMessage}</p>
    </div>
  );
  return (
    <SafetyRow aside={aside} points={section.points} section={section} settings={site.settings} />
  );
}

/* ----------------------------------------------------------------------------- concern */

/** `concernButton` — the words, the three steps from the button to the lead, beside the case log. */
export function ConcernButton({ section, site }: SectionProps<ConcernButtonSection>) {
  return (
    <SafetyRow
      points={section.points}
      section={section}
      settings={site.settings}
      shot={section.shot}
    >
      <ol className="flex flex-col gap-2 self-stretch">
        {section.steps.map((s, i) => (
          <li
            key={s.title}
            className="grid grid-cols-[28px_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 rounded-(--radius-lg) bg-surface px-4 py-3 shadow-(--surface-shadow) min-[500px]:grid-cols-[28px_120px_minmax(0,1fr)]"
          >
            <span aria-hidden="true" className="ld-h3 text-mark">
              {i + 1}
            </span>
            <span className="ld-h4">{s.title}</span>
            <span className="ld-small col-start-2 text-muted min-[500px]:col-start-3">
              {s.body}
            </span>
          </li>
        ))}
      </ol>
    </SafetyRow>
  );
}

/* ---------------------------------------------------------------------------- autonomy */

/** The ladder climbs on wide screens: the youngest band sits lowest. */
const RUNG_OFFSET = ["min-[900px]:mt-20", "min-[900px]:mt-10", "min-[900px]:mt-0"];

/** `autonomyLadder` — what an athlete can do in the app at each age, as three rising cards. */
export function AutonomyLadder({ section }: SectionProps<AutonomyLadderSection>) {
  return (
    <Section headSize="h1" section={section} tight>
      <ol className="grid items-start gap-4 min-[900px]:grid-cols-3">
        {section.stages.map((s, i) => (
          <li
            key={s.age}
            className={cn(
              "flex flex-col gap-3 rounded-(--radius-lg) bg-surface p-6 shadow-(--surface-shadow) max-md:p-5",
              RUNG_OFFSET[Math.min(i, RUNG_OFFSET.length - 1)],
            )}
          >
            <p className="ld-stat-v text-[40px]! min-[900px]:text-[48px]!">{s.age}</p>
            <h3 className="ld-h3">{s.title}</h3>
            <p className="ld-small text-muted">{s.body}</p>
            <Checks items={s.abilities} />
          </li>
        ))}
      </ol>
      <p className="ld-fine mt-6">{section.note}</p>
    </Section>
  );
}

/* ------------------------------------------------------------------------ data protection */

const RIGHT_ICON: Record<DataRightKind, ComponentType<SVGProps<SVGSVGElement>>> = {
  export: ArrowUpFromSquare,
  correct: Pencil,
  delete: TrashBin,
};

/**
 * `dataProtection` — what a child's record keeps and never holds, the trust centre link, then the
 * pillars (where data is stored, minimised, never in analytics) and the family's rights.
 */
export function DataProtection({ section }: SectionProps<DataProtectionSection>) {
  const id = section.anchor ?? section._key;
  const kept = section.record.filter((r) => r.kept);
  const never = section.record.filter((r) => !r.kept);
  return (
    <Section head={false} id={id} tight tone={section.tone}>
      <div className="grid items-start gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          <div className="grid w-full grid-cols-2 gap-x-6">
            <RecordList
              icon={Check}
              items={kept.map((r) => r.field)}
              label={section.keptLabel}
              tone="kept"
            />
            <RecordList
              icon={Xmark}
              items={never.map((r) => r.field)}
              label={section.neverLabel}
              tone="never"
            />
          </div>
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
        </div>
        <div className="flex min-w-0 flex-col gap-8">
          <Points items={section.pillars} />
          <ul className="grid gap-6 min-[600px]:grid-cols-3 min-[600px]:gap-4">
            {section.rights.map((r) => {
              const I = r.kind ? RIGHT_ICON[r.kind] : null;
              return (
                <li
                  key={r.title}
                  className="grid grid-cols-[40px_minmax(0,1fr)] items-start gap-x-3.5 gap-y-1 min-[600px]:flex min-[600px]:flex-col min-[600px]:gap-3"
                >
                  {I ? (
                    <Picto className="row-span-2 size-10!" size="sm">
                      <I aria-hidden="true" />
                    </Picto>
                  ) : null}
                  <h3 className="ld-h4 col-start-2">{r.title}</h3>
                  <p className="ld-small col-start-2 text-muted">{r.body}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Section>
  );
}

/** One column of the record: kept fields with a tick, never-held ones with a cross, in words. */
function RecordList({
  label,
  items,
  icon: I,
  tone,
}: {
  label?: string;
  items: readonly string[];
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  tone: "kept" | "never";
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {label ? <p className="ld-label">{label}</p> : null}
      <ul className="flex flex-col">
        {items.map((f) => (
          <li
            key={f}
            className={cn(
              "flex min-h-10 items-center gap-2.5 border-b border-separator py-2 text-[15px] leading-snug",
              tone === "never" && "text-muted",
            )}
          >
            <I
              aria-hidden="true"
              className={cn("size-4 flex-none", tone === "kept" ? "text-mark" : "text-muted")}
            />
            {f}
          </li>
        ))}
      </ul>
    </div>
  );
}
