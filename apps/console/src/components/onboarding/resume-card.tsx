import type { JourneySummary } from "@academorix/api";
import { useMySecurity, useOnboardingSummary } from "@academorix/api/react";
import { ArrowRight, Circle, ShieldCheck } from "@gravity-ui/icons";
import { Card } from "@heroui/react";
import { Link } from "react-router";

import { FillMeter } from "@/components/platform/fill-meter";
import { useI18n } from "@/lib/i18n";

import { SECURITY_ROUTES } from "./integrations";

/*
 * Resume entries (spec 045 criterion 2.7, 3.6): a journey left with "Finish later" (or never
 * finished) shows here on the dashboard and in Settings, with its progress; a security step put
 * off shows a reminder. `always` (Settings) also offers a journey that was never started.
 *
 * Counts tell the truth (map R16 / P1, P2): "done" is the steps completed, "to finish" the steps put
 * off (skipped), never added together. The summary carries the two counts, not the run's lists, so
 * the card cannot call `journeyProgress` (it needs the run); the one live fact it knows, security
 * enrolled now, moves a put-off security step from "to finish" to "done". The reminder reads the
 * academy run as well as the personal one (a founder has no personal run in use).
 */

/** What a journey row shows: done and to-finish apart; a security step put off counts once enrolled. */
function counts(j: JourneySummary, enrolled: boolean) {
  const fix = enrolled && j.securityReminder && j.skipped > 0 ? 1 : 0;
  return { done: j.completed + fix, toFinish: j.skipped - fix, total: j.total };
}

export function OnboardingResumeCard({
  always = false,
  compact = false,
}: {
  always?: boolean;
  /** The settings sidebar: links only. */
  compact?: boolean;
}) {
  const { t } = useI18n();
  const summary = useOnboardingSummary();
  const s = summary.data;
  const security = useMySecurity().data;
  const enrolled = (security?.passkeys ?? 0) > 0 || security?.totp === true;
  if (!s) return null;

  const rows: { j: JourneySummary; to: string; title: string }[] = [];
  const open = (j: JourneySummary | null) =>
    j && j.status !== "complete" && (always || j.runId !== null);
  if (open(s.academy))
    rows.push({ j: s.academy!, to: "/onboarding/academy", title: t("console.onb.resume.academy") });
  if (open(s.personal))
    rows.push({
      j: s.personal,
      to: "/onboarding/personal",
      title: t("console.onb.resume.personal"),
    });
  const reminder = Boolean(s.academy?.securityReminder || s.personal.securityReminder) && !enrolled;
  if (!rows.length && !reminder) return null;

  if (compact)
    return (
      <nav
        aria-label={t("console.onb.resume.title")}
        className="space-y-1 rounded-surface border border-separator p-2"
        data-testid="onboarding-resume-compact"
      >
        <p className="type-caption px-2 pt-1 font-semibold text-muted">
          {t("console.onb.resume.title")}
        </p>
        {rows.map(({ j, to, title }) => {
          const c = counts(j, enrolled);
          return (
            <Link
              key={j.journey}
              className="type-small flex items-center justify-between gap-2 rounded-control px-2 py-1.5 outline-none hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus"
              to={to}
            >
              <span className="truncate">{title}</span>
              <span className="type-caption text-end text-muted tabular-nums">
                {c.done}/{c.total}
                {c.toFinish > 0 ? (
                  <span className="block text-warning">
                    {t("console.onb.stepsToFinish", { count: c.toFinish })}
                  </span>
                ) : null}
              </span>
            </Link>
          );
        })}
        {reminder ? (
          <p className="type-caption flex items-center gap-1.5 px-2 py-1 text-warning">
            <ShieldCheck aria-hidden className="size-3.5 shrink-0" />
            {t("console.onb.resume.security")}
          </p>
        ) : null}
      </nav>
    );

  return (
    <Card className="space-y-3 p-5" data-testid="onboarding-resume">
      <h2 className="type-h3">{t("console.onb.resume.title")}</h2>
      <ul className="divide-y divide-separator">
        {rows.map(({ j, to, title }) => {
          const c = counts(j, enrolled);
          return (
            <li key={j.journey}>
              <Link
                className="group flex items-center gap-3 rounded-control py-3 outline-none focus-visible:ring-2 focus-visible:ring-focus"
                to={to}
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{title}</span>
                  <span className="type-small flex items-center gap-1.5 text-muted tabular-nums">
                    {c.toFinish > 0 ? <Circle aria-hidden className="size-3 shrink-0" /> : null}
                    {j.runId
                      ? c.toFinish > 0
                        ? t("console.onb.resume.counts", { done: c.done, toFinish: c.toFinish })
                        : t("console.onb.resume.progress", { done: c.done, total: c.total })
                      : t("console.onb.resume.notStarted")}
                  </span>
                  {/* The counts above say it; the bar stays out of the link's name. */}
                  <span aria-hidden className="mt-2 block">
                    <FillMeter
                      label={title}
                      max={c.total}
                      value={c.done}
                      valueText={t("console.onb.resume.progress", { done: c.done, total: c.total })}
                    />
                  </span>
                </span>
                <span className="type-small font-medium text-link">
                  {j.runId ? t("console.onb.resume.continue") : t("console.onb.resume.start")}
                </span>
                <ArrowRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
                />
              </Link>
            </li>
          );
        })}
        {reminder ? (
          <li className="flex flex-wrap items-center gap-3 py-3">
            <ShieldCheck aria-hidden className="size-5 shrink-0 text-warning" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{t("console.onb.resume.security")}</span>
              <span className="type-small block text-muted">
                {t("console.onb.resume.securityHint")}
              </span>
            </span>
            <Link className="type-small font-medium text-link" to={SECURITY_ROUTES.passkey}>
              {t("console.onb.security.setUp")}
            </Link>
          </li>
        ) : null}
      </ul>
    </Card>
  );
}
