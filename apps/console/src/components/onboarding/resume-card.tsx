import type { JourneySummary } from "@academorix/api";
import { useOnboardingSummary } from "@academorix/api/react";
import { ArrowRight, ShieldCheck } from "@gravity-ui/icons";
import { Card, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { Link } from "react-router";

import { useI18n } from "@/lib/i18n";

import { SECURITY_ENROLMENT_READY, SECURITY_ROUTES } from "./integrations";

/*
 * Resume entries (spec 045 criterion 2.7, 3.6): a journey left with "Finish later" (or never
 * finished) shows here on the dashboard and in Settings, with its progress; a security step put
 * off shows a reminder. `always` (Settings) also offers a journey that was never started.
 */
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
  const reminder = s.personal.securityReminder;
  if (!rows.length && !reminder) return null;

  if (compact)
    return (
      <nav
        aria-label={t("console.onb.resume.title")}
        className="space-y-1 rounded-lg border border-separator p-2"
        data-testid="onboarding-resume-compact"
      >
        <p className="type-caption px-2 pt-1 font-semibold text-muted">
          {t("console.onb.resume.title")}
        </p>
        {rows.map(({ j, to, title }) => (
          <Link
            key={j.journey}
            className="type-small flex items-center justify-between gap-2 rounded-md px-2 py-1.5 outline-none hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus"
            to={to}
          >
            <span className="truncate">{title}</span>
            <span className="type-caption text-muted tabular-nums">
              {j.done}/{j.total}
            </span>
          </Link>
        ))}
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
        {rows.map(({ j, to, title }) => (
          <li key={j.journey}>
            <Link
              className="group flex items-center gap-3 rounded-md py-3 outline-none focus-visible:ring-2 focus-visible:ring-focus"
              to={to}
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{title}</span>
                <span className="type-small block text-muted tabular-nums">
                  {j.runId
                    ? t("console.onb.resume.progress", { done: j.done, total: j.total })
                    : t("console.onb.resume.notStarted")}
                </span>
                <span
                  aria-hidden
                  className="mt-2 block h-1 overflow-hidden rounded-full bg-surface-secondary"
                >
                  <span
                    className={clsx("block h-full rounded-full bg-accent")}
                    style={{ width: `${(j.done / Math.max(1, j.total)) * 100}%` }}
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
        ))}
        {reminder ? (
          <li className="flex flex-wrap items-center gap-3 py-3">
            <ShieldCheck aria-hidden className="size-5 shrink-0 text-warning" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{t("console.onb.resume.security")}</span>
              <span className="type-small block text-muted">
                {t("console.onb.resume.securityHint")}
              </span>
            </span>
            {SECURITY_ENROLMENT_READY ? (
              <Link className="type-small font-medium text-link" to={SECURITY_ROUTES.passkey}>
                {t("console.onb.security.setUp")}
              </Link>
            ) : (
              <Chip size="sm" variant="soft">
                {t("console.onb.security.soon")}
              </Chip>
            )}
          </li>
        ) : null}
      </ul>
    </Card>
  );
}
