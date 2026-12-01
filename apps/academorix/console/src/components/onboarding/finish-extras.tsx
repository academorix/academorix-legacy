import type { SampleDataState } from "@academorix/api";
import { useAcademyPlan, useAdminHouseholds, useTenantContext } from "@academorix/api/react";
import { stepState, type JourneyFacts, type StepId, type StepState } from "@academorix/domain";
import { ArrowRight, Check, Circle, CircleCheckFill, Flask } from "@gravity-ui/icons";
import { Button, buttonVariants, Chip } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { sizeLayout, type AcademySize } from "./scale-sizes-model";

import { Mark } from "@/components/platform/mark";
import { BrandLogo } from "@/components/appearance/brand-logo";
import { FinishApps } from "@/components/dashboard/apps/get-apps";
import { WorkspaceLogo } from "@/components/dashboard/workspace/workspace-picker";
import { useI18n } from "@/components/i18n/i18n";
import { Notice } from "@/components/platform";
import { ByAcademorix } from "@/components/platform/logo-handover";

/** The sample records the finish page lists, in this order (other kinds stay out of the summary). */
const SAMPLE_KINDS = ["athletes", "teams", "sessions", "branches", "seasons"] as const;

/** What the sample data contains and how to remove it later; only while it is loaded. */
export function SampleSummary({ sample }: { sample: SampleDataState | undefined }): ReactNode {
  const { t } = useI18n();
  if (sample?.status !== "loaded") return null;
  const rows = SAMPLE_KINDS.filter((k) => (sample.counts[k] ?? 0) > 0);
  return (
    <Notice icon={Flask} kind="warning" title={t("console.onb.finish.sample.title")}>
      {rows.length ? (
        <ul className="type-small grid grid-cols-2 gap-x-3 gap-y-1">
          {rows.map((k) => (
            <li key={k}>
              {t.dynamic(`console.onb.finish.sample.count.${k}`, "", { n: sample.counts[k] ?? 0 })}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="type-small text-muted">{t("console.onb.finish.sample.remove")}</p>
    </Notice>
  );
}

/**
 * The next steps as three cards with one primary: import or add athletes, invite staff, invite
 * families. Sample athletes are not counted, so "0 added" is true on a fresh academy whose sample
 * data has loaded. These are the finish page's own exits: the journey is complete here.
 */
export function NextStepCards({
  sample,
  invitedStaff,
  size = null,
}: {
  sample: SampleDataState | undefined;
  /** Staff invites the staff step sent (its answer), 0 when none. */
  invitedStaff: number;
  /** The server's answer for the academy's size; sets the order and the primary card. */
  size?: AcademySize | null;
}): ReactNode {
  const { t } = useI18n();
  const plan = useAcademyPlan();
  const households = useAdminHouseholds();
  const sampleAthletes = sample?.status === "loaded" ? (sample.counts.athletes ?? 0) : 0;
  const athletes = Math.max(0, (plan.data?.usage?.athletes ?? 0) - sampleAthletes);
  const limit = plan.data?.limits?.athletes ?? null;
  const families = households.data?.total ?? 0;
  const base = [
    {
      id: "athletes",
      primary: false,
      title: t("console.onb.finish.importAthletes"),
      to: "/people/athletes/import",
      done: athletes > 0,
      progress:
        limit === null
          ? t("console.onb.finish.progress.athletes", { n: athletes })
          : t("console.onb.finish.progress.athletesOf", { n: athletes, limit }),
      also: { to: "/people/athletes/new", label: t("console.onb.finish.addOneByOne") },
    },
    {
      id: "staff",
      primary: false,
      title: t("console.onb.finish.inviteStaff"),
      to: "/people/staff/invite",
      done: invitedStaff > 0,
      progress: t("console.onb.finish.progress.staff", { n: invitedStaff }),
      also: null,
    },
    {
      id: "families",
      primary: false,
      title: t("console.onb.finish.families"),
      to: "/people/guardians/import",
      done: families > 0,
      progress: t("console.onb.finish.progress.families", { n: families }),
      also: null,
    },
  ] as const;
  const order = sizeLayout(size).order;
  const cards = order.map((id, i) => {
    const c = base.find((b) => b.id === id)!;
    return { ...c, primary: i === 0 };
  });
  return (
    <ul className="grid gap-3 sm:grid-cols-3" data-size={size ?? undefined}>
      {cards.map((c) => (
        <li
          key={c.id}
          className={clsx(
            "flex flex-col gap-2 rounded-surface border p-4",
            c.primary ? "border-accent bg-accent-soft/40" : "border-separator",
          )}
        >
          <p className="flex items-center gap-2 font-semibold">
            {c.done ? (
              <CircleCheckFill aria-hidden className="size-4 shrink-0 text-success" />
            ) : null}
            {c.title}
          </p>
          <p className="type-caption tabular-nums text-muted">{c.progress}</p>
          <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
            <Link
              className={buttonVariants({
                size: "sm",
                variant: c.primary ? "primary" : "secondary",
              })}
              to={c.to}
            >
              {c.title}
              <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Link>
            {c.also ? (
              <Link className="type-small text-link" to={c.also.to}>
                {c.also.label}
              </Link>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * "What's ready": steps done on one line with a tick; steps still to finish (put off, or finished
 * with nothing done) with a hollow ring, the words "to finish" and "Finish now", which reopens that
 * step inside the journey. Read from `stepState`, the same function as the progress bar.
 */
export function FinishReady({
  run,
  steps,
  facts,
  onFinish,
}: {
  run: Parameters<typeof stepState>[0];
  steps: readonly StepId[];
  facts: JourneyFacts;
  onFinish: (id: StepId) => void;
}): ReactNode {
  const { t } = useI18n();
  const states = steps.map((id) => ({ id, state: stepState(run, id, facts, null) }));
  const done = states.filter((s) => s.state === "done");
  const owed = states.filter((s) => s.state === "to_finish");
  const name = (id: StepId) => t.dynamic(`console.onb.step.${id}`, id);
  return (
    <section aria-labelledby="onb-ready" className="space-y-3">
      <h2 className="type-small font-semibold" id="onb-ready">
        {t("console.onb.finish.ready")}
      </h2>
      {done.length ? (
        <ul className="flex flex-wrap gap-2">
          {done.map((s) => (
            <li key={s.id}>
              <Chip color="success" size="sm" variant="soft">
                <Check aria-hidden className="size-3.5" />
                {name(s.id)}
                <span className="sr-only"> — {t("console.onb.stepDone")}</span>
              </Chip>
            </li>
          ))}
        </ul>
      ) : null}
      {owed.length ? (
        <div className="space-y-2">
          <p className="type-small font-medium">
            {t("console.onb.stepsToFinish", { count: owed.length })}
          </p>
          <ul className="space-y-2">
            {owed.map((s) => (
              <li
                key={s.id}
                className="flex items-center gap-3 rounded-surface border border-separator px-3 py-2"
              >
                <Circle aria-hidden className="size-4 shrink-0 text-warning" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{name(s.id)}</span>
                  <span className="type-caption block text-muted">
                    {t("console.onb.stepToFinish")}
                  </span>
                </span>
                <Button
                  aria-label={t("console.onb.finish.finishNowLabel", { step: name(s.id) })}
                  size="sm"
                  variant="secondary"
                  onPress={() => onFinish(s.id)}
                >
                  {t("console.onb.finish.finishNow")}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export interface ReadyItem {
  /** The step a "Finish now" reopens. */
  id: StepId;
  label: string;
  state: StepState;
}

/**
 * "What's ready" as one compact ticked list (ACA-2627, ui.md 5c): a tick for each part done, a
 * hollow ring with the words "to finish" and "Finish now" (it reopens the part inside the journey)
 * for each part put off. Parts never reached are left out. The states come from the domain
 * (`stepState` / `screenState`), the same as the progress bar's.
 */
export function ReadyList({
  items,
  onFinish,
}: {
  items: readonly ReadyItem[];
  onFinish: (id: StepId) => void;
}): ReactNode {
  const { t } = useI18n();
  const shown = items.filter((i) => i.state === "done" || i.state === "to_finish");
  if (!shown.length) return null;
  return (
    <section aria-labelledby="onb-ready" className="space-y-2 text-start">
      <h2 className="type-small font-semibold" id="onb-ready">
        {t("console.onb.finish.ready")}
      </h2>
      <ul className="divide-y divide-separator rounded-surface border border-separator">
        {shown.map((item) => (
          <li key={item.id} className="flex min-h-11 items-center gap-3 px-3 py-2">
            {item.state === "done" ? (
              <CircleCheckFill aria-hidden className="size-4 shrink-0 text-success" />
            ) : (
              <Circle aria-hidden className="size-4 shrink-0 text-warning" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{item.label}</span>
              {item.state === "to_finish" ? (
                <span className="type-caption block text-warning-text">
                  {t("console.onb.stepToFinish")}
                </span>
              ) : (
                <span className="sr-only"> — {t("console.onb.stepDone")}</span>
              )}
            </span>
            {item.state === "to_finish" ? (
              <Button
                aria-label={t("console.onb.finish.finishNowLabel", { step: item.label })}
                size="sm"
                variant="ghost"
                onPress={() => onFinish(item.id)}
              >
                {t("console.onb.finish.finishNow")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The academy's logo and name leading a finish page, with the small "by Academorix" lockup (as the
 * logo handover, ui.md 5b / 5c). The accent bar wears the academy's colour once its branding is
 * saved; before that it is Academorix's.
 */
export function AcademyLead(): ReactNode {
  const ctx = useTenantContext();
  const academy = ctx.data?.tenant ?? null;
  if (!academy) return null;
  return (
    <div className="flex flex-col items-center gap-2" data-testid="onboarding-academy-lead">
      <BrandLogo fallback={<WorkspaceLogo size={64} workspace={academy} />} size={64} />
      <span className="bidi-name max-w-full truncate type-title" dir="auto">
        {academy.name}
      </span>
      <Mark className="block h-1 w-12 bg-accent" />
      <ByAcademorix />
    </div>
  );
}

/**
 * "Get the apps" on both finish pages (ACA-2627): one QR code to the phone app link, the two stores
 * as plain text buttons, and the desktop row only once an installer is published (`FinishApps`).
 */
export function FinishAppsSlot(): ReactNode {
  const { t } = useI18n();
  return (
    <section
      aria-labelledby="onb-apps"
      className="space-y-3 border-t border-separator pt-4 text-center"
    >
      <h2 className="type-small font-semibold" id="onb-apps">
        {t("console.apps.title")}
      </h2>
      <FinishApps area="onboarding" />
    </section>
  );
}

/** One line saying what the console shows for the academy's size (the server's answer). */
export function SizeNote({ size }: { size: AcademySize | null }): ReactNode {
  const { t } = useI18n();
  if (!size) return null;
  return (
    <p className="type-small text-muted" data-testid="onboarding-size-note">
      {t(`console.onb.size.${size}`)}
    </p>
  );
}

/**
 * Guided onboarding (a booked session with our team) is not available: the platform has no
 * booking endpoint yet. Shown as such, never as a button that does nothing.
 */
export function GuidedOnboardingRow(): ReactNode {
  const { t } = useI18n();
  return (
    <section
      aria-labelledby="onb-guided"
      className="flex items-center gap-3 rounded-surface border border-separator px-3 py-2"
      data-testid="onboarding-guided"
    >
      <span className="min-w-0 flex-1">
        <h2 className="type-small font-semibold" id="onb-guided">
          {t("console.onb.guided.title")}
        </h2>
        <span className="type-caption block text-muted">{t("console.onb.guided.body")}</span>
      </span>
      <Chip size="sm" variant="soft">
        {t("console.onb.guided.unavailable")}
      </Chip>
      <Button isDisabled aria-label={t("console.onb.guided.book")} size="sm" variant="secondary">
        {t("console.onb.guided.book")}
      </Button>
    </section>
  );
}

/** The website step hands over to the sites editor; the editor itself is the sites session's. */
export function WebsiteHandover(): ReactNode {
  const { t } = useI18n();
  return (
    <section
      aria-labelledby="onb-website"
      className="flex items-center gap-3 rounded-surface border border-separator px-3 py-2"
      data-testid="onboarding-website"
    >
      <span className="min-w-0 flex-1">
        <h2 className="type-small font-semibold" id="onb-website">
          {t("console.onb.website.title")}
        </h2>
        <span className="type-caption block text-muted">{t("console.onb.website.body")}</span>
      </span>
      <Button
        size="sm"
        variant="secondary"
        onPress={() => void window.open("/website", "_blank", "noopener")}
      >
        {t("console.onb.website.open")}
        <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
    </section>
  );
}
