import type { SampleDataState } from "@academorix/api";
import { useAcademyPlan, useAdminHouseholds, useTenantContext } from "@academorix/api/react";
import { stepState, type JourneyFacts, type StepId } from "@academorix/domain";
import { ArrowRight, Check, Circle, CircleCheckFill, Flask, QrCode } from "@gravity-ui/icons";
import { Button, buttonVariants, Chip } from "@heroui/react";
import { clsx } from "clsx";
import QRCode from "qrcode";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { WorkspaceLogo } from "@/components/dashboard/workspace/workspace-picker";
import { useI18n } from "@/lib/i18n";
import { appLinkUrl } from "@/lib/landing";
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
}: {
  sample: SampleDataState | undefined;
  /** Staff invites the staff step sent (its answer), 0 when none. */
  invitedStaff: number;
}): ReactNode {
  const { t } = useI18n();
  const plan = useAcademyPlan();
  const households = useAdminHouseholds();
  const sampleAthletes = sample?.status === "loaded" ? (sample.counts.athletes ?? 0) : 0;
  const athletes = Math.max(0, (plan.data?.usage?.athletes ?? 0) - sampleAthletes);
  const limit = plan.data?.limits?.athletes ?? null;
  const families = households.data?.total ?? 0;
  const cards = [
    {
      id: "athletes",
      primary: true,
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
  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      {cards.map((c) => (
        <li
          key={c.id}
          className={clsx(
            "flex flex-col gap-2 rounded-lg border p-4",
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
      <h2 className="text-sm font-semibold" id="onb-ready">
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
                className="flex items-center gap-3 rounded-md border border-separator px-3 py-2"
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
      <span className="bidi-name max-w-full truncate font-display text-2xl font-black" dir="auto">
        {academy.name}
      </span>
      <span aria-hidden className="h-1 w-12 rounded-full bg-accent" />
      <ByAcademorix />
    </div>
  );
}

/**
 * Reserved for the "get the apps" block (store badges, QR codes) that the download-page branch
 * (`feat/download-page-and-app-promotion`) adds to BOTH finish pages. It renders nothing here, so the
 * two branches merge without touching the same lines: that branch fills this component in.
 */
export function FinishAppsSlot(): ReactNode {
  return null;
}

const PLATFORMS = ["ios", "android"] as const;

/**
 * One QR per platform, each to the app smart link (#31): a phone lands in its own store (or the
 * public beta), anything else on the download page.
 */
const appLink = (p: (typeof PLATFORMS)[number]) => `${appLinkUrl()}?platform=${p}`;
export function AppQrCodes(): ReactNode {
  const { t } = useI18n();
  const [codes, setCodes] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    void Promise.all(
      PLATFORMS.map(async (p) => [
        p,
        await QRCode.toDataURL(appLink(p), { margin: 1, width: 160 }),
      ]),
    )
      .then((r) => live && setCodes(Object.fromEntries(r)))
      .catch(() => live && setCodes({}));
    return () => {
      live = false;
    };
  }, []);
  return (
    <li className="space-y-2 rounded-md border border-separator px-3 py-2">
      <span className="block text-sm font-medium">{t("console.onb.finish.app")}</span>
      <ul className="flex flex-wrap gap-4">
        {PLATFORMS.map((p) => {
          const name = t(`console.onb.finish.platform.${p}`);
          return (
            <li key={p} className="flex items-center gap-2">
              {codes[p] ? (
                <img
                  alt={t("console.onb.finish.qrAltPlatform", { platform: name })}
                  className="size-20 rounded-sm bg-white p-1"
                  src={codes[p]}
                />
              ) : (
                <QrCode aria-hidden className="size-8 text-muted" />
              )}
              <a className="type-small text-link" href={appLink(p)} rel="noopener" target="_blank">
                {name}
              </a>
            </li>
          );
        })}
      </ul>
    </li>
  );
}
