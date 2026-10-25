/**
 * `_type → component` map for the guardian-safety (/safety), trust-center (/trust) and
 * home safety-teaser sections. Copy comes from the section data; mockups are coded in
 * ./mockups (pure illustration, role="img") and the tracker is a client island.
 */
import { ArrowRight, CircleCheck, Database, EyeSlash, Lock } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";

import type {
  AccessLogSection,
  AutonomyLadderSection,
  CertRoadmapSection,
  ConcernButtonSection,
  DataProtectionSection,
  DataResidencySection,
  DisclosureSection,
  DpaRequestSection,
  EmergencyBroadcastSection,
  MedicalCardSection,
  MessagingRulesSection,
  PhotoConsentSection,
  RatioGuardSection,
  SafePickupSection,
  SafetyHighlightSection,
  SafetySection,
  SafetyTrackerSection,
  SubProcessorsSection,
  TrustPracticesSection,
  VerifiedCoachesSection,
} from "@/lib/marketing/content";

import { Badge, Status } from "../badge";
import { CtaLink } from "../cta-link";
import { Display, Eyebrow } from "../display";
import { Icon } from "../icon";
import { Pictogram } from "../pictogram";
import { MarkedTitle, SectionShell, cardCls, textLinkCls } from "../sections/shell";
import type { SectionProps, SectionRenderers } from "../sections/types";
import { SpeedBar } from "../speed-bar";
import { SportPattern } from "../sport-pattern";
import { fill, fillNodes } from "@/lib/marketing/copy";

import { DpaForm } from "./dpa-form";
import {
  AccessLogMockup,
  BroadcastMockup,
  CoachesMockup,
  ConcernMockup,
  MedicalMockup,
  MessagingMockup,
  PhotoConsentMockup,
  PickupMockup,
  RatioMockup,
  RecordMockup,
} from "./mockups";
import { uiT } from "@/lib/marketing/ui-copy";

import { MockFrame, PersonTile, Points, Split } from "./parts";
import { TrackerDemo } from "./tracker";

/* ------------------------------------------------------------------- hero */

function SafetyTracker({ section, site }: SectionProps<SafetyTrackerSection>) {
  const t = site.settings.labels.safety;
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="dark relative overflow-hidden bg-background px-4 pt-14 pb-16 text-foreground sm:px-6 md:pt-20 md:pb-24 lg:px-10"
      id={id}
    >
      <SportPattern className="absolute inset-0 size-full text-foreground/[0.06]" kind="grid" />
      <div className="relative mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[1.2fr_1fr]">
        <div className="flex min-w-0 flex-col gap-7">
          <div className="flex flex-wrap items-center gap-3">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            {section.badge ? <Badge tone="new">{section.badge}</Badge> : null}
          </div>
          <div className="flex gap-4 sm:gap-6">
            <SpeedBar className="w-3 sm:w-5" />
            <Display as="h1" id={`${id}-heading`} size="xl">
              <MarkedTitle mark={section.titleMark} title={section.title} />
            </Display>
          </div>
          <p className="type-body-lg max-w-[60ch] text-muted">{section.body}</p>
          {section.ctas?.length ? (
            <div className="flex flex-wrap gap-3">
              {section.ctas.map((c) => (
                <CtaLink key={c.href} href={c.href} size="lg" variant={c.variant ?? "primary"}>
                  {c.label}
                </CtaLink>
              ))}
            </div>
          ) : null}
          {section.bullets?.length ? (
            <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
              {section.bullets.map((b) => (
                <li key={b} className="flex items-center gap-1.5">
                  <CircleCheck aria-hidden className="size-4 text-mark" /> {b}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="flex flex-col items-center gap-2">
          <TrackerDemo
            childName={section.childName}
            label={fill(t.trackerIllustration, {
              child: section.childName,
              steps: section.steps
                .map((s) => fill(t.stepAt, { label: s.label, time: s.time }))
                .join(", "),
              toast: section.toast.body,
            })}
            sessionLabel={section.sessionLabel}
            steps={section.steps}
            toast={section.toast}
          />
          <p className="type-caption text-center text-muted">{section.caption}</p>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- features */

function SafePickup({ section }: SectionProps<SafePickupSection>) {
  return (
    <Split
      aside={<Points items={section.points} />}
      mockup={<PickupMockup section={section} />}
      section={section}
      wideMockup
    />
  );
}

function AccessLog({ section }: SectionProps<AccessLogSection>) {
  return (
    <Split
      aside={
        <div className="flex flex-col gap-6">
          <Points items={section.points} />
          {section.note ? <p className="type-caption text-muted">{section.note}</p> : null}
        </div>
      }
      mockup={<AccessLogMockup section={section} />}
      reverse
      section={section}
      wideMockup
    />
  );
}

function PhotoConsent({ section }: SectionProps<PhotoConsentSection>) {
  return (
    <SectionShell section={section}>
      <div className="flex flex-col gap-10">
        <PhotoConsentMockup section={section} />
        <Points className="md:grid md:grid-cols-2 md:gap-8" items={section.points} />
      </div>
    </SectionShell>
  );
}

function VerifiedCoaches({ section }: SectionProps<VerifiedCoachesSection>) {
  return (
    <Split
      aside={<Points items={section.points} />}
      mockup={<CoachesMockup section={section} />}
      section={section}
    />
  );
}

function RatioGuard({ section }: SectionProps<RatioGuardSection>) {
  return (
    <Split
      aside={<Points items={section.points} />}
      mockup={<RatioMockup section={section} />}
      reverse
      section={section}
      wideMockup
    />
  );
}

function MedicalCard({ section }: SectionProps<MedicalCardSection>) {
  return (
    <Split
      aside={<Points items={section.points} />}
      mockup={<MedicalMockup section={section} />}
      section={section}
      wideMockup
    />
  );
}

function ConcernButton({ section }: SectionProps<ConcernButtonSection>) {
  return (
    <Split
      aside={<Points items={section.points} />}
      mockup={<ConcernMockup section={section} />}
      reverse
      section={section}
      wideMockup
    />
  );
}

function MessagingRules({ section }: SectionProps<MessagingRulesSection>) {
  return (
    <Split
      aside={<Points items={section.rules} />}
      mockup={<MessagingMockup section={section} />}
      section={section}
    />
  );
}

function EmergencyBroadcast({ section }: SectionProps<EmergencyBroadcastSection>) {
  return (
    <SectionShell section={section}>
      <div className="grid gap-10 lg:grid-cols-[1.6fr_1fr] lg:items-center">
        <BroadcastMockup section={section} />
        <Points items={section.points} />
      </div>
    </SectionShell>
  );
}

function AutonomyLadder({ section }: SectionProps<AutonomyLadderSection>) {
  return (
    <SectionShell section={section}>
      <ol className="grid gap-4 md:grid-cols-3 md:items-end">
        {section.stages.map((s, i) => (
          <li
            key={s.age}
            className={cn(
              cardCls,
              "flex flex-col gap-3 p-6",
              i === 1 && "md:min-h-[300px]",
              i === 2 && "md:min-h-[340px]",
              i === 0 && "md:min-h-[260px]",
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <p className="font-display text-[40px] leading-[0.9] font-black italic tabular-nums">
                {s.age}
              </p>
              <span className="flex gap-0.5" aria-hidden>
                {section.stages.map((_, j) => (
                  <span
                    key={j}
                    className={cn(
                      "h-4 w-1.5 [transform:skewX(var(--lean))]",
                      j <= i ? "bg-mark" : "bg-foreground/15",
                    )}
                  />
                ))}
              </span>
            </div>
            <h3 className="type-h3">{s.title}</h3>
            <p className="text-sm text-muted">{s.body}</p>
            <ul className="mt-auto flex flex-col gap-1.5 border-t border-separator pt-3">
              {s.abilities.map((a) => (
                <li key={a} className="flex items-start gap-2 text-sm">
                  <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-mark" /> {a}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <p className="type-caption mt-6 text-muted">{section.note}</p>
    </SectionShell>
  );
}

function DataProtection({ section, site }: SectionProps<DataProtectionSection>) {
  const tx = uiT(site.locale);
  return (
    <SectionShell section={section}>
      <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr]">
        <RecordMockup section={section} />
        <div className="flex flex-col gap-8">
          <Points items={section.pillars} />
          <div>
            <p className="type-label mb-3 text-muted">
              {tx("Family rights, under PDPL (KSA and UAE) and GDPR-style terms")}
            </p>
            <ul className="grid gap-3 sm:grid-cols-3">
              {section.rights.map((r) => (
                <li key={r.title} className={cn(cardCls, "p-4")}>
                  <p className="font-display text-2xl leading-none font-black italic">{r.title}</p>
                  <p className="mt-2 text-sm text-muted">{r.body}</p>
                </li>
              ))}
            </ul>
          </div>
          {section.link ? (
            <p>
              <Link className={textLinkCls} href={section.link.href}>
                {section.link.label} <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
              </Link>
            </p>
          ) : null}
        </div>
      </div>
    </SectionShell>
  );
}

/* ------------------------------------------------------------ home teaser */

function SafetyHighlight({ section, site }: SectionProps<SafetyHighlightSection>) {
  const t = site.settings.labels.safety;
  const p = section.pickup;
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={section.title ? `${id}-heading` : undefined}
      className={cn(
        "scroll-mt-20 overflow-hidden px-4 py-16 sm:px-6 md:py-[72px] lg:px-10",
        section.tone === "night" && "dark bg-background text-foreground",
        section.tone === "muted" && "bg-surface-secondary/60",
      )}
      id={id}
    >
      <div className="mx-auto max-w-7xl">
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
          <div className="flex flex-col gap-6">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            {section.title ? (
              <Display id={`${id}-heading`}>
                <MarkedTitle mark={section.titleMark} title={section.title} />
              </Display>
            ) : null}
            {section.lede ? <p className="type-body-lg text-muted">{section.lede}</p> : null}
            <p>
              <Link className={textLinkCls} href={section.link.href}>
                {section.link.label} <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
              </Link>
            </p>
          </div>
          <div className="flex flex-col gap-4">
            <MockFrame
              label={fill(t.pickupIllustration, {
                child: p.childName,
                stages: section.stages.join(", "),
                by: p.by,
                time: p.time,
                method: p.method,
              })}
              plain
            >
              <div className={cn(cardCls, "overflow-hidden")}>
                <div className="flex items-center gap-2 bg-night px-4 py-3 text-chalk">
                  <span className="relative flex size-2">
                    <span className="absolute inset-0 animate-ping rounded-full bg-volt/70 motion-reduce:hidden" />
                    <span className="relative size-2 rounded-full bg-volt" />
                  </span>
                  <span className="type-label">{t.livePickup}</span>
                  <span className="ms-auto text-xs text-chalk/70 tabular-nums">{p.time}</span>
                </div>
                <div className="flex flex-col gap-5 p-4 sm:p-5">
                  <ol className="flex items-center">
                    {section.stages.map((s, i) => (
                      <li key={s} className="flex flex-1 items-center last:flex-none">
                        <span className="flex flex-col items-center gap-1.5">
                          <span className="flex size-7 items-center justify-center rounded-full bg-volt text-ink shadow-[0_0_0_1.5px_var(--keyline)]">
                            <CircleCheck className="size-4" />
                          </span>
                          <span className="text-[11px] font-semibold">{s}</span>
                        </span>
                        {i < section.stages.length - 1 ? (
                          <span className="mx-1 mb-5 h-0.5 flex-1 bg-mark" />
                        ) : null}
                      </li>
                    ))}
                  </ol>
                  <div className="flex items-center gap-4 rounded-[6px] bg-surface-secondary/70 p-4">
                    <PersonTile name={p.by} pictogram="guardian" size="lg" />
                    <div className="min-w-0">
                      <p className="font-display text-[28px] leading-none font-black italic">
                        {fill(t.collected, { child: p.childName })}
                      </p>
                      <p className="mt-1 text-sm">
                        {fillNodes(t.pickedUpBy, {
                          by: <strong>{p.by}</strong>,
                          time: <span className="tabular-nums">{p.time}</span>,
                        })}
                      </p>
                      <p className="text-xs text-muted">{p.method}</p>
                    </div>
                  </div>
                </div>
              </div>
            </MockFrame>
            <ul className="grid gap-3 sm:grid-cols-3">
              {section.points.map((pt) => (
                <li
                  key={pt.title}
                  className="flex flex-col gap-2 rounded-[6px] border border-separator p-4"
                >
                  <Icon className="size-5 text-mark" name={pt.icon ?? "check"} />
                  <p className="text-sm font-semibold">{pt.title}</p>
                  <p className="text-xs text-muted">{pt.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ trust */

function TrustPractices({ section }: SectionProps<TrustPracticesSection>) {
  return (
    <SectionShell section={section}>
      <ul className="grid gap-px overflow-hidden rounded-[6px] bg-separator sm:grid-cols-2 lg:grid-cols-3">
        {section.items.map((it, i) => (
          <li key={it.title} className="flex flex-col gap-3 bg-surface p-6">
            <div className="flex items-center justify-between">
              <Icon className="size-6 text-mark" name={it.icon ?? "shield"} />
              <span className="font-mono text-xs text-muted tabular-nums">
                {String(i + 1).padStart(2, "0")}
              </span>
            </div>
            <h3 className="type-h3">{it.title}</h3>
            <p className="text-sm text-muted">{it.body}</p>
          </li>
        ))}
      </ul>
    </SectionShell>
  );
}

function DataResidency({ section, site }: SectionProps<DataResidencySection>) {
  const t = site.settings.labels.safety;
  return (
    <Split
      aside={
        <div className="flex flex-col gap-6">
          <Points items={section.points} />
          <p className="type-caption text-muted">{section.note}</p>
        </div>
      }
      mockup={
        <MockFrame label={fill(t.residencyDiagram, { stores: section.stores.join(", ") })} plain>
          <div className="flex flex-col gap-3">
            <div className="relative rounded-[6px] border-2 border-dashed border-mark/60 p-4 pt-7">
              <span className="type-label absolute -top-3 start-3 rounded-full bg-accent-soft px-2 py-0.5 text-accent-soft-foreground">
                {t.customersRegion}
              </span>
              <ul className="grid gap-2 sm:grid-cols-2">
                {section.stores.map((s) => (
                  <li
                    key={s}
                    className={cn(cardCls, "flex items-center gap-2 p-3 text-sm font-semibold")}
                  >
                    <Database className="size-4 shrink-0 text-mark" /> {s}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex items-center justify-center gap-2 text-xs text-muted">
              <span className="h-6 w-px bg-foreground/30" />
              <span className="rounded-full bg-default px-2 py-0.5 font-mono">{t.opaqueIds}</span>
              <span className="h-6 w-px bg-foreground/30" />
            </div>
            <div className={cn(cardCls, "flex flex-wrap items-center justify-between gap-2 p-3")}>
              <span className="text-sm font-semibold">{t.productAnalytics}</span>
              <span className="inline-flex items-center gap-1 text-xs text-muted">
                <EyeSlash className="size-3.5" /> {t.noPersonalData}
              </span>
            </div>
          </div>
        </MockFrame>
      }
      section={section}
    />
  );
}

function SubProcessors({ section, site }: SectionProps<SubProcessorsSection>) {
  return (
    <SectionShell section={section}>
      <div className={cn(cardCls, "overflow-x-auto")}>
        <table className="w-full min-w-[560px] text-start text-sm">
          <caption className="p-4 text-start">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{site.settings.labels.safety.subProcessors}</span>
              <Badge>{section.status}</Badge>
            </span>
          </caption>
          <thead>
            <tr className="border-y border-separator bg-surface-secondary/60">
              {section.columns.map((c) => (
                <th key={c} className="px-4 py-3 text-start font-semibold" scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-separator">
            {section.rows.map((r) => (
              <tr key={`${r.purpose}-${r.vendor ?? ""}`}>
                <th className="px-4 py-3 text-start font-semibold" scope="row">
                  {r.purpose}
                </th>
                <td className="px-4 py-3 text-muted">{r.data}</td>
                <td className="px-4 py-3 text-muted">{r.region}</td>
                <td className="px-4 py-3">
                  {r.vendor ? (
                    <span className="font-medium">{r.vendor}</span>
                  ) : (
                    <span className="text-muted">{section.status}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="type-caption mt-4 text-muted">{section.note}</p>
    </SectionShell>
  );
}

function CertRoadmap({ section, site }: SectionProps<CertRoadmapSection>) {
  const tx = uiT(site.locale);
  return (
    <SectionShell section={section}>
      <ol className="relative flex flex-col gap-4 border-s-2 border-separator ps-6">
        {section.items.map((it) => (
          <li key={it.name} className="relative">
            <span
              aria-hidden
              className={cn(
                "absolute -start-[33px] top-5 size-4 rounded-full border-2",
                it.status === "inPreparation"
                  ? "border-mark bg-mark"
                  : "border-foreground/30 bg-background",
              )}
            />
            <div
              className={cn(
                cardCls,
                "flex flex-col gap-2 p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6",
              )}
            >
              <div>
                <h3 className="type-h3">{it.name}</h3>
                <p className="text-sm text-muted">{it.body}</p>
              </div>
              {it.status === "inPreparation" ? (
                <Status className="self-start sm:self-center" kind="info">
                  {tx("In preparation")}
                </Status>
              ) : (
                <Badge className="self-start sm:self-center" tone="example">
                  {tx("Planned")}
                </Badge>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-6 flex items-center gap-2 text-sm font-semibold">
        <Lock aria-hidden className="size-4 text-mark" /> {section.note}
      </p>
    </SectionShell>
  );
}

function DpaRequest({ section, site }: SectionProps<DpaRequestSection>) {
  return (
    <SectionShell section={section}>
      <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr]">
        <div className="flex flex-col gap-6">
          <ul className="flex flex-col gap-3">
            {section.points.map((p) => (
              <li key={p} className="flex items-start gap-2.5">
                <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-mark" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {section.links.map((l) => (
              <li key={l.href}>
                <Link className={textLinkCls} href={l.href}>
                  {l.label} <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <DpaForm copy={site.settings.forms} />
      </div>
    </SectionShell>
  );
}

function Disclosure({ section, site }: SectionProps<DisclosureSection>) {
  return (
    <SectionShell section={section}>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <div className={cn(cardCls, "flex flex-col gap-4 p-6")}>
          <span className="flex size-12 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
            <Pictogram name="message" size={24} />
          </span>
          <p className="type-label text-muted">{site.settings.labels.safety.securityContact}</p>
          <a className={cn(textLinkCls, "font-semibold")} href={`mailto:${section.contact}`}>
            {section.contact}
          </a>
        </div>
        <div className="flex flex-col gap-6">
          <ol className="flex flex-col gap-4">
            {section.guidelines.map((g, i) => (
              <li key={g} className="flex gap-4">
                <span className="font-display text-2xl leading-none font-black text-mark italic tabular-nums">
                  {i + 1}
                </span>
                <span>{g}</span>
              </li>
            ))}
          </ol>
          {section.links?.length ? (
            <ul className="flex flex-wrap gap-x-6 gap-y-2">
              {section.links.map((l) => (
                <li key={l.href}>
                  <Link className={textLinkCls} href={l.href}>
                    {l.label} <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </SectionShell>
  );
}

export const SAFETY_SECTIONS: SectionRenderers<SafetySection> = {
  safetyTracker: SafetyTracker,
  safePickup: SafePickup,
  accessLog: AccessLog,
  photoConsent: PhotoConsent,
  verifiedCoaches: VerifiedCoaches,
  ratioGuard: RatioGuard,
  medicalCard: MedicalCard,
  concernButton: ConcernButton,
  messagingRules: MessagingRules,
  emergencyBroadcast: EmergencyBroadcast,
  autonomyLadder: AutonomyLadder,
  dataProtection: DataProtection,
  safetyHighlight: SafetyHighlight,
  trustPractices: TrustPractices,
  dataResidency: DataResidency,
  subProcessors: SubProcessors,
  certRoadmap: CertRoadmap,
  dpaRequest: DpaRequest,
  disclosure: Disclosure,
};
